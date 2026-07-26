import assert from "node:assert/strict";
import test from "node:test";

import { getAiConfig, AiConfigError } from "../lib/ai/config.ts";
import { validateAiIndex } from "../lib/ai/index-store.ts";
import { matchRecommendations } from "../lib/ai/matcher.ts";
import {
  createDashScopeProviders,
  parseSceneAnalysis,
  AiProviderError,
} from "../lib/ai/providers/dashscope.ts";
import type {
  AiIndex,
  AiProviders,
  ImageInput,
  MediaCatalog,
  SceneAnalysis,
} from "../lib/ai/types.ts";

const analysis: SceneAnalysis = {
  semantics: {
    event: "indoor_portrait",
    eventLabel: "室内人像",
    subjects: ["青年"],
    scene: ["室内"],
    objects: [],
    lighting: ["柔光"],
  },
  mood: {
    primary: "温柔治愈",
    secondary: ["清冷高级"],
    scores: {
      "阳光青春": 0.3,
      "温柔治愈": 0.8,
      "甜美元气": 0.2,
      "浪漫松弛": 0.5,
      "清冷高级": 0.6,
      "怀旧伤感": 0.2,
      "酷燃热血": 0.1,
    },
  },
  evidence: ["室内青年人像", "柔和侧光"],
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
const landscapeAnalysis: SceneAnalysis = {
  semantics: {
    event: "city_night",
    eventLabel: "城市夜景",
    subjects: ["城市"],
    scene: ["室外", "夜晚"],
    objects: ["建筑"],
    lighting: ["城市灯光", "低明度"],
  },
  mood: {
    primary: "清冷高级",
    secondary: ["怀旧伤感"],
    scores: {
      "阳光青春": 0.1,
      "温柔治愈": 0.2,
      "甜美元气": 0.05,
      "浪漫松弛": 0.2,
      "清冷高级": 0.9,
      "怀旧伤感": 0.6,
      "酷燃热血": 0.2,
    },
  },
  evidence: ["夜晚城市建筑", "低明度冷色灯光"],
};

const index: AiIndex = {
  version: 3,
  catalogVersion: 3,
  catalogGeneratedAt: "catalog-time",
  samplingConfigHash: "catalog-sampling",
  generatedAt: "index-time",
  analysisModel: "analysis",
  analysisSchemaVersion: "scene-analysis-v2",
  analysisPromptVersion: "dashscope-scene-analysis-prompt-v6",
  embeddingModel: "embedding",
  dimension: 2,
  samples: [
    {
      sampleId: "sample-1a",
      workId: "work-001",
      assetPath: "sample-1a.jpg",
      sha256: "a",
      vector: [1, 0],
      profile: analysis,
    },
    {
      sampleId: "sample-1b",
      workId: "work-001",
      assetPath: "sample-1b.jpg",
      sha256: "b",
      vector: [0.9, 0.1],
      profile: analysis,
    },
    {
      sampleId: "sample-2a",
      workId: "work-002",
      assetPath: "sample-2a.jpg",
      sha256: "c",
      vector: [0, 1],
      profile: landscapeAnalysis,
    },
  ],
  works: [
    {
      workId: "work-001",
      samplingConfigHash: "sampling-1",
      primarySampleId: "sample-1a",
      primarySampleSha256: "primary-a",
      sampleIds: ["sample-1a", "sample-1b"],
    },
    {
      workId: "work-002",
      samplingConfigHash: "sampling-2",
      primarySampleId: "sample-2a",
      primarySampleSha256: "primary-b",
      sampleIds: ["sample-2a"],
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
  assert.match(result.items[0].reason, /事件相近/);
});

test("keeps low-confidence results without negative fallback copy", async () => {
  const providers = mockProviders();
  providers.embedding.embedImage = async () => [0, 1];
  providers.rerank.rerankImages = async (_image, candidates) =>
    candidates.map((candidate) => ({ id: candidate.id, score: 0 }));

  const result = await matchRecommendations({
    query,
    libraryWorkIds: ["work-001"],
    catalog,
    index,
    providers,
    loadAsset: async () => query,
  });

  assert.equal(result.lowConfidence, true);
  assert.doesNotMatch(result.queryAnalysis.summary, /暂无强相关匹配|相对接近结果/);
});

test("does not dilute a matching full image with unrelated supporting samples", async () => {
  const dilutedIndex: AiIndex = {
    ...index,
    samples: index.samples.map((sample) =>
      sample.sampleId === "sample-1b"
        ? { ...sample, vector: [0, 1] }
        : sample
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
    mood: 100,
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
    mood: 100,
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

test("waits for both initial provider calls before reporting a failure", async () => {
  const providers = mockProviders();
  let embeddingFinished = false;
  providers.analysis.analyzeImage = async () => {
    throw new AiProviderError("analysis failed");
  };
  providers.embedding.embedImage = async () => {
    await Promise.resolve();
    embeddingFinished = true;
    return [1, 0];
  };

  await assert.rejects(
    () =>
      matchRecommendations({
        query,
        libraryWorkIds: ["work-001"],
        catalog,
        index,
        providers,
        loadAsset: async () => query,
      }),
    /analysis failed/,
  );
  assert.equal(embeddingFinished, true);
});

test("reranks all fixed 43 works and 49 samples in one request", async () => {
  const works: MediaCatalog["works"] = Array.from({ length: 43 }, (_, indexPosition) => {
    const number = String(indexPosition + 1).padStart(3, "0");
    const primary = {
      sampleId: `sample-${number}-primary`,
      source: "video" as const,
      role: "primary" as const,
      timestampSeconds: 5,
      assetPath: `sample-${number}-primary.jpg`,
      url: `/sample-${number}-primary.jpg`,
    };
    return {
      workId: `work-${number}`,
      cover: { assetPath: `cover-${number}.jpg`, url: `/cover-${number}.jpg` },
      analysis: {
        contentType: indexPosition < 6 ? "multi_image" as const : "single_image" as const,
        samplingConfigHash: `sampling-${number}`,
        fallback: false,
        samples: indexPosition < 6
          ? [
            primary,
            {
              sampleId: `sample-${number}-supporting`,
              source: "video" as const,
              role: "supporting" as const,
              timestampSeconds: 8,
              assetPath: `sample-${number}-supporting.jpg`,
              url: `/sample-${number}-supporting.jpg`,
            },
          ]
          : [primary],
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
    samples: works.flatMap((work, indexPosition) =>
      work.analysis.samples.map((sample, sampleIndex) => ({
        sampleId: sample.sampleId,
        workId: work.workId,
        assetPath: sample.assetPath,
        sha256: sample.sampleId,
        vector: [1, (indexPosition + sampleIndex + 1) / 100],
        profile: analysis,
      }))
    ),
    works: works.map((work) => ({
      workId: work.workId,
      samplingConfigHash: work.analysis.samplingConfigHash,
      primarySampleId: work.analysis.samples[0].sampleId,
      primarySampleSha256: work.analysis.samples[0].sampleId,
      sampleIds: work.analysis.samples.map((sample) => sample.sampleId),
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
  assert.deepEqual(batchSizes, [49]);
});

test("validates provider configuration and structured scene output", () => {
  assert.throws(
    () => getAiConfig({}, { requireApiKey: true }),
    AiConfigError,
  );
  assert.equal(
    getAiConfig({ DASHSCOPE_API_KEY: "test-key" }).rerankModel,
    "qwen3-vl-flash-2026-01-22",
  );
  assert.throws(
    () =>
      getAiConfig({
        DASHSCOPE_API_KEY: "test-key",
        AI_RERANK_MODEL: "qwen3-vl-rerank",
      }),
    /已停用付费专用精排模型/,
  );
  assert.equal(
    parseSceneAnalysis(analysis).mood.primary,
    "温柔治愈",
  );
  assert.deepEqual(
    parseSceneAnalysis({
      ...analysis,
      semantics: { ...analysis.semantics, lighting: [] },
    }).semantics.lighting,
    [],
  );
  assert.deepEqual(
    parseSceneAnalysis({
      ...analysis,
      semantics: { ...analysis.semantics, subjects: [] },
    }).semantics.subjects,
    [],
  );
  assert.deepEqual(
    parseSceneAnalysis({
      ...analysis,
      semantics: {
        ...analysis.semantics,
        lighting: ["光".repeat(25)],
      },
    }).semantics.lighting,
    ["光".repeat(25)],
  );
  assert.deepEqual(
    parseSceneAnalysis({
      ...analysis,
      evidence: ["证".repeat(80)],
    }).evidence,
    ["证".repeat(80)],
  );
  const missingEvidence = {
    semantics: analysis.semantics,
    mood: analysis.mood,
  };
  assert.throws(
    () => parseSceneAnalysis(missingEvidence),
    AiProviderError,
  );
  assert.throws(
    () => parseSceneAnalysis({
      ...analysis,
      mood: {
        ...analysis.mood,
        scores: { ...analysis.mood.scores, "阳光青春": 1.1 },
      },
    }),
    AiProviderError,
  );
  assert.throws(
    () => parseSceneAnalysis({
      ...analysis,
      mood: {
        ...analysis.mood,
        scores: { ...analysis.mood.scores, "温柔治愈": "0.8" },
      },
    }),
    AiProviderError,
  );
  assert.throws(
    () => parseSceneAnalysis({
      ...analysis,
      mood: { ...analysis.mood, primary: "阳光青春" },
    }),
    /主情绪不是最高分/,
  );
  assert.throws(
    () => parseSceneAnalysis({
      ...analysis,
      mood: { ...analysis.mood, primary: "未知情绪" },
    }),
    AiProviderError,
  );
});

test("repairs one structurally invalid provider response without exposing it", async () => {
  const config = getAiConfig({
    DASHSCOPE_API_KEY: "test-key",
    AI_ANALYSIS_MODEL: "analysis",
    AI_EMBEDDING_MODEL: "embedding",
    AI_EMBEDDING_DIMENSION: "2",
    AI_RERANK_MODEL: "qwen3-vl-flash-2026-01-22",
  });
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    const content = calls === 1
      ? JSON.stringify({
        semantics: analysis.semantics,
        mood: analysis.mood,
      })
      : JSON.stringify({
        ...analysis,
        semantics: { ...analysis.semantics, lighting: "柔光" },
      });
    return new Response(JSON.stringify({
      choices: [{ message: { content } }],
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    const repaired = await createDashScopeProviders(config).analysis.analyzeImage(query);
    assert.equal(calls, 2);
    assert.deepEqual(repaired, analysis);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("surfaces nested OpenAI-compatible DashScope errors", async () => {
  const config = getAiConfig({
    DASHSCOPE_API_KEY: "test-key",
    AI_EMBEDDING_DIMENSION: "2",
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({
      error: {
        message: "Access denied: overdue-payment",
        code: "Arrearage",
      },
    }), {
      status: 400,
      headers: { "content-type": "application/json" },
    })) as typeof fetch;
  try {
    await assert.rejects(
      () => createDashScopeProviders(config).analysis.analyzeImage(query),
      (error) =>
        error instanceof AiProviderError &&
        error.status === 400 &&
        error.message === "Access denied: overdue-payment",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("uses qwen vl chat once and validates every candidate score", async () => {
  const config = getAiConfig({
    DASHSCOPE_API_KEY: "test-key",
    AI_ANALYSIS_MODEL: "analysis",
    AI_EMBEDDING_MODEL: "embedding",
    AI_EMBEDDING_DIMENSION: "2",
    AI_RERANK_MODEL: "qwen3-vl-flash-2026-01-22",
  });
  const originalFetch = globalThis.fetch;
  let requestUrl = "";
  let requestBody: Record<string, unknown> | undefined;
  globalThis.fetch = (async (input, init) => {
    requestUrl = String(input);
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            scores: [
              { id: "candidate-b", score: 0.25 },
              { id: "candidate-a", score: 0.95 },
            ],
          }),
        },
      }],
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    const scores = await createDashScopeProviders(config).rerank.rerankImages(
      query,
      [
        { id: "candidate-a", image: query },
        { id: "candidate-b", image: query },
      ],
    );
    assert.match(requestUrl, /compatible-mode\/v1\/chat\/completions$/);
    assert.equal(requestBody?.model, "qwen3-vl-flash-2026-01-22");
    assert.equal(requestBody?.enable_thinking, false);
    assert.equal(requestBody?.max_tokens, 2048);
    const rerankContent = (
      requestBody?.messages as Array<{
        content: Array<{ type: string; min_pixels?: number; max_pixels?: number }>;
      }>
    )[0].content;
    const rerankImages = rerankContent.filter((item) => item.type === "image_url");
    assert.equal(rerankImages.length, 3);
    assert.ok(rerankImages.every((item) => item.min_pixels === 65_536));
    assert.ok(rerankImages.every((item) => item.max_pixels === 262_144));
    assert.deepEqual(scores, [
      { id: "candidate-b", score: 0.25 },
      { id: "candidate-a", score: 0.95 },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("repairs invalid qwen vl rerank score structure once", async () => {
  const config = getAiConfig({
    DASHSCOPE_API_KEY: "test-key",
    AI_EMBEDDING_DIMENSION: "2",
  });
  const originalFetch = globalThis.fetch;
  const requestBodies: Array<Record<string, unknown>> = [];
  globalThis.fetch = (async (_input, init) => {
    requestBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    const content = requestBodies.length === 1
      ? {
          scores: [
            { id: "candidate-a", score: "0.95" },
            { id: "candidate-b", score: 1.2 },
          ],
        }
      : {
          scores: [
            { id: "candidate-a", score: 0.95 },
            { id: "candidate-b", score: 0.2 },
          ],
        };
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(content) } }],
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    const scores = await createDashScopeProviders(config).rerank.rerankImages(
      query,
      [
        { id: "candidate-a", image: query },
        { id: "candidate-b", image: query },
      ],
    );
    assert.equal(requestBodies.length, 2);
    assert.deepEqual(scores, [
      { id: "candidate-a", score: 0.95 },
      { id: "candidate-b", score: 0.2 },
    ]);
    assert.match(
      JSON.stringify(requestBodies[1]),
      /只修正 JSON 结构、候选 ID 覆盖和 score 数字类型或范围/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("repairs one unambiguous unknown qwen vl candidate id without changing its score", async () => {
  const config = getAiConfig({
    DASHSCOPE_API_KEY: "test-key",
    AI_EMBEDDING_DIMENSION: "2",
  });
  const originalFetch = globalThis.fetch;
  let requestCount = 0;
  globalThis.fetch = (async () => {
    requestCount += 1;
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            scores: [
              { id: "candidate-a", score: 0.95 },
              { id: "candidate-c", score: 0.89 },
            ],
          }),
        },
      }],
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    const scores = await createDashScopeProviders(config).rerank.rerankImages(
      query,
      [
        { id: "candidate-a", image: query },
        { id: "candidate-b", image: query },
      ],
    );
    assert.equal(requestCount, 1);
    assert.deepEqual(scores, [
      { id: "candidate-a", score: 0.95 },
      { id: "candidate-b", score: 0.89 },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects incomplete qwen vl rerank output after one repair", async () => {
  const config = getAiConfig({
    DASHSCOPE_API_KEY: "test-key",
    AI_EMBEDDING_DIMENSION: "2",
  });
  const originalFetch = globalThis.fetch;
  let requestCount = 0;
  globalThis.fetch = (async () => {
    requestCount += 1;
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            scores: [{ id: "candidate-a", score: 0.95 }],
          }),
        },
      }],
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    await assert.rejects(
      () =>
        createDashScopeProviders(config).rerank.rerankImages(
          query,
          [
            { id: "candidate-a", image: query },
            { id: "candidate-b", image: query },
          ],
        ),
      /候选数量不完整/,
    );
    assert.equal(requestCount, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("accepts the corrected photo 2 expected-analysis fixture", () => {
  const graduation = parseSceneAnalysis({
    semantics: {
      event: "graduation_photo",
      eventLabel: "毕业照",
      subjects: ["毕业生", "青年"],
      scene: ["校园"],
      objects: ["学士服", "学位帽"],
      lighting: ["阳光", "明亮"],
    },
    mood: {
      primary: "酷燃热血",
      secondary: ["阳光青春"],
      scores: {
        "阳光青春": 0.78,
        "温柔治愈": 0.24,
        "甜美元气": 0.12,
        "浪漫松弛": 0.14,
        "清冷高级": 0.32,
        "怀旧伤感": 0.16,
        "酷燃热血": 0.91,
      },
    },
    evidence: ["学士服", "单人正面构图", "直视镜头与坚定表情", "强烈明暗"],
  });

  assert.equal(graduation.semantics.eventLabel, "毕业照");
  assert.equal(graduation.mood.primary, "酷燃热血");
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
    /版本不受支持/,
  );
  assert.throws(
    () => validateAiIndex(
      { ...index, analysisSchemaVersion: "scene-analysis-v1" } as unknown as AiIndex,
      catalog,
      config,
    ),
    /画面分析结构已过期/,
  );
  assert.throws(
    () => validateAiIndex(
      { ...index, analysisPromptVersion: "old-prompt" },
      catalog,
      config,
    ),
    /提示词已变化/,
  );
  assert.throws(
    () => validateAiIndex(
      {
        ...index,
        samples: index.samples.map((sample, sampleIndex) =>
          sampleIndex === 0 ? { ...sample, profile: undefined } : sample
        ),
      } as unknown as AiIndex,
      catalog,
      config,
    ),
    /缺少有效样本向量或画面分析/,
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
