import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import {
  cosine,
  imageInputFromPath,
  unitVector,
} from "./index-store.ts";
import { MOOD_CATEGORIES } from "./types.ts";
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
  mood: number;
  final: number;
  profile: SceneAnalysis;
};

type WorkScore = {
  work: CatalogWork;
  samples: SampleScore[];
  matchedSampleId: string;
  visual: number;
  rerank: number;
  mood: number;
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

function moodSimilarity(query: SceneAnalysis, candidate: SceneAnalysis) {
  const difference = MOOD_CATEGORIES.reduce(
    (sum, category) =>
      sum + Math.abs(query.mood.scores[category] - candidate.mood.scores[category]),
    0,
  );
  return clamp01(1 - difference / MOOD_CATEGORIES.length);
}

function analysisSummary(analysis: SceneAnalysis, lowConfidence: boolean) {
  const subject = analysis.semantics.event === "unknown"
    ? analysis.semantics.subjects.slice(0, 2).join("、")
    : analysis.semantics.eventLabel;
  const description = subject || "当前画面";
  if (lowConfidence) {
    return `检测到${description}，主情绪为${analysis.mood.primary}；目前音乐馆暂无强相关匹配，以下为相对接近结果。`;
  }
  return `检测到${description}，主情绪为${analysis.mood.primary}；已找到画面语义与氛围相近的收藏作品。`;
}

function matchReason(query: SceneAnalysis, candidate: SceneAnalysis) {
  const sameEvent =
    query.semantics.event !== "unknown" &&
    query.semantics.event === candidate.semantics.event;
  const candidateElements = new Set([
    ...candidate.semantics.subjects,
    ...candidate.semantics.scene,
    ...candidate.semantics.objects,
  ]);
  const sharedElements = [
    ...query.semantics.subjects,
    ...query.semantics.scene,
    ...query.semantics.objects,
  ].filter((label) => candidateElements.has(label)).slice(0, 2);
  const candidateMoods = new Set([
    candidate.mood.primary,
    ...candidate.mood.secondary,
  ]);
  const sharedMoods = [
    query.mood.primary,
    ...query.mood.secondary,
  ].filter((category) => candidateMoods.has(category)).slice(0, 2);
  const parts = [
    sameEvent ? `${query.semantics.eventLabel}事件相近` : undefined,
    sharedElements.length ? `${sharedElements.join("、")}画面元素相近` : undefined,
    sharedMoods.length ? `${sharedMoods.join("、")}情绪相近` : undefined,
  ].filter(Boolean);
  if (!parts.length) return "整体视觉语义与氛围相对接近";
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

  const [analysisResult, vectorResult] = await Promise.allSettled([
    providers.analysis.analyzeImage(query, signal),
    providers.embedding.embedImage(query, signal),
  ]);
  if (analysisResult.status === "rejected") throw analysisResult.reason;
  if (vectorResult.status === "rejected") throw vectorResult.reason;
  const analysis = analysisResult.value;
  const rawQueryVector = vectorResult.value;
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
        mood: moodSimilarity(analysis, sample.profile),
        final: 0,
        profile: sample.profile,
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
      mood: sampleScores[0].mood,
      final: 0,
    };
  });

  await rerankAllWorks(query, scores, index, providers, loadAsset, signal);

  for (const score of scores) {
    for (const sample of score.samples) {
      sample.final = clamp01(
        0.35 * sample.visual + 0.5 * sample.rerank + 0.15 * sample.mood,
      );
    }
    const matched = score.samples.toSorted((left, right) =>
      right.final - left.final || left.sampleId.localeCompare(right.sampleId)
    )[0];
    score.matchedSampleId = matched.sampleId;
    score.visual = matched.visual;
    score.rerank = matched.rerank;
    score.mood = matched.mood;
    score.final = matched.final;
  }
  scores.sort((left, right) =>
    right.final - left.final || left.work.workId.localeCompare(right.work.workId)
  );

  const lowConfidence = scores[0].final < 0.6;
  const items = scores.map((score, indexPosition) => {
    const profile = score.samples.find(
      (sample) => sample.sampleId === score.matchedSampleId,
    )!.profile;
    return {
      rank: indexPosition + 1,
      workId: score.work.workId,
      matchedSampleId: score.matchedSampleId,
      matchScore: Math.round(score.final * 100),
      breakdown: {
        visual: Math.round(score.visual * 100),
        rerank: Math.round(score.rerank * 100),
        mood: Math.round(score.mood * 100),
      },
      reason: matchReason(analysis, profile),
      coverUrl: score.work.cover.url,
      music: score.work.music,
    };
  });

  return {
    requestId: `req-${randomUUID()}`,
    queryAnalysis: {
      ...analysis,
      summary: analysisSummary(analysis, lowConfidence),
    },
    lowConfidence,
    totalLibraryWorks: requestedIds.length,
    returnedCount: items.length,
    items,
  };
}
