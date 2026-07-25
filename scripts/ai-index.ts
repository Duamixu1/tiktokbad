import {
  mkdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { getAiConfig } from "../lib/ai/config.ts";
import {
  imageInputFromPath,
  loadCatalog,
  loadIndexFile,
  sha256,
  unitVector,
  validateAiIndex,
} from "../lib/ai/index-store.ts";
import { createAiProviders } from "../lib/ai/index.ts";
import { DASHSCOPE_ANALYSIS_PROMPT_VERSION } from "../lib/ai/providers/dashscope.ts";
import { SCENE_ANALYSIS_VERSION } from "../lib/ai/types.ts";
import type {
  AiIndex,
  IndexedSample,
  IndexedWork,
  SceneAnalysis,
} from "../lib/ai/types.ts";
import { loadLocalEnv } from "./ai-env.ts";

type IndexProgress = {
  version: 3;
  catalogVersion: number;
  catalogGeneratedAt: string;
  samplingConfigHash: string;
  analysisModel: string;
  analysisSchemaVersion: typeof SCENE_ANALYSIS_VERSION;
  analysisPromptVersion: typeof DASHSCOPE_ANALYSIS_PROMPT_VERSION;
  embeddingModel: string;
  dimension: number;
  samples: IndexedSample[];
  works: IndexedWork[];
};

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>,
) {
  const output = new Array<R>(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      output[index] = await task(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return output;
}

async function loadProgress(path: string): Promise<IndexProgress | null> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as IndexProgress;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

await loadLocalEnv();
const config = getAiConfig();
const providers = createAiProviders(config);
const catalog = await loadCatalog();
const outputPath = resolve(config.indexPath);
const progressPath = `${outputPath}.progress`;
await mkdir(dirname(outputPath), { recursive: true });

const previous = await loadIndexFile(config.indexPath);
const compatiblePrevious = Boolean(
  previous &&
  previous.version === 3 &&
  previous.analysisSchemaVersion === SCENE_ANALYSIS_VERSION &&
  previous.analysisPromptVersion === DASHSCOPE_ANALYSIS_PROMPT_VERSION &&
  previous.embeddingModel === config.embeddingModel &&
  previous.analysisModel === config.analysisModel &&
  previous.dimension === config.embeddingDimension,
);
if (previous && !compatiblePrevious) {
  console.log("旧索引版本、模型或维度不同，本次将全量重建，旧向量不会混入。");
}

const progress = await loadProgress(progressPath);
const compatibleProgress = Boolean(
  progress &&
  progress.version === 3 &&
  progress.analysisSchemaVersion === SCENE_ANALYSIS_VERSION &&
  progress.analysisPromptVersion === DASHSCOPE_ANALYSIS_PROMPT_VERSION &&
  progress.catalogVersion === catalog.version &&
  progress.catalogGeneratedAt === catalog.generatedAt &&
  progress.samplingConfigHash === catalog.samplingConfigHash &&
  progress.embeddingModel === config.embeddingModel &&
  progress.analysisModel === config.analysisModel &&
  progress.dimension === config.embeddingDimension,
);
if (progress && !compatibleProgress) {
  console.log("断点文件与当前目录、采样配置、模型或维度不同，本次不会复用。");
}

const cachedSamples = new Map(
  compatiblePrevious
    ? previous!.samples.map((sample) => [sample.sampleId, sample])
    : [],
);
for (const sample of compatibleProgress ? progress!.samples : []) {
  cachedSamples.set(sample.sampleId, sample);
}
const checkpointSamples = new Map<string, IndexedSample>();
const checkpointWorks = new Map<string, IndexedWork>();
let checkpointWrite = Promise.resolve();
function saveProgress() {
  const snapshot: IndexProgress = {
    version: 3,
    catalogVersion: catalog.version,
    catalogGeneratedAt: catalog.generatedAt,
    samplingConfigHash: catalog.samplingConfigHash,
    analysisModel: config.analysisModel,
    analysisSchemaVersion: SCENE_ANALYSIS_VERSION,
    analysisPromptVersion: DASHSCOPE_ANALYSIS_PROMPT_VERSION,
    embeddingModel: config.embeddingModel,
    dimension: config.embeddingDimension,
    samples: [...checkpointSamples.values()],
    works: [...checkpointWorks.values()],
  };
  checkpointWrite = checkpointWrite.then(async () => {
    const temporaryPath = `${progressPath}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(snapshot)}\n`, { mode: 0o600 });
    await rename(temporaryPath, progressPath);
  });
  return checkpointWrite;
}

const sampleEntries = catalog.works.flatMap((work) =>
  work.analysis.samples.map((sample) => ({ workId: work.workId, sample }))
);
let reusedVectors = 0;
let reusedAnalyses = 0;
let completedSamples = 0;

const samples = await mapLimit(sampleEntries, 2, async ({ workId, sample }) => {
  const image = await imageInputFromPath(resolve(sample.assetPath));
  const digest = sha256(image.bytes);
  const cached = cachedSamples.get(sample.sampleId);
  const reusable = Boolean(
    cached &&
    cached.workId === workId &&
    cached.assetPath === sample.assetPath &&
    cached.sha256 === digest
  );
  const reuseVector = reusable && cached!.vector.length === config.embeddingDimension;
  const reuseAnalysis = reusable && Boolean(cached!.profile);
  let vector: number[];
  let profile: SceneAnalysis;
  try {
    [vector, profile] = await Promise.all([
      reuseVector
        ? cached!.vector
        : providers.embedding.embedImage(image).then(unitVector),
      reuseAnalysis
        ? cached!.profile
        : providers.analysis.analyzeImage(image),
    ]);
  } catch (error) {
    throw new Error(
      `${sample.sampleId} 索引失败：${error instanceof Error ? error.message : "未知错误"}`,
      { cause: error },
    );
  }
  if (reuseVector) reusedVectors += 1;
  if (reuseAnalysis) reusedAnalyses += 1;
  const indexedSample = {
    sampleId: sample.sampleId,
    workId,
    assetPath: sample.assetPath,
    sha256: digest,
    vector,
    profile,
  } satisfies IndexedSample;
  checkpointSamples.set(sample.sampleId, indexedSample);
  completedSamples += 1;
  const sampleProgress = completedSamples;
  if (sampleProgress % 10 === 0 || sampleProgress === sampleEntries.length) {
    await saveProgress();
    console.log(`样本向量与分析 ${sampleProgress}/${sampleEntries.length}`);
  }
  return indexedSample;
});

const sampleMap = new Map(samples.map((sample) => [sample.sampleId, sample]));
const works = catalog.works.map((work) => {
  const primary = work.analysis.samples.find((sample) => sample.role === "primary")!;
  const sampleIds = work.analysis.samples.map((sample) => sample.sampleId);
  const indexedWork = {
    workId: work.workId,
    samplingConfigHash: work.analysis.samplingConfigHash,
    primarySampleId: primary.sampleId,
    primarySampleSha256: sampleMap.get(primary.sampleId)!.sha256,
    sampleIds,
  } satisfies IndexedWork;
  checkpointWorks.set(work.workId, indexedWork);
  return indexedWork;
});
await saveProgress();

const index: AiIndex = {
  version: 3,
  catalogVersion: catalog.version,
  catalogGeneratedAt: catalog.generatedAt,
  samplingConfigHash: catalog.samplingConfigHash,
  generatedAt: new Date().toISOString(),
  analysisModel: config.analysisModel,
  analysisSchemaVersion: SCENE_ANALYSIS_VERSION,
  analysisPromptVersion: DASHSCOPE_ANALYSIS_PROMPT_VERSION,
  embeddingModel: config.embeddingModel,
  dimension: config.embeddingDimension,
  samples,
  works,
};
validateAiIndex(index, catalog, config);

const temporaryPath = `${outputPath}.tmp`;
await writeFile(temporaryPath, `${JSON.stringify(index)}\n`, { mode: 0o600 });
await rename(temporaryPath, outputPath);
await unlink(progressPath).catch((error: NodeJS.ErrnoException) => {
  if (error.code !== "ENOENT") throw error;
});

console.log(
  `AI 索引已生成：${works.length} 篇作品，${samples.length} 个分析样本，${index.dimension} 维。`,
);
console.log(`增量复用：${reusedVectors} 个样本向量，${reusedAnalyses} 个样本分析。`);
