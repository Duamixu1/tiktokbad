import { getAiConfig } from "../lib/ai/config.ts";
import {
  checkIndexAssets,
  loadCatalog,
  loadIndexFile,
  validateAiIndex,
} from "../lib/ai/index-store.ts";
import { loadLocalEnv } from "./ai-env.ts";

await loadLocalEnv();
const config = getAiConfig(process.env, { requireApiKey: false });
const catalog = await loadCatalog();
const index = await loadIndexFile(config.indexPath);
if (!index) {
  throw new Error(`AI 索引不存在：${config.indexPath}。请配置 Key 后运行 npm run ai:index`);
}
validateAiIndex(index, catalog, config);
await checkIndexAssets(index, catalog);
console.log(
  [
    `AI 索引有效：${index.works.length} 篇作品，${index.samples.length} 个分析样本`,
    `模型 ${index.embeddingModel}`,
    `${index.dimension} 维`,
    `生成于 ${index.generatedAt}`,
  ].join("；"),
);
