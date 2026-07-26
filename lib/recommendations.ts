export type PhotoSource = "camera" | "preset" | "upload";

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
    retrieval: number;
    subjectStyle: number;
    themeOutfit: number;
    sceneEvent: number;
    visualTone: number;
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

export const RECOMMENDATION_REQUEST_TIMEOUT_MS = 240_000;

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

  const controller = new AbortController();
  let didTimeout = false;
  const timeout = globalThis.setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, RECOMMENDATION_REQUEST_TIMEOUT_MS);
  const abortFromCaller = () => controller.abort(signal?.reason);
  if (signal?.aborted) {
    abortFromCaller();
  } else {
    signal?.addEventListener("abort", abortFromCaller, { once: true });
  }

  let response: Response;
  try {
    response = await fetch("/api/recommendations", {
      method: "POST",
      body: form,
      signal: controller.signal,
    });
  } catch (error) {
    if (didTimeout) {
      throw new Error("AI 匹配等待时间过长，请重新尝试");
    }
    throw error;
  } finally {
    globalThis.clearTimeout(timeout);
    signal?.removeEventListener("abort", abortFromCaller);
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
    throw new Error(body.error?.message || "推荐服务暂时不可用，请稍后重试");
  }

  return response.json() as Promise<RecommendationResponse>;
}
