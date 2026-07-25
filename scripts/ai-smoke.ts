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
const expectedWork = catalog.works[0];
const expectedSample = expectedWork?.analysis.samples[0];
if (!expectedWork || !expectedSample) {
  throw new Error("媒体目录缺少同帧 smoke 样本");
}
const query = await imageInputFromPath(
  resolve(expectedSample.assetPath),
);
const libraryWorkIds = catalog.works.map((work) => work.workId);
const result = await matchRecommendations({
  query,
  libraryWorkIds,
  catalog,
  index,
  providers,
});

if (result.returnedCount !== libraryWorkIds.length || !result.items[0]) {
  throw new Error("真实 API smoke test 未返回完整结果");
}
if (
  result.items[0].workId !== expectedWork.workId ||
  result.items[0].breakdown.visual !== 100 ||
  result.items[0].matchScore < 95
) {
  throw new Error(
    `同帧 smoke 未达到预期：目标 ${expectedWork.workId}，实际 Top 1 ${result.items[0].workId}，视觉 ${result.items[0].breakdown.visual}，综合 ${result.items[0].matchScore}`,
  );
}
console.log(
  `真实 API 同帧 smoke 通过：${result.returnedCount} 篇；目标与 Top 1 均为 ${result.items[0].workId}；视觉 ${result.items[0].breakdown.visual}；综合 ${result.items[0].matchScore}；事件 ${result.queryAnalysis.semantics.eventLabel}；主情绪 ${result.queryAnalysis.mood.primary}`,
);
