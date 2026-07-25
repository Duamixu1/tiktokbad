export type SubjectType =
  | "portrait"
  | "object"
  | "landscape"
  | "food"
  | "pet"
  | "group"
  | "document"
  | "other";

export type Atmosphere = {
  warm: number;
  bright: number;
  active: number;
  cinematic: number;
  modern: number;
};

export type SceneAnalysis = {
  subjectType: SubjectType;
  subjectLabel: string;
  setting: "indoor" | "outdoor" | "unknown";
  time: "day" | "night" | "unknown";
  environment: "city" | "nature" | "mixed" | "unknown";
  closeUp: boolean;
  atmosphere: Atmosphere;
};

export type ImageInput = {
  bytes: Uint8Array;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
};

export type RerankImageCandidate = {
  id: string;
  image: ImageInput;
};

export type RerankScore = {
  id: string;
  score: number;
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
};

export type IndexedWork = {
  workId: string;
  samplingConfigHash: string;
  primarySampleId: string;
  primarySampleSha256: string;
  sampleIds: string[];
  vector: number[];
  profile: SceneAnalysis;
};

export type AiIndex = {
  version: 2;
  catalogVersion: number;
  catalogGeneratedAt: string;
  samplingConfigHash: string;
  generatedAt: string;
  analysisModel: string;
  embeddingModel: string;
  dimension: number;
  samples: IndexedSample[];
  works: IndexedWork[];
};

export type RecommendationResult = {
  requestId: string;
  queryAnalysis: {
    subjectType: string;
    subjectLabel: string;
    summary: string;
  };
  lowConfidence: boolean;
  totalLibraryWorks: number;
  returnedCount: number;
  items: Array<{
    rank: number;
    workId: string;
    matchedSampleId: string;
    matchScore: number;
    breakdown: {
      visual: number;
      rerank: number;
      atmosphere: number;
    };
    reason: string;
    coverUrl: string;
    music: CatalogWork["music"];
  }>;
};
