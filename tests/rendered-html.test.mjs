import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

test("keeps the mobile shell full-screen and the two favorites independent", async () => {
  const [css, page, layout] = await Promise.all([
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(layout, /viewportFit:\s*"cover"/);
  assert.match(css, /@media \(max-width:\s*520px\)/);
  assert.match(css, /\.app-stage\s*\{[^}]*position:\s*fixed;[^}]*inset:\s*0;/s);
  assert.match(css, /\.phone-shell\s*\{[^}]*height:\s*100%;[^}]*min-height:\s*0;/s);
  assert.match(
    css,
    /\.swipe-hint\s*\{[^}]*bottom:\s*calc\(70px \+ env\(safe-area-inset-bottom\)\);[^}]*z-index:\s*6;/s,
  );
  assert.match(page, /favoriteWorkIds:\s*string\[\]/);
  assert.match(page, /libraryWorkIds:\s*string\[\]/);
  assert.match(page, /aria-label=\{isFavorited \? "取消收藏作品" : "收藏作品"\}/);
  assert.match(page, /aria-label=\{isCollected \? "取消收藏到音乐馆" : "收藏到音乐馆"\}/);
  assert.match(css, /\.feed-video,[\s\S]*\.feed-poster\s*\{[^}]*width:\s*100%;[^}]*height:\s*auto;/);
  assert.match(css, /\.feed-media\s*\{[^}]*align-items:\s*center;[^}]*background:\s*#000;/s);
  assert.match(css, /\.feed-scroll\s*\{[^}]*scroll-snap-type:\s*y mandatory;/s);
  assert.match(page, /Math\.abs\(index - activeIndex\) <= 1/);
});

test("uses a real camera and calls the same-origin recommendation route", async () => {
  const [page, client, route] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/recommendations.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/recommendations/route.ts", import.meta.url), "utf8"),
  ]);

  assert.match(page, /navigator\.mediaDevices\.getUserMedia/);
  assert.match(page, /facingMode:\s*\{\s*ideal:\s*facingMode/);
  assert.match(page, /setFacingMode\(\(current\)/);
  assert.match(page, /canvas\.toBlob\(/);
  assert.match(page, /1280\s*\/\s*Math\.max\(width,\s*height\)/);
  assert.match(page, /capture="environment"/);
  assert.equal(page.match(/src: "\/media\/presets\/portrait-placeholder\.jpg"/g)?.length, 3);
  assert.match(page, /正在理解画面/);
  assert.match(page, /automaticRecommendationRequests/);
  assert.match(page, /匹配 \{String\(result\.rank\)\.padStart\(2, "0"\)\}/);
  assert.doesNotMatch(page, /setTimeout\(\(\) => setMode\("results"\)/);
  assert.doesNotMatch(page, /TOP \{result\.rank\}/);
  assert.match(client, /form\.append\("image"/);
  assert.match(client, /form\.append\("libraryWorkIds"/);
  assert.match(client, /fetch\("\/api\/recommendations"/);
  assert.match(route, /MAX_IMAGE_BYTES = 2 \* 1024 \* 1024/);
  assert.match(route, /matchRecommendations/);
  assert.match(route, /loadValidatedAiIndex/);
  assert.doesNotMatch(route, /MATCHING_API_URL|MATCHING_API_KEY|\/v1\/match/);
});

test("uses native Next.js scripts without legacy deployment runtimes", async () => {
  const packageJson = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
  );
  assert.equal(packageJson.scripts.dev, "next dev");
  assert.equal(packageJson.scripts.build, "next build");
  assert.equal(packageJson.scripts.start, "next start");
  assert.doesNotMatch(packageJson.scripts.test, /vinext|dist\/server/);
  for (const dependency of [
    "vinext",
    "vite",
    "wrangler",
    "@cloudflare/vite-plugin",
    "@vitejs/plugin-react",
    "@vitejs/plugin-rsc",
    "react-server-dom-webpack",
  ]) {
    assert.equal(packageJson.dependencies?.[dependency], undefined);
    assert.equal(packageJson.devDependencies?.[dependency], undefined);
  }

  for (const legacyPath of [
    "../.openai/hosting.json",
    "../vite.config.ts",
    "../worker",
    "../build/sites-vite-plugin.ts",
    "../vercel.json",
    "../.vercelignore",
    "../services/matcher",
  ]) {
    await assert.rejects(access(new URL(legacyPath, import.meta.url)));
  }
});
