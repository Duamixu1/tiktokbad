import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { MOOD_CATEGORIES } from "./types.ts";
import type {
  MoodCategory,
  RecommendationResult,
} from "./types.ts";

export const EVALUATION_DATASET_VERSION = 1 as const;
export const EVALUATION_SUITES = [
  "same_frame",
  "holdout",
  "robustness",
  "human",
  "unrelated",
] as const;

export type EvaluationSuite = typeof EVALUATION_SUITES[number];

export type RelevanceJudgment = {
  workId: string;
  grade: 1 | 2 | 3;
  note: string;
};

export type ExpectedAnalysis = {
  requiredConcepts: string[];
  anyOfConcepts: string[];
  primaryMoods: MoodCategory[];
  topTwoMoods: MoodCategory[];
};

export type EvaluationAcceptance = {
  requiredTop1WorkIds?: string[];
  requiredGroup?: {
    workIds: string[];
    topK: number;
    minimumHits: number;
  };
  expectedWorkId?: string;
  expectedRetrievalScore?: number;
  requireLowConfidence?: boolean;
};

export type HumanEvaluationQuery = {
  id: string;
  sourcePath: string;
  description: string;
  expectedAnalysis: ExpectedAnalysis;
  relevance: RelevanceJudgment[];
  acceptance: EvaluationAcceptance;
  repeatCount: number;
};

export type EvaluationDataset = {
  version: typeof EVALUATION_DATASET_VERSION;
  datasetId: string;
  createdAt: string;
  ratingScale: Record<"0" | "1" | "2" | "3", string>;
  unjudgedPolicy: "unjudged";
  humanQueries: HumanEvaluationQuery[];
  holdoutQueries: Array<{
    id: string;
    workId: string;
    videoPath: string;
    timestampSeconds: number;
  }>;
  robustness: {
    sourceSampleIds: string[];
    transforms: Array<
      "jpeg_recompress" | "center_crop" | "resize" | "brightness_contrast"
    >;
  };
  unrelatedQueries: Array<{
    id: string;
    generator: "solid_gray" | "test_pattern";
  }>;
};

export type EvaluationCase = {
  id: string;
  suite: EvaluationSuite;
  inputPath: string;
  sourcePath: string;
  reportImagePath?: string;
  querySha256: string;
  description: string;
  expectedAnalysis?: ExpectedAnalysis;
  relevance: RelevanceJudgment[];
  acceptance: EvaluationAcceptance;
  repeatCount: number;
};

export type ProviderUsage = {
  analysisCalls: number;
  embeddingCalls: number;
  rerankCalls: number;
  rerankCandidates: number;
  analysisLatencyMs: number;
  embeddingLatencyMs: number;
  rerankLatencyMs: number;
};

export type EvaluationObservation = {
  result?: RecommendationResult;
  latencyMs: number;
  usage: ProviderUsage;
  error?: string;
};

export type EvaluationCheck = {
  name: string;
  passed: boolean;
  detail: string;
};

export type EvaluationCaseResult = {
  id: string;
  suite: EvaluationSuite;
  sourcePath: string;
  reportImagePath?: string;
  querySha256: string;
  description: string;
  passed: boolean;
  attemptCount: number;
  successfulAttemptCount: number;
  checks: EvaluationCheck[];
  metrics: {
    recallAt1: number | null;
    recallAt3: number | null;
    recallAt5: number | null;
    mrr: number | null;
    ndcgAt5: number | null;
    eventConceptsPassed: boolean | null;
    primaryMoodPassed: boolean | null;
    topTwoMoodsPassed: boolean | null;
    repeatTop1Agreement: boolean | null;
    repeatTop5Jaccard: number | null;
  };
  expectedAnalysis?: ExpectedAnalysis;
  analysis?: RecommendationResult["queryAnalysis"];
  lowConfidence?: boolean;
  latencyMs: number[];
  usage: ProviderUsage;
  error?: string;
  rankings: Array<RecommendationResult["items"][number] & {
    relevanceGrade: number | null;
    relevanceNote?: string;
  }>;
};

export type AggregateMetrics = {
  caseCount: number;
  passedCount: number;
  passRate: number;
  recallAt1: number | null;
  recallAt3: number | null;
  recallAt5: number | null;
  mrr: number | null;
  ndcgAt5: number | null;
  eventConceptAccuracy: number | null;
  primaryMoodAccuracy: number | null;
  topTwoMoodAccuracy: number | null;
  repeatTop1AgreementRate: number | null;
  repeatTop5Jaccard: number | null;
  averageLatencyMs: number | null;
  requestErrorRate: number | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`评测数据字段无效：${field}`);
  }
  return value.trim();
}

function textArray(value: unknown, field: string, minimum = 0) {
  if (!Array.isArray(value) || value.length < minimum) {
    throw new Error(`评测数据字段无效：${field}`);
  }
  const items = value.map((item, index) => text(item, `${field}[${index}]`));
  if (new Set(items).size !== items.length) {
    throw new Error(`评测数据字段重复：${field}`);
  }
  return items;
}

function workIdArray(value: unknown, field: string, minimum = 0) {
  const workIds = textArray(value, field, minimum);
  if (workIds.some((workId) => !/^work-\d{3}$/u.test(workId))) {
    throw new Error(`评测数据作品 ID 无效：${field}`);
  }
  return workIds;
}

function validateDataset(value: unknown): EvaluationDataset {
  if (!isRecord(value) || value.version !== EVALUATION_DATASET_VERSION) {
    throw new Error("评测数据版本不受支持");
  }
  if (
    text(value.datasetId, "datasetId").length > 80 ||
    !Array.isArray(value.humanQueries) ||
    !Array.isArray(value.holdoutQueries) ||
    !isRecord(value.robustness) ||
    !Array.isArray(value.unrelatedQueries) ||
    value.unjudgedPolicy !== "unjudged" ||
    !isRecord(value.ratingScale)
  ) {
    throw new Error("评测数据结构不完整");
  }
  text(value.createdAt, "createdAt");
  for (const grade of ["0", "1", "2", "3"]) {
    text(value.ratingScale[grade], `ratingScale.${grade}`);
  }

  const caseIds = new Set<string>();
  const addId = (raw: unknown, field: string) => {
    const id = text(raw, field);
    if (caseIds.has(id)) throw new Error(`评测用例 ID 重复：${id}`);
    caseIds.add(id);
  };
  const moodNames: readonly string[] = MOOD_CATEGORIES;

  for (const [queryIndex, rawQuery] of value.humanQueries.entries()) {
    if (!isRecord(rawQuery)) throw new Error("人工评测用例结构无效");
    const field = `humanQueries[${queryIndex}]`;
    addId(rawQuery.id, `${field}.id`);
    text(rawQuery.sourcePath, `${field}.sourcePath`);
    text(rawQuery.description, `${field}.description`);
    if (
      !isRecord(rawQuery.expectedAnalysis) ||
      !Array.isArray(rawQuery.relevance) ||
      !isRecord(rawQuery.acceptance) ||
      typeof rawQuery.repeatCount !== "number" ||
      !Number.isInteger(rawQuery.repeatCount) ||
      rawQuery.repeatCount < 1 ||
      rawQuery.repeatCount > 5
    ) {
      throw new Error(`评测数据字段无效：${field}`);
    }
    textArray(
      rawQuery.expectedAnalysis.requiredConcepts,
      `${field}.expectedAnalysis.requiredConcepts`,
      1,
    );
    textArray(
      rawQuery.expectedAnalysis.anyOfConcepts,
      `${field}.expectedAnalysis.anyOfConcepts`,
      1,
    );
    for (const mood of [
      ...textArray(
        rawQuery.expectedAnalysis.primaryMoods,
        `${field}.expectedAnalysis.primaryMoods`,
        1,
      ),
      ...textArray(
        rawQuery.expectedAnalysis.topTwoMoods,
        `${field}.expectedAnalysis.topTwoMoods`,
        1,
      ),
    ]) {
      if (!moodNames.includes(mood)) throw new Error(`评测数据包含未知情绪：${mood}`);
    }
    const judgedWorks = new Set<string>();
    for (const [judgmentIndex, rawJudgment] of rawQuery.relevance.entries()) {
      if (!isRecord(rawJudgment)) throw new Error("相关度标注结构无效");
      const workId = text(rawJudgment.workId, `${field}.relevance[${judgmentIndex}].workId`);
      if (!/^work-\d{3}$/u.test(workId) || judgedWorks.has(workId)) {
        throw new Error(`相关度作品无效或重复：${workId}`);
      }
      judgedWorks.add(workId);
      if (
        !Number.isInteger(rawJudgment.grade) ||
        Number(rawJudgment.grade) < 1 ||
        Number(rawJudgment.grade) > 3
      ) {
        throw new Error(`相关度分数无效：${workId}`);
      }
      text(rawJudgment.note, `${field}.relevance[${judgmentIndex}].note`);
    }
    const requiredTop1 = workIdArray(
      rawQuery.acceptance.requiredTop1WorkIds || [],
      `${field}.acceptance.requiredTop1WorkIds`,
    );
    if (requiredTop1.some((workId) => !judgedWorks.has(workId))) {
      throw new Error(`Top 1 约束包含未标注作品：${field}`);
    }
    if (rawQuery.acceptance.requiredGroup !== undefined) {
      const group = rawQuery.acceptance.requiredGroup;
      if (
        !isRecord(group) ||
        typeof group.topK !== "number" ||
        !Number.isInteger(group.topK) ||
        group.topK < 1 ||
        group.topK > 100 ||
        typeof group.minimumHits !== "number" ||
        !Number.isInteger(group.minimumHits)
      ) {
        throw new Error(`Top K 约束无效：${field}`);
      }
      const groupWorkIds = workIdArray(
        group.workIds,
        `${field}.acceptance.requiredGroup.workIds`,
        1,
      );
      if (
        group.minimumHits < 1 ||
        group.minimumHits > groupWorkIds.length ||
        groupWorkIds.some((workId) => !judgedWorks.has(workId))
      ) {
        throw new Error(`Top K 约束包含未标注作品或命中数无效：${field}`);
      }
    }
  }

  for (const [queryIndex, rawQuery] of value.holdoutQueries.entries()) {
    if (!isRecord(rawQuery)) throw new Error("留出帧用例结构无效");
    addId(rawQuery.id, `holdoutQueries[${queryIndex}].id`);
    if (
      !/^work-\d{3}$/u.test(text(rawQuery.workId, "holdoutQueries.workId")) ||
      typeof rawQuery.timestampSeconds !== "number" ||
      !Number.isFinite(rawQuery.timestampSeconds) ||
      rawQuery.timestampSeconds < 0
    ) {
      throw new Error("留出帧用例字段无效");
    }
    text(rawQuery.videoPath, "holdoutQueries.videoPath");
  }

  for (const [queryIndex, rawQuery] of value.unrelatedQueries.entries()) {
    if (!isRecord(rawQuery)) throw new Error("无关图用例结构无效");
    addId(rawQuery.id, `unrelatedQueries[${queryIndex}].id`);
    if (!["solid_gray", "test_pattern"].includes(String(rawQuery.generator))) {
      throw new Error("无关图生成器无效");
    }
  }

  textArray(value.robustness.sourceSampleIds, "robustness.sourceSampleIds", 1);
  const transforms = textArray(
    value.robustness.transforms,
    "robustness.transforms",
    1,
  );
  if (
    transforms.some((transform) =>
      ![
        "jpeg_recompress",
        "center_crop",
        "resize",
        "brightness_contrast",
      ].includes(transform)
    )
  ) {
    throw new Error("评测数据包含未知鲁棒性变体");
  }
  return value as EvaluationDataset;
}

export async function loadEvaluationDataset(
  path = "data/ai-evaluation/gold-v1.json",
) {
  const parsed = JSON.parse(await readFile(resolve(path), "utf8")) as unknown;
  return validateDataset(parsed);
}

function mean(values: Array<number | null>) {
  const present = values.filter((value): value is number => value !== null);
  return present.length
    ? present.reduce((sum, value) => sum + value, 0) / present.length
    : null;
}

function recallAt(
  rankings: RecommendationResult["items"],
  relevantWorkIds: Set<string>,
  topK: number,
) {
  if (!relevantWorkIds.size) return null;
  const hits = rankings
    .slice(0, topK)
    .filter((item) => relevantWorkIds.has(item.workId)).length;
  return hits / relevantWorkIds.size;
}

function reciprocalRank(
  rankings: RecommendationResult["items"],
  relevantWorkIds: Set<string>,
) {
  if (!relevantWorkIds.size) return null;
  const index = rankings.findIndex((item) => relevantWorkIds.has(item.workId));
  return index < 0 ? 0 : 1 / (index + 1);
}

function ndcgAt(
  rankings: RecommendationResult["items"],
  grades: Map<string, number>,
  topK: number,
) {
  if (!grades.size) return null;
  const gain = (grade: number, index: number) =>
    (2 ** grade - 1) / Math.log2(index + 2);
  const dcg = rankings
    .filter((item) => grades.has(item.workId))
    .slice(0, topK)
    .reduce((sum, item, index) => sum + gain(grades.get(item.workId)!, index), 0);
  const ideal = [...grades.values()]
    .toSorted((left, right) => right - left)
    .slice(0, topK)
    .reduce((sum, grade, index) => sum + gain(grade, index), 0);
  return ideal ? dcg / ideal : null;
}

function addCheck(
  checks: EvaluationCheck[],
  name: string,
  passed: boolean,
  detail: string,
) {
  checks.push({ name, passed, detail });
}

function sumUsage(observations: EvaluationObservation[]): ProviderUsage {
  return observations.reduce<ProviderUsage>(
    (sum, observation) => ({
      analysisCalls: sum.analysisCalls + observation.usage.analysisCalls,
      embeddingCalls: sum.embeddingCalls + observation.usage.embeddingCalls,
      rerankCalls: sum.rerankCalls + observation.usage.rerankCalls,
      rerankCandidates: sum.rerankCandidates + observation.usage.rerankCandidates,
      analysisLatencyMs: sum.analysisLatencyMs + observation.usage.analysisLatencyMs,
      embeddingLatencyMs: sum.embeddingLatencyMs + observation.usage.embeddingLatencyMs,
      rerankLatencyMs: sum.rerankLatencyMs + observation.usage.rerankLatencyMs,
    }),
    emptyProviderUsage(),
  );
}

export function emptyProviderUsage(): ProviderUsage {
  return {
    analysisCalls: 0,
    embeddingCalls: 0,
    rerankCalls: 0,
    rerankCandidates: 0,
    analysisLatencyMs: 0,
    embeddingLatencyMs: 0,
    rerankLatencyMs: 0,
  };
}

function topFiveJaccard(
  left: RecommendationResult,
  right: RecommendationResult,
) {
  const a = new Set(left.items.slice(0, 5).map((item) => item.workId));
  const b = new Set(right.items.slice(0, 5).map((item) => item.workId));
  const union = new Set([...a, ...b]);
  const intersection = [...a].filter((workId) => b.has(workId)).length;
  return union.size ? intersection / union.size : 1;
}

function analysisConceptText(
  analysis: RecommendationResult["queryAnalysis"],
) {
  const parts = [JSON.stringify({
    ...analysis.semantics,
    evidence: analysis.evidence,
  })];
  const subjectText = analysis.semantics.subjects.join("、");
  if (/人物|男性|女性|男生|女生|青年|儿童|老人|毕业生/u.test(subjectText)) {
    parts.push("人像", "人物");
    if (analysis.semantics.subjects.length === 1) parts.push("单人");
  }
  return parts.join(" ");
}

export function scoreEvaluationCase(
  definition: EvaluationCase,
  observations: EvaluationObservation[],
): EvaluationCaseResult {
  const successful = observations.filter(
    (observation): observation is EvaluationObservation & {
      result: RecommendationResult;
    } => Boolean(observation.result),
  );
  const first = successful[0]?.result;
  const checks: EvaluationCheck[] = [];
  if (!first) {
    addCheck(checks, "recommendation_completed", false, "没有成功的推荐结果");
    return {
      id: definition.id,
      suite: definition.suite,
      sourcePath: definition.sourcePath,
      reportImagePath: definition.reportImagePath,
      querySha256: definition.querySha256,
      description: definition.description,
      passed: false,
      attemptCount: observations.length,
      successfulAttemptCount: 0,
      checks,
      metrics: {
        recallAt1: null,
        recallAt3: null,
        recallAt5: null,
        mrr: null,
        ndcgAt5: null,
        eventConceptsPassed: null,
        primaryMoodPassed: null,
        topTwoMoodsPassed: null,
        repeatTop1Agreement: null,
        repeatTop5Jaccard: null,
      },
      expectedAnalysis: definition.expectedAnalysis,
      latencyMs: observations.map((observation) => observation.latencyMs),
      usage: sumUsage(observations),
      error: observations.map((observation) => observation.error).filter(Boolean).join("；"),
      rankings: [],
    };
  }

  addCheck(
    checks,
    "recommendation_completed",
    successful.length === definition.repeatCount,
    `${successful.length}/${definition.repeatCount} 次成功`,
  );

  const requiredTop1 = definition.acceptance.requiredTop1WorkIds || [];
  if (requiredTop1.length) {
    addCheck(
      checks,
      "required_top1",
      requiredTop1.includes(first.items[0]?.workId),
      `Top 1=${first.items[0]?.workId || "无"}；期望 ${requiredTop1.join(" / ")}`,
    );
  }

  const group = definition.acceptance.requiredGroup;
  if (group) {
    const topWorks = new Set(first.items.slice(0, group.topK).map((item) => item.workId));
    const hits = group.workIds.filter((workId) => topWorks.has(workId));
    addCheck(
      checks,
      "required_group_coverage",
      hits.length >= group.minimumHits,
      `Top ${group.topK} 命中 ${hits.length}/${group.workIds.length}：${hits.join("、") || "无"}`,
    );
  }

  if (definition.acceptance.expectedWorkId) {
    const expectedItem = first.items.find(
      (item) => item.workId === definition.acceptance.expectedWorkId,
    );
    addCheck(
      checks,
      "expected_work_top1",
      first.items[0]?.workId === definition.acceptance.expectedWorkId,
      `Top 1=${first.items[0]?.workId || "无"}；期望 ${definition.acceptance.expectedWorkId}`,
    );
    if (definition.acceptance.expectedRetrievalScore !== undefined) {
      addCheck(
        checks,
        "expected_retrieval_score",
        expectedItem?.breakdown.retrieval === definition.acceptance.expectedRetrievalScore,
        `召回分=${expectedItem?.breakdown.retrieval ?? "缺失"}；期望 ${definition.acceptance.expectedRetrievalScore}`,
      );
    }
  }

  if (definition.acceptance.requireLowConfidence !== undefined) {
    addCheck(
      checks,
      "low_confidence",
      first.lowConfidence === definition.acceptance.requireLowConfidence,
      `lowConfidence=${first.lowConfidence}`,
    );
  }

  let eventConceptsPassed: boolean | null = null;
  let primaryMoodPassed: boolean | null = null;
  let topTwoMoodsPassed: boolean | null = null;
  if (definition.expectedAnalysis) {
    const expected = definition.expectedAnalysis;
    const analysisText = analysisConceptText(first.queryAnalysis);
    const requiredPassed = expected.requiredConcepts.every(
      (concept) => analysisText.includes(concept),
    );
    const anyOfPassed = expected.anyOfConcepts.some(
      (concept) => analysisText.includes(concept),
    );
    eventConceptsPassed = requiredPassed && anyOfPassed;
    addCheck(
      checks,
      "event_concepts",
      eventConceptsPassed,
      `识别为 ${first.queryAnalysis.semantics.eventLabel}`,
    );

    primaryMoodPassed = expected.primaryMoods.includes(first.queryAnalysis.mood.primary);
    addCheck(
      checks,
      "primary_mood",
      primaryMoodPassed,
      `主情绪=${first.queryAnalysis.mood.primary}；期望 ${expected.primaryMoods.join(" / ")}`,
    );

    const returnedTopTwo = [
      first.queryAnalysis.mood.primary,
      ...first.queryAnalysis.mood.secondary,
    ].slice(0, 2);
    topTwoMoodsPassed = expected.topTwoMoods.every(
      (mood) => returnedTopTwo.includes(mood),
    );
    addCheck(
      checks,
      "top_two_moods",
      topTwoMoodsPassed,
      `Top 2=${returnedTopTwo.join("、")}；期望覆盖 ${expected.topTwoMoods.join("、")}`,
    );
  }

  const grades = new Map(
    definition.relevance.map((judgment) => [judgment.workId, judgment.grade]),
  );
  const relevantWorkIds = new Set(grades.keys());
  const repeatTop1Agreement = successful.length > 1
    ? successful.every(
      (observation) =>
        observation.result.items[0]?.workId === first.items[0]?.workId,
    )
    : null;
  const repeatTop5Jaccard = successful.length > 1
    ? mean(
      successful.slice(1).map(
        (observation) => topFiveJaccard(first, observation.result),
      ),
    )
    : null;
  const judgmentByWork = new Map(
    definition.relevance.map((judgment) => [judgment.workId, judgment]),
  );

  return {
    id: definition.id,
    suite: definition.suite,
    sourcePath: definition.sourcePath,
    reportImagePath: definition.reportImagePath,
    querySha256: definition.querySha256,
    description: definition.description,
    passed: checks.every((check) => check.passed),
    attemptCount: observations.length,
    successfulAttemptCount: successful.length,
    checks,
    metrics: {
      recallAt1: recallAt(first.items, relevantWorkIds, 1),
      recallAt3: recallAt(first.items, relevantWorkIds, 3),
      recallAt5: recallAt(first.items, relevantWorkIds, 5),
      mrr: reciprocalRank(first.items, relevantWorkIds),
      ndcgAt5: ndcgAt(first.items, grades, 5),
      eventConceptsPassed,
      primaryMoodPassed,
      topTwoMoodsPassed,
      repeatTop1Agreement,
      repeatTop5Jaccard,
    },
    expectedAnalysis: definition.expectedAnalysis,
    analysis: first.queryAnalysis,
    lowConfidence: first.lowConfidence,
    latencyMs: observations.map((observation) => observation.latencyMs),
    usage: sumUsage(observations),
    error: observations.map((observation) => observation.error).filter(Boolean).join("；") ||
      undefined,
    rankings: first.items.map((item) => {
      const judgment = judgmentByWork.get(item.workId);
      return {
        ...item,
        relevanceGrade: judgment?.grade ?? null,
        relevanceNote: judgment?.note,
      };
    }),
  };
}

export function aggregateEvaluationResults(
  results: EvaluationCaseResult[],
): AggregateMetrics {
  const booleanRate = (
    values: Array<boolean | null>,
  ) => {
    const present = values.filter((value): value is boolean => value !== null);
    return present.length
      ? present.filter(Boolean).length / present.length
      : null;
  };
  const attemptCount = results.reduce(
    (sum, result) => sum + result.attemptCount,
    0,
  );
  const successfulAttemptCount = results.reduce(
    (sum, result) => sum + result.successfulAttemptCount,
    0,
  );
  return {
    caseCount: results.length,
    passedCount: results.filter((result) => result.passed).length,
    passRate: results.length
      ? results.filter((result) => result.passed).length / results.length
      : 0,
    recallAt1: mean(results.map((result) => result.metrics.recallAt1)),
    recallAt3: mean(results.map((result) => result.metrics.recallAt3)),
    recallAt5: mean(results.map((result) => result.metrics.recallAt5)),
    mrr: mean(results.map((result) => result.metrics.mrr)),
    ndcgAt5: mean(results.map((result) => result.metrics.ndcgAt5)),
    eventConceptAccuracy: booleanRate(
      results.map((result) => result.metrics.eventConceptsPassed),
    ),
    primaryMoodAccuracy: booleanRate(
      results.map((result) => result.metrics.primaryMoodPassed),
    ),
    topTwoMoodAccuracy: booleanRate(
      results.map((result) => result.metrics.topTwoMoodsPassed),
    ),
    repeatTop1AgreementRate: booleanRate(
      results.map((result) => result.metrics.repeatTop1Agreement),
    ),
    repeatTop5Jaccard: mean(
      results.map((result) => result.metrics.repeatTop5Jaccard),
    ),
    averageLatencyMs: mean(results.flatMap((result) => result.latencyMs)),
    requestErrorRate: attemptCount
      ? (attemptCount - successfulAttemptCount) / attemptCount
      : null,
  };
}
