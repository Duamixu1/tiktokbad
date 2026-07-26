import {
  MATCH_DIMENSION_KEYS,
  MOOD_CATEGORIES,
  SCENE_ANALYSIS_VERSION,
  SCENE_EVIDENCE_ITEM_MAX_LENGTH,
  SCENE_TEXT_ITEM_MAX_LENGTH,
} from "../types.ts";
import type {
  AiProviders,
  ImageInput,
  MatchDimensionScores,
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
const RERANK_TIMEOUT_MS = 210_000;
const RERANK_IMAGE_MAX_PIXELS = 262_144;
const RERANK_IMAGE_MIN_PIXELS = 65_536;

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
  timeoutMilliseconds = 45_000,
) {
  let response: Response;
  const timeoutSignal = AbortSignal.timeout(timeoutMilliseconds);
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: signal
        ? AbortSignal.any([signal, timeoutSignal])
        : timeoutSignal,
      cache: "no-store",
    });
  } catch (error) {
    const upstreamSignalReason = signal?.reason;
    throw new AiProviderError(
      timeoutSignal.aborted
        ? "DashScope 请求超时"
        : signal?.aborted
          ? upstreamSignalReason instanceof Error &&
              upstreamSignalReason.name === "TimeoutError"
            ? "AI 推荐处理超时，请重新尝试"
            : "AI 推荐请求已取消"
          : error instanceof Error && error.name === "TimeoutError"
            ? "DashScope 请求超时"
            : "无法连接 DashScope",
    );
  }

  const payload = await response.json().catch(() => ({})) as {
    code?: string;
    message?: string;
    error?: {
      code?: string;
      message?: string;
    };
  };
  if (!response.ok) {
    throw new AiProviderError(
      payload.message ||
        payload.error?.message ||
        payload.code ||
        payload.error?.code ||
        `DashScope 请求失败 (${response.status})`,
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
      subjects: textList(semantics.subjects, "semantics.subjects", 0, 6),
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

function parseRerankScores(
  value: unknown,
  candidateIds: readonly string[],
): RerankScore[] {
  const root = record(value);
  if (!root || !Array.isArray(root.scores)) {
    throw new AiProviderError("多图精排没有返回有效 scores JSON");
  }
  if (root.scores.length !== candidateIds.length) {
    throw new AiProviderError("多图精排返回的候选数量不完整");
  }

  const expectedIds = new Set(candidateIds);
  const seenIds = new Set<string>();
  const scores = root.scores.map((value, index) => {
    const item = record(value);
    const rawDimensions = record(item?.dimensions);
    if (
      !item ||
      !Object.hasOwn(item, "id") ||
      !Object.hasOwn(item, "dimensions") ||
      typeof item.id !== "string" ||
      !expectedIds.has(item.id) ||
      seenIds.has(item.id) ||
      !rawDimensions ||
      MATCH_DIMENSION_KEYS.some((key) => !Object.hasOwn(rawDimensions, key))
    ) {
      throw new AiProviderError(`多图精排返回了无效结果：scores[${index}]`);
    }
    const dimensions = Object.fromEntries(
      MATCH_DIMENSION_KEYS.map((key) => {
        const score = rawDimensions[key];
        if (
          typeof score !== "number" ||
          !Number.isFinite(score) ||
          score < 0 ||
          score > 100
        ) {
          throw new AiProviderError(
            `多图精排返回了无效结果：scores[${index}].dimensions.${key}`,
          );
        }
        return [key, score / 100];
      }),
    ) as MatchDimensionScores;
    seenIds.add(item.id);
    return { id: item.id, dimensions };
  });
  if (seenIds.size !== expectedIds.size) {
    throw new AiProviderError("多图精排结果缺少候选");
  }
  return scores;
}

function repairSingleUnknownRerankId(
  value: unknown,
  candidateIds: readonly string[],
) {
  const root = record(value);
  if (!root || !Array.isArray(root.scores) || root.scores.length !== candidateIds.length) {
    return value;
  }

  const expectedIds = new Set(candidateIds);
  const seenExpectedIds = new Set<string>();
  const unknownIndexes: number[] = [];
  for (const [index, value] of root.scores.entries()) {
    const item = record(value);
    if (!item || typeof item.id !== "string") return value;
    if (!expectedIds.has(item.id)) {
      unknownIndexes.push(index);
      continue;
    }
    if (seenExpectedIds.has(item.id)) return value;
    seenExpectedIds.add(item.id);
  }
  const missingIds = candidateIds.filter((id) => !seenExpectedIds.has(id));
  if (unknownIndexes.length !== 1 || missingIds.length !== 1) return value;

  const unknownIndex = unknownIndexes[0];
  const unknownItem = record(root.scores[unknownIndex]);
  if (!unknownItem) return value;
  return {
    ...root,
    scores: root.scores.map((item, index) =>
      index === unknownIndex ? { ...unknownItem, id: missingIds[0] } : item
    ),
  };
}

export function createDashScopeProviders(
  config: AiConfig,
): AiProviders {
  const analysisUrl = `${config.dashscopeBaseUrl}/compatible-mode/v1/chat/completions`;
  const embeddingUrl =
    `${config.dashscopeBaseUrl}/api/v1/services/embeddings/multimodal-embedding/multimodal-embedding`;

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
      async rerankImages(query, candidates, signal, queryProfile) {
        if (candidates.length === 0) return [];
        const candidateIds = candidates.map((candidate) => candidate.id);
        if (new Set(candidateIds).size !== candidateIds.length) {
          throw new AiProviderError("多图精排候选 ID 重复");
        }
        const messages: Array<Record<string, unknown>> = [{
          role: "user",
          content: [
            {
              type: "text",
              text: [
                "你是固定图片库的绝对契合度评审器。请把每张完整候选图分别与查询图独立比较，不要相互比较、不要排序、不要为了拉开名次而压低分数，也不要把不同候选内容合并。",
                "为每张候选分别评估五个0到100的整数维度：",
                "subjectStyle=可见主体、人数、角色气质与视觉媒介/画风，例如真人摄影、拟真、二次元、3D、插画、玩偶感；",
                "themeOutfit=题材、服装与动作，例如制服、毕业服、汉服、洛丽塔、泳装、旅行、舞蹈、运动；",
                "sceneEvent=场景与事件，例如校园、海滩、江南园林、树林、城市夜景、毕业照；",
                "visualTone=构图、色彩、明暗、光线、饱和度与整体视觉质感；",
                "mood=阳光青春、温柔治愈、甜美元气、浪漫松弛、清冷高级、怀旧伤感、酷燃热血七类情绪氛围的整体接近程度。",
                "各维度使用固定绝对标尺：近乎同一内容为95到100；高度一致为85到94；明显适配为70到84；只有部分共性为50到69；弱相关为30到49；冲突或无关为0到29。",
                "高分必须严格：单个阳光少女与海滩泳装少女只能在mood或visualTone上高分，不能因此抬高themeOutfit或sceneEvent；单人照与多人毕业合影的subjectStyle不得超过45；校服、水手服、毕业服、洛丽塔和泳装是不同服装题材；校园日常、毕业照、海滩、树林和园林是不同场景事件。",
                "人物性别不同应降低subjectStyle；海上游艇、海面和海滨都属于海景；江南园林、中式亭台、古建筑、团扇与古装共同构成东方古风视觉家族，不能因为都有绿植或明亮日光就把它与校园、毕业照、海景判为高场景匹配。",
                "校服、水手服、学院风、洛丽塔、蕾丝与玩偶感可共同构成甜美萌系视觉家族；它们可以在subjectStyle和整体审美上接近，但具体服装仍应在themeOutfit中区分。",
                "同属甜美萌系可支持subjectStyle与mood，但只有主体人数、视觉媒介、服装题材、场景事件都接近时才可给综合所需的多项高分。任一维度必须只评价自己的定义，禁止用情绪相似补偿服装或场景冲突。",
                queryProfile
                  ? `查询图结构化分析：${JSON.stringify(queryProfile)}`
                  : "查询图只按可见内容判断。",
                `只返回严格 JSON：{"scores":[{"id":"候选ID","dimensions":{"subjectStyle":0,"themeOutfit":0,"sceneEvent":0,"visualTone":0,"mood":0}}]}。必须恰好返回 ${candidates.length} 项，覆盖下面每个候选ID一次，不要解释或增加字段。`,
                "查询图：",
              ].join(""),
            },
            {
              type: "image_url",
              image_url: { url: dataUri(query) },
              min_pixels: RERANK_IMAGE_MIN_PIXELS,
              max_pixels: RERANK_IMAGE_MAX_PIXELS,
            },
            ...candidates.flatMap((candidate) => [
              {
                type: "text",
                text: candidate.profile
                  ? `候选ID：${candidate.id}；候选结构化分析：${JSON.stringify(candidate.profile)}`
                  : `候选ID：${candidate.id}`,
              },
              {
                type: "image_url",
                image_url: { url: dataUri(candidate.image) },
                min_pixels: RERANK_IMAGE_MIN_PIXELS,
                max_pixels: RERANK_IMAGE_MAX_PIXELS,
              },
            ]),
          ],
        }];
        const requestContent = async (
          requestMessages: Array<Record<string, unknown>>,
        ) => {
          const payload = await postJson(
            analysisUrl,
            config.dashscopeApiKey,
            {
              model: config.rerankModel,
              messages: requestMessages,
              response_format: { type: "json_object" },
              enable_thinking: false,
              temperature: 0,
              max_tokens: 4096,
            },
            signal,
            RERANK_TIMEOUT_MS,
          ) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = payload.choices?.[0]?.message?.content;
          if (typeof content !== "string") {
            throw new AiProviderError("多图精排响应缺少内容");
          }
          return content;
        };
        const parseContent = (content: string) => {
          try {
            return parseRerankScores(
              repairSingleUnknownRerankId(JSON.parse(content), candidateIds),
              candidateIds,
            );
          } catch (error) {
            if (error instanceof AiProviderError) throw error;
            throw new AiProviderError("多图精排返回的 JSON 无法解析");
          }
        };

        const content = await requestContent(messages);
        try {
          return parseContent(content);
        } catch (error) {
          const issue = error instanceof Error ? error.message : "结构校验失败";
          const repaired = await requestContent([
            ...messages,
            {
              role: "assistant",
              content: [{ type: "text", text: content }],
            },
            {
              role: "user",
              content: [{
                type: "text",
                text: [
                  `上一份 JSON 未通过校验：${issue}。`,
                  "只修正 JSON 结构、候选 ID 覆盖和五个 dimensions 数字类型或0到100范围，保留上一份对各候选的视觉判断；",
                  `严格返回同一结构并恰好覆盖这 ${candidateIds.length} 个候选 ID 一次，不要解释。`,
                  `唯一允许的候选 ID 列表为：${JSON.stringify(candidateIds)}。`,
                ].join(""),
              }],
            },
          ]);
          return parseContent(repaired);
        }
      },
    },
  };
}
