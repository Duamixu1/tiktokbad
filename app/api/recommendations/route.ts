import { NextResponse } from "next/server";

import {
  AiConfigError,
  getAiConfig,
} from "@/lib/ai/config";
import {
  AiIndexError,
  loadCatalog,
  loadValidatedAiIndex,
} from "@/lib/ai/index-store";
import { createAiProviders } from "@/lib/ai";
import {
  AiMatchError,
  MATCH_ALGORITHM_VERSION,
  matchRecommendations,
} from "@/lib/ai/matcher";
import { AiProviderError } from "@/lib/ai/providers/dashscope";
import {
  recommendationCacheKey,
  RecommendationResultCache,
} from "@/lib/ai/recommendation-cache";
import type { ImageInput } from "@/lib/ai/types";

export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_LIBRARY_WORKS = 100;
const RECOMMENDATION_TIMEOUT_MS = 230_000;
const ALLOWED_IMAGE_TYPES = new Set<ImageInput["mimeType"]>([
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const WORK_ID_PATTERN = /^work-\d{3}$/;
const recommendationCache = new RecommendationResultCache();

function errorResponse(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse(400, "INVALID_MULTIPART", "无法读取上传的照片");
  }

  const image = form.get("image");
  const source = form.get("source");
  const rawLibraryWorkIds = form.get("libraryWorkIds");
  if (!(image instanceof File) || image.size === 0) {
    return errorResponse(400, "IMAGE_REQUIRED", "请选择或拍摄一张照片");
  }
  if (!ALLOWED_IMAGE_TYPES.has(image.type as ImageInput["mimeType"])) {
    return errorResponse(415, "UNSUPPORTED_IMAGE", "仅支持 JPEG、PNG 或 WebP 图片");
  }
  if (image.size > MAX_IMAGE_BYTES) {
    return errorResponse(413, "IMAGE_TOO_LARGE", "照片不能超过 2MB");
  }
  if (source !== "camera" && source !== "preset" && source !== "upload") {
    return errorResponse(400, "INVALID_SOURCE", "照片来源无效");
  }
  if (typeof rawLibraryWorkIds !== "string") {
    return errorResponse(400, "LIBRARY_REQUIRED", "缺少音爆馆收藏范围");
  }

  let libraryWorkIds: string[];
  try {
    const parsed = JSON.parse(rawLibraryWorkIds);
    if (!Array.isArray(parsed)) throw new Error();
    libraryWorkIds = [...new Set(parsed)];
  } catch {
    return errorResponse(400, "INVALID_LIBRARY", "音爆馆收藏范围无效");
  }
  if (
    libraryWorkIds.length > MAX_LIBRARY_WORKS ||
    libraryWorkIds.some(
      (workId) => typeof workId !== "string" || !WORK_ID_PATTERN.test(workId),
    )
  ) {
    return errorResponse(400, "INVALID_LIBRARY", "音爆馆收藏范围无效");
  }
  if (libraryWorkIds.length === 0) {
    return errorResponse(400, "LIBRARY_EMPTY", "音爆馆暂无收藏作品");
  }

  try {
    const config = getAiConfig();
    const catalog = await loadCatalog();
    const knownWorkIds = new Set(catalog.works.map((work) => work.workId));
    if (libraryWorkIds.some((workId) => !knownWorkIds.has(workId))) {
      return errorResponse(400, "UNKNOWN_LIBRARY_WORK", "音爆馆包含未知作品");
    }
    const index = await loadValidatedAiIndex(config, catalog);
    const query: ImageInput = {
      bytes: new Uint8Array(await image.arrayBuffer()),
      mimeType: image.type as ImageInput["mimeType"],
    };
    const cacheKey = recommendationCacheKey({
      query,
      libraryWorkIds,
      index,
      algorithmVersion: MATCH_ALGORITHM_VERSION,
    });
    const cached = recommendationCache.get(cacheKey);
    if (cached) return NextResponse.json(cached);
    const result = await matchRecommendations({
      query,
      libraryWorkIds,
      catalog,
      index,
      providers: createAiProviders(config),
      signal: AbortSignal.any([
        request.signal,
        AbortSignal.timeout(RECOMMENDATION_TIMEOUT_MS),
      ]),
    });
    recommendationCache.set(cacheKey, result);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AiConfigError) {
      return errorResponse(503, "SERVICE_NOT_CONFIGURED", error.message);
    }
    if (error instanceof AiIndexError) {
      return errorResponse(503, "INDEX_NOT_READY", error.message);
    }
    if (error instanceof AiProviderError) {
      return errorResponse(502, "AI_PROVIDER_ERROR", error.message);
    }
    if (error instanceof AiMatchError) {
      return errorResponse(422, "MATCHING_FAILED", error.message);
    }
    return errorResponse(500, "INTERNAL_ERROR", "AI 推荐处理失败，请稍后重试");
  }
}
