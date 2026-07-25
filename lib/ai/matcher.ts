import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import {
  cosine,
  imageInputFromPath,
  unitVector,
} from "./index-store.ts";
import type {
  AiIndex,
  AiProviders,
  CatalogWork,
  ImageInput,
  MediaCatalog,
  RecommendationResult,
  SceneAnalysis,
} from "./types.ts";

type AssetLoader = (assetPath: string) => Promise<ImageInput>;

type SampleScore = {
  sampleId: string;
  visual: number;
  rerank: number;
  final: number;
};

type WorkScore = {
  work: CatalogWork;
  samples: SampleScore[];
  matchedSampleId: string;
  visual: number;
  rerank: number;
  atmosphere: number;
  final: number;
};

export class AiMatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiMatchError";
  }
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

function atmosphereSimilarity(query: SceneAnalysis, candidate: SceneAnalysis) {
  const keys = ["warm", "bright", "active", "cinematic", "modern"] as const;
  const difference = keys.reduce(
    (sum, key) => sum + Math.abs(query.atmosphere[key] - candidate.atmosphere[key]),
    0,
  );
  return clamp01(1 - difference / keys.length);
}

function subjectPhrase(analysis: SceneAnalysis) {
  if (analysis.subjectLabel === "无法识别") return "一张随手拍照片";
  const prefix = analysis.subjectType === "object" ? "以" : "";
  const suffix = analysis.subjectType === "object" ? "为主体的随手拍" : "";
  return `${prefix}${analysis.subjectLabel}${suffix}`;
}

function analysisSummary(analysis: SceneAnalysis, lowConfidence: boolean) {
  const subject = subjectPhrase(analysis);
  if (lowConfidence) {
    return `检测到${subject}，目前音乐馆暂无强相关匹配；以下为相对接近结果。`;
  }
  return `检测到${subject}，已找到画面语义与氛围相近的收藏作品。`;
}

function atmosphereLabel(analysis: SceneAnalysis) {
  const labels = [
    analysis.atmosphere.warm >= 0.6 ? "暖色" : analysis.atmosphere.warm <= 0.4 ? "冷色" : "中性色",
    analysis.atmosphere.bright >= 0.6 ? "明亮" : analysis.atmosphere.bright <= 0.4 ? "低明度" : "柔和光线",
    analysis.atmosphere.active >= 0.6 ? "活跃" : "安静",
    analysis.atmosphere.cinematic >= 0.6 ? "电影感" : "纪实感",
  ];
  return labels;
}

function matchReason(query: SceneAnalysis, candidate: SceneAnalysis) {
  const queryLabels = atmosphereLabel(query);
  const candidateLabels = new Set(atmosphereLabel(candidate));
  const shared = queryLabels.filter((label) => candidateLabels.has(label)).slice(0, 2);
  const sameSubject = query.subjectType === candidate.subjectType;
  const sameSetting = query.setting !== "unknown" && query.setting === candidate.setting;
  const parts = [
    sameSubject ? `${query.subjectLabel}主体相近` : "主体不同",
    sameSetting ? `${query.setting === "indoor" ? "室内" : "室外"}场景相近` : undefined,
    shared.length ? `${shared.join("、")}氛围相近` : "整体视觉语义相对接近",
  ].filter(Boolean);
  return parts.join("，");
}

async function rerankAllWorks(
  query: ImageInput,
  scores: WorkScore[],
  index: AiIndex,
  providers: AiProviders,
  loadAsset: AssetLoader,
  signal?: AbortSignal,
) {
  const samples = new Map(index.samples.map((sample) => [sample.sampleId, sample]));

  for (let offset = 0; offset < scores.length; offset += 4) {
    const batchWorks = scores.slice(offset, offset + 4);
    const candidates = await Promise.all(
      batchWorks.flatMap((work) =>
        work.samples.map(async (sampleScore) => {
          const sample = samples.get(sampleScore.sampleId);
          if (!sample) throw new AiMatchError(`${sampleScore.sampleId} 不在 AI 索引中`);
          return {
            id: sampleScore.sampleId,
            image: await loadAsset(sample.assetPath),
          };
        }),
      ),
    );
    const reranked = await providers.rerank.rerankImages(query, candidates, signal);
    const scoreBySample = new Map(reranked.map((item) => [item.id, item.score]));

    for (const work of batchWorks) {
      for (const sample of work.samples) {
        const score = scoreBySample.get(sample.sampleId);
        if (typeof score !== "number") {
          throw new AiMatchError(`精排结果缺少 ${sample.sampleId}`);
        }
        sample.rerank = clamp01(score);
      }
    }
  }
}

export async function matchRecommendations(options: {
  query: ImageInput;
  libraryWorkIds: string[];
  catalog: MediaCatalog;
  index: AiIndex;
  providers: AiProviders;
  loadAsset?: AssetLoader;
  signal?: AbortSignal;
}): Promise<RecommendationResult> {
  const {
    query,
    catalog,
    index,
    providers,
    signal,
  } = options;
  const loadAsset = options.loadAsset ??
    ((assetPath: string) => imageInputFromPath(resolve(assetPath)));
  const requestedIds = [...new Set(options.libraryWorkIds)];
  const catalogWorks = new Map(catalog.works.map((work) => [work.workId, work]));
  const indexedWorks = new Map(index.works.map((work) => [work.workId, work]));
  const indexedSamples = new Map(index.samples.map((sample) => [sample.sampleId, sample]));

  const unknownIds = requestedIds.filter((workId) => !catalogWorks.has(workId));
  if (unknownIds.length) {
    throw new AiMatchError(`音乐馆包含未知作品：${unknownIds.join(", ")}`);
  }
  if (requestedIds.length === 0) {
    throw new AiMatchError("音乐馆暂无收藏作品");
  }

  const [analysis, rawQueryVector] = await Promise.all([
    providers.analysis.analyzeImage(query, signal),
    providers.embedding.embedImage(query, signal),
  ]);
  if (rawQueryVector.length !== index.dimension) {
    throw new AiMatchError("查询向量维度与本地索引不一致");
  }
  const queryVector = unitVector(rawQueryVector);

  const scores: WorkScore[] = requestedIds.map((workId) => {
    const work = catalogWorks.get(workId)!;
    const indexedWork = indexedWorks.get(workId);
    if (!indexedWork) throw new AiMatchError(`${workId} 不在 AI 索引中`);

    const sampleScores = indexedWork.sampleIds.map((sampleId) => {
      const sample = indexedSamples.get(sampleId);
      if (!sample) throw new AiMatchError(`${sampleId} 不在 AI 索引中`);
      return {
        sampleId,
        visual: clamp01((cosine(queryVector, sample.vector) + 1) / 2),
        rerank: 0,
        final: 0,
      };
    }).sort((left, right) =>
      right.visual - left.visual || left.sampleId.localeCompare(right.sampleId)
    );
    if (!sampleScores.length) throw new AiMatchError(`${workId} 没有可匹配样本`);

    return {
      work,
      samples: sampleScores,
      matchedSampleId: sampleScores[0].sampleId,
      visual: sampleScores[0].visual,
      rerank: 0,
      atmosphere: atmosphereSimilarity(analysis, indexedWork.profile),
      final: 0,
    };
  });

  await rerankAllWorks(query, scores, index, providers, loadAsset, signal);

  for (const score of scores) {
    for (const sample of score.samples) {
      sample.final = clamp01(
        0.35 * sample.visual + 0.5 * sample.rerank + 0.15 * score.atmosphere,
      );
    }
    const matched = score.samples.toSorted((left, right) =>
      right.final - left.final || left.sampleId.localeCompare(right.sampleId)
    )[0];
    score.matchedSampleId = matched.sampleId;
    score.visual = matched.visual;
    score.rerank = matched.rerank;
    score.final = matched.final;
  }
  scores.sort((left, right) =>
    right.final - left.final || left.work.workId.localeCompare(right.work.workId)
  );

  const lowConfidence = scores[0].final < 0.6;
  const items = scores.map((score, indexPosition) => {
    const profile = indexedWorks.get(score.work.workId)!.profile;
    return {
      rank: indexPosition + 1,
      workId: score.work.workId,
      matchedSampleId: score.matchedSampleId,
      matchScore: Math.round(score.final * 100),
      breakdown: {
        visual: Math.round(score.visual * 100),
        rerank: Math.round(score.rerank * 100),
        atmosphere: Math.round(score.atmosphere * 100),
      },
      reason: matchReason(analysis, profile),
      coverUrl: score.work.cover.url,
      music: score.work.music,
    };
  });

  return {
    requestId: `req-${randomUUID()}`,
    queryAnalysis: {
      subjectType: analysis.subjectType,
      subjectLabel: analysis.subjectLabel,
      summary: analysisSummary(analysis, lowConfidence),
    },
    lowConfidence,
    totalLibraryWorks: requestedIds.length,
    returnedCount: items.length,
    items,
  };
}
