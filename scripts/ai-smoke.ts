import { resolve } from "node:path";

import { getAiConfig } from "../lib/ai/config.ts";
import {
  imageInputFromPath,
  loadCatalog,
  loadValidatedAiIndex,
} from "../lib/ai/index-store.ts";
import { createAiProviders } from "../lib/ai/index.ts";
import { matchRecommendations } from "../lib/ai/matcher.ts";
import { loadLocalEnv } from "./ai-env.ts";

await loadLocalEnv();
const config = getAiConfig();
const catalog = await loadCatalog();
const index = await loadValidatedAiIndex(config, catalog);
const providers = createAiProviders(config);
const firstWork = catalog.works[0];
const firstSample = firstWork?.analysis.samples[0];
if (!firstWork || !firstSample) {
  throw new Error("媒体目录缺少同帧 smoke 样本");
}
const representativeSampleIds = [
  "work-001-sample-02",
  "work-015-sample-01",
  "work-015-sample-02",
  "work-034-sample-02",
  "work-036-sample-02",
  "work-039-sample-01",
  "work-043-sample-01",
];
const sampleById = new Map(
  catalog.works.flatMap((work) =>
    work.analysis.samples.map((sample) => [
      sample.sampleId,
      { work, sample },
    ] as const)
  ),
);
const selectedSampleIds = process.argv.includes("--representative")
  ? representativeSampleIds
  : [firstSample.sampleId];
const libraryWorkIds = catalog.works.map((work) => work.workId);

for (const [position, sampleId] of selectedSampleIds.entries()) {
  const expected = sampleById.get(sampleId);
  if (!expected) throw new Error(`媒体目录缺少代表样本 ${sampleId}`);
  const query = await imageInputFromPath(resolve(expected.sample.assetPath));
  const result = await matchRecommendations({
    query,
    libraryWorkIds,
    catalog,
    index,
    providers,
  });

  if (result.returnedCount !== Math.min(12, libraryWorkIds.length) || !result.items[0]) {
    throw new Error(`${sampleId} 真实 API smoke test 未返回 Top 12 结果`);
  }
  if (
    result.items[0].workId !== expected.work.workId ||
    result.items[0].breakdown.retrieval !== 100 ||
    result.items[0].matchScore < 95
  ) {
    throw new Error(
      `${sampleId} 同帧 smoke 未达到预期：目标 ${expected.work.workId}，实际 Top 1 ${result.items[0].workId}，召回 ${result.items[0].breakdown.retrieval}，综合 ${result.items[0].matchScore}`,
    );
  }
  console.log(
    `[${position + 1}/${selectedSampleIds.length}] ${sampleId} 通过：Top 1 ${result.items[0].workId}；召回 ${result.items[0].breakdown.retrieval}；综合 ${result.items[0].matchScore}；事件 ${result.queryAnalysis.semantics.eventLabel}；主情绪 ${result.queryAnalysis.mood.primary}`,
  );
}
console.log(
  `真实 API 同帧 smoke 全部通过：${selectedSampleIds.length} 个查询；每次从 ${libraryWorkIds.length} 篇作品预筛 Top 12 后精排。`,
);
