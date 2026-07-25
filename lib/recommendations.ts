export type PhotoSource = "camera" | "preset";

export type RecommendationMusic = {
  id: string;
  title: string;
  artist: string;
  durationSeconds: number;
  previewUrl: string;
};

export type MoodCategory =
  | "阳光青春"
  | "温柔治愈"
  | "甜美元气"
  | "浪漫松弛"
  | "清冷高级"
  | "怀旧伤感"
  | "酷燃热血";

export type RecommendationItem = {
  rank: number;
  workId: string;
  matchedSampleId: string;
  matchScore: number;
  breakdown: {
    visual: number;
    rerank: number;
    mood: number;
  };
  reason: string;
  coverUrl: string;
  music: RecommendationMusic;
};

export type RecommendationResponse = {
  requestId: string;
  queryAnalysis: {
    summary: string;
    semantics?: {
      event: string;
      eventLabel: string;
      subjects: string[];
      scene: string[];
      objects: string[];
      lighting: string[];
    };
    mood?: {
      primary: MoodCategory;
      secondary: MoodCategory[];
      scores: Record<MoodCategory, number>;
    };
    evidence?: string[];
  };
  lowConfidence: boolean;
  totalLibraryWorks: number;
  returnedCount: number;
  items: RecommendationItem[];
};

type ApiErrorBody = {
  error?: {
    message?: string;
  };
};

export async function requestRecommendations(
  image: Blob,
  source: PhotoSource,
  libraryWorkIds: string[],
  signal?: AbortSignal,
): Promise<RecommendationResponse> {
  const form = new FormData();
  form.append("image", image, "query.jpg");
  form.append("source", source);
  form.append("libraryWorkIds", JSON.stringify(libraryWorkIds));

  const response = await fetch("/api/recommendations", {
    method: "POST",
    body: form,
    signal,
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
    throw new Error(body.error?.message || "推荐服务暂时不可用，请稍后重试");
  }

  return response.json() as Promise<RecommendationResponse>;
}
