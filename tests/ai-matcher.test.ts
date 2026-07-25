import assert from "node:assert/strict";
import test from "node:test";

import { getAiConfig, AiConfigError } from "../lib/ai/config.ts";
import { validateAiIndex } from "../lib/ai/index-store.ts";
import { matchRecommendations } from "../lib/ai/matcher.ts";
import { parseSceneAnalysis, AiProviderError } from "../lib/ai/providers/dashscope.ts";
import type {
  AiIndex,
  AiProviders,
  ImageInput,
  MediaCatalog,
  SceneAnalysis,
} from "../lib/ai/types.ts";

const analysis: SceneAnalysis = {
  subjectType: "portrait",
  subjectLabel: "室内人像",
  setting: "indoor",
  time: "day",
  environment: "city",
  closeUp: true,
  atmosphere: {
    warm: 0.8,
    bright: 0.7,
    active: 0.3,
    cinematic: 0.6,
    modern: 0.7,
  },
};
const query: ImageInput = {
  bytes: new Uint8Array([9]),
  mimeType: "image/jpeg",
};
const catalog: MediaCatalog = {
  version: 3,
  generatedAt: "catalog-time",
  samplingConfigHash: "catalog-sampling",
  works: [
    {
      workId: "work-001",
      cover: { assetPath: "cover-1.jpg", url: "/cover-1.jpg" },
      analysis: {
        contentType: "multi_image",
        samplingConfigHash: "sampling-1",
        fallback: false,
        samples: [
          {
            sampleId: "sample-1a",
            source: "image",
            role: "primary",
            path: "sample-1a.jpg",
            assetPath: "sample-1a.jpg",
            url: "/sample-1a.jpg",
          },
          {
            sampleId: "sample-1b",
            source: "image",
            role: "supporting",
            path: "sample-1b.jpg",
            assetPath: "sample-1b.jpg",
            url: "/sample-1b.jpg",
          },
        ],
      },
      music: {
        id: "music-1",
        title: "一号原声",
        artist: "一号",
        durationSeconds: 10,
        previewUrl: "/audio-1.m4a",
      },
    },
    {
      workId: "work-002",
      cover: { assetPath: "cover-2.jpg", url: "/cover-2.jpg" },
      analysis: {
        contentType: "single_image",
        samplingConfigHash: "sampling-2",
        fallback: false,
        samples: [{
          sampleId: "sample-2a",
          source: "video",
          role: "primary",
          timestampSeconds: 5,
          assetPath: "sample-2a.jpg",
          url: "/sample-2a.jpg",
        }],
      },
      music: {
        id: "music-2",
        title: "二号原声",
        artist: "二号",
        durationSeconds: 12,
        previewUrl: "/audio-2.m4a",
      },
    },
  ],
};
const index: AiIndex = {
  version: 2,
  catalogVersion: 3,
  catalogGeneratedAt: "catalog-time",
  samplingConfigHash: "catalog-sampling",
  generatedAt: "index-time",
  analysisModel: "analysis",
  embeddingModel: "embedding",
  dimension: 2,
  samples: [
    {
      sampleId: "sample-1a",
      workId: "work-001",
      assetPath: "sample-1a.jpg",
      sha256: "a",
      vector: [1, 0],
    },
    {
      sampleId: "sample-1b",
      workId: "work-001",
      assetPath: "sample-1b.jpg",
      sha256: "b",
      vector: [0.9, 0.1],
    },
    {
      sampleId: "sample-2a",
      workId: "work-002",
      assetPath: "sample-2a.jpg",
      sha256: "c",
      vector: [0, 1],
    },
  ],
  works: [
    {
      workId: "work-001",
      samplingConfigHash: "sampling-1",
      primarySampleId: "sample-1a",
      primarySampleSha256: "primary-a",
      sampleIds: ["sample-1a", "sample-1b"],
      vector: [1, 0],
      profile: analysis,
    },
    {
      workId: "work-002",
      samplingConfigHash: "sampling-2",
      primarySampleId: "sample-2a",
      primarySampleSha256: "primary-b",
      sampleIds: ["sample-2a"],
      vector: [0, 1],
      profile: {
        ...analysis,
        subjectType: "landscape",
        subjectLabel: "夜景",
        setting: "outdoor",
        time: "night",
        atmosphere: {
          warm: 0.1,
          bright: 0.2,
          active: 0.8,
          cinematic: 0.3,
          modern: 0.5,
        },
      },
    },
  ],
};

function mockProviders(): AiProviders {
  return {
    analysis: { async analyzeImage() { return analysis; } },
    embedding: { async embedImage() { return [1, 0]; } },
    rerank: {
      async rerankImages(_query, candidates) {
        return candidates.map((candidate) => ({
          id: candidate.id,
          score: candidate.id.startsWith("sample-1") ? 0.9 : 0.2,
        }));
      },
    },
  };
}

test("returns every requested work in stable score order", async () => {
  const result = await matchRecommendations({
    query,
    libraryWorkIds: ["work-002", "work-001", "work-002"],
    catalog,
    index,
    providers: mockProviders(),
    loadAsset: async () => query,
  });

  assert.equal(result.totalLibraryWorks, 2);
  assert.equal(result.returnedCount, 2);
  assert.deepEqual(result.items.map((item) => item.workId), ["work-001", "work-002"]);
  assert.equal(result.items[0].matchedSampleId, "sample-1a");
  assert.ok(result.items[0].matchScore > result.items[1].matchScore);
  assert.equal(result.lowConfidence, false);
  assert.match(result.items[0].reason, /主体相近/);
});

test("does not dilute a matching full image with unrelated supporting samples", async () => {
  const dilutedIndex: AiIndex = {
    ...index,
    samples: index.samples.map((sample) =>
      sample.sampleId === "sample-1b"
        ? { ...sample, vector: [0, 1] }
        : sample
    ),
    works: index.works.map((work) =>
      work.workId === "work-001"
        ? { ...work, vector: [0, 1] }
        : work
    ),
  };
  const providers = mockProviders();
  providers.rerank.rerankImages = async (_image, candidates) =>
    candidates.map((candidate) => ({
      id: candidate.id,
      score: candidate.id === "sample-1a" ? 0.9 : 0.1,
    }));

  const result = await matchRecommendations({
    query,
    libraryWorkIds: ["work-001"],
    catalog,
    index: dilutedIndex,
    providers,
    loadAsset: async () => query,
  });

  assert.equal(result.items[0].matchedSampleId, "sample-1a");
  assert.deepEqual(result.items[0].breakdown, {
    visual: 100,
    rerank: 90,
    atmosphere: 100,
  });
  assert.equal(result.items[0].matchScore, 95);
});

test("returns every score component from one best full-image sample", async () => {
  const rerankPreferredIndex: AiIndex = {
    ...index,
    samples: index.samples.map((sample) =>
      sample.sampleId === "sample-1b"
        ? { ...sample, vector: [0.8, 0.6] }
        : sample
    ),
  };
  const providers = mockProviders();
  providers.rerank.rerankImages = async (_image, candidates) =>
    candidates.map((candidate) => ({
      id: candidate.id,
      score: candidate.id === "sample-1b" ? 0.9 : 0.1,
    }));

  const result = await matchRecommendations({
    query,
    libraryWorkIds: ["work-001"],
    catalog,
    index: rerankPreferredIndex,
    providers,
    loadAsset: async () => query,
  });

  assert.equal(result.items[0].matchedSampleId, "sample-1b");
  assert.deepEqual(result.items[0].breakdown, {
    visual: 90,
    rerank: 90,
    atmosphere: 100,
  });
  assert.equal(result.items[0].matchScore, 92);
});

test("rejects unknown library works before provider calls", async () => {
  await assert.rejects(
    matchRecommendations({
      query,
      libraryWorkIds: ["work-999"],
      catalog,
      index,
      providers: mockProviders(),
      loadAsset: async () => query,
    }),
    /未知作品/,
  );
});

test("returns all 43 works and reranks them in four-work batches", async () => {
  const works: MediaCatalog["works"] = Array.from({ length: 43 }, (_, indexPosition) => {
    const number = String(indexPosition + 1).padStart(3, "0");
    return {
      workId: `work-${number}`,
      cover: { assetPath: `cover-${number}.jpg`, url: `/cover-${number}.jpg` },
      analysis: {
        contentType: "single_image" as const,
        samplingConfigHash: `sampling-${number}`,
        fallback: false,
        samples: [{
          sampleId: `sample-${number}`,
          source: "video" as const,
          role: "primary" as const,
          timestampSeconds: 5,
          assetPath: `sample-${number}.jpg`,
          url: `/sample-${number}.jpg`,
        }],
      },
      music: {
        id: `music-${number}`,
        title: `${number}原声`,
        artist: number,
        durationSeconds: 10,
        previewUrl: `/audio-${number}.m4a`,
      },
    };
  });
  const manyCatalog: MediaCatalog = {
    version: 3,
    generatedAt: "catalog-time",
    samplingConfigHash: "catalog-sampling",
    works,
  };
  const manyIndex: AiIndex = {
    ...index,
    samples: works.map((work, indexPosition) => ({
      sampleId: work.analysis.samples[0].sampleId,
      workId: work.workId,
      assetPath: work.analysis.samples[0].assetPath,
      sha256: work.workId,
      vector: [1, (indexPosition + 1) / 100],
    })),
    works: works.map((work, indexPosition) => ({
      workId: work.workId,
      samplingConfigHash: work.analysis.samplingConfigHash,
      primarySampleId: work.analysis.samples[0].sampleId,
      primarySampleSha256: work.workId,
      sampleIds: [work.analysis.samples[0].sampleId],
      vector: [1, (indexPosition + 1) / 100],
      profile: analysis,
    })),
  };
  const batchSizes: number[] = [];
  const providers = mockProviders();
  providers.rerank.rerankImages = async (_image, candidates) => {
    batchSizes.push(candidates.length);
    return candidates.map((candidate) => ({ id: candidate.id, score: 0.8 }));
  };

  const result = await matchRecommendations({
    query,
    libraryWorkIds: works.map((work) => work.workId),
    catalog: manyCatalog,
    index: manyIndex,
    providers,
    loadAsset: async () => query,
  });

  assert.equal(result.returnedCount, 43);
  assert.deepEqual(batchSizes, [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 3]);
});

test("validates provider configuration and structured scene output", () => {
  assert.throws(
    () => getAiConfig({}, { requireApiKey: true }),
    AiConfigError,
  );
  assert.equal(
    parseSceneAnalysis(analysis).subjectLabel,
    "室内人像",
  );
  assert.equal(
    parseSceneAnalysis({
      ...analysis,
      atmosphere: { ...analysis.atmosphere, warm: "80" },
    }).atmosphere.warm,
    0.8,
  );
  assert.throws(
    () => parseSceneAnalysis({ ...analysis, atmosphere: { ...analysis.atmosphere, warm: 101 } }),
    AiProviderError,
  );
});

test("rejects legacy indexes and mismatched sampling configurations", () => {
  const config = getAiConfig({
    AI_ANALYSIS_MODEL: "analysis",
    AI_EMBEDDING_MODEL: "embedding",
    AI_EMBEDDING_DIMENSION: "2",
  }, { requireApiKey: false });

  assert.throws(
    () => validateAiIndex(
      { ...index, version: 1 } as unknown as AiIndex,
      catalog,
      config,
    ),
    /固定抽帧索引/,
  );
  assert.throws(
    () => validateAiIndex(
      { ...index, samplingConfigHash: "stale-sampling" },
      catalog,
      config,
    ),
    /采样配置已变化/,
  );
});
