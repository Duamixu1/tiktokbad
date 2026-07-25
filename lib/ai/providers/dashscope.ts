import type {
  AiProviders,
  ImageInput,
  RerankScore,
  SceneAnalysis,
} from "../types.ts";
import type { AiConfig } from "../config.ts";

const SUBJECT_TYPES = new Set([
  "portrait", "object", "landscape", "food", "pet", "group", "document", "other",
]);
const SETTINGS = new Set(["indoor", "outdoor", "unknown"]);
const TIMES = new Set(["day", "night", "unknown"]);
const ENVIRONMENTS = new Set(["city", "nature", "mixed", "unknown"]);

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

function boundedNumber(value: unknown, field: string) {
  const numeric = typeof value === "string" && value.trim()
    ? Number(value)
    : value;
  if (typeof numeric !== "number" || !Number.isFinite(numeric) || numeric < 0) {
    throw new AiProviderError(`视觉分析返回了无效字段：${field}`);
  }
  if (numeric <= 1) return numeric;
  if (numeric <= 100) return numeric / 100;
  throw new AiProviderError(`视觉分析返回了无效字段：${field}`);
}

export function parseSceneAnalysis(value: unknown): SceneAnalysis {
  if (!value || typeof value !== "object") {
    throw new AiProviderError("视觉分析没有返回有效 JSON");
  }
  const item = value as Record<string, unknown>;
  const atmosphere = item.atmosphere as Record<string, unknown> | undefined;
  if (
    !SUBJECT_TYPES.has(String(item.subjectType)) ||
    typeof item.subjectLabel !== "string" ||
    !item.subjectLabel.trim() ||
    !SETTINGS.has(String(item.setting)) ||
    !TIMES.has(String(item.time)) ||
    !ENVIRONMENTS.has(String(item.environment)) ||
    typeof item.closeUp !== "boolean" ||
    !atmosphere
  ) {
    throw new AiProviderError("视觉分析返回结构不完整");
  }
  return {
    subjectType: item.subjectType as SceneAnalysis["subjectType"],
    subjectLabel: item.subjectLabel.trim().slice(0, 30),
    setting: item.setting as SceneAnalysis["setting"],
    time: item.time as SceneAnalysis["time"],
    environment: item.environment as SceneAnalysis["environment"],
    closeUp: item.closeUp,
    atmosphere: {
      warm: boundedNumber(atmosphere.warm, "atmosphere.warm"),
      bright: boundedNumber(atmosphere.bright, "atmosphere.bright"),
      active: boundedNumber(atmosphere.active, "atmosphere.active"),
      cinematic: boundedNumber(atmosphere.cinematic, "atmosphere.cinematic"),
      modern: boundedNumber(atmosphere.modern, "atmosphere.modern"),
    },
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
        const payload = await postJson(
          analysisUrl,
          config.dashscopeApiKey,
          {
            model: config.analysisModel,
            messages: [
              {
                role: "system",
                content: [{
                  type: "text",
                  text: "只分析图片中可见内容，禁止猜测人物身份、地点或不可见信息。",
                }],
              },
              {
                role: "user",
                content: [
                  { type: "image_url", image_url: { url: dataUri(image) } },
                  {
                    type: "text",
                    text: [
                      "返回 JSON，不要 Markdown。字段：",
                      "subjectType: portrait|object|landscape|food|pet|group|document|other；",
                      "subjectLabel: 简短中文主体名，无法识别写“无法识别”；",
                      "setting: indoor|outdoor|unknown；time: day|night|unknown；",
                      "environment: city|nature|mixed|unknown；closeUp: boolean；",
                      "atmosphere: warm, bright, active, cinematic, modern，均为 0 到 1。",
                    ].join(""),
                  },
                ],
              },
            ],
            response_format: { type: "json_object" },
            temperature: 0,
          },
          signal,
        ) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = payload.choices?.[0]?.message?.content;
        if (typeof text !== "string") {
          throw new AiProviderError("视觉分析响应缺少内容");
        }
        try {
          return parseSceneAnalysis(JSON.parse(text));
        } catch (error) {
          if (error instanceof AiProviderError) throw error;
          throw new AiProviderError("视觉分析返回的 JSON 无法解析");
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
              instruct: "Rank by visual-semantic similarity, including subject, scene, composition, color and atmosphere.",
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
