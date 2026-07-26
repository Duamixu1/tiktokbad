import { spawn } from "node:child_process";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import sourceCatalog from "../media/catalog-source.json" with { type: "json" };

const GENERATION_TIMEOUT_MS = 60_000;
const MAX_ERROR_OUTPUT = 8_000;
const knownWorkIds = new Set(
  sourceCatalog.works.map(({ number }) => `work-${String(number).padStart(3, "0")}`),
);

export class PublishedWorkError extends Error {
  readonly code: "UNKNOWN_WORK" | "PUBLISHER_NOT_READY" | "VIDEO_GENERATION_FAILED";

  constructor(
    code: "UNKNOWN_WORK" | "PUBLISHER_NOT_READY" | "VIDEO_GENERATION_FAILED",
    message: string,
  ) {
    super(message);
    this.code = code;
    this.name = "PublishedWorkError";
  }
}

export function resolvePublishedWorkAudio(workId: string) {
  if (!/^work-\d{3}$/.test(workId) || !knownWorkIds.has(workId)) {
    throw new PublishedWorkError("UNKNOWN_WORK", "所选作品不在音爆馆目录中");
  }
  return join(process.cwd(), "public", "media", "catalog", workId, "audio.m4a");
}

export function buildPublishedWorkFfmpegArgs(
  imagePath: string,
  audioPath: string,
  outputPath: string,
) {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-loop",
    "1",
    "-i",
    imagePath,
    "-i",
    audioPath,
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-vf",
    "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,format=yuv420p",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-tune",
    "stillimage",
    "-r",
    "30",
    "-c:a",
    "copy",
    "-shortest",
    "-movflags",
    "+faststart",
    outputPath,
  ];
}

function imageExtension(mimeType: string) {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  return "jpg";
}

async function runFfmpeg(args: string[], signal?: AbortSignal) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn("ffmpeg", args, {
      shell: false,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    let settled = false;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve();
    };
    const abort = () => {
      child.kill("SIGKILL");
      finish(new PublishedWorkError("VIDEO_GENERATION_FAILED", "作品生成已取消"));
    };
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new PublishedWorkError("VIDEO_GENERATION_FAILED", "作品生成超时，请重试"));
    }, GENERATION_TIMEOUT_MS);

    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_ERROR_OUTPUT) stderr += chunk.toString();
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        finish(new PublishedWorkError("PUBLISHER_NOT_READY", "视频生成服务尚未安装 FFmpeg"));
        return;
      }
      finish(new PublishedWorkError("VIDEO_GENERATION_FAILED", "无法启动视频生成服务"));
    });
    child.on("exit", (code, childSignal) => {
      if (code === 0) {
        finish();
        return;
      }
      const detail = stderr.trim().split("\n").at(-1);
      finish(new PublishedWorkError(
        "VIDEO_GENERATION_FAILED",
        detail
          ? `作品生成失败：${detail}`
          : `作品生成失败${childSignal ? `（${childSignal}）` : ""}`,
      ));
    });
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}

export async function generatePublishedWork(
  image: Uint8Array,
  mimeType: string,
  workId: string,
  signal?: AbortSignal,
) {
  const audioPath = resolvePublishedWorkAudio(workId);
  try {
    await access(audioPath);
  } catch {
    throw new PublishedWorkError("PUBLISHER_NOT_READY", "所选作品的原声音轨尚未准备好");
  }

  const workDir = await mkdtemp(join(tmpdir(), "in-boom-publish-"));
  const imagePath = join(workDir, `photo.${imageExtension(mimeType)}`);
  const outputPath = join(workDir, "published.mp4");
  try {
    await writeFile(imagePath, image);
    await runFfmpeg(
      buildPublishedWorkFfmpegArgs(imagePath, audioPath, outputPath),
      signal,
    );
    return await readFile(outputPath);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
