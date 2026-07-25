import type { AiConfig } from "./config.ts";
import { createDashScopeProviders } from "./providers/dashscope.ts";

export function createAiProviders(config: AiConfig) {
  return createDashScopeProviders(config);
}

export * from "./config.ts";
export * from "./index-store.ts";
export * from "./matcher.ts";
export * from "./providers/dashscope.ts";
export type * from "./types.ts";
