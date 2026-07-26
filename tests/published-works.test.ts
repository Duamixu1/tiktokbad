import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPublishedWorkFfmpegArgs,
  PublishedWorkError,
  resolvePublishedWorkAudio,
} from "../lib/published-works.ts";

test("resolves only known catalog work audio paths", () => {
  assert.match(
    resolvePublishedWorkAudio("work-001"),
    /public[/\\]media[/\\]catalog[/\\]work-001[/\\]audio\.m4a$/,
  );
  assert.throws(
    () => resolvePublishedWorkAudio("../work-001"),
    (error) => error instanceof PublishedWorkError && error.code === "UNKNOWN_WORK",
  );
  assert.throws(
    () => resolvePublishedWorkAudio("work-999"),
    (error) => error instanceof PublishedWorkError && error.code === "UNKNOWN_WORK",
  );
});

test("builds a static vertical H.264 MP4 command with the selected catalog audio", () => {
  const args = buildPublishedWorkFfmpegArgs(
    "/tmp/photo.jpg",
    "/app/public/media/catalog/work-001/audio.m4a",
    "/tmp/published.mp4",
  );
  assert.deepEqual(args.slice(-2), ["+faststart", "/tmp/published.mp4"]);
  assert.ok(args.includes("/tmp/photo.jpg"));
  assert.ok(args.includes("/app/public/media/catalog/work-001/audio.m4a"));
  assert.ok(args.includes("libx264"));
  assert.ok(args.includes("copy"));
  assert.ok(args.includes("-shortest"));
  assert.ok(args.includes("scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,format=yuv420p"));
});
