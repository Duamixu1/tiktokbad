import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { getAiConfig } from "../lib/ai/config.ts";
import {
  checkIndexAssets,
  loadCatalog,
  loadValidatedAiIndex,
} from "../lib/ai/index-store.ts";
import type { CatalogWork } from "../lib/ai/types.ts";
import { loadLocalEnv } from "./ai-env.ts";

const EXPECTED_WORKS = 43;
const EXPECTED_SAMPLES = 49;
const FROZEN_MODELS = {
  analysis: "qwen3-vl-flash-2026-01-22",
  embedding: "qwen3-vl-embedding",
  dimension: 1024,
  rerank: "qwen3-vl-flash-2026-01-22",
} as const;

type RuntimeCatalogWork = CatalogWork & {
  video: { assetPath: string };
  music: CatalogWork["music"] & { assetPath: string };
};

async function assertRuntimeAsset(assetPath: string) {
  if (!assetPath.startsWith("public/media/")) {
    throw new Error(`运行时资源不在 public/media：${assetPath}`);
  }
  const file = await stat(resolve(assetPath));
  if (!file.isFile() || file.size === 0) {
    throw new Error(`运行时资源无效：${assetPath}`);
  }
}

await loadLocalEnv();

if (process.env.NEXT_PUBLIC_DASHSCOPE_API_KEY?.trim()) {
  throw new Error("禁止配置 NEXT_PUBLIC_DASHSCOPE_API_KEY；API Key 只能由服务端读取");
}

const config = getAiConfig();
const frozenConfigMatches =
  config.analysisModel === FROZEN_MODELS.analysis &&
  config.embeddingModel === FROZEN_MODELS.embedding &&
  config.embeddingDimension === FROZEN_MODELS.dimension &&
  config.rerankModel === FROZEN_MODELS.rerank;
if (!frozenConfigMatches) {
  throw new Error("当前 AI 模型或向量维度与比赛冻结配置不一致");
}

const catalog = await loadCatalog();
const index = await loadValidatedAiIndex(config, catalog);
await checkIndexAssets(index, catalog);

if (catalog.works.length !== EXPECTED_WORKS || index.works.length !== EXPECTED_WORKS) {
  throw new Error(`比赛媒体库必须恰好包含 ${EXPECTED_WORKS} 篇作品`);
}
if (index.samples.length !== EXPECTED_SAMPLES) {
  throw new Error(`比赛 AI 索引必须恰好包含 ${EXPECTED_SAMPLES} 个分析样本`);
}

const runtimeAssets = (catalog.works as RuntimeCatalogWork[]).flatMap((work) => [
  work.video?.assetPath,
  work.cover.assetPath,
  work.music.assetPath,
  ...work.analysis.samples.map((sample) => sample.assetPath),
]);
if (runtimeAssets.some((assetPath) => !assetPath)) {
  throw new Error("媒体目录缺少视频、封面或音轨路径");
}
await Promise.all(runtimeAssets.map(assertRuntimeAsset));
const presetAssets = [
  "public/media/presets/portrait-placeholder.jpg",
  "public/media/presets/photo-1.jpg",
  "public/media/presets/photo-2.jpg",
  "public/media/presets/photo-3.jpg",
] as const;
await Promise.all(presetAssets.map(assertRuntimeAsset));

console.log(
  [
    "比赛 Demo 运行包检查通过",
    `${catalog.works.length} 篇作品`,
    `${index.samples.length} 个分析样本`,
    `${runtimeAssets.length + presetAssets.length} 个运行时媒体文件`,
    "服务端 AI 配置与冻结版本一致",
  ].join("；"),
);
