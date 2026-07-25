import {
  MOOD_CATEGORIES,
  SCENE_ANALYSIS_VERSION,
  SCENE_EVIDENCE_ITEM_MAX_LENGTH,
  SCENE_TEXT_ITEM_MAX_LENGTH,
} from "../types.ts";
import type {
  AiProviders,
  ImageInput,
  MoodCategory,
  RerankScore,
  SceneAnalysis,
} from "../types.ts";
import type { AiConfig } from "../config.ts";

const MOOD_CATEGORY_SET = new Set<string>(MOOD_CATEGORIES);
const ANALYSIS_KEYS = ["semantics", "mood", "evidence"];
const SEMANTICS_KEYS = ["event", "eventLabel", "subjects", "scene", "objects", "lighting"];
const MOOD_KEYS = ["primary", "secondary", "scores"];
const EVENT_PATTERN = /^[a-z0-9_]{1,40}$/u;

export { SCENE_ANALYSIS_VERSION };
export const DASHSCOPE_ANALYSIS_PROMPT_VERSION =
  "dashscope-scene-analysis-prompt-v6";

export class AiProviderError extends Error {
  readonly status?: number;

  constructor(
    message: string,
    status?: number,
  ) {
    super(message);
    this.name = "AiProviderError";
    this.status = status;
  }
}

function dataUri(image: ImageInput) {
  return `data:${image.mimeType};base64,${Buffer.from(image.bytes).toString("base64")}`;
}

async function postJson(
  url: string,
  apiKey: string,
  body: unknown,
  signal?: AbortSignal,
) {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(45_000)])
        : AbortSignal.timeout(45_000),
      cache: "no-store",
    });
  } catch (error) {
    throw new AiProviderError(
      error instanceof Error && error.name === "TimeoutError"
        ? "DashScope 请求超时"
        : "无法连接 DashScope",
    );
  }

  const payload = await response.json().catch(() => ({})) as {
    code?: string;
    message?: string;
  };
  if (!response.ok) {
    throw new AiProviderError(
      payload.message || payload.code || `DashScope 请求失败 (${response.status})`,
      response.status,
    );
  }
  return payload as Record<string, unknown>;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function assertExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
  field: string,
) {
  const actual = Object.keys(value);
  if (
    actual.length !== keys.length ||
    actual.some((key) => !keys.includes(key))
  ) {
    throw new AiProviderError(`视觉分析返回了未知或缺失字段：${field}`);
  }
}

function textField(
  value: unknown,
  field: string,
  maximumLength: number,
) {
  if (typeof value !== "string") {
    throw new AiProviderError(`视觉分析字段应为字符串：${field}`);
  }
  if (!value.trim()) {
    throw new AiProviderError(`视觉分析字段不能为空：${field}`);
  }
  if (value.trim().length > maximumLength) {
    throw new AiProviderError(
      `视觉分析字段过长：${field}=${value.trim().length}，上限 ${maximumLength}`,
    );
  }
  return value.trim();
}

function textList(
  value: unknown,
  field: string,
  minimumLength: number,
  maximumLength: number,
  maximumItemLength = SCENE_TEXT_ITEM_MAX_LENGTH,
) {
  if (!Array.isArray(value)) {
    throw new AiProviderError(`视觉分析字段应为数组：${field}`);
  }
  if (value.length < minimumLength || value.length > maximumLength) {
    throw new AiProviderError(
      `视觉分析数组数量越界：${field}=${value.length}，要求 ${minimumLength}-${maximumLength}`,
    );
  }
  const parsed = value.map((item, index) =>
    textField(item, `${field}[${index}]`, maximumItemLength)
  );
  if (new Set(parsed).size !== parsed.length) {
    throw new AiProviderError(`视觉分析返回了重复字段：${field}`);
  }
  return parsed;
}

function moodScore(value: unknown, field: string) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 1
  ) {
    throw new AiProviderError(`视觉分析返回了无效字段：${field}`);
  }
  return value;
}

function normalizeProviderAnalysisShape(value: unknown) {
  const item = record(value);
  if (!item) return value;
  const semantics = record(item.semantics);
  if (semantics) {
    for (const field of ["subjects", "scene", "objects", "lighting"]) {
      if (typeof semantics[field] === "string") {
        semantics[field] = [semantics[field]];
      }
    }
  }
  const mood = record(item.mood);
  if (mood && typeof mood.secondary === "string") {
    mood.secondary = [mood.secondary];
  }
  if (typeof item.evidence === "string") {
    item.evidence = [item.evidence];
  }
  return item;
}

export function parseSceneAnalysis(value: unknown): SceneAnalysis {
  const item = record(value);
  if (!item) {
    throw new AiProviderError("视觉分析没有返回有效 JSON");
  }
  assertExactKeys(item, ANALYSIS_KEYS, "root");
  const semantics = record(item.semantics);
  const mood = record(item.mood);
  if (!semantics || !mood || !Array.isArray(item.evidence)) {
    throw new AiProviderError("视觉分析返回结构不完整");
  }
  assertExactKeys(semantics, SEMANTICS_KEYS, "semantics");
  assertExactKeys(mood, MOOD_KEYS, "mood");
  const event = textField(semantics.event, "semantics.event", 40);
  if (!EVENT_PATTERN.test(event)) {
    throw new AiProviderError("视觉分析返回了无效字段：semantics.event");
  }
  const primary = textField(mood.primary, "mood.primary", 12);
  if (!MOOD_CATEGORY_SET.has(primary)) {
    throw new AiProviderError("视觉分析返回了未知情绪：mood.primary");
  }
  const secondary = textList(mood.secondary, "mood.secondary", 0, 2);
  if (
    secondary.some((category) => !MOOD_CATEGORY_SET.has(category)) ||
    secondary.includes(primary)
  ) {
    throw new AiProviderError("视觉分析返回了无效字段：mood.secondary");
  }
  const rawScores = record(mood.scores);
  if (!rawScores) {
    throw new AiProviderError("视觉分析返回结构不完整");
  }
  assertExactKeys(rawScores, MOOD_CATEGORIES, "mood.scores");
  const scores = Object.fromEntries(
    MOOD_CATEGORIES.map((category) => [
      category,
      moodScore(rawScores[category], `mood.scores.${category}`),
    ]),
  ) as Record<MoodCategory, number>;
  const maximumScore = Math.max(...Object.values(scores));
  if (scores[primary as MoodCategory] < maximumScore) {
    throw new AiProviderError("视觉分析主情绪不是最高分");
  }
  return {
    semantics: {
      event,
      eventLabel: textField(semantics.eventLabel, "semantics.eventLabel", 24),
      subjects: textList(semantics.subjects, "semantics.subjects", 1, 6),
      scene: textList(semantics.scene, "semantics.scene", 1, 6),
      objects: textList(semantics.objects, "semantics.objects", 0, 8),
      lighting: textList(semantics.lighting, "semantics.lighting", 0, 6),
    },
    mood: {
      primary: primary as MoodCategory,
      secondary: secondary as MoodCategory[],
      scores,
    },
    evidence: textList(
      item.evidence,
      "evidence",
      1,
      8,
      SCENE_EVIDENCE_ITEM_MAX_LENGTH,
    ),
  };
}

export function createDashScopeProviders(
  config: AiConfig,
): AiProviders {
  const analysisUrl = `${config.dashscopeBaseUrl}/compatible-mode/v1/chat/completions`;
  const embeddingUrl =
    `${config.dashscopeBaseUrl}/api/v1/services/embeddings/multimodal-embedding/multimodal-embedding`;
  const rerankUrl =
    `${config.dashscopeBaseUrl}/api/v1/services/rerank/text-rerank/text-rerank`;

  return {
    analysis: {
      async analyzeImage(image, signal) {
        const messages: Array<Record<string, unknown>> = [
          {
            role: "system",
            content: [{
              type: "text",
              text: [
                `你正在执行 ${SCENE_ANALYSIS_VERSION} 画面分析。`,
                "只描述图片中可见的信息，禁止猜测人物身份、具体地点、人物关系或不可见故事。",
                "事件语义与情绪必须分开判断；题材不能直接决定情绪。",
                "情绪允许多标签，但每个标签都必须有光线、色调、人物状态、动作、构图或环境等可见证据。",
              ].join(""),
            }],
          },
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: dataUri(image) } },
              {
                type: "text",
                text: [
                  "只返回严格 JSON，不要 Markdown，也不要增加字段。",
                  "结构为：",
                  '{"semantics":{"event":"snake_case英文事件代码，无法确定写unknown","eventLabel":"简短中文事件名，无法确定写无明确事件","subjects":["可见主体"],"scene":["可见场景"],"objects":["关键物体，可为空"],"lighting":["可见的光线和明暗，无法可靠判断时可为空"]},',
                  '"mood":{"primary":"唯一主情绪","secondary":["0到2个次情绪"],"scores":{"阳光青春":0,"温柔治愈":0,"甜美元气":0,"浪漫松弛":0,"清冷高级":0,"怀旧伤感":0,"酷燃热血":0}},',
                  '"evidence":["支持语义和情绪判断的可见证据"]}。',
                  "subjects、scene、evidence 至少一项；objects、lighting 可为空；数组元素不得重复；evidence 每项尽量不超过80字。",
                  "七类分数相互独立且都为 0 到 1，不要求总和为 1；primary 必须是最高分。",
                  "阳光青春=明亮朝气、成长伙伴；温柔治愈=温暖安心、陪伴细腻；",
                  "甜美元气=可爱俏皮、轻快活泼；浪漫松弛=唯美自在、心动自由；",
                  "清冷高级=克制疏离、简约冷感；怀旧伤感=回忆告别、遗憾孤独；",
                  "酷燃热血=自信力量、速度激情。",
                  "例如学士服、校园和毕业合影可支持 graduation_photo/毕业照事件，",
                  "但主情绪仍须依据实际光线、人物状态和构图在阳光青春、怀旧伤感或酷燃热血等类别中判断。",
                ].join(""),
              },
            ],
          },
        ];
        const requestContent = async (
          requestMessages: Array<Record<string, unknown>>,
        ) => {
          const payload = await postJson(
            analysisUrl,
            config.dashscopeApiKey,
            {
              model: config.analysisModel,
              messages: requestMessages,
              response_format: { type: "json_object" },
              temperature: 0,
            },
            signal,
          ) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = payload.choices?.[0]?.message?.content;
          if (typeof content !== "string") {
            throw new AiProviderError("视觉分析响应缺少内容");
          }
          return content;
        };
        const parseContent = (content: string) => {
          try {
            return parseSceneAnalysis(
              normalizeProviderAnalysisShape(JSON.parse(content)),
            );
          } catch (error) {
            if (error instanceof AiProviderError) throw error;
            throw new AiProviderError("视觉分析返回的 JSON 无法解析");
          }
        };

        const text = await requestContent(messages);
        try {
          return parseContent(text);
        } catch (error) {
          const issue = error instanceof Error ? error.message : "结构校验失败";
          const repaired = await requestContent([
            ...messages,
            {
              role: "assistant",
              content: [{ type: "text", text }],
            },
            {
              role: "user",
              content: [{
                type: "text",
                text: `上一份 JSON 未通过校验：${issue}。只修正 JSON 结构和字段类型，保留原有可见画面判断；严格按最初结构重新输出，不要解释。`,
              }],
            },
          ]);
          return parseContent(repaired);
        }
      },
    },
    embedding: {
      async embedImage(image, signal) {
        const payload = await postJson(
          embeddingUrl,
          config.dashscopeApiKey,
          {
            model: config.embeddingModel,
            input: { contents: [{ image: dataUri(image) }] },
            parameters: {
              dimension: config.embeddingDimension,
              instruct: "Represent this image for semantic image-to-image retrieval.",
            },
          },
          signal,
        ) as {
          output?: { embeddings?: Array<{ embedding?: number[] }> };
        };
        const vector = payload.output?.embeddings?.[0]?.embedding;
        if (
          !Array.isArray(vector) ||
          vector.length !== config.embeddingDimension ||
          vector.some((value) => typeof value !== "number" || !Number.isFinite(value))
        ) {
          throw new AiProviderError("图片向量响应维度不符合配置");
        }
        return vector;
      },
    },
    rerank: {
      async rerankImages(query, candidates, signal) {
        if (candidates.length === 0) return [];
        const payload = await postJson(
          rerankUrl,
          config.dashscopeApiKey,
          {
            model: config.rerankModel,
            input: {
              query: { image: dataUri(query) },
              documents: candidates.map((candidate) => ({
                image: dataUri(candidate.image),
              })),
            },
            parameters: {
              top_n: candidates.length,
              return_documents: false,
              instruct: "Rank complete images by visible subject, event, scene, composition, color, lighting and seven-category mood similarity.",
            },
          },
          signal,
        ) as {
          output?: {
            results?: Array<{ index?: number; relevance_score?: number }>;
          };
        };
        const results = payload.output?.results;
        if (!Array.isArray(results)) {
          throw new AiProviderError("图片精排响应缺少结果");
        }
        const mapped: RerankScore[] = [];
        for (const result of results) {
          if (
            !Number.isInteger(result.index) ||
            typeof result.relevance_score !== "number" ||
            result.index! < 0 ||
            result.index! >= candidates.length
          ) {
            throw new AiProviderError("图片精排响应包含无效结果");
          }
          mapped.push({
            id: candidates[result.index!].id,
            score: Math.min(1, Math.max(0, result.relevance_score)),
          });
        }
        return mapped;
      },
    },
  };
}
