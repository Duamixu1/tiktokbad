import {
  mkdir,
  rename,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname } from "node:path";

import {
  EVALUATION_SUITES,
  emptyProviderUsage,
} from "./evaluation.ts";
import type {
  AggregateMetrics,
  EvaluationCase,
  EvaluationCaseResult,
  EvaluationSuite,
  ProviderUsage,
} from "./evaluation.ts";

export type EvaluationReport = {
  schemaVersion: 1;
  runId: string;
  generatedAt: string;
  dataset: {
    id: string;
    version: number;
    sha256: string;
    unjudgedPolicy: "unjudged";
  };
  configuration: {
    gitCommit: string;
    catalogVersion: number;
    catalogGeneratedAt: string;
    indexVersion: number;
    indexGeneratedAt: string;
    analysisSchemaVersion: string;
    analysisPromptVersion: string;
    analysisModel: string;
    embeddingModel: string;
    embeddingDimension: number;
    rerankModel: string;
    scoreFormula: string;
    selectedSuites: EvaluationSuite[];
    resumedFromRunId?: string;
    reusedCaseCount?: number;
    rerunCaseCount?: number;
  };
  providerUsage: ProviderUsage & {
    estimatedCostCny: number | null;
    costNote: string;
  };
  summary: {
    overall: AggregateMetrics;
    bySuite: Partial<Record<EvaluationSuite, AggregateMetrics>>;
  };
  cases: EvaluationCaseResult[];
};

const resumeConfigurationKeys = [
  "catalogVersion",
  "catalogGeneratedAt",
  "indexVersion",
  "indexGeneratedAt",
  "analysisSchemaVersion",
  "analysisPromptVersion",
  "analysisModel",
  "embeddingModel",
  "embeddingDimension",
  "rerankModel",
  "scoreFormula",
] as const;

export function selectReusableEvaluationResults(
  report: EvaluationReport,
  expected: {
    dataset: EvaluationReport["dataset"];
    configuration: EvaluationReport["configuration"];
    cases: EvaluationCase[];
  },
) {
  if (report.schemaVersion !== 1) {
    throw new Error(`续跑报告版本不兼容：${report.schemaVersion}`);
  }
  if (JSON.stringify(report.dataset) !== JSON.stringify(expected.dataset)) {
    throw new Error("续跑报告的评测数据集与当前运行不一致");
  }
  for (const key of resumeConfigurationKeys) {
    if (report.configuration[key] !== expected.configuration[key]) {
      throw new Error(`续跑报告配置不一致：${key}`);
    }
  }
  if (
    JSON.stringify(report.configuration.selectedSuites) !==
      JSON.stringify(expected.configuration.selectedSuites)
  ) {
    throw new Error("续跑报告的评测套件与当前运行不一致");
  }

  const previousById = new Map(
    report.cases.map((result) => [result.id, result] as const),
  );
  if (
    previousById.size !== report.cases.length ||
    previousById.size !== expected.cases.length
  ) {
    throw new Error("续跑报告的用例集合与当前运行不一致");
  }

  const reusable = new Map<string, EvaluationCaseResult>();
  for (const definition of expected.cases) {
    const previous = previousById.get(definition.id);
    if (
      !previous ||
      previous.suite !== definition.suite ||
      previous.sourcePath !== definition.sourcePath ||
      previous.querySha256 !== definition.querySha256
    ) {
      throw new Error(`续跑用例不一致：${definition.id}`);
    }
    if (
      !previous.error &&
      previous.successfulAttemptCount === definition.repeatCount &&
      previous.attemptCount === definition.repeatCount
    ) {
      reusable.set(definition.id, previous);
    }
  }
  return reusable;
}

function escapeHtml(value: unknown) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function percentage(value: number | null) {
  return value === null ? "—" : `${(value * 100).toFixed(1)}%`;
}

function milliseconds(value: number | null) {
  return value === null ? "—" : `${Math.round(value)} ms`;
}

function csvCell(value: unknown) {
  const text = value === undefined || value === null ? "" : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

function rankingsCsv(report: EvaluationReport) {
  const rows = [[
    "run_id",
    "case_id",
    "suite",
    "rank",
    "work_id",
    "matched_sample_id",
    "match_score",
    "retrieval",
    "subject_style",
    "theme_outfit",
    "scene_event",
    "visual_tone",
    "mood",
    "relevance_grade",
    "relevance_note",
    "reason",
  ]];
  for (const result of report.cases) {
    for (const item of result.rankings) {
      rows.push([
        report.runId,
        result.id,
        result.suite,
        String(item.rank),
        item.workId,
        item.matchedSampleId,
        String(item.matchScore),
        String(item.breakdown.retrieval),
        String(item.breakdown.subjectStyle),
        String(item.breakdown.themeOutfit),
        String(item.breakdown.sceneEvent),
        String(item.breakdown.visualTone),
        String(item.breakdown.mood),
        item.relevanceGrade === null ? "" : String(item.relevanceGrade),
        item.relevanceNote || "",
        item.reason,
      ]);
    }
  }
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function metricRows(metrics: AggregateMetrics) {
  return [
    ["用例", `${metrics.passedCount}/${metrics.caseCount}`],
    ["通过率", percentage(metrics.passRate)],
    ["Recall@1", percentage(metrics.recallAt1)],
    ["Recall@3", percentage(metrics.recallAt3)],
    ["Recall@5", percentage(metrics.recallAt5)],
    ["MRR", percentage(metrics.mrr)],
    ["NDCG@5（已标注）", percentage(metrics.ndcgAt5)],
    ["事件概念准确率", percentage(metrics.eventConceptAccuracy)],
    ["主情绪准确率", percentage(metrics.primaryMoodAccuracy)],
    ["情绪 Top 2 准确率", percentage(metrics.topTwoMoodAccuracy)],
    ["重复 Top 1 一致率", percentage(metrics.repeatTop1AgreementRate)],
    ["重复 Top 5 Jaccard", percentage(metrics.repeatTop5Jaccard)],
    ["平均延迟", milliseconds(metrics.averageLatencyMs)],
    ["请求错误率", percentage(metrics.requestErrorRate)],
  ];
}

function htmlReport(report: EvaluationReport) {
  const suites = EVALUATION_SUITES
    .filter((suite) => report.summary.bySuite[suite])
    .map((suite) => {
      const metrics = report.summary.bySuite[suite]!;
      return `
        <section class="panel">
          <h3>${escapeHtml(suite)}</h3>
          <dl class="metrics">
            ${metricRows(metrics).map(([label, value]) =>
              `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`
            ).join("")}
          </dl>
        </section>`;
    }).join("");

  const cases = report.cases.map((result) => {
    const analysis = result.analysis;
    const moodScores = analysis
      ? Object.entries(analysis.mood.scores)
        .map(([category, score]) =>
          `<li><span>${escapeHtml(category)}</span><b>${Math.round(score * 100)}</b></li>`
        ).join("")
      : "";
    const rankings = result.rankings.map((item) => `
      <tr class="${item.relevanceGrade ? "judged" : ""}">
        <td>${item.rank}</td>
        <td>${escapeHtml(item.workId)}</td>
        <td>${item.matchScore}</td>
        <td>${item.breakdown.retrieval}</td>
        <td>${item.breakdown.subjectStyle}</td>
        <td>${item.breakdown.themeOutfit}</td>
        <td>${item.breakdown.sceneEvent}</td>
        <td>${item.breakdown.visualTone}</td>
        <td>${item.breakdown.mood}</td>
        <td>${item.relevanceGrade === null ? "未标注" : item.relevanceGrade}</td>
        <td>${escapeHtml(item.reason)}</td>
      </tr>`).join("");
    return `
      <article class="case ${result.passed ? "pass" : "fail"}">
        <header>
          <div>
            <span class="badge">${escapeHtml(result.suite)}</span>
            <h2>${escapeHtml(result.id)}</h2>
            <p>${escapeHtml(result.description)}</p>
          </div>
          <strong>${result.passed ? "通过" : "未通过"}</strong>
        </header>
        <div class="case-grid">
          <div>
            ${result.reportImagePath
              ? `<img class="query" src="${escapeHtml(result.reportImagePath)}" alt="${escapeHtml(result.id)}">`
              : ""}
            <p class="path">${escapeHtml(result.sourcePath)}</p>
            <p class="hash">SHA-256 ${escapeHtml(result.querySha256)}</p>
          </div>
          <div>
            <h3>验收</h3>
            <ul class="checks">
              ${result.checks.map((check) =>
                `<li class="${check.passed ? "ok" : "bad"}"><b>${check.passed ? "✓" : "×"} ${escapeHtml(check.name)}</b><span>${escapeHtml(check.detail)}</span></li>`
              ).join("")}
            </ul>
            ${result.error ? `<p class="error">${escapeHtml(result.error)}</p>` : ""}
          </div>
          <div>
            <h3>画面分析</h3>
            ${analysis
              ? `<p><b>${escapeHtml(analysis.semantics.eventLabel)}</b> · 主情绪 ${escapeHtml(analysis.mood.primary)}</p>
                 <p>${escapeHtml(analysis.summary)}</p>
                 <p>证据：${escapeHtml(analysis.evidence.join("、"))}</p>
                 <ul class="moods">${moodScores}</ul>`
              : "<p>无成功分析</p>"}
          </div>
        </div>
        <details>
          <summary>全部候选排名（${result.rankings.length}）</summary>
          <div class="table-wrap">
            <table>
              <thead><tr><th>排名</th><th>作品</th><th>总分</th><th>召回</th><th>主体/画风</th><th>题材/服装</th><th>场景/事件</th><th>视觉调性</th><th>情绪</th><th>人工相关度</th><th>理由</th></tr></thead>
              <tbody>${rankings}</tbody>
            </table>
          </div>
        </details>
      </article>`;
  }).join("");

  const overall = report.summary.overall;
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>AI 匹配评测 · ${escapeHtml(report.runId)}</title>
  <style>
    :root{color-scheme:dark;--bg:#0b0e14;--panel:#141925;--line:#283044;--text:#eef2ff;--muted:#99a4bd;--ok:#55d99b;--bad:#ff7185;--accent:#8ab4ff}
    *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.55 ui-sans-serif,system-ui,-apple-system,sans-serif}
    main{width:min(1320px,calc(100% - 32px));margin:32px auto 80px}h1,h2,h3,p{margin-top:0}h1{font-size:32px}.muted,.path,.hash{color:var(--muted)}
    .overview,.suite-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;margin:20px 0}.panel,.case{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:18px}
    .metrics{margin:0}.metrics div{display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px solid #20273a}.metrics dt{color:var(--muted)}.metrics dd{margin:0;font-weight:700}
    .case{margin-top:18px;border-left:4px solid var(--ok)}.case.fail{border-left-color:var(--bad)}.case header{display:flex;justify-content:space-between;gap:20px}.case header strong{color:var(--ok);font-size:18px}.case.fail header strong{color:var(--bad)}
    .badge{display:inline-block;padding:2px 8px;border-radius:99px;background:#25304b;color:#b9ceff;margin-bottom:8px}.case-grid{display:grid;grid-template-columns:minmax(180px,260px) 1fr 1fr;gap:20px}.query{display:block;width:100%;max-height:340px;object-fit:contain;background:#080a0f;border-radius:10px}.path,.hash{font-size:12px;overflow-wrap:anywhere}
    .checks,.moods{list-style:none;padding:0;margin:0}.checks li{display:flex;flex-direction:column;padding:7px 0;border-bottom:1px solid #20273a}.checks li span{color:var(--muted)}.checks .ok b{color:var(--ok)}.checks .bad b,.error{color:var(--bad)}
    .moods li{display:flex;justify-content:space-between;padding:3px 0}.moods span{color:var(--muted)}details{margin-top:16px}summary{cursor:pointer;color:var(--accent)}.table-wrap{overflow:auto;margin-top:10px}table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{text-align:left;padding:8px;border-bottom:1px solid var(--line)}th{color:var(--muted)}tr.judged{background:#18243a}
    code{color:#c9d8ff}@media(max-width:820px){.case-grid{grid-template-columns:1fr}.case header{align-items:flex-start}}
  </style>
</head>
<body><main>
  <h1>AI 匹配评测</h1>
  <p class="muted">运行 ${escapeHtml(report.runId)} · ${escapeHtml(report.generatedAt)} · 数据集 ${escapeHtml(report.dataset.id)} · Git ${escapeHtml(report.configuration.gitCommit)}</p>
  <div class="overview">
    ${metricRows(overall).map(([label, value]) =>
      `<section class="panel"><span class="muted">${escapeHtml(label)}</span><h2>${escapeHtml(value)}</h2></section>`
    ).join("")}
  </div>
  <h2>分组指标</h2>
  <div class="suite-grid">${suites}</div>
  <section class="panel">
    <h2>运行配置</h2>
    <p>分析：<code>${escapeHtml(report.configuration.analysisModel)}</code> · 向量：<code>${escapeHtml(report.configuration.embeddingModel)}</code> (${report.configuration.embeddingDimension} 维) · 精排：<code>${escapeHtml(report.configuration.rerankModel)}</code></p>
    <p>索引 v${report.configuration.indexVersion} · 分析结构 ${escapeHtml(report.configuration.analysisSchemaVersion)} · 提示词 ${escapeHtml(report.configuration.analysisPromptVersion)}</p>
    <p>${escapeHtml(report.configuration.scoreFormula)}</p>
    ${report.configuration.resumedFromRunId
      ? `<p>续跑自 <code>${escapeHtml(report.configuration.resumedFromRunId)}</code>：复用 ${report.configuration.reusedCaseCount} 个成功用例，补跑 ${report.configuration.rerunCaseCount} 个用例。</p>`
      : ""}
    <p>调用：分析 ${report.providerUsage.analysisCalls}、向量 ${report.providerUsage.embeddingCalls}、精排 ${report.providerUsage.rerankCalls}（${report.providerUsage.rerankCandidates} 个候选）；估算费用 ${report.providerUsage.estimatedCostCny === null ? "未配置" : `¥${report.providerUsage.estimatedCostCny.toFixed(4)}`}</p>
    <p class="muted">${escapeHtml(report.providerUsage.costNote)}</p>
  </section>
  <h2>逐用例结果</h2>
  ${cases}
</main></body></html>`;
}

export function totalProviderUsage(cases: EvaluationCaseResult[]) {
  return cases.reduce<ProviderUsage>(
    (sum, result) => ({
      analysisCalls: sum.analysisCalls + result.usage.analysisCalls,
      embeddingCalls: sum.embeddingCalls + result.usage.embeddingCalls,
      rerankCalls: sum.rerankCalls + result.usage.rerankCalls,
      rerankCandidates: sum.rerankCandidates + result.usage.rerankCandidates,
      analysisLatencyMs: sum.analysisLatencyMs + result.usage.analysisLatencyMs,
      embeddingLatencyMs: sum.embeddingLatencyMs + result.usage.embeddingLatencyMs,
      rerankLatencyMs: sum.rerankLatencyMs + result.usage.rerankLatencyMs,
    }),
    emptyProviderUsage(),
  );
}

export async function prepareEvaluationOutput(finalDirectory: string) {
  try {
    await stat(finalDirectory);
    throw new Error(`评测输出已存在，禁止覆盖：${finalDirectory}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await mkdir(dirname(finalDirectory), { recursive: true });
  const stagingDirectory = `${finalDirectory}.tmp-${process.pid}`;
  await mkdir(`${stagingDirectory}/inputs`, { recursive: true });
  return stagingDirectory;
}

export async function finalizeEvaluationReport(
  report: EvaluationReport,
  stagingDirectory: string,
  finalDirectory: string,
) {
  await Promise.all([
    writeFile(
      `${stagingDirectory}/summary.json`,
      `${JSON.stringify(report, null, 2)}\n`,
      { mode: 0o600 },
    ),
    writeFile(
      `${stagingDirectory}/rankings.csv`,
      rankingsCsv(report),
      { mode: 0o600 },
    ),
    writeFile(
      `${stagingDirectory}/report.html`,
      htmlReport(report),
      { mode: 0o600 },
    ),
  ]);
  await rename(stagingDirectory, finalDirectory);
}
