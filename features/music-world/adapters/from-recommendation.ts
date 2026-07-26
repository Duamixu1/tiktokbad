import type {
  MoodCategory,
  RecommendationItem,
  RecommendationResponse,
} from "@/lib/recommendations";
import { vinylArtworkUrl } from "@/lib/media-catalog";

import type { Category } from "../data/categories";
import type { MusicAsset } from "../types/music";
import { normalizeMusicAsset } from "../utils/normalizeMusicAsset";

const categoryTheme: Record<MoodCategory, MusicAsset["theme"]> = {
  阳光青春: "sunshine",
  温柔治愈: "healing",
  甜美元气: "sweet",
  浪漫松弛: "romantic",
  清冷高级: "clean",
  怀旧伤感: "sad",
  酷燃热血: "energy",
};

const fallbackCategory: Category = "温柔治愈";

export function recommendationToMusicAsset(
  response: RecommendationResponse,
  item: RecommendationItem,
): MusicAsset {
  const category = response.queryAnalysis.mood?.primary ?? fallbackCategory;

  return normalizeMusicAsset({
    id: item.workId,
    title: item.music.title,
    artist: item.music.artist,
    cover: vinylArtworkUrl(item.workId),
    previewUrl: item.music.previewUrl,
    durationSeconds: item.music.durationSeconds,
    category,
    mood: [
      category,
      ...(response.queryAnalysis.mood?.secondary ?? []),
    ],
    source: "AI_RECOMMEND",
    sourceWorkId: item.workId,
    matchedSampleId: item.matchedSampleId,
    theme: categoryTheme[category],
    categories: [category],
    recommendation: {
      requestId: response.requestId,
      score: item.matchScore,
      reason: item.reason,
      lowConfidence: response.lowConfidence,
    },
  });
}
