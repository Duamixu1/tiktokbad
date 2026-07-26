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
  assert.match(css, /\.phone-shell\s*\{[^}]*height:\s*100dvh;[^}]*min-height:\s*0;/s);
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
  assert.match(page, /aria-label=\{isCollected \? "取消收藏到音爆馆" : "收藏到音爆馆"\}/);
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
  assert.match(page, /发布你的第一条作品/);
  assert.match(css, /\.feed-video,[\s\S]*\.feed-poster\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;[^}]*object-fit:\s*cover;/);
  assert.match(css, /\.feed-media\s*\{[^}]*align-items:\s*center;[^}]*background:\s*#000;/s);
  assert.match(css, /\.feed-scroll\s*\{[^}]*scroll-snap-type:\s*y mandatory;/s);
  assert.match(page, /INITIAL_FEED_VIDEO_COUNT = 2/);
  assert.match(page, /index < INITIAL_FEED_VIDEO_COUNT \|\|/);
  assert.match(page, /initialVideosReady && Math\.abs\(index - activeIndex\) <= 1/);
  assert.match(page, /onLoadedMetadata=/);
  assert.match(page, /className=\{`feed-play-toggle/);
  assert.match(page, /manuallyPausedWorkId === work\.id/);
  assert.match(page, /aria-label=\{manuallyPausedWorkId === work\.id \? "继续播放视频" : "暂停视频"\}/);
  assert.match(page, /className="feed-paused-icon"/);
  assert.match(css, /url\("\/logo\/暂停图标\.svg"\)/);
  assert.match(css, /\.camera-effect b\s*\{[^}]*url\("\/logo\/特效\.svg"\)/s);
  assert.match(css, /\.camera-album-button span\s*\{[^}]*url\("\/media\/presets\/photo-1\.jpg"\)/s);
  assert.doesNotMatch(css, /portrait-warm\.jpg/);
  assert.doesNotMatch(css, /\.camera-gallery small/);
});

test("configures an installable portrait PWA and native-like browser behavior", async () => {
  const [layout, client, css, manifestSource, serviceWorker] = await Promise.all([
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/mobile-experience.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"),
    readFile(new URL("../public/sw.js", import.meta.url), "utf8"),
  ]);
  const manifest = JSON.parse(manifestSource);

  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.orientation, "portrait-primary");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.theme_color, "#0e0f12");
  assert.ok(manifest.icons.some((icon) => icon.sizes === "192x192"));
  assert.ok(manifest.icons.some((icon) => icon.sizes === "512x512"));
  assert.ok(manifest.icons.some((icon) => icon.purpose === "maskable"));

  assert.match(layout, /manifest:\s*"\/manifest\.webmanifest"/);
  assert.match(layout, /appleWebApp:\s*\{/);
  assert.match(layout, /statusBarStyle:\s*"black-translucent"/);
  assert.match(layout, /"apple-mobile-web-app-capable":\s*"yes"/);
  assert.match(layout, /apple-touch-icon\.png/);
  assert.match(client, /display-mode: standalone/);
  assert.match(client, /standalone === true/);
  assert.match(client, /添加到主屏幕/);
  assert.match(client, /serviceWorker\.register\("\/sw\.js"\)/);
  assert.match(serviceWorker, /addEventListener\("fetch"/);

  assert.match(css, /height:\s*100dvh/);
  assert.match(css, /overscroll-behavior:\s*none/);
  assert.match(css, /-webkit-touch-callout:\s*none/);
  assert.match(css, /user-select:\s*none/);
  assert.match(css, /@media \(orientation:\s*landscape\) and \(max-width:\s*1000px\) and \(max-height:\s*600px\)/);
  assert.match(css, /\.orientation-guard\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*10000;/s);
  assert.match(css, /safe-area-inset-top/);
  assert.match(css, /safe-area-inset-right/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /safe-area-inset-left/);

  for (const icon of [
    "../public/icons/icon-192.png",
    "../public/icons/icon-512.png",
    "../public/icons/icon-maskable-512.png",
    "../public/icons/apple-touch-icon.png",
  ]) {
    await access(new URL(icon, import.meta.url));
  }
});

test("keeps the music world immersive and the collection grid inside the viewport", async () => {
  const [library, routeLibrary, routeIsland, island, sweetIsland, assets, videoSheet, styles, catalog] = await Promise.all([
    readFile(new URL("../features/music-world/pages/MusicLibrary.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/music/music-world-page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/music/island/[id]/route-client.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/music-world/pages/IslandWorld.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/music-world/components/world/SweetIsland.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/music-world/data/musicAssets.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/music-world/components/video/VideoDetailSheet.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/music-world/styles.css", import.meta.url), "utf8"),
    readFile(new URL("../public/media/catalog/catalog.json", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(library, /action-area|enter-button|轻触书脊/);
  assert.doesNotMatch(routeLibrary, /action-area|enter-button|music-favorites-entry/);
  assert.doesNotMatch(island, /🌍|♥/);
  assert.doesNotMatch(sweetIsland, /MusicPoint|<Html/);
  for (const model of ["CatMusicModel", "LollipopMusicModel", "RainbowMusicModel"]) {
    assert.match(sweetIsland, new RegExp(`name="${model}"`));
  }
  assert.match(sweetIsland, /onClick=\{selectModel\}/);
  assert.match(sweetIsland, /work-020/);
  assert.match(sweetIsland, /work-005/);
  assert.match(sweetIsland, /work-028/);
  assert.match(assets, /mediaCatalog\.works\.map/);
  assert.match(assets, /vinylArtworkUrl\(work\.workId\)/);
  assert.doesNotMatch(assets, /sweet-cat|sweet-candy|sweet-rainbow|card-g/);
  assert.equal(JSON.parse(catalog).works.length, 43);
  assert.match(routeIsland, /id === "sweet"\s*\?\s*musicAssets/);
  assert.match(videoSheet, /<img src=\{item\.cover\} alt="" \/>/);
  assert.match(styles, /\.music-world-root\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*100%;[^}]*min-width:\s*0;/s);
  for (const selector of [".music-library", ".inspiration-calendar", ".island-world"]) {
    assert.match(
      styles,
      new RegExp(`\\${selector}\\s*\\{[^}]*width:\\s*100%;[^}]*max-width:\\s*460px;`, "s"),
    );
  }
  assert.doesNotMatch(styles, /width:\s*min\(100vw,\s*460px\)/);
  assert.match(styles, /\.hero:has\(\.music-world-exit,\s*\.music-route-home\) \.library-tagline\s*\{[^}]*margin-left:\s*52px;/s);
  assert.match(styles, /\.video-card\s*\{[^}]*max-height:\s*100%;[^}]*backdrop-filter:\s*blur\(24px\)/s);
  assert.match(styles, /\.video-card-icon\s*\{[^}]*border-radius:\s*50%;/s);
  assert.match(styles, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(styles, /\.collection-card\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s);
  assert.doesNotMatch(styles, /\.collection-grid\s*\{[^}]*\n\s*columns:/s);
  await assert.rejects(
    access(new URL("../features/music-world/components/music/MusicPoint.tsx", import.meta.url)),
  );
  await access(new URL("../vinyl-artwork-source/1.png", import.meta.url));
  await assert.rejects(access(new URL("../拼豆唱片素材/1.png", import.meta.url)));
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
  assert.match(page, /setFacingMode\(\(current\) => current === "environment" \? "user" : "environment"\)/);
  assert.match(page, /aria-label=\{`切换到\$\{facingMode === "environment" \? "前置" : "后置"\}摄像头`\}/);
  assert.match(page, /canvas\.toBlob\(/);
  assert.match(page, /1280\s*\/\s*Math\.max\(width,\s*height\)/);
  assert.match(page, /capture="environment"/);
  assert.match(page, /onChange=\{\(event\) => void handlePhotoFile\(event, "upload"\)\}/);
  assert.match(page, /从手机相册选择/);
  assert.match(page, /camera-tool-rail/);
  assert.match(page, /camera-music-pill/);
  for (const preset of ["photo-1.jpg", "photo-2.jpg", "photo-3.jpg"]) {
    assert.equal(page.split(`src: "/media/presets/${preset}"`).length - 1, 1);
  }
  assert.match(page, /label: "阳光人像"/);
  assert.doesNotMatch(page, /<small>\{preset\.label\}<\/small>/);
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
  assert.doesNotMatch(page, /rank-badge|String\(result\.rank\)\.padStart/);
  assert.match(page, /\/media\/vinyl\/work-/);
  assert.match(page, /hasRecommendationResults/);
  assert.doesNotMatch(page, /暂无强相关匹配|相对接近结果/);
  assert.doesNotMatch(page, /AI MATCH · 真实分析|视觉 \{result\.breakdown\.visual\}/);
  assert.doesNotMatch(page, /setTimeout\(\(\) => setMode\("results"\)/);
  assert.doesNotMatch(page, /scanTimer/);
  assert.doesNotMatch(page, /TOP \{result\.rank\}/);
  assert.match(client, /form\.append\("image"/);
  assert.match(client, /form\.append\("libraryWorkIds"/);
  assert.match(client, /fetch\("\/api\/recommendations"/);
  assert.match(client, /RECOMMENDATION_REQUEST_TIMEOUT_MS = 240_000/);
  assert.match(client, /AI 匹配等待时间过长，请重新尝试/);
  assert.match(route, /MAX_IMAGE_BYTES = 2 \* 1024 \* 1024/);
  assert.match(route, /RECOMMENDATION_TIMEOUT_MS = 230_000/);
  assert.match(provider, /RERANK_TIMEOUT_MS = 210_000/);
  assert.match(route, /matchRecommendations/);
  assert.match(route, /loadValidatedAiIndex/);
  assert.doesNotMatch(route, /MATCHING_API_URL|MATCHING_API_KEY|\/v1\/match/);
});

test("generates session-only published works through a guarded same-origin route", async () => {
  const [page, route, publisher, dockerfile] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/published-works/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/published-works.ts", import.meta.url), "utf8"),
    readFile(new URL("../Dockerfile", import.meta.url), "utf8"),
  ]);

  assert.match(page, /fetch\("\/api\/published-works"/);
  assert.match(page, /setPublishedWorks\(\(current\) => \[publishedWork, \.\.\.current\]\)/);
  assert.match(page, /className="published-work-grid"/);
  assert.match(page, /screen === "published-work"/);
  assert.match(page, /URL\.revokeObjectURL\(work\.videoUrl\)/);
  assert.match(page, /className="publishing-overlay"/);
  assert.match(page, /placeholder="添加标题"/);
  assert.match(page, /placeholder="添加作品描述\.\.\."/);
  assert.match(page, /title,\s+description,\s+musicTitle:/);
  assert.match(page, /<strong>\{work\.title\}<\/strong>/);
  assert.match(page, /work\.description && <p>\{work\.description\}<\/p>/);
  assert.match(page, /onPublish=\{confirmMusic\}/);
  assert.match(page, /showAiRecommendation=\{screen !== "review"\}/);
  assert.match(page, /\{showAiRecommendation && \(/);
  assert.match(page, /className="review-share-button"[\s\S]*?<FeedActionIcon name="share" \/>/);
  assert.match(route, /MAX_IMAGE_BYTES = 2 \* 1024 \* 1024/);
  assert.match(route, /generatePublishedWork/);
  assert.match(route, /"Content-Type": "video\/mp4"/);
  assert.doesNotMatch(route, /form\.get\("audio|audioPath|previewUrl/);
  assert.match(publisher, /knownWorkIds\.has\(workId\)/);
  assert.match(publisher, /spawn\("ffmpeg", args/);
  assert.match(publisher, /shell: false/);
  assert.match(publisher, /crop=720:1280/);
  assert.match(publisher, /"-shortest"/);
  assert.match(publisher, /await rm\(workDir, \{ recursive: true, force: true \}\)/);
  assert.match(dockerfile, /apt-get install -y --no-install-recommends ffmpeg/);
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
