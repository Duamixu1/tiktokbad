import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve } from "node:path";

import type { AiConfig } from "./config.ts";
import {
  MOOD_CATEGORIES,
  SCENE_ANALYSIS_VERSION,
  SCENE_EVIDENCE_ITEM_MAX_LENGTH,
  SCENE_TEXT_ITEM_MAX_LENGTH,
} from "./types.ts";
import { DASHSCOPE_ANALYSIS_PROMPT_VERSION } from "./providers/dashscope.ts";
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

function validTextList(
  value: unknown,
  minimumLength: number,
  maximumLength: number,
  maximumItemLength = SCENE_TEXT_ITEM_MAX_LENGTH,
) {
  return (
    Array.isArray(value) &&
    value.length >= minimumLength &&
    value.length <= maximumLength &&
    value.every(
      (item) =>
        typeof item === "string" &&
        Boolean(item.trim()) &&
        item.trim().length <= maximumItemLength,
    ) &&
    new Set(value.map((item) => item.trim())).size === value.length
  );
}

function validProfile(profile: SceneAnalysis) {
  if (!profile?.semantics || !profile.mood) return false;
  const { semantics, mood, evidence } = profile;
  const categoryNames: readonly string[] = MOOD_CATEGORIES;
  const scores = mood.scores;
  if (
    !/^[a-z0-9_]{1,40}$/u.test(semantics.event) ||
    typeof semantics.eventLabel !== "string" ||
    !semantics.eventLabel.trim() ||
    semantics.eventLabel.trim().length > 24 ||
    !validTextList(semantics.subjects, 1, 6) ||
    !validTextList(semantics.scene, 1, 6) ||
    !validTextList(semantics.objects, 0, 8) ||
    !validTextList(semantics.lighting, 0, 6) ||
    !categoryNames.includes(mood.primary) ||
    !validTextList(mood.secondary, 0, 2) ||
    mood.secondary.includes(mood.primary) ||
    mood.secondary.some((category) => !categoryNames.includes(category)) ||
    !scores ||
    Object.keys(scores).length !== MOOD_CATEGORIES.length ||
    !MOOD_CATEGORIES.every(
      (category) =>
        Object.hasOwn(scores, category) &&
        typeof scores[category] === "number" &&
        Number.isFinite(scores[category]) &&
        scores[category] >= 0 &&
        scores[category] <= 1,
    ) ||
    !validTextList(evidence, 1, 8, SCENE_EVIDENCE_ITEM_MAX_LENGTH)
  ) {
    return false;
  }
  return scores[mood.primary] === Math.max(...Object.values(scores));
}

export function validateAiIndex(
  index: AiIndex,
  catalog: MediaCatalog,
  config: AiConfig,
) {
  if (index.version !== 3) {
    throw new AiIndexError("AI 索引版本不受支持，请使用当前语义和七类情绪结构重新生成");
  }
  if (index.analysisSchemaVersion !== SCENE_ANALYSIS_VERSION) {
    throw new AiIndexError("AI 索引的画面分析结构已过期，请重新生成");
  }
  if (index.analysisPromptVersion !== DASHSCOPE_ANALYSIS_PROMPT_VERSION) {
    throw new AiIndexError("AI 索引的画面分析提示词已变化，请重新生成");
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
    for (const sample of work.analysis.samples) {
      const indexedSample = indexedSamples.get(sample.sampleId);
      if (
        !indexedSample ||
        !validProfile(indexedSample.profile) ||
        indexedSample.workId !== work.workId ||
        indexedSample.assetPath !== sample.assetPath ||
        indexedSample.vector.length !== index.dimension
      ) {
        throw new AiIndexError(`${sample.sampleId} 缺少有效样本向量或画面分析`);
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
