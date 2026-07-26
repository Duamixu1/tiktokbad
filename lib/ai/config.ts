export type AiConfig = {
  analysisProvider: "dashscope";
  embeddingProvider: "dashscope";
  rerankProvider: "dashscope";
  dashscopeApiKey: string;
  dashscopeBaseUrl: string;
  analysisModel: string;
  embeddingModel: string;
  embeddingDimension: number;
  rerankModel: string;
  indexPath: string;
};

export class AiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiConfigError";
  }
}

function provider(
  name: string,
  value: string | undefined,
): "dashscope" {
  const selected = value || "dashscope";
  if (selected !== "dashscope") {
    throw new AiConfigError(`${name} 暂不支持 ${selected}`);
  }
  return selected;
}

export function getAiConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
  options: { requireApiKey?: boolean } = {},
): AiConfig {
  const requireApiKey = options.requireApiKey ?? true;
  const apiKey = env.DASHSCOPE_API_KEY?.trim() || "";
  if (requireApiKey && !apiKey) {
    throw new AiConfigError("尚未配置 DASHSCOPE_API_KEY");
  }

  const embeddingDimension = Number(env.AI_EMBEDDING_DIMENSION || 1024);
  if (!Number.isInteger(embeddingDimension) || embeddingDimension <= 0) {
    throw new AiConfigError("AI_EMBEDDING_DIMENSION 必须是正整数");
  }
  const rerankModel = env.AI_RERANK_MODEL || "qwen3-vl-flash-2026-01-22";
  if (rerankModel.includes("rerank")) {
    throw new AiConfigError(
      "已停用付费专用精排模型，请将 AI_RERANK_MODEL 设为 qwen3-vl-flash-2026-01-22",
    );
  }

  return {
    analysisProvider: provider("AI_ANALYSIS_PROVIDER", env.AI_ANALYSIS_PROVIDER),
    embeddingProvider: provider("AI_EMBEDDING_PROVIDER", env.AI_EMBEDDING_PROVIDER),
    rerankProvider: provider("AI_RERANK_PROVIDER", env.AI_RERANK_PROVIDER),
    dashscopeApiKey: apiKey,
    dashscopeBaseUrl: (env.DASHSCOPE_BASE_URL || "https://dashscope.aliyuncs.com")
      .replace(/\/+$/, ""),
    analysisModel: env.AI_ANALYSIS_MODEL || "qwen3-vl-flash-2026-01-22",
    embeddingModel: env.AI_EMBEDDING_MODEL || "qwen3-vl-embedding",
    embeddingDimension,
    rerankModel,
    indexPath: env.AI_INDEX_PATH || "data/ai-index/index.json",
  };
}
