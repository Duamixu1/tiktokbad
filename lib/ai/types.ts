export const SCENE_ANALYSIS_VERSION = "scene-analysis-v2" as const;
export const SCENE_TEXT_ITEM_MAX_LENGTH = 40;
export const SCENE_EVIDENCE_ITEM_MAX_LENGTH = 120;
export const MOOD_CATEGORIES = [
  "阳光青春",
  "温柔治愈",
  "甜美元气",
  "浪漫松弛",
  "清冷高级",
  "怀旧伤感",
  "酷燃热血",
] as const;

export type MoodCategory = typeof MOOD_CATEGORIES[number];

export type SceneAnalysis = {
  semantics: {
    event: string;
    eventLabel: string;
    subjects: string[];
    scene: string[];
    objects: string[];
    lighting: string[];
  };
  mood: {
    primary: MoodCategory;
    secondary: MoodCategory[];
    scores: Record<MoodCategory, number>;
  };
  evidence: string[];
};

export type ImageInput = {
  bytes: Uint8Array;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
};

export type RerankImageCandidate = {
  id: string;
  image: ImageInput;
  profile?: SceneAnalysis;
};

export const MATCH_DIMENSION_KEYS = [
  "subjectStyle",
  "themeOutfit",
  "sceneEvent",
  "visualTone",
  "mood",
] as const;

export type MatchDimension = typeof MATCH_DIMENSION_KEYS[number];

export type MatchDimensionScores = Record<MatchDimension, number>;

export type RerankScore = {
  id: string;
  dimensions: MatchDimensionScores;
};

export interface ImageAnalysisProvider {
  analyzeImage(image: ImageInput, signal?: AbortSignal): Promise<SceneAnalysis>;
}

export interface ImageEmbeddingProvider {
  embedImage(image: ImageInput, signal?: AbortSignal): Promise<number[]>;
}

export interface ImageRerankProvider {
  rerankImages(
    query: ImageInput,
    candidates: RerankImageCandidate[],
    signal?: AbortSignal,
    queryProfile?: SceneAnalysis,
  ): Promise<RerankScore[]>;
}

export type AiProviders = {
  analysis: ImageAnalysisProvider;
  embedding: ImageEmbeddingProvider;
  rerank: ImageRerankProvider;
};

export type CatalogSample = {
  sampleId: string;
  source: "image" | "video";
  role: "primary" | "supporting";
  timestampSeconds?: number;
  path?: string;
  assetPath: string;
  url: string;
};

export type CatalogWork = {
  workId: string;
  cover: { assetPath: string; url: string };
  analysis: {
    contentType: "single_image" | "multi_image" | "video_style";
    samplingConfigHash: string;
    fallback: boolean;
    samples: CatalogSample[];
  };
  music: {
    id: string;
    title: string;
    artist: string;
    durationSeconds: number;
    previewUrl: string;
  };
};

export type MediaCatalog = {
  version: number;
  generatedAt: string;
  samplingConfigHash: string;
  works: CatalogWork[];
};

export type IndexedSample = {
  sampleId: string;
  workId: string;
  assetPath: string;
  sha256: string;
  vector: number[];
  profile: SceneAnalysis;
};

export type IndexedWork = {
  workId: string;
  samplingConfigHash: string;
  primarySampleId: string;
  primarySampleSha256: string;
  sampleIds: string[];
};

export type AiIndex = {
  version: 3;
  catalogVersion: number;
  catalogGeneratedAt: string;
  samplingConfigHash: string;
  generatedAt: string;
  analysisModel: string;
  analysisSchemaVersion: typeof SCENE_ANALYSIS_VERSION;
  analysisPromptVersion: string;
  embeddingModel: string;
  dimension: number;
  samples: IndexedSample[];
  works: IndexedWork[];
};

export type RecommendationResult = {
  requestId: string;
  queryAnalysis: SceneAnalysis & { summary: string };
  lowConfidence: boolean;
  totalLibraryWorks: number;
  returnedCount: number;
  items: Array<{
    rank: number;
    workId: string;
    matchedSampleId: string;
    matchScore: number;
    breakdown: {
      retrieval: number;
      subjectStyle: number;
      themeOutfit: number;
      sceneEvent: number;
      visualTone: number;
      mood: number;
    };
    reason: string;
    coverUrl: string;
    music: CatalogWork["music"];
  }>;
};
