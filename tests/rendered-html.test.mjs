import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the music assistant demo shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>抖音音乐小助手 · Demo<\/title>/);
  assert.match(html, /src="\/media\/example-web\.m4v"/);
  assert.match(html, /aria-label="收藏作品"/);
  assert.match(html, /aria-label="收藏到音乐馆"/);
  assert.match(html, /aria-label="主导航"/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape/);
});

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
  assert.match(page, /isFavorited:\s*boolean/);
  assert.match(page, /isCollected:\s*boolean/);
  assert.match(page, /aria-label=\{state\.isFavorited \? "取消收藏作品" : "收藏作品"\}/);
  assert.match(page, /aria-label=\{state\.isCollected \? "取消收藏到音乐馆" : "收藏到音乐馆"\}/);
});
