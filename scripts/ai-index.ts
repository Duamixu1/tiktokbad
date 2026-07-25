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
  meanVector,
  sha256,
  unitVector,
  validateAiIndex,
} from "../lib/ai/index-store.ts";
import { createAiProviders } from "../lib/ai/index.ts";
import type {
  AiIndex,
  IndexedSample,
  IndexedWork,
} from "../lib/ai/types.ts";
import { loadLocalEnv } from "./ai-env.ts";

type IndexProgress = {
  version: 2;
  catalogVersion: number;
  catalogGeneratedAt: string;
  samplingConfigHash: string;
  analysisModel: string;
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
  previous.version === 2 &&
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
  progress.version === 2 &&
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
const cachedWorks = new Map(
  compatiblePrevious
    ? previous!.works.map((work) => [work.workId, work])
    : [],
);
for (const work of compatibleProgress ? progress!.works : []) {
  cachedWorks.set(work.workId, work);
}

const checkpointSamples = new Map<string, IndexedSample>();
const checkpointWorks = new Map<string, IndexedWork>();
let checkpointWrite = Promise.resolve();
function saveProgress() {
  const snapshot: IndexProgress = {
    version: 2,
    catalogVersion: catalog.version,
    catalogGeneratedAt: catalog.generatedAt,
    samplingConfigHash: catalog.samplingConfigHash,
    analysisModel: config.analysisModel,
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
let reusedSamples = 0;
let completedSamples = 0;

const samples = await mapLimit(sampleEntries, 2, async ({ workId, sample }) => {
  const image = await imageInputFromPath(resolve(sample.assetPath));
  const digest = sha256(image.bytes);
  const cached = cachedSamples.get(sample.sampleId);
  let vector: number[];
  if (
    cached &&
    cached.workId === workId &&
    cached.assetPath === sample.assetPath &&
    cached.sha256 === digest &&
    cached.vector.length === config.embeddingDimension
  ) {
    vector = cached.vector;
    reusedSamples += 1;
  } else {
    vector = unitVector(await providers.embedding.embedImage(image));
  }
  const indexedSample = {
    sampleId: sample.sampleId,
    workId,
    assetPath: sample.assetPath,
    sha256: digest,
    vector,
  } satisfies IndexedSample;
  checkpointSamples.set(sample.sampleId, indexedSample);
  completedSamples += 1;
  const sampleProgress = completedSamples;
  if (sampleProgress % 10 === 0 || sampleProgress === sampleEntries.length) {
    await saveProgress();
    console.log(`样本向量 ${sampleProgress}/${sampleEntries.length}`);
  }
  return indexedSample;
});

const sampleMap = new Map(samples.map((sample) => [sample.sampleId, sample]));
let reusedAnalyses = 0;
let completedWorks = 0;
const works = await mapLimit(catalog.works, 2, async (work) => {
  const primary = work.analysis.samples.find((sample) => sample.role === "primary")!;
  const primaryImage = await imageInputFromPath(resolve(primary.assetPath));
  const primarySampleSha256 = sha256(primaryImage.bytes);
  const sampleIds = work.analysis.samples.map((sample) => sample.sampleId);
  const cached = cachedWorks.get(work.workId);
  let profile;
  if (
    cached &&
    cached.samplingConfigHash === work.analysis.samplingConfigHash &&
    cached.primarySampleId === primary.sampleId &&
    cached.primarySampleSha256 === primarySampleSha256 &&
    cached.sampleIds.length === sampleIds.length &&
    cached.sampleIds.every((sampleId, sampleIndex) => sampleId === sampleIds[sampleIndex])
  ) {
    profile = cached.profile;
    reusedAnalyses += 1;
  } else {
    profile = await providers.analysis.analyzeImage(primaryImage);
  }
  const vector = meanVector(sampleIds.map((sampleId) => sampleMap.get(sampleId)!.vector));
  const indexedWork = {
    workId: work.workId,
    samplingConfigHash: work.analysis.samplingConfigHash,
    primarySampleId: primary.sampleId,
    primarySampleSha256,
    sampleIds,
    vector,
    profile,
  } satisfies IndexedWork;
  checkpointWorks.set(work.workId, indexedWork);
  completedWorks += 1;
  const workProgress = completedWorks;
  await saveProgress();
  console.log(`作品分析 ${workProgress}/${catalog.works.length} · ${work.workId}`);
  return indexedWork;
});

const index: AiIndex = {
  version: 2,
  catalogVersion: catalog.version,
  catalogGeneratedAt: catalog.generatedAt,
  samplingConfigHash: catalog.samplingConfigHash,
  generatedAt: new Date().toISOString(),
  analysisModel: config.analysisModel,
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
console.log(`增量复用：${reusedSamples} 个样本向量，${reusedAnalyses} 篇场景分析。`);
