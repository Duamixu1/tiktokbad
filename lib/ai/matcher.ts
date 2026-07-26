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
  MatchDimensionScores,
  MediaCatalog,
  RecommendationResult,
  SceneAnalysis,
} from "./types.ts";

type AssetLoader = (assetPath: string) => Promise<ImageInput>;

const PREFILTER_WORK_LIMIT = 12;
const VECTOR_PREFILTER_WORK_LIMIT = 6;
const PROFILE_PREFILTER_WORK_LIMIT = 6;
export const MATCH_ALGORITHM_VERSION = "hybrid-absolute-v4";
const MATCH_WEIGHTS = {
  subjectStyle: 0.3,
  themeOutfit: 0.2,
  sceneEvent: 0.2,
  visualTone: 0.15,
  mood: 0.15,
} satisfies MatchDimensionScores;

type SampleScore = {
  sampleId: string;
  retrieval: number;
  dimensions: MatchDimensionScores | null;
  final: number;
  profile: SceneAnalysis;
};

type WorkScore = {
  work: CatalogWork;
  samples: SampleScore[];
  retrieval: number;
  profileAffinity: number;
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

function absoluteMatchScore(
  dimensions: MatchDimensionScores,
  ceiling = 1,
) {
  return Math.min(ceiling, clamp01(
    MATCH_WEIGHTS.subjectStyle * dimensions.subjectStyle +
    MATCH_WEIGHTS.themeOutfit * dimensions.themeOutfit +
    MATCH_WEIGHTS.sceneEvent * dimensions.sceneEvent +
    MATCH_WEIGHTS.visualTone * dimensions.visualTone +
    MATCH_WEIGHTS.mood * dimensions.mood,
  ));
}

type ProfileFeatures = {
  crowd: "single" | "group" | "unknown";
  gender: "female" | "male" | "mixed" | "unknown";
  themes: Set<string>;
  scenes: Set<string>;
  aesthetics: Set<string>;
  virtual: boolean;
};

const THEME_PATTERNS = {
  school: /校服|水手服|学生制服|制服风|学院风|格子裙|百褶裙|领结/u,
  graduation: /毕业|学士服|学位帽|绶带/u,
  beach: /海滩|海边|比基尼|泳装/u,
  lolita: /洛丽塔|蕾丝裙|蕾丝连衣裙|蓬蓬裙|荷叶边|玩偶风格/u,
  traditional: /汉服|古风服饰|旗袍|古装|团扇/u,
  formal: /西装|领带|礼服/u,
  sports: /运动|球衣|健身|跑步|登山/u,
} as const;
const SCENE_PATTERNS = {
  greenery: /树林|森林|林荫|草地|草坪|绿植|公园|竹林|树木|绿树/u,
  campus: /校园|教学楼|学校|走廊/u,
  sea: /海滩|海边|海洋|海景|碧海|海上|游艇|海面|海滨/u,
  chineseGarden: /中式园林|江南园林|亭台|古建筑|荷塘|竹廊/u,
  city: /城市|街头|商场|商业空间|高架桥/u,
  mountain: /高山|雪山|远山|山地|草甸/u,
  indoor: /室内|卧室|餐饮环境/u,
} as const;
const AESTHETIC_PATTERNS = {
  eastern: /中式园林|江南园林|亭台|古建筑|古塔|荷塘|竹廊|古装|汉服|旗袍|团扇|雕花窗|绿瓦|飞檐|传统中式/u,
  cute: /甜美|可爱|俏皮|萌系|校服|水手服|洛丽塔|蕾丝|蝴蝶结|玩偶/u,
} as const;
const SPECIFIC_SCENES = new Set([
  "campus",
  "sea",
  "chineseGarden",
  "city",
  "mountain",
  "indoor",
]);

function profileText(profile: SceneAnalysis) {
  return [
    profile.semantics.eventLabel,
    ...profile.semantics.subjects,
    ...profile.semantics.scene,
    ...profile.semantics.objects,
    profile.mood.primary,
    ...profile.mood.secondary,
    ...profile.evidence,
  ].join(" ");
}

function matchingTags(
  text: string,
  patterns: Record<string, RegExp>,
) {
  return new Set(
    Object.entries(patterns)
      .filter(([, pattern]) => pattern.test(text))
      .map(([tag]) => tag),
  );
}

function profileFeatures(profile: SceneAnalysis): ProfileFeatures {
  const subjects = profile.semantics.subjects.join(" ");
  const text = profileText(profile);
  const group = /两名|三名|四名|五名|多人|人群|群体|合影|团体/u.test(subjects);
  const human = /女性|女生|少女|男性|男生|青年|学生|人物|人像/u.test(subjects);
  const female = /女性|女生|少女|女孩|女子/u.test(subjects);
  const male = /男性|男生|男孩|男子/u.test(subjects);
  return {
    crowd: group ? "group" : human ? "single" : "unknown",
    gender: female && male
      ? "mixed"
      : female
        ? "female"
        : male
          ? "male"
          : "unknown",
    themes: matchingTags(text, THEME_PATTERNS),
    scenes: matchingTags(text, SCENE_PATTERNS),
    aesthetics: matchingTags(text, AESTHETIC_PATTERNS),
    virtual: /虚拟|二次元|动漫|动画|插画|玩偶风格/u.test(text),
  };
}

function setIntersects(left: Set<string>, right: Set<string>) {
  return [...left].some((value) => right.has(value));
}

function moodAffinity(query: SceneAnalysis, candidate: SceneAnalysis) {
  const queryScores = Object.values(query.mood.scores);
  const candidateScores = Object.values(candidate.mood.scores);
  const dot = queryScores.reduce(
    (sum, value, index) => sum + value * candidateScores[index],
    0,
  );
  const queryLength = Math.sqrt(
    queryScores.reduce((sum, value) => sum + value * value, 0),
  );
  const candidateLength = Math.sqrt(
    candidateScores.reduce((sum, value) => sum + value * value, 0),
  );
  return queryLength && candidateLength
    ? clamp01(dot / (queryLength * candidateLength))
    : 0;
}

function themesAreAdjacent(left: Set<string>, right: Set<string>) {
  return (
    (left.has("school") && right.has("lolita")) ||
    (left.has("lolita") && right.has("school"))
  );
}

function genderAffinity(left: ProfileFeatures, right: ProfileFeatures) {
  if (left.gender === "unknown" || right.gender === "unknown") return 0.6;
  if (left.gender === "mixed" || right.gender === "mixed") return 0.45;
  return left.gender === right.gender ? 1 : 0.1;
}

function specificScenes(scenes: Set<string>) {
  return new Set([...scenes].filter((scene) => SPECIFIC_SCENES.has(scene)));
}

function sceneConflict(left: ProfileFeatures, right: ProfileFeatures) {
  const leftSpecific = specificScenes(left.scenes);
  const rightSpecific = specificScenes(right.scenes);
  if (leftSpecific.size && rightSpecific.size) {
    return !setIntersects(leftSpecific, rightSpecific);
  }
  return left.scenes.size > 0 &&
    right.scenes.size > 0 &&
    !setIntersects(left.scenes, right.scenes);
}

function profileAffinity(query: SceneAnalysis, candidate: SceneAnalysis) {
  const queryFeatures = profileFeatures(query);
  const candidateFeatures = profileFeatures(candidate);
  const crowd = queryFeatures.crowd === "unknown" ||
      candidateFeatures.crowd === "unknown"
    ? 0.6
    : queryFeatures.crowd === candidateFeatures.crowd
      ? 1
      : 0.05;
  const sameTheme = setIntersects(queryFeatures.themes, candidateFeatures.themes);
  const theme = sameTheme
    ? 1
    : themesAreAdjacent(queryFeatures.themes, candidateFeatures.themes)
      ? 0.8
      : queryFeatures.themes.size && candidateFeatures.themes.size
        ? 0.1
        : 0.45;
  const sameScene = setIntersects(queryFeatures.scenes, candidateFeatures.scenes);
  const scene = !sceneConflict(queryFeatures, candidateFeatures) && sameScene
    ? 1
    : queryFeatures.scenes.size && candidateFeatures.scenes.size
      ? 0.2
      : 0.45;
  const medium = queryFeatures.virtual === candidateFeatures.virtual ? 1 : 0.55;
  const aesthetic = setIntersects(
    queryFeatures.aesthetics,
    candidateFeatures.aesthetics,
  )
    ? 1
    : queryFeatures.aesthetics.size || candidateFeatures.aesthetics.size
      ? 0.2
      : 0.6;
  return clamp01(
    0.15 * crowd +
    0.1 * genderAffinity(queryFeatures, candidateFeatures) +
    0.25 * theme +
    0.2 * scene +
    0.1 * aesthetic +
    0.05 * medium +
    0.15 * moodAffinity(query, candidate),
  );
}

function calibrateDimensions(
  query: SceneAnalysis,
  candidate: SceneAnalysis,
  raw: MatchDimensionScores,
) {
  const queryFeatures = profileFeatures(query);
  const candidateFeatures = profileFeatures(candidate);
  const calibrated = { ...raw };
  let ceiling = 1;

  if (
    queryFeatures.crowd !== "unknown" &&
    candidateFeatures.crowd !== "unknown" &&
    queryFeatures.crowd !== candidateFeatures.crowd
  ) {
    calibrated.subjectStyle = Math.min(calibrated.subjectStyle, 0.45);
    ceiling = Math.min(ceiling, 0.69);
  }

  const conflictingGender = queryFeatures.gender !== "unknown" &&
    candidateFeatures.gender !== "unknown" &&
    queryFeatures.gender !== "mixed" &&
    candidateFeatures.gender !== "mixed" &&
    queryFeatures.gender !== candidateFeatures.gender;
  if (conflictingGender) {
    calibrated.subjectStyle = Math.min(calibrated.subjectStyle, 0.55);
  }

  if (queryFeatures.virtual !== candidateFeatures.virtual) {
    calibrated.subjectStyle = Math.min(calibrated.subjectStyle, 0.72);
  }

  const sameTheme = setIntersects(queryFeatures.themes, candidateFeatures.themes);
  const adjacentTheme = themesAreAdjacent(
    queryFeatures.themes,
    candidateFeatures.themes,
  );
  const conflictingTheme = !sameTheme &&
    !adjacentTheme &&
    queryFeatures.themes.size > 0 &&
    candidateFeatures.themes.size > 0;
  if (adjacentTheme) {
    calibrated.themeOutfit = Math.min(calibrated.themeOutfit, 0.78);
  } else if (conflictingTheme) {
    calibrated.themeOutfit = Math.min(calibrated.themeOutfit, 0.4);
  }

  const conflictingScene = sceneConflict(queryFeatures, candidateFeatures);
  if (conflictingScene) {
    calibrated.sceneEvent = Math.min(calibrated.sceneEvent, 0.5);
  }
  const conflictingAesthetic = queryFeatures.aesthetics.size > 0 &&
    candidateFeatures.aesthetics.size === 0 &&
    (
      candidateFeatures.themes.has("school") ||
      candidateFeatures.themes.has("graduation") ||
      candidateFeatures.scenes.has("sea")
    );
  if (conflictingAesthetic) {
    calibrated.themeOutfit = Math.min(calibrated.themeOutfit, 0.45);
  }
  if (
    (conflictingTheme && conflictingScene) ||
    (conflictingGender && conflictingScene) ||
    conflictingAesthetic ||
    (
      conflictingScene &&
      (
        specificScenes(queryFeatures.scenes).size > 0 ||
        specificScenes(candidateFeatures.scenes).size > 0
      )
    )
  ) {
    ceiling = Math.min(ceiling, 0.69);
  }

  return { dimensions: calibrated, ceiling };
}

function analysisSummary(analysis: SceneAnalysis) {
  const subject = analysis.semantics.event === "unknown"
    ? analysis.semantics.subjects.slice(0, 2).join("、")
    : analysis.semantics.eventLabel;
  const description = subject || "当前画面";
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

async function rerankSelectedWorks(
  query: ImageInput,
  queryAnalysis: SceneAnalysis,
  scores: WorkScore[],
  index: AiIndex,
  providers: AiProviders,
  loadAsset: AssetLoader,
  signal?: AbortSignal,
) {
  const samples = new Map(index.samples.map((sample) => [sample.sampleId, sample]));
  const candidates = await Promise.all(
    scores.flatMap((work) =>
      work.samples.map(async (sampleScore) => {
        const sample = samples.get(sampleScore.sampleId);
        if (!sample) throw new AiMatchError(`${sampleScore.sampleId} 不在 AI 索引中`);
        return {
          id: sampleScore.sampleId,
          image: await loadAsset(sample.assetPath),
          profile: sample.profile,
        };
      }),
    ),
  );
  const reranked = await providers.rerank.rerankImages(
    query,
    candidates,
    signal,
    queryAnalysis,
  );
  const dimensionsBySample = new Map(
    reranked.map((item) => [item.id, item.dimensions]),
  );

  for (const work of scores) {
    for (const sample of work.samples) {
      const dimensions = dimensionsBySample.get(sample.sampleId);
      if (!dimensions) {
        throw new AiMatchError(`精排结果缺少 ${sample.sampleId}`);
      }
      const calibrated = calibrateDimensions(
        queryAnalysis,
        sample.profile,
        dimensions,
      );
      sample.dimensions = calibrated.dimensions;
      sample.final = absoluteMatchScore(
        calibrated.dimensions,
        calibrated.ceiling,
      );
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
    throw new AiMatchError(`音爆馆包含未知作品：${unknownIds.join(", ")}`);
  }
  if (requestedIds.length === 0) {
    throw new AiMatchError("音爆馆暂无收藏作品");
  }

  const analysisTask = providers.analysis.analyzeImage(query, signal).then(
    (value) => ({ status: "fulfilled" as const, value }),
    (reason: unknown) => ({ status: "rejected" as const, reason }),
  );
  const embeddingTask = providers.embedding.embedImage(query, signal).then(
    (value) => ({ status: "fulfilled" as const, value }),
    (reason: unknown) => ({ status: "rejected" as const, reason }),
  );
  const [analysisResult, embeddingResult] = await Promise.all([
    analysisTask,
    embeddingTask,
  ]);
  if (analysisResult.status === "rejected") throw analysisResult.reason;
  if (embeddingResult.status === "rejected") throw embeddingResult.reason;
  const analysis = analysisResult.value;
  const rawQueryVector = embeddingResult.value;
  if (rawQueryVector.length !== index.dimension) {
    throw new AiMatchError("查询向量维度与本地索引不一致");
  }
  const queryVector = unitVector(rawQueryVector);

  const allScores: WorkScore[] = requestedIds.map((workId) => {
    const work = catalogWorks.get(workId)!;
    const indexedWork = indexedWorks.get(workId);
    if (!indexedWork) throw new AiMatchError(`${workId} 不在 AI 索引中`);

    const sampleScores: SampleScore[] = indexedWork.sampleIds.map((sampleId) => {
      const sample = indexedSamples.get(sampleId);
      if (!sample) throw new AiMatchError(`${sampleId} 不在 AI 索引中`);
      return {
        sampleId,
        retrieval: clamp01((cosine(queryVector, sample.vector) + 1) / 2),
        dimensions: null,
        final: 0,
        profile: sample.profile,
      };
    }).sort((left, right) =>
      right.retrieval - left.retrieval || left.sampleId.localeCompare(right.sampleId)
    );
    if (!sampleScores.length) throw new AiMatchError(`${workId} 没有可匹配样本`);

    return {
      work,
      samples: sampleScores,
      retrieval: sampleScores[0].retrieval,
      profileAffinity: Math.max(
        ...sampleScores.map((sample) => profileAffinity(analysis, sample.profile)),
      ),
    };
  });
  const vectorRanked = allScores.toSorted((left, right) =>
    right.retrieval - left.retrieval ||
    left.work.workId.localeCompare(right.work.workId)
  );
  const profileRanked = allScores.toSorted((left, right) =>
    right.profileAffinity - left.profileAffinity ||
    right.retrieval - left.retrieval ||
    left.work.workId.localeCompare(right.work.workId)
  );
  const selectedIds = new Set<string>();
  for (const score of vectorRanked.slice(0, VECTOR_PREFILTER_WORK_LIMIT)) {
    selectedIds.add(score.work.workId);
  }
  for (const score of profileRanked.slice(0, PROFILE_PREFILTER_WORK_LIMIT)) {
    selectedIds.add(score.work.workId);
  }
  for (const score of vectorRanked) {
    if (selectedIds.size >= Math.min(PREFILTER_WORK_LIMIT, allScores.length)) break;
    selectedIds.add(score.work.workId);
  }
  const scores = allScores.filter((score) => selectedIds.has(score.work.workId));

  await rerankSelectedWorks(
    query,
    analysis,
    scores,
    index,
    providers,
    loadAsset,
    signal,
  );

  const ranked = scores.map((score) => {
    const matched = score.samples.toSorted((left, right) =>
      right.final - left.final || left.sampleId.localeCompare(right.sampleId)
    )[0];
    return { ...score, matched };
  }).sort((left, right) =>
    right.matched.final - left.matched.final ||
    left.work.workId.localeCompare(right.work.workId)
  );

  const lowConfidence = ranked[0].matched.final < 0.6;
  const items = ranked.map((score, indexPosition) => {
    const dimensions = score.matched.dimensions!;
    return {
      rank: indexPosition + 1,
      workId: score.work.workId,
      matchedSampleId: score.matched.sampleId,
      matchScore: Math.round(score.matched.final * 100),
      breakdown: {
        retrieval: Math.round(score.matched.retrieval * 100),
        subjectStyle: Math.round(dimensions.subjectStyle * 100),
        themeOutfit: Math.round(dimensions.themeOutfit * 100),
        sceneEvent: Math.round(dimensions.sceneEvent * 100),
        visualTone: Math.round(dimensions.visualTone * 100),
        mood: Math.round(dimensions.mood * 100),
      },
      reason: matchReason(analysis, score.matched.profile),
      coverUrl: score.work.cover.url,
      music: score.work.music,
    };
  });

  return {
    requestId: `req-${randomUUID()}`,
    queryAnalysis: {
      ...analysis,
      summary: analysisSummary(analysis),
    },
    lowConfidence,
    totalLibraryWorks: requestedIds.length,
    returnedCount: items.length,
    items,
  };
}
