import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve } from "node:path";

import type { AiConfig } from "./config.ts";
import type {
  AiIndex,
  ImageInput,
  MediaCatalog,
  SceneAnalysis,
} from "./types.ts";

export class AiIndexError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiIndexError";
  }
}

export function unitVector(vector: number[]) {
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (!Number.isFinite(norm) || norm === 0) {
    throw new AiIndexError("索引包含零向量或无效向量");
  }
  return vector.map((value) => value / norm);
}

export function meanVector(vectors: number[][]) {
  if (vectors.length === 0) throw new AiIndexError("作品没有可用样本向量");
  const dimension = vectors[0].length;
  if (!vectors.every((vector) => vector.length === dimension)) {
    throw new AiIndexError("作品样本向量维度不一致");
  }
  const sum = new Array<number>(dimension).fill(0);
  for (const vector of vectors.map(unitVector)) {
    for (let index = 0; index < dimension; index += 1) sum[index] += vector[index];
  }
  return unitVector(sum.map((value) => value / vectors.length));
}

export function cosine(left: number[], right: number[]) {
  if (left.length !== right.length) {
    throw new AiIndexError("查询向量与索引维度不一致");
  }
  const a = unitVector(left);
  const b = unitVector(right);
  return a.reduce((sum, value, index) => sum + value * b[index], 0);
}

export function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function mimeTypeForPath(path: string): ImageInput["mimeType"] {
  const extension = extname(path).toLowerCase();
  if (extension === ".jpg" || extension === ".jpeg") return "image/jpeg";
  if (extension === ".png") return "image/png";
  if (extension === ".webp") return "image/webp";
  throw new AiIndexError(`不支持的索引图片格式：${extension || path}`);
}

export async function imageInputFromPath(path: string): Promise<ImageInput> {
  return {
    bytes: await readFile(path),
    mimeType: mimeTypeForPath(path),
  };
}

export async function loadCatalog(
  catalogPath = "public/media/catalog/catalog.json",
): Promise<MediaCatalog> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(resolve(catalogPath), "utf8"));
  } catch {
    throw new AiIndexError(`无法读取媒体目录：${catalogPath}`);
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !Array.isArray((parsed as MediaCatalog).works) ||
    typeof (parsed as MediaCatalog).version !== "number" ||
    typeof (parsed as MediaCatalog).generatedAt !== "string"
  ) {
    throw new AiIndexError("媒体目录结构无效");
  }
  const catalog = parsed as MediaCatalog;
  const workIds = new Set<string>();
  const sampleIds = new Set<string>();
  if (!catalog.samplingConfigHash) {
    throw new AiIndexError("媒体目录缺少全局采样配置哈希");
  }
  for (const work of catalog.works) {
    const samples = work.analysis?.samples;
    if (
      !work.workId ||
      workIds.has(work.workId) ||
      !work.analysis?.samplingConfigHash ||
      !Array.isArray(samples) ||
      samples.length < 1 ||
      samples.length > 3 ||
      samples.filter((sample) => sample.role === "primary").length !== 1
    ) {
      throw new AiIndexError(`媒体目录作品无效：${work.workId || "未知作品"}`);
    }
    workIds.add(work.workId);
    for (const sample of samples) {
      if (!sample.sampleId || sampleIds.has(sample.sampleId) || !sample.assetPath) {
        throw new AiIndexError(`媒体目录分析样本无效：${sample.sampleId || work.workId}`);
      }
      sampleIds.add(sample.sampleId);
    }
  }
  return catalog;
}

export async function loadIndexFile(path: string): Promise<AiIndex | null> {
  try {
    return JSON.parse(await readFile(resolve(path), "utf8")) as AiIndex;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new AiIndexError(`无法读取 AI 索引：${path}`);
  }
}

function validProfile(profile: SceneAnalysis) {
  return Boolean(
    profile &&
    typeof profile.subjectType === "string" &&
    typeof profile.subjectLabel === "string" &&
    profile.atmosphere &&
    Object.values(profile.atmosphere).every(
      (value) => typeof value === "number" && value >= 0 && value <= 1,
    ),
  );
}

export function validateAiIndex(
  index: AiIndex,
  catalog: MediaCatalog,
  config: AiConfig,
) {
  if (index.version !== 2) {
    throw new AiIndexError("AI 索引版本不受支持，禁止继续使用旧的固定抽帧索引");
  }
  if (index.embeddingModel !== config.embeddingModel) {
    throw new AiIndexError("AI 索引的向量模型与当前配置不同，请重新生成");
  }
  if (index.analysisModel !== config.analysisModel) {
    throw new AiIndexError("AI 索引的分析模型与当前配置不同，请重新生成");
  }
  if (index.dimension !== config.embeddingDimension) {
    throw new AiIndexError("AI 索引维度与当前配置不同，请重新生成");
  }
  if (
    index.catalogVersion !== catalog.version ||
    index.catalogGeneratedAt !== catalog.generatedAt ||
    index.samplingConfigHash !== catalog.samplingConfigHash
  ) {
    throw new AiIndexError("媒体目录或权威采样配置已变化，请重新生成 AI 索引");
  }

  const indexedSamples = new Map(index.samples.map((sample) => [sample.sampleId, sample]));
  const indexedWorks = new Map(index.works.map((work) => [work.workId, work]));
  const expectedSampleCount = catalog.works.reduce(
    (sum, work) => sum + work.analysis.samples.length,
    0,
  );
  if (
    index.works.length !== catalog.works.length ||
    index.samples.length !== expectedSampleCount ||
    index.samples.length !== indexedSamples.size ||
    index.works.length !== indexedWorks.size
  ) {
    throw new AiIndexError("AI 索引作品或样本数量与媒体目录不一致");
  }
  for (const work of catalog.works) {
    const indexedWork = indexedWorks.get(work.workId);
    const primarySample = work.analysis.samples.find((sample) => sample.role === "primary");
    if (
      !indexedWork ||
      !validProfile(indexedWork.profile) ||
      indexedWork.samplingConfigHash !== work.analysis.samplingConfigHash ||
      indexedWork.primarySampleId !== primarySample?.sampleId ||
      indexedWork.sampleIds.length !== work.analysis.samples.length ||
      indexedWork.sampleIds.some(
        (sampleId, sampleIndex) =>
          sampleId !== work.analysis.samples[sampleIndex].sampleId,
      )
    ) {
      throw new AiIndexError(`${work.workId} 缺少作品分析`);
    }
    if (indexedWork.vector.length !== index.dimension) {
      throw new AiIndexError(`${work.workId} 的作品向量维度错误`);
    }
    for (const sample of work.analysis.samples) {
      const indexedSample = indexedSamples.get(sample.sampleId);
      if (
        !indexedSample ||
        indexedSample.workId !== work.workId ||
        indexedSample.assetPath !== sample.assetPath ||
        indexedSample.vector.length !== index.dimension
      ) {
        throw new AiIndexError(`${sample.sampleId} 缺少有效样本向量`);
      }
    }
  }
}

let cached:
  | { path: string; mtimeMs: number; index: AiIndex }
  | undefined;

export async function loadValidatedAiIndex(
  config: AiConfig,
  catalog: MediaCatalog,
) {
  const path = resolve(config.indexPath);
  let fileStat;
  try {
    fileStat = await stat(path);
  } catch {
    throw new AiIndexError(`AI 索引不存在，请先运行 npm run ai:index`);
  }
  if (cached?.path === path && cached.mtimeMs === fileStat.mtimeMs) {
    validateAiIndex(cached.index, catalog, config);
    return cached.index;
  }
  const index = await loadIndexFile(path);
  if (!index) throw new AiIndexError(`AI 索引不存在，请先运行 npm run ai:index`);
  validateAiIndex(index, catalog, config);
  cached = { path, mtimeMs: fileStat.mtimeMs, index };
  return index;
}

export async function checkIndexAssets(
  index: AiIndex,
  catalog: MediaCatalog,
) {
  const samples = new Map(index.samples.map((sample) => [sample.sampleId, sample]));
  const works = new Map(index.works.map((work) => [work.workId, work]));
  for (const work of catalog.works) {
    const indexedWork = works.get(work.workId);
    const primarySample = work.analysis.samples.find((sample) => sample.role === "primary")!;
    const primaryBytes = await readFile(resolve(primarySample.assetPath));
    if (
      !indexedWork ||
      indexedWork.samplingConfigHash !== work.analysis.samplingConfigHash ||
      indexedWork.primarySampleSha256 !== sha256(primaryBytes)
    ) {
      throw new AiIndexError(`${work.workId} 的主分析样本已过期`);
    }
    for (const sample of work.analysis.samples) {
      const indexedSample = samples.get(sample.sampleId);
      const sampleBytes = await readFile(resolve(sample.assetPath));
      if (!indexedSample || indexedSample.sha256 !== sha256(sampleBytes)) {
        throw new AiIndexError(`${sample.sampleId} 的向量已过期`);
      }
    }
  }
}
