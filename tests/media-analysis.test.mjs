import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function json(path) {
  return JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
}

test("uses one to three explicit analysis samples for every current work", async () => {
  const source = await json("../media/catalog-source.json");
  assert.equal(source.version, 2);
  assert.equal(source.works.length, 43);

  for (const work of source.works) {
    assert.ok(["single_image", "multi_image", "video_style"].includes(work.analysis.contentType));
    assert.ok(work.analysis.samples.length >= 1);
    assert.ok(work.analysis.samples.length <= 3);
    assert.equal(
      work.analysis.samples.filter((sample) => sample.role === "primary").length,
      1,
    );
    if (work.analysis.contentType === "single_image") {
      assert.equal(work.analysis.samples.length, 1);
    } else {
      assert.ok(work.analysis.samples.length >= 2);
    }
  }

  assert.deepEqual(
    source.works.find((work) => work.number === 35).contentCrop,
    { width: 1748, height: 1204, x: 96, y: 1318 },
  );
  assert.deepEqual(
    source.works
      .filter((work) => work.number === 34 || work.number === 36)
      .map(({ number, author, analysis }) => ({
        number,
        author,
        contentType: analysis.contentType,
        sampleCount: analysis.samples.length,
      })),
    [
      { number: 34, author: "冻梨酥", contentType: "video_style", sampleCount: 3 },
      { number: 36, author: "喵个咪", contentType: "multi_image", sampleCount: 2 },
    ],
  );
});

test("generated catalog uses authoritative samples and sampling hashes", async () => {
  const catalog = await json("../public/media/catalog/catalog.json");
  assert.equal(catalog.version, 4);
  assert.match(catalog.samplingConfigHash, /^[a-f0-9]{64}$/);
  assert.equal(catalog.works.length, 43);

  const sampleIds = new Set();
  for (const work of catalog.works) {
    assert.match(work.analysis.samplingConfigHash, /^[a-f0-9]{64}$/);
    assert.ok(work.video.sourceCrop.width > 0);
    assert.ok(work.video.sourceCrop.height > 0);
    assert.ok(work.analysis.samples.length >= 1);
    assert.ok(work.analysis.samples.length <= 3);
    assert.equal(
      work.analysis.samples.filter((sample) => sample.role === "primary").length,
      1,
    );
    for (const sample of work.analysis.samples) {
      assert.equal(sampleIds.has(sample.sampleId), false);
      sampleIds.add(sample.sampleId);
      assert.match(sample.assetPath, /\/analysis\/sample-\d{2}\.jpg$/);
    }
    assert.equal("frames" in work, false);
  }
  assert.equal(sampleIds.size, 49);
  assert.deepEqual(
    catalog.works.find((work) => work.workId === "work-035").video.sourceCrop,
    { width: 1748, height: 1204, x: 96, y: 1318 },
  );
});

test("media tooling exposes fallback sampling and contact sheets", async () => {
  const [script, packageJson] = await Promise.all([
    readFile(new URL("../scripts/prepare-media.mjs", import.meta.url), "utf8"),
    json("../package.json"),
  ]);

  assert.match(script, /duration \* 0\.2/);
  assert.match(script, /duration \* 0\.5/);
  assert.match(script, /duration \* 0\.8/);
  assert.match(script, /回退到 20%、50%、80% 三帧/);
  assert.match(script, /samplingConfigHash/);
  assert.match(script, /cropdetect=limit=20/);
  assert.match(script, /drawbox=x=0:y=0/);
  assert.match(script, /source\.contentCrop/);
  assert.match(script, /sourceCrop:\s*contentCrop/);
  assert.match(script, /sourceMediaRoot = path\.join\(root, "source-media"\)/);
  assert.match(script, /path\.join\(sourceMediaRoot, "videos"\)/);
  assert.match(script, /path\.join\(sourceMediaRoot, "screenshots"\)/);
  assert.match(script, /--contact-sheets/);
  assert.match(script, /artifacts", "media-analysis/);
  assert.match(script, /媒体分析报告/);
  assert.equal(
    packageJson.scripts["media:contact-sheet"],
    "node scripts/prepare-media.mjs --contact-sheets",
  );
});
