import { NextResponse } from "next/server";

import {
  generatePublishedWork,
  PublishedWorkError,
} from "@/lib/published-works";

export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function errorResponse(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse(400, "INVALID_MULTIPART", "无法读取发布内容");
  }

  const image = form.get("image");
  const workId = form.get("workId");
  if (!(image instanceof File) || image.size === 0) {
    return errorResponse(400, "IMAGE_REQUIRED", "请选择或拍摄一张照片");
  }
  if (!ALLOWED_IMAGE_TYPES.has(image.type)) {
    return errorResponse(415, "UNSUPPORTED_IMAGE", "仅支持 JPEG、PNG 或 WebP 图片");
  }
  if (image.size > MAX_IMAGE_BYTES) {
    return errorResponse(413, "IMAGE_TOO_LARGE", "照片不能超过 2MB");
  }
  if (typeof workId !== "string" || !workId) {
    return errorResponse(400, "WORK_REQUIRED", "请选择一首音爆馆原声");
  }

  try {
    const video = await generatePublishedWork(
      new Uint8Array(await image.arrayBuffer()),
      image.type,
      workId,
      request.signal,
    );
    return new Response(video, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "video/mp4",
        "Content-Length": String(video.byteLength),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof PublishedWorkError) {
      const status = error.code === "UNKNOWN_WORK"
        ? 400
        : error.code === "PUBLISHER_NOT_READY"
          ? 503
          : 502;
      return errorResponse(status, error.code, error.message);
    }
    return errorResponse(500, "INTERNAL_ERROR", "作品生成失败，请稍后重试");
  }
}
