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
  assert.match(css, /\.picker-backdrop\.has-results\s*\{[^}]*background:\s*rgb\(0 0 0 \/ 0\.14\);/s);
  assert.match(css, /\.picker-backdrop\.is-scanning\s*\{[^}]*background:\s*transparent;/s);
  assert.match(css, /\.music-picker\.result-picker\s*\{[^}]*height:\s*100%;[^}]*background:\s*transparent;/s);
  assert.match(css, /\.result-card-button\s*\{[^}]*backdrop-filter:\s*blur\(22px\);/s);
  assert.match(css, /\.result-carousel article\.focused\s*\{[^}]*transform:\s*scale\(1\);/s);
  assert.doesNotMatch(page, /左右滑动查看更多/);
  assert.match(page, /likeWorkIds:\s*string\[\]/);
  assert.match(page, /favoriteWorkIds:\s*string\[\]/);
  assert.match(page, /libraryWorkIds:\s*string\[\]/);
  assert.match(page, /libraryWorkIds:\s*initialWorks\.map\(\(work\) => work\.id\)/);
  assert.match(page, /savedState\.libraryDefaultVersion === LIBRARY_DEFAULT_VERSION/);
  assert.match(page, /aria-label=\{isLiked \? "取消点赞" : "点赞"\}/);
  assert.match(page, /aria-label=\{isFavorited \? "取消收藏作品" : "收藏作品"\}/);
  assert.match(page, /aria-label=\{isCollected \? "取消收藏到音乐馆" : "收藏到音乐馆"\}/);
  assert.match(css, /--feed-action-mask:\s*url\("\/logo\/like\.svg"\)/);
  assert.match(css, /\.action-rail \.liked \.ui-icon\s*\{[^}]*color:\s*var\(--pink\);/s);
  assert.match(page, /className="title-logo" role="img" aria-label="音爆 IN BOOM"/);
  assert.match(css, /\.title-logo\s*\{[^}]*width:\s*118px;/s);
  assert.match(css, /\.title-logo\s*\{[^}]*url\("\/logo\/title\.svg"\)/s);
  assert.doesNotMatch(css, /\.title-logo\s*\{[^}]*background:\s*#000/s);
  assert.doesNotMatch(css, /\.title-logo\s*\{[^}]*(?:border|box-shadow):/s);
  assert.match(css, /\.title-logo\s*\{[^}]*height:\s*60px;/s);
  assert.match(css, /\.title-logo\s*\{[^}]*105% auto no-repeat;/s);
  assert.doesNotMatch(page, /toggleSound|sound-chip|点击开声音|正在播放|开启声音|静音/);
  assert.doesNotMatch(css, /\.sound-chip\s*\{/);
  assert.match(css, /\.feed-action-icon-image\s*\{[^}]*width:\s*34px;[^}]*height:\s*34px;/s);
  assert.match(page, /<h1>Stray\.<small/);
  assert.match(page, /profileShortcutItems\.map/);
  for (const icon of ["我的订单", "观看历史", "我的钱包", "常访问的人", "我的会员", "我的小程序", "我的互动", "我的群聊", "全部功能"]) {
    assert.match(css, new RegExp(`url\\("\\/logo\\/${icon}\\.svg"\\)`));
  }
  assert.match(page, /<span>我的<\/span>/);
  assert.match(page, /\{ key: "history", label: "观看历史" \}/);
  assert.match(page, /\{ key: "frequent", label: "常访问的人" \}/);
  assert.match(page, /className="functions-header"/);
  assert.match(page, /<span>服务插件<\/span>/);
  assert.match(page, /className="library-function"/);
  assert.match(page, /<strong>私密作品<\/strong>/);
  assert.match(page, /抖音平台热门视频/);
  assert.match(css, /\.feed-video,[\s\S]*\.feed-poster\s*\{[^}]*width:\s*100%;[^}]*height:\s*auto;/);
  assert.match(css, /\.feed-media\s*\{[^}]*align-items:\s*center;[^}]*background:\s*#000;/s);
  assert.match(css, /\.feed-scroll\s*\{[^}]*scroll-snap-type:\s*y mandatory;/s);
  assert.match(page, /INITIAL_FEED_VIDEO_COUNT = 2/);
  assert.match(page, /index < INITIAL_FEED_VIDEO_COUNT \|\|/);
  assert.match(page, /initialVideosReady && Math\.abs\(index - activeIndex\) <= 1/);
  assert.match(page, /onLoadedMetadata=/);
});

test("uses a real camera and calls the same-origin recommendation route", async () => {
  const [page, client, route, provider] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/recommendations.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/recommendations/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/ai/providers/dashscope.ts", import.meta.url), "utf8"),
  ]);

  assert.match(page, /navigator\.mediaDevices\.getUserMedia/);
  assert.match(page, /facingMode:\s*\{\s*ideal:\s*facingMode/);
  assert.match(page, /setFacingMode\(\(current\)/);
  assert.match(page, /canvas\.toBlob\(/);
  assert.match(page, /1280\s*\/\s*Math\.max\(width,\s*height\)/);
  assert.match(page, /capture="environment"/);
  for (const preset of ["photo-1.jpg", "photo-2.jpg", "photo-3.jpg"]) {
    assert.equal(page.split(`src: "/media/presets/${preset}"`).length - 1, 1);
  }
  assert.match(page, /label: "阳光人像"/);
  assert.doesNotMatch(page, /label: "雨天人像"/);
  assert.match(page, /AI 匹配中/);
  assert.doesNotMatch(page, /recommendation-scanner|AI 正在理解你的图片/);
  assert.match(page, /aria-label=\{isScanningForRecommendations \? "取消 AI 匹配"/);
  assert.match(page, /controller\.abort\(\)/);
  assert.match(page, /className="result-card-button"/);
  assert.match(page, /className="result-action-bar"/);
  assert.match(page, /onScroll=\{handleResultScroll\}/);
  assert.match(page, /onPointerDown=\{\(\) =>/);
  assert.match(page, /data-music-id=\{item\.id\}/);
  assert.match(page, /preview\(musicId, false\)/);
  assert.match(page, /playPreview\(firstMusicId, firstMusic\.previewUrl\)/);
  assert.match(page, /发布作品/);
  assert.match(page, /音爆/);
  assert.match(page, /IN BOOM/);
  assert.match(page, /name="comment"/);
  assert.match(page, /name="favorite"/);
  assert.match(page, /name="share"/);
  assert.match(page, /\{String\(result\.rank\)\.padStart\(2, "0"\)\}/);
  assert.match(page, /hasRecommendationResults/);
  assert.match(page, /暂无强相关匹配，以下为相对接近结果/);
  assert.doesNotMatch(page, /AI MATCH · 真实分析|视觉 \{result\.breakdown\.visual\}/);
  assert.doesNotMatch(page, /setTimeout\(\(\) => setMode\("results"\)/);
  assert.doesNotMatch(page, /scanTimer/);
  assert.doesNotMatch(page, /TOP \{result\.rank\}/);
  assert.match(client, /form\.append\("image"/);
  assert.match(client, /form\.append\("libraryWorkIds"/);
  assert.match(client, /fetch\("\/api\/recommendations"/);
  assert.match(client, /RECOMMENDATION_REQUEST_TIMEOUT_MS = 190_000/);
  assert.match(client, /AI 匹配等待时间过长，请重新尝试/);
  assert.match(route, /MAX_IMAGE_BYTES = 2 \* 1024 \* 1024/);
  assert.match(route, /RECOMMENDATION_TIMEOUT_MS = 180_000/);
  assert.match(provider, /RERANK_TIMEOUT_MS = 165_000/);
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
