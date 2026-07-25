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
const query = await imageInputFromPath(
  resolve("public/media/presets/portrait-placeholder.jpg"),
);
const libraryWorkIds = catalog.works.slice(0, 3).map((work) => work.workId);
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
console.log(
  `真实 API smoke test 通过：${result.returnedCount} 篇；Top 1 ${result.items[0].workId}；${result.items[0].matchScore} 分；事件 ${result.queryAnalysis.semantics.eventLabel}；主情绪 ${result.queryAnalysis.mood.primary}`,
);
