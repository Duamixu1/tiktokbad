import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  aggregateEvaluationResults,
  emptyProviderUsage,
  loadEvaluationDataset,
  scoreEvaluationCase,
} from "../lib/ai/evaluation.ts";
import type {
  EvaluationCase,
  EvaluationObservation,
} from "../lib/ai/evaluation.ts";
import {
  finalizeEvaluationReport,
  prepareEvaluationOutput,
  selectReusableEvaluationResults,
} from "../lib/ai/evaluation-report.ts";
import type { EvaluationReport } from "../lib/ai/evaluation-report.ts";
import type {
  MoodCategory,
  RecommendationResult,
  SceneAnalysis,
} from "../lib/ai/types.ts";

const moodScores: Record<MoodCategory, number> = {
  "阳光青春": 0.78,
  "温柔治愈": 0.2,
  "甜美元气": 0.1,
  "浪漫松弛": 0.1,
  "清冷高级": 0.3,
  "怀旧伤感": 0.15,
  "酷燃热血": 0.91,
};

const graduationAnalysis: SceneAnalysis = {
  semantics: {
    event: "graduation_photo",
    eventLabel: "毕业照",
    subjects: ["青年男性"],
    scene: ["校园"],
    objects: ["学士服"],
    lighting: ["强烈明暗"],
  },
  mood: {
    primary: "酷燃热血",
    secondary: ["阳光青春"],
    scores: moodScores,
  },
  evidence: ["学士服", "单人正面构图", "坚定表情"],
};

function recommendation(
  workIds: string[],
  analysis = graduationAnalysis,
): RecommendationResult {
  return {
    requestId: "req-eval",
    queryAnalysis: {
      ...analysis,
      summary: "测试分析",
    },
    lowConfidence: false,
    totalLibraryWorks: workIds.length,
    returnedCount: workIds.length,
    items: workIds.map((workId, index) => ({
      rank: index + 1,
      workId,
      matchedSampleId: `${workId}-sample-01`,
      matchScore: 95 - index,
      breakdown: {
        retrieval: 94 - index,
        subjectStyle: 96 - index,
        themeOutfit: 95 - index,
        sceneEvent: 94 - index,
        visualTone: 93 - index,
        mood: 93 - index,
      },
      reason: "mock 推荐理由",
      coverUrl: `/${workId}.jpg`,
      music: {
        id: `music-${workId}`,
        title: "测试音乐",
        artist: "测试作者",
        durationSeconds: 60,
        previewUrl: "/audio.m4a",
      },
    })),
  };
}

function observation(result: RecommendationResult): EvaluationObservation {
  return {
    result,
    latencyMs: 120,
    usage: {
      ...emptyProviderUsage(),
      analysisCalls: 1,
      embeddingCalls: 1,
      rerankCalls: 2,
      rerankCandidates: result.items.length,
    },
  };
}

test("freezes the corrected human gold labels without treating unjudged works as zero", async () => {
  const dataset = await loadEvaluationDataset();
  assert.equal(dataset.version, 1);
  assert.equal(dataset.unjudgedPolicy, "unjudged");
  assert.equal(dataset.humanQueries.length, 3);

  const [photo1, photo2, photo3] = dataset.humanQueries;
  assert.deepEqual(
    photo1.acceptance.requiredGroup,
    {
      workIds: ["work-004", "work-008", "work-023", "work-024"],
      topK: 7,
      minimumHits: 4,
    },
  );
  assert.equal(photo1.relevance.length, 4);

  assert.deepEqual(photo2.expectedAnalysis.primaryMoods, ["酷燃热血"]);
  assert.deepEqual(photo2.expectedAnalysis.topTwoMoods, ["酷燃热血", "阳光青春"]);
  assert.deepEqual(photo2.acceptance.requiredTop1WorkIds, ["work-034"]);
  assert.deepEqual(
    photo2.relevance.map(({ workId, grade }) => [workId, grade]),
    [
      ["work-034", 3],
      ["work-035", 2],
      ["work-037", 2],
      ["work-036", 1],
      ["work-038", 1],
    ],
  );

  assert.deepEqual(photo3.expectedAnalysis.primaryMoods, ["温柔治愈"]);
  assert.deepEqual(photo3.acceptance.requiredTop1WorkIds, ["work-040", "work-041"]);
  assert.equal(photo3.relevance.length, 5);
  assert.ok(dataset.humanQueries.every((query) => query.relevance.length < 43));
});

test("scores graded relevance, semantic moods and repeated-run consistency", async () => {
  const dataset = await loadEvaluationDataset();
  const photo2 = dataset.humanQueries[1];
  const definition: EvaluationCase = {
    id: photo2.id,
    suite: "human",
    inputPath: photo2.sourcePath,
    sourcePath: photo2.sourcePath,
    querySha256: "abc",
    description: photo2.description,
    expectedAnalysis: photo2.expectedAnalysis,
    relevance: photo2.relevance,
    acceptance: photo2.acceptance,
    repeatCount: 2,
  };
  const result = recommendation([
    "work-034",
    "work-035",
    "work-037",
    "work-036",
    "work-038",
  ]);
  const scored = scoreEvaluationCase(
    definition,
    [observation(result), observation(result)],
  );

  assert.equal(scored.passed, true);
  assert.equal(scored.metrics.ndcgAt5, 1);
  assert.equal(scored.metrics.primaryMoodPassed, true);
  assert.equal(scored.metrics.topTwoMoodsPassed, true);
  assert.equal(scored.metrics.repeatTop1Agreement, true);
  assert.equal(scored.metrics.repeatTop5Jaccard, 1);
  assert.equal(scored.rankings[0].relevanceGrade, 3);
});

test("fails an explicit Top 7 group constraint when one expected work falls outside", async () => {
  const dataset = await loadEvaluationDataset();
  const photo1 = dataset.humanQueries[0];
  const analysis: SceneAnalysis = {
    ...graduationAnalysis,
    semantics: {
      event: "rainy_window_portrait",
      eventLabel: "雨天窗边人像",
      subjects: ["单人", "人像"],
      scene: ["窗边", "雨天"],
      objects: ["窗户"],
      lighting: ["阴天柔光"],
    },
    mood: {
      ...graduationAnalysis.mood,
      primary: "怀旧伤感",
      secondary: ["清冷高级"],
      scores: {
        ...moodScores,
        "阳光青春": 0.1,
        "清冷高级": 0.72,
        "怀旧伤感": 0.9,
        "酷燃热血": 0.05,
      },
    },
  };
  const definition: EvaluationCase = {
    id: photo1.id,
    suite: "human",
    inputPath: photo1.sourcePath,
    sourcePath: photo1.sourcePath,
    querySha256: "def",
    description: photo1.description,
    expectedAnalysis: photo1.expectedAnalysis,
    relevance: photo1.relevance,
    acceptance: photo1.acceptance,
    repeatCount: 1,
  };
  const scored = scoreEvaluationCase(
    definition,
    [observation(recommendation([
      "work-004",
      "work-008",
      "work-023",
      "work-001",
      "work-002",
      "work-003",
      "work-005",
      "work-024",
    ], analysis))],
  );

  assert.equal(scored.passed, false);
  assert.equal(
    scored.checks.find((check) => check.name === "required_group_coverage")?.passed,
    false,
  );
});

test("writes HTML, JSON and CSV atomically without overwriting an existing run", async () => {
  const root = await mkdtemp(join(tmpdir(), "in-boom-ai-eval-"));
  try {
    const dataset = await loadEvaluationDataset();
    const photo2 = dataset.humanQueries[1];
    const definition: EvaluationCase = {
      id: photo2.id,
      suite: "human",
      inputPath: photo2.sourcePath,
      sourcePath: photo2.sourcePath,
      querySha256: "abc",
      description: photo2.description,
      expectedAnalysis: photo2.expectedAnalysis,
      relevance: photo2.relevance,
      acceptance: photo2.acceptance,
      repeatCount: 1,
    };
    const scored = scoreEvaluationCase(
      definition,
      [observation(recommendation([
        "work-034",
        "work-035",
        "work-037",
        "work-036",
        "work-038",
      ]))],
    );
    const summary = aggregateEvaluationResults([scored]);
    assert.equal(summary.requestErrorRate, 0);
    const report: EvaluationReport = {
      schemaVersion: 1,
      runId: "test-run",
      generatedAt: "2026-07-25T00:00:00.000Z",
      dataset: {
        id: dataset.datasetId,
        version: dataset.version,
        sha256: "dataset-hash",
        unjudgedPolicy: "unjudged",
      },
      configuration: {
        gitCommit: "test",
        catalogVersion: 4,
        catalogGeneratedAt: "catalog-time",
        indexVersion: 3,
        indexGeneratedAt: "index-time",
        analysisSchemaVersion: "scene-analysis-v2",
        analysisPromptVersion: "prompt-v2",
        analysisModel: "analysis",
        embeddingModel: "embedding",
        embeddingDimension: 2,
        rerankModel: "rerank",
        scoreFormula: "test formula",
        selectedSuites: ["human"],
      },
      providerUsage: {
        ...scored.usage,
        estimatedCostCny: null,
        costNote: "未配置",
      },
      summary: {
        overall: summary,
        bySuite: { human: summary },
      },
      cases: [scored],
    };
    const finalDirectory = join(root, "test-run");
    const stagingDirectory = await prepareEvaluationOutput(finalDirectory);
    await finalizeEvaluationReport(report, stagingDirectory, finalDirectory);

    const [html, json, csv] = await Promise.all([
      readFile(join(finalDirectory, "report.html"), "utf8"),
      readFile(join(finalDirectory, "summary.json"), "utf8"),
      readFile(join(finalDirectory, "rankings.csv"), "utf8"),
    ]);
    assert.match(html, /AI 匹配评测/);
    assert.equal(JSON.parse(json).runId, "test-run");
    assert.match(csv, /work-034/);
    await assert.rejects(
      () => prepareEvaluationOutput(finalDirectory),
      /禁止覆盖/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("resumes only complete provider results with an identical evaluation fingerprint", async () => {
  const dataset = await loadEvaluationDataset();
  const photo2 = dataset.humanQueries[1];
  const definition: EvaluationCase = {
    id: photo2.id,
    suite: "human",
    inputPath: photo2.sourcePath,
    sourcePath: photo2.sourcePath,
    querySha256: "abc",
    description: photo2.description,
    expectedAnalysis: photo2.expectedAnalysis,
    relevance: photo2.relevance,
    acceptance: photo2.acceptance,
    repeatCount: 2,
  };
  const complete = scoreEvaluationCase(
    definition,
    [
      observation(recommendation(["work-034"])),
      observation(recommendation(["work-034"])),
    ],
  );
  const failed = scoreEvaluationCase(definition, [
    observation(recommendation(["work-034"])),
    {
      latencyMs: 50,
      usage: emptyProviderUsage(),
      error: "provider failed",
    },
  ]);
  const summary = aggregateEvaluationResults([complete]);
  const configuration: EvaluationReport["configuration"] = {
    gitCommit: "old",
    catalogVersion: 4,
    catalogGeneratedAt: "catalog-time",
    indexVersion: 3,
    indexGeneratedAt: "index-time",
    analysisSchemaVersion: "scene-analysis-v2",
    analysisPromptVersion: "prompt-v2",
    analysisModel: "analysis",
    embeddingModel: "embedding",
    embeddingDimension: 2,
    rerankModel: "rerank",
    scoreFormula: "formula",
    selectedSuites: ["human"],
  };
  const report: EvaluationReport = {
    schemaVersion: 1,
    runId: "previous",
    generatedAt: "2026-07-25T00:00:00.000Z",
    dataset: {
      id: dataset.datasetId,
      version: dataset.version,
      sha256: "dataset-hash",
      unjudgedPolicy: dataset.unjudgedPolicy,
    },
    configuration,
    providerUsage: {
      ...complete.usage,
      estimatedCostCny: null,
      costNote: "未配置",
    },
    summary: { overall: summary, bySuite: { human: summary } },
    cases: [complete],
  };

  assert.equal(
    selectReusableEvaluationResults(report, {
      dataset: report.dataset,
      configuration: { ...configuration, gitCommit: "new" },
      cases: [definition],
    }).size,
    1,
  );
  assert.equal(
    selectReusableEvaluationResults(
      { ...report, cases: [failed] },
      {
        dataset: report.dataset,
        configuration,
        cases: [definition],
      },
    ).size,
    0,
  );
  assert.throws(
    () => selectReusableEvaluationResults(report, {
      dataset: report.dataset,
      configuration: { ...configuration, indexGeneratedAt: "different" },
      cases: [definition],
    }),
    /indexGeneratedAt/,
  );
});
