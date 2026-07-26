import assert from "node:assert/strict";
import test from "node:test";

import {
  recommendationCacheKey,
  RecommendationResultCache,
} from "../lib/ai/recommendation-cache.ts";
import type {
  AiIndex,
  ImageInput,
  RecommendationResult,
} from "../lib/ai/types.ts";

const query: ImageInput = {
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: "image/jpeg",
};
const index = {
  generatedAt: "index-time",
} as AiIndex;
const result = {
  requestId: "req-first",
  items: [{ workId: "work-001" }],
} as RecommendationResult;

test("uses image, library, index and algorithm identity for stable cache keys", () => {
  const base = {
    query,
    libraryWorkIds: ["work-002", "work-001"],
    index,
    algorithmVersion: "v1",
  };
  assert.equal(
    recommendationCacheKey(base),
    recommendationCacheKey({
      ...base,
      libraryWorkIds: ["work-001", "work-002"],
    }),
  );
  assert.notEqual(
    recommendationCacheKey(base),
    recommendationCacheKey({
      ...base,
      query: { ...query, bytes: new Uint8Array([1, 2, 4]) },
    }),
  );
  assert.notEqual(
    recommendationCacheKey(base),
    recommendationCacheKey({ ...base, algorithmVersion: "v2" }),
  );
});

test("returns the same cached ranking with a fresh request id", () => {
  const cache = new RecommendationResultCache();
  cache.set("same-input", result);
  const first = cache.get("same-input");
  const second = cache.get("same-input");

  assert.deepEqual(first?.items, result.items);
  assert.deepEqual(second?.items, result.items);
  assert.notEqual(first?.requestId, "req-first");
  assert.notEqual(first?.requestId, second?.requestId);
});
