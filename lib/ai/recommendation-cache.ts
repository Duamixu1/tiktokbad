import { createHash, randomUUID } from "node:crypto";

import type {
  AiIndex,
  ImageInput,
  RecommendationResult,
} from "./types.ts";

const CACHE_MAX_ENTRIES = 32;
const CACHE_TTL_MS = 60 * 60 * 1000;

type CacheEntry = {
  expiresAt: number;
  result: RecommendationResult;
};

export class RecommendationResultCache {
  private readonly entries = new Map<string, CacheEntry>();

  get(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return {
      ...entry.result,
      requestId: `req-${randomUUID()}`,
    };
  }

  set(key: string, result: RecommendationResult) {
    this.entries.delete(key);
    this.entries.set(key, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      result,
    });
    while (this.entries.size > CACHE_MAX_ENTRIES) {
      const oldestKey = this.entries.keys().next().value;
      if (typeof oldestKey !== "string") break;
      this.entries.delete(oldestKey);
    }
  }
}

export function recommendationCacheKey(options: {
  query: ImageInput;
  libraryWorkIds: string[];
  index: AiIndex;
  algorithmVersion: string;
}) {
  const hash = createHash("sha256");
  hash.update(options.query.bytes);
  hash.update("\0");
  hash.update(options.query.mimeType);
  hash.update("\0");
  hash.update([...options.libraryWorkIds].sort().join(","));
  hash.update("\0");
  hash.update(options.index.generatedAt);
  hash.update("\0");
  hash.update(options.algorithmVersion);
  return hash.digest("hex");
}
