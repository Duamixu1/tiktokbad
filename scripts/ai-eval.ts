import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { promisify } from "node:util";

import {
  aggregateEvaluationResults,
  EVALUATION_SUITES,
  emptyProviderUsage,
  loadEvaluationDataset,
  scoreEvaluationCase,
} from "../lib/ai/evaluation.ts";
import type {
  EvaluationCase,
  EvaluationCaseResult,
  EvaluationObservation,
  EvaluationSuite,
  ProviderUsage,
} from "../lib/ai/evaluation.ts";
import {
  finalizeEvaluationReport,
  prepareEvaluationOutput,
  selectReusableEvaluationResults,
  totalProviderUsage,
} from "../lib/ai/evaluation-report.ts";
import type { EvaluationReport } from "../lib/ai/evaluation-report.ts";
import { getAiConfig } from "../lib/ai/config.ts";
import {
  imageInputFromPath,
  loadCatalog,
  loadValidatedAiIndex,
  sha256,
} from "../lib/ai/index-store.ts";
import { createAiProviders } from "../lib/ai/index.ts";
import { matchRecommendations } from "../lib/ai/matcher.ts";
import type { AiProviders } from "../lib/ai/types.ts";
import { loadLocalEnv } from "./ai-env.ts";

const execFileAsync = promisify(execFile);
const datasetPath = "data/ai-evaluation/gold-v1.json";

function argument(prefix: string) {
  return process.argv.slice(2).find((item) => item.startsWith(prefix))?.slice(prefix.length);
}

function selectedSuites() {
  const raw = argument("--suite=");
  if (!raw) return [...EVALUATION_SUITES];
  const suites = raw.split(",") as EvaluationSuite[];
  if (
    !suites.length ||
    suites.some((suite) => !EVALUATION_SUITES.includes(suite)) ||
    new Set(suites).size !== suites.length
  ) {
    throw new Error(`--suite 只允许：${EVALUATION_SUITES.join(", ")}`);
  }
  return suites;
}

function runId() {
  const requested = argument("--run-id=");
  if (requested) {
    if (!/^[a-zA-Z0-9_-]{1,80}$/u.test(requested)) {
      throw new Error("--run-id 只能包含字母、数字、下划线和连字符");
    }
    return requested;
  }
  return new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
}

function resumeRunId() {
  const requested = argument("--resume-from=");
  if (!requested) return null;
  if (!/^[a-zA-Z0-9_-]{1,80}$/u.test(requested)) {
    throw new Error("--resume-from 只能包含字母、数字、下划线和连字符");
  }
  return requested;
}

async function ffmpeg(args: string[]) {
  try {
    await execFileAsync("ffmpeg", [
      "-nostdin",
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      ...args,
    ]);
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim();
    throw new Error(stderr || "FFmpeg 无法生成评测输入");
  }
}

async function prepareHumanImage(sourcePath: string, outputPath: string) {
  await ffmpeg([
    "-i",
    resolve(sourcePath),
    "-vf",
    "scale=1280:1280:force_original_aspect_ratio=decrease",
    "-frames:v",
    "1",
    "-q:v",
    "3",
    outputPath,
  ]);
}

async function extractHoldout(
  videoPath: string,
  timestampSeconds: number,
  outputPath: string,
) {
  await ffmpeg([
    "-ss",
    String(timestampSeconds),
    "-i",
    resolve(videoPath),
    "-frames:v",
    "1",
    "-q:v",
    "3",
    outputPath,
  ]);
}

async function transformImage(
  sourcePath: string,
  transform: string,
  outputPath: string,
) {
  const filters: Record<string, string | undefined> = {
    jpeg_recompress: undefined,
    center_crop: "crop=iw*0.9:ih*0.9:(iw-ow)/2:(ih-oh)/2",
    resize: "scale=640:640:force_original_aspect_ratio=decrease",
    brightness_contrast: "eq=brightness=0.05:contrast=1.08",
  };
  const filter = filters[transform];
  await ffmpeg([
    "-i",
    resolve(sourcePath),
    ...(filter ? ["-vf", filter] : []),
    "-frames:v",
    "1",
    "-q:v",
    transform === "jpeg_recompress" ? "16" : "3",
    outputPath,
  ]);
}

async function generateUnrelated(generator: string, outputPath: string) {
  const source = generator === "solid_gray"
    ? "color=c=#777777:s=720x960:d=1"
    : "testsrc2=size=720x960:rate=1:duration=1";
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    source,
    "-frames:v",
    "1",
    outputPath,
  ]);
}

async function caseFromPath(
  definition: Omit<EvaluationCase, "querySha256">,
): Promise<EvaluationCase> {
  const image = await imageInputFromPath(resolve(definition.inputPath));
  return { ...definition, querySha256: sha256(image.bytes) };
}

function repositoryReportPath(sourcePath: string) {
  return `../../../${sourcePath}`;
}

async function buildEvaluationCases(
  suites: EvaluationSuite[],
  stagingDirectory: string,
) {
  const dataset = await loadEvaluationDataset(datasetPath);
  const catalog = await loadCatalog();
  const sampleMap = new Map(
    catalog.works.flatMap((work) =>
      work.analysis.samples.map((sample) => [
        sample.sampleId,
        { ...sample, workId: work.workId },
      ] as const)
    ),
  );
  const cases: EvaluationCase[] = [];

  if (suites.includes("same_frame")) {
    for (const [sampleId, sample] of sampleMap) {
      cases.push(await caseFromPath({
        id: `same-frame-${sampleId}`,
        suite: "same_frame",
        inputPath: sample.assetPath,
        sourcePath: sample.assetPath,
        reportImagePath: repositoryReportPath(sample.assetPath),
        description: `${sample.workId} 的权威索引样本直接回查`,
        relevance: [{
          workId: sample.workId,
          grade: 3,
          note: "查询图与索引权威样本完全相同",
        }],
        acceptance: {
          expectedWorkId: sample.workId,
          expectedRetrievalScore: 100,
        },
        repeatCount: 1,
      }));
    }
  }

  if (suites.includes("holdout")) {
    for (const holdout of dataset.holdoutQueries) {
      const outputPath = `${stagingDirectory}/inputs/${holdout.id}.jpg`;
      await extractHoldout(
        holdout.videoPath,
        holdout.timestampSeconds,
        outputPath,
      );
      cases.push(await caseFromPath({
        id: holdout.id,
        suite: "holdout",
        inputPath: outputPath,
        sourcePath: `${holdout.videoPath}#t=${holdout.timestampSeconds}`,
        reportImagePath: `inputs/${basename(outputPath)}`,
        description: `${holdout.workId} 未进入索引的 ${holdout.timestampSeconds}s 留出帧`,
        relevance: [{
          workId: holdout.workId,
          grade: 3,
          note: "同一作品、相邻场景的未索引帧",
        }],
        acceptance: { expectedWorkId: holdout.workId },
        repeatCount: 1,
      }));
    }
  }

  if (suites.includes("robustness")) {
    for (const sampleId of dataset.robustness.sourceSampleIds) {
      const sample = sampleMap.get(sampleId);
      if (!sample) throw new Error(`鲁棒性样本不存在：${sampleId}`);
      for (const transform of dataset.robustness.transforms) {
        const id = `robustness-${sampleId}-${transform}`;
        const outputPath = `${stagingDirectory}/inputs/${id}.jpg`;
        await transformImage(sample.assetPath, transform, outputPath);
        cases.push(await caseFromPath({
          id,
          suite: "robustness",
          inputPath: outputPath,
          sourcePath: `${sample.assetPath}#${transform}`,
          reportImagePath: `inputs/${basename(outputPath)}`,
          description: `${sampleId} 的 ${transform} 可控变体`,
          relevance: [{
            workId: sample.workId,
            grade: 3,
            note: "由权威样本生成的可控上传变体",
          }],
          acceptance: { expectedWorkId: sample.workId },
          repeatCount: 1,
        }));
      }
    }
  }

  if (suites.includes("human")) {
    for (const query of dataset.humanQueries) {
      const outputPath = `${stagingDirectory}/inputs/${query.id}.jpg`;
      await prepareHumanImage(query.sourcePath, outputPath);
      cases.push(await caseFromPath({
        id: query.id,
        suite: "human",
        inputPath: outputPath,
        sourcePath: query.sourcePath,
        reportImagePath: `inputs/${basename(outputPath)}`,
        description: query.description,
        expectedAnalysis: query.expectedAnalysis,
        relevance: query.relevance,
        acceptance: query.acceptance,
        repeatCount: query.repeatCount,
      }));
    }
  }

  if (suites.includes("unrelated")) {
    for (const unrelated of dataset.unrelatedQueries) {
      const outputPath = `${stagingDirectory}/inputs/${unrelated.id}.png`;
      await generateUnrelated(unrelated.generator, outputPath);
      cases.push(await caseFromPath({
        id: unrelated.id,
        suite: "unrelated",
        inputPath: outputPath,
        sourcePath: `generated:${unrelated.generator}`,
        reportImagePath: `inputs/${basename(outputPath)}`,
        description: "与馆藏内容无关的合成图，用于检查虚假高置信度",
        relevance: [],
        acceptance: { requireLowConfidence: true },
        repeatCount: 1,
      }));
    }
  }
  return { cases, catalog, dataset };
}

function copyUsage(usage: ProviderUsage) {
  return { ...usage };
}

function usageDelta(after: ProviderUsage, before: ProviderUsage): ProviderUsage {
  return {
    analysisCalls: after.analysisCalls - before.analysisCalls,
    embeddingCalls: after.embeddingCalls - before.embeddingCalls,
    rerankCalls: after.rerankCalls - before.rerankCalls,
    rerankCandidates: after.rerankCandidates - before.rerankCandidates,
    analysisLatencyMs: after.analysisLatencyMs - before.analysisLatencyMs,
    embeddingLatencyMs: after.embeddingLatencyMs - before.embeddingLatencyMs,
    rerankLatencyMs: after.rerankLatencyMs - before.rerankLatencyMs,
  };
}

function addUsage(left: ProviderUsage, right: ProviderUsage): ProviderUsage {
  return {
    analysisCalls: left.analysisCalls + right.analysisCalls,
    embeddingCalls: left.embeddingCalls + right.embeddingCalls,
    rerankCalls: left.rerankCalls + right.rerankCalls,
    rerankCandidates: left.rerankCandidates + right.rerankCandidates,
    analysisLatencyMs: left.analysisLatencyMs + right.analysisLatencyMs,
    embeddingLatencyMs: left.embeddingLatencyMs + right.embeddingLatencyMs,
    rerankLatencyMs: left.rerankLatencyMs + right.rerankLatencyMs,
  };
}

function instrumentProviders(providers: AiProviders) {
  const usage = emptyProviderUsage();
  return {
    usage,
    providers: {
      analysis: {
        async analyzeImage(image, signal) {
          const startedAt = performance.now();
          usage.analysisCalls += 1;
          try {
            return await providers.analysis.analyzeImage(image, signal);
          } finally {
            usage.analysisLatencyMs += performance.now() - startedAt;
          }
        },
      },
      embedding: {
        async embedImage(image, signal) {
          const startedAt = performance.now();
          usage.embeddingCalls += 1;
          try {
            return await providers.embedding.embedImage(image, signal);
          } finally {
            usage.embeddingLatencyMs += performance.now() - startedAt;
          }
        },
      },
      rerank: {
        async rerankImages(query, candidates, signal) {
          const startedAt = performance.now();
          usage.rerankCalls += 1;
          usage.rerankCandidates += candidates.length;
          try {
            return await providers.rerank.rerankImages(query, candidates, signal);
          } finally {
            usage.rerankLatencyMs += performance.now() - startedAt;
          }
        },
      },
    } satisfies AiProviders,
  };
}

async function runCase(
  definition: EvaluationCase,
  catalog: Awaited<ReturnType<typeof loadCatalog>>,
  index: Awaited<ReturnType<typeof loadValidatedAiIndex>>,
  providers: AiProviders,
  usage: ProviderUsage,
) {
  const observations: EvaluationObservation[] = [];
  for (let repeat = 0; repeat < definition.repeatCount; repeat += 1) {
    const before = copyUsage(usage);
    const startedAt = performance.now();
    try {
      const query = await imageInputFromPath(resolve(definition.inputPath));
      const result = await matchRecommendations({
        query,
        libraryWorkIds: catalog.works.map((work) => work.workId),
        catalog,
        index,
        providers,
      });
      observations.push({
        result,
        latencyMs: performance.now() - startedAt,
        usage: usageDelta(usage, before),
      });
    } catch (error) {
      observations.push({
        latencyMs: performance.now() - startedAt,
        usage: usageDelta(usage, before),
        error: error instanceof Error ? error.message : "未知评测错误",
      });
    }
  }
  return scoreEvaluationCase(definition, observations);
}

function configuredCost(
  usage: ProviderUsage,
) {
  const names = [
    "AI_EVAL_ANALYSIS_COST_CNY_PER_CALL",
    "AI_EVAL_EMBEDDING_COST_CNY_PER_CALL",
    "AI_EVAL_RERANK_COST_CNY_PER_CALL",
  ] as const;
  const rates = names.map((name) => {
    const raw = process.env[name]?.trim();
    if (!raw) return null;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`${name} 必须是非负数字`);
    }
    return value;
  });
  if (rates.some((rate) => rate === null)) {
    return {
      estimatedCostCny: null,
      costNote: `未同时配置 ${names.join("、")}，不伪造费用估算。`,
    };
  }
  return {
    estimatedCostCny:
      usage.analysisCalls * rates[0]! +
      usage.embeddingCalls * rates[1]! +
      usage.rerankCalls * rates[2]!,
    costNote: "费用按环境变量提供的单次调用估值计算，不代表供应商最终账单。",
  };
}

async function currentGitCommit() {
  try {
    const { stdout } = await execFileAsync("git", ["rev-parse", "HEAD"], {
      cwd: process.cwd(),
    });
    return stdout.trim();
  } catch {
    return "unknown";
  }
}

await loadLocalEnv();
const suites = selectedSuites();
const id = runId();
const resumeId = resumeRunId();
if (resumeId === id) {
  throw new Error("--run-id 必须与 --resume-from 不同，评测报告禁止覆盖");
}
const finalDirectory = resolve("artifacts", "ai-evaluation", id);
const stagingDirectory = await prepareEvaluationOutput(finalDirectory);
const { cases, catalog, dataset } = await buildEvaluationCases(
  suites,
  stagingDirectory,
);
const config = getAiConfig();
const index = await loadValidatedAiIndex(config, catalog);
const instrumented = instrumentProviders(createAiProviders(config));
const datasetBytes = await readFile(resolve(datasetPath));
const configuration: EvaluationReport["configuration"] = {
  gitCommit: await currentGitCommit(),
  catalogVersion: catalog.version,
  catalogGeneratedAt: catalog.generatedAt,
  indexVersion: index.version,
  indexGeneratedAt: index.generatedAt,
  analysisSchemaVersion: index.analysisSchemaVersion,
  analysisPromptVersion: index.analysisPromptVersion,
  analysisModel: config.analysisModel,
  embeddingModel: config.embeddingModel,
  embeddingDimension: config.embeddingDimension,
  rerankModel: config.rerankModel,
  scoreFormula: "0.30 × subject/style + 0.20 × theme/outfit + 0.20 × scene/event + 0.15 × visual tone + 0.15 × mood；image vector only prefilters Top 12 works",
  selectedSuites: suites,
};
const datasetIdentity: EvaluationReport["dataset"] = {
  id: dataset.datasetId,
  version: dataset.version,
  sha256: sha256(datasetBytes),
  unjudgedPolicy: dataset.unjudgedPolicy,
};
let resumeReport: EvaluationReport | null = null;
let reusable = new Map<string, EvaluationCaseResult>();
if (resumeId) {
  resumeReport = JSON.parse(
    await readFile(
      resolve("artifacts", "ai-evaluation", resumeId, "summary.json"),
      "utf8",
    ),
  ) as EvaluationReport;
  reusable = selectReusableEvaluationResults(resumeReport, {
    dataset: datasetIdentity,
    configuration,
    cases,
  });
  console.log(`续跑复用 ${reusable.size}/${cases.length} 个已成功用例`);
}
const results: EvaluationCaseResult[] = [];

for (const [caseIndex, definition] of cases.entries()) {
  const previous = reusable.get(definition.id);
  const result = previous
    ? { ...previous, reportImagePath: definition.reportImagePath }
    : await runCase(
      definition,
      catalog,
      index,
      instrumented.providers,
      instrumented.usage,
    );
  results.push(result);
  console.log(
    `评测 ${caseIndex + 1}/${cases.length} · ${definition.id} · ${
      previous ? "复用" : result.passed ? "通过" : "未通过"
    }`,
  );
}

const usage = resumeReport
  ? addUsage(resumeReport.providerUsage, instrumented.usage)
  : totalProviderUsage(results);
const cost = configuredCost(usage);
const bySuite = Object.fromEntries(
  suites.map((suite) => [
    suite,
    aggregateEvaluationResults(results.filter((result) => result.suite === suite)),
  ]),
);
const report: EvaluationReport = {
  schemaVersion: 1,
  runId: id,
  generatedAt: new Date().toISOString(),
  dataset: datasetIdentity,
  configuration: {
    ...configuration,
    resumedFromRunId: resumeReport?.runId,
    reusedCaseCount: resumeReport ? reusable.size : undefined,
    rerunCaseCount: resumeReport ? cases.length - reusable.size : undefined,
  },
  providerUsage: { ...usage, ...cost },
  summary: {
    overall: aggregateEvaluationResults(results),
    bySuite,
  },
  cases: results,
};

await finalizeEvaluationReport(
  report,
  stagingDirectory,
  finalDirectory,
);
console.log(`评测报告已生成：${finalDirectory}/report.html`);
