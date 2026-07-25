import { createHash } from "node:crypto";
import {
  access,
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const sourceVideoDir = path.join(root, "video");
const sourceScreenshotDir = path.join(root, "name");
const sourceManifestPath = path.join(root, "media", "catalog-source.json");
const outputRoot = path.join(root, "public", "media", "catalog");
const catalogPath = path.join(outputRoot, "catalog.json");
const statePath = path.join(outputRoot, ".media-state.json");
const contactSheetRoot = path.join(root, "media", "contact-sheets");
const checkOnly = process.argv.includes("--check");
const contactSheetMode = process.argv.includes("--contact-sheets");
const workArgument = process.argv.find((argument) => argument.startsWith("--work="));
const selectedWorkNumber = workArgument
  ? Number.parseInt(workArgument.slice("--work=".length), 10)
  : null;
const pipelineVersion = 3;
const catalogVersion = 4;
const allowedContentTypes = new Set(["single_image", "multi_image", "video_style"]);
const allowedRoles = new Set(["primary", "supporting"]);
const allowedImageExtensions = new Set([".jpg", ".jpeg", ".png", ".webp"]);

function fail(message) {
  console.error(`媒体处理失败：${message}`);
  process.exit(1);
}

function warn(message) {
  console.warn(`媒体处理警告：${message}`);
}

function run(binary, args, label) {
  const result = spawnSync(binary, args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status !== 0) {
    fail(`${label}\n${result.stderr.trim() || result.stdout.trim()}`);
  }
  return result.stdout;
}

function assertBinary(binary) {
  const result = spawnSync(binary, ["-version"], { encoding: "utf8" });
  if (result.status !== 0) {
    fail(`未找到 ${binary}。请先运行 brew install ffmpeg`);
  }
}

async function exists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function hashBytes(data) {
  return createHash("sha256").update(data).digest("hex");
}

async function sha256(filePath) {
  return hashBytes(await readFile(filePath));
}

function configHash(value) {
  return hashBytes(JSON.stringify(value));
}

function formatWorkId(number) {
  return `work-${String(number).padStart(3, "0")}`;
}

function formatMusicId(number) {
  return `music-${String(number).padStart(3, "0")}`;
}

function seconds(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) fail(`无效视频时长：${value}`);
  return parsed;
}

function probe(filePath) {
  const raw = run(
    "ffprobe",
    [
      "-v", "error",
      "-show_entries", "format=duration:stream=index,codec_type,width,height",
      "-of", "json",
      filePath,
    ],
    `无法读取 ${path.relative(root, filePath)}`,
  );
  return JSON.parse(raw);
}

function detectContentCrop(input, videoStream, duration) {
  const fullFrame = {
    width: videoStream.width,
    height: videoStream.height,
    x: 0,
    y: 0,
  };
  const result = spawnSync(
    "ffmpeg",
    [
      "-hide_banner",
      "-ss", (duration * 0.15).toFixed(3),
      "-t", Math.min(8, duration * 0.7).toFixed(3),
      "-i", input,
      "-vf",
      [
        "fps=1",
        "drawbox=x=0:y=0:w=iw*0.34:h=ih*0.28:color=black:t=fill",
        "drawbox=x=iw*0.66:y=ih*0.72:w=iw*0.34:h=ih*0.28:color=black:t=fill",
        "cropdetect=limit=20:round=2:reset=0",
      ].join(","),
      "-f", "null",
      "-",
    ],
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (result.status !== 0) {
    fail(`无法检测 ${path.relative(root, input)} 的真实内容区\n${result.stderr.trim()}`);
  }
  const detections = [...result.stderr.matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/gu)]
    .map((match) => ({
      width: Number(match[1]),
      height: Number(match[2]),
      x: Number(match[3]),
      y: Number(match[4]),
    }));
  if (!detections.length) {
    warn(`${path.basename(input)} 未检测到稳定内容区，保留完整画幅`);
    return fullFrame;
  }

  const counts = new Map();
  for (const crop of detections) {
    const key = `${crop.width}:${crop.height}:${crop.x}:${crop.y}`;
    counts.set(key, { crop, count: (counts.get(key)?.count ?? 0) + 1 });
  }
  const detected = [...counts.values()].sort(
    (left, right) =>
      right.count - left.count ||
      right.crop.width * right.crop.height - left.crop.width * left.crop.height,
  )[0].crop;
  const widthRatio = detected.width / videoStream.width;
  const heightRatio = detected.height / videoStream.height;
  if (widthRatio >= 0.96 && heightRatio >= 0.96) return fullFrame;
  return detected;
}

function videoFilter(contentCrop) {
  const crop = `crop=${contentCrop.width}:${contentCrop.height}:${contentCrop.x}:${contentCrop.y}`;
  return `${crop},scale='min(720,iw)':-2`;
}

async function validateNumberedFiles(works) {
  const videoNames = (await readdir(sourceVideoDir)).filter((name) => /^\d+\.mp4$/u.test(name));
  const screenshotNames = (await readdir(sourceScreenshotDir)).filter((name) => /^\d+\.jpg$/u.test(name));
  const expected = works.map(({ number }) => number).sort((a, b) => a - b);
  const expectedNames = expected.map((number) => `${number}.mp4`);
  const expectedScreenshots = expected.map((number) => `${number}.jpg`);
  const issues = [];

  if (JSON.stringify(videoNames.sort((a, b) => Number.parseInt(a) - Number.parseInt(b))) !== JSON.stringify(expectedNames)) {
    issues.push(`video/ 应包含：${expectedNames.join(", ")}`);
  }
  if (JSON.stringify(screenshotNames.sort((a, b) => Number.parseInt(a) - Number.parseInt(b))) !== JSON.stringify(expectedScreenshots)) {
    issues.push(`name/ 应包含：${expectedScreenshots.join(", ")}`);
  }
  if (issues.length) fail(issues.join("\n"));

  const hashes = new Map();
  for (const { number } of works) {
    const hash = await sha256(path.join(sourceVideoDir, `${number}.mp4`));
    const duplicate = hashes.get(hash);
    if (duplicate) issues.push(`${number}.mp4 与 ${duplicate}.mp4 内容重复`);
    else hashes.set(hash, number);
  }
  if (issues.length) fail(issues.join("\n"));
  return hashes;
}

function assetUrl(number, filename) {
  return `/media/catalog/${formatWorkId(number)}/${filename}`;
}

function assetPath(number, filename) {
  return `public/media/catalog/${formatWorkId(number)}/${filename}`;
}

function safeSourceImagePath(number, configuredPath) {
  if (typeof configuredPath !== "string" || !configuredPath.trim()) {
    fail(`${number} 号作品的 image 样本缺少 path`);
  }
  const absolutePath = path.resolve(root, configuredPath);
  if (!absolutePath.startsWith(`${root}${path.sep}`)) {
    fail(`${number} 号作品的图片路径必须位于项目目录内`);
  }
  if (!allowedImageExtensions.has(path.extname(absolutePath).toLowerCase())) {
    fail(`${number} 号作品的图片样本仅支持 JPG、PNG 或 WebP`);
  }
  return {
    absolutePath,
    relativePath: path.relative(root, absolutePath).split(path.sep).join("/"),
  };
}

async function resolveAnalysis(source, duration, contentCrop) {
  let configured = source.analysis;
  let fallback = false;
  if (!configured) {
    fallback = true;
    configured = {
      contentType: "video_style",
      samples: [
        { source: "video", timestampSeconds: duration * 0.2, role: "supporting" },
        { source: "video", timestampSeconds: duration * 0.5, role: "primary" },
        { source: "video", timestampSeconds: duration * 0.8, role: "supporting" },
      ],
    };
    warn(`${source.number} 号作品未配置 analysis，回退到 20%、50%、80% 三帧`);
  }

  if (!allowedContentTypes.has(configured.contentType)) {
    fail(`${source.number} 号作品的 analysis.contentType 无效`);
  }
  if (!Array.isArray(configured.samples) || configured.samples.length < 1 || configured.samples.length > 3) {
    fail(`${source.number} 号作品的 analysis.samples 必须包含 1～3 项`);
  }
  if (configured.samples.filter((sample) => sample.role === "primary").length !== 1) {
    fail(`${source.number} 号作品必须且只能有一个 primary 样本`);
  }
  if (configured.contentType === "single_image" && configured.samples.length !== 1) {
    fail(`${source.number} 号单图作品只能配置 1 个样本`);
  }
  if (
    (configured.contentType === "multi_image" || configured.contentType === "video_style") &&
    configured.samples.length < 2
  ) {
    fail(`${source.number} 号多图或风格视频必须配置 2～3 个样本`);
  }

  const samples = [];
  for (const [index, sample] of configured.samples.entries()) {
    if (!allowedRoles.has(sample.role)) {
      fail(`${source.number} 号作品第 ${index + 1} 个样本 role 无效`);
    }
    if (sample.source === "video") {
      const timestampSeconds = Number(sample.timestampSeconds);
      if (
        !Number.isFinite(timestampSeconds) ||
        timestampSeconds < 0 ||
        timestampSeconds >= duration
      ) {
        fail(`${source.number} 号作品第 ${index + 1} 个视频样本时间点无效`);
      }
      samples.push({
        source: "video",
        timestampSeconds: Number(timestampSeconds.toFixed(3)),
        role: sample.role,
      });
      continue;
    }
    if (sample.source === "image") {
      const imagePath = safeSourceImagePath(source.number, sample.path);
      if (!(await exists(imagePath.absolutePath))) {
        fail(`${source.number} 号作品的原图不存在：${imagePath.relativePath}`);
      }
      samples.push({
        source: "image",
        path: imagePath.relativePath,
        absolutePath: imagePath.absolutePath,
        imageSha256: await sha256(imagePath.absolutePath),
        role: sample.role,
      });
      continue;
    }
    fail(`${source.number} 号作品第 ${index + 1} 个样本 source 无效`);
  }

  const hashableSamples = samples.map((sample) =>
    sample.source === "image"
      ? {
          source: sample.source,
          path: sample.path,
          imageSha256: sample.imageSha256,
          role: sample.role,
        }
      : sample
  );
  return {
    contentType: configured.contentType,
    fallback,
    samples,
    samplingConfigHash: configHash({
      contentType: configured.contentType,
      samples: hashableSamples,
      contentCrop,
    }),
  };
}

function sampleFilename(index) {
  return `sample-${String(index + 1).padStart(2, "0")}.jpg`;
}

function extractSample(input, sample, destination, label, contentCrop) {
  const inputArgs = sample.source === "video"
    ? ["-ss", sample.timestampSeconds.toFixed(3), "-i", input]
    : ["-i", sample.absolutePath];
  run(
    "ffmpeg",
    [
      "-y",
      ...inputArgs,
      "-frames:v", "1",
      "-vf", sample.source === "video" && contentCrop
        ? videoFilter(contentCrop)
        : "scale='min(720,iw)':-2",
      "-q:v", "3",
      destination,
    ],
    label,
  );
}

async function processWork(source, sourceHash, previousState, totalWorks) {
  const { number, author, caption } = source;
  const workId = formatWorkId(number);
  const input = path.join(sourceVideoDir, `${number}.mp4`);
  const workDir = path.join(outputRoot, workId);
  const analysisDir = path.join(workDir, "analysis");
  const inputProbe = probe(input);
  const videoStream = inputProbe.streams?.find((stream) => stream.codec_type === "video");
  const audioStream = inputProbe.streams?.find((stream) => stream.codec_type === "audio");
  if (!videoStream) fail(`${number}.mp4 不包含视频轨道`);
  if (!audioStream) fail(`${number}.mp4 不包含音频轨道`);
  const duration = seconds(inputProbe.format?.duration);
  const contentCrop = detectContentCrop(input, videoStream, duration);
  const analysis = await resolveAnalysis(source, duration, contentCrop);
  const videoFiles = [
    path.join(workDir, "video.mp4"),
    path.join(workDir, "audio.m4a"),
  ];
  const analysisFiles = [
    path.join(workDir, "poster.jpg"),
    ...analysis.samples.map((_, index) => path.join(analysisDir, sampleFilename(index))),
  ];
  const previousSourceHash = previousState?.sourceHash || previousState?.hash;
  const videoUnchanged =
    previousState?.pipelineVersion === pipelineVersion &&
    previousSourceHash === sourceHash &&
    JSON.stringify(previousState?.contentCrop) === JSON.stringify(contentCrop) &&
    (await Promise.all(videoFiles.map(exists))).every(Boolean);
  const analysisUnchanged =
    previousState?.pipelineVersion === pipelineVersion &&
    previousState?.analysisHash === analysis.samplingConfigHash &&
    (await Promise.all(analysisFiles.map(exists))).every(Boolean);

  if (checkOnly && (!videoUnchanged || !analysisUnchanged)) {
    fail(`${number}.mp4 的网页媒体或权威分析样本已过期，请运行 npm run media:prepare`);
  }

  if (!checkOnly && !videoUnchanged) {
    console.log(`[${number}/${totalWorks}] 正在转码 ${number}.mp4`);
    await mkdir(workDir, { recursive: true });
    run(
      "ffmpeg",
      [
        "-y", "-i", input,
        "-map", "0:v:0", "-map", "0:a:0",
        "-vf", videoFilter(contentCrop),
        "-c:v", "libx264", "-preset", "medium", "-crf", "23",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart",
        path.join(workDir, "video.mp4"),
      ],
      `${number}.mp4 网页转码失败`,
    );
    run(
      "ffmpeg",
      [
        "-y", "-i", input,
        "-map", "0:a:0", "-vn",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart",
        path.join(workDir, "audio.m4a"),
      ],
      `${number}.mp4 音频提取失败`,
    );
  }

  if (!checkOnly && (!analysisUnchanged || !videoUnchanged)) {
    console.log(`[${number}/${totalWorks}] 正在生成 ${analysis.samples.length} 张权威分析图`);
    await rm(analysisDir, { recursive: true, force: true });
    await rm(path.join(workDir, "frames"), { recursive: true, force: true });
    await mkdir(analysisDir, { recursive: true });
    for (const [index, sample] of analysis.samples.entries()) {
      extractSample(
        input,
        sample,
        path.join(analysisDir, sampleFilename(index)),
        `${number} 号作品第 ${index + 1} 个分析样本生成失败`,
        contentCrop,
      );
    }
    const primaryIndex = analysis.samples.findIndex((sample) => sample.role === "primary");
    await copyFile(
      path.join(analysisDir, sampleFilename(primaryIndex)),
      path.join(workDir, "poster.jpg"),
    );
  }

  const outputProbe = probe(path.join(workDir, "video.mp4"));
  const outputVideo = outputProbe.streams.find((stream) => stream.codec_type === "video");
  const outputDuration = Math.round(seconds(outputProbe.format?.duration));
  const samples = analysis.samples.map((sample, index) => {
    const filename = sampleFilename(index);
    return {
      sampleId: `${workId}-sample-${String(index + 1).padStart(2, "0")}`,
      source: sample.source,
      role: sample.role,
      ...(sample.source === "video"
        ? { timestampSeconds: sample.timestampSeconds }
        : { path: sample.path }),
      assetPath: assetPath(number, `analysis/${filename}`),
      url: assetUrl(number, `analysis/${filename}`),
    };
  });

  return {
    state: {
      pipelineVersion,
      sourceHash,
      analysisHash: analysis.samplingConfigHash,
      contentCrop,
    },
    work: {
      workId,
      order: number,
      author: `@${author}`,
      caption,
      video: {
        assetPath: assetPath(number, "video.mp4"),
        url: assetUrl(number, "video.mp4"),
        width: outputVideo.width,
        height: outputVideo.height,
        durationSeconds: outputDuration,
        sourceCrop: contentCrop,
      },
      cover: {
        assetPath: assetPath(number, "poster.jpg"),
        url: assetUrl(number, "poster.jpg"),
      },
      analysis: {
        contentType: analysis.contentType,
        samplingConfigHash: analysis.samplingConfigHash,
        fallback: analysis.fallback,
        samples,
      },
      music: {
        id: formatMusicId(number),
        title: `${author}的原声`,
        artist: author,
        durationSeconds: outputDuration,
        assetPath: assetPath(number, "audio.m4a"),
        previewUrl: assetUrl(number, "audio.m4a"),
      },
    },
  };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;");
}

async function generateContactSheet(work) {
  const input = path.join(sourceVideoDir, `${work.number}.mp4`);
  const inputProbe = probe(input);
  const duration = seconds(inputProbe.format?.duration);
  const videoStream = inputProbe.streams.find((stream) => stream.codec_type === "video");
  const contentCrop = detectContentCrop(input, videoStream, duration);
  const workId = formatWorkId(work.number);
  const sheetDir = path.join(contactSheetRoot, workId);
  await rm(sheetDir, { recursive: true, force: true });
  await mkdir(sheetDir, { recursive: true });
  const timestamps = Array.from({ length: 12 }, (_, index) =>
    Number((duration * (0.05 + (0.9 * index) / 11)).toFixed(3))
  );
  for (const [index, timestamp] of timestamps.entries()) {
    const filename = `thumb-${String(index + 1).padStart(2, "0")}.jpg`;
    extractSample(
      input,
      { source: "video", timestampSeconds: timestamp },
      path.join(sheetDir, filename),
      `${work.number} 号作品联系表第 ${index + 1} 张缩略图生成失败`,
      contentCrop,
    );
  }
  const figures = timestamps.map((timestamp, index) => {
    const filename = `thumb-${String(index + 1).padStart(2, "0")}.jpg`;
    return `<figure><img src="${filename}" alt=""><figcaption>${String(index + 1).padStart(2, "0")} · ${timestamp.toFixed(3)}s</figcaption></figure>`;
  }).join("\n");
  await writeFile(
    path.join(sheetDir, "index.html"),
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${workId} 联系表</title><style>body{margin:0;padding:24px;background:#111;color:#fff;font:14px system-ui}h1{margin:0 0 8px}p{color:#aaa}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}figure{margin:0;background:#222;border-radius:10px;overflow:hidden}img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover}figcaption{padding:8px 10px}@media(max-width:700px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}</style><h1>${workId} · ${escapeHtml(work.author)}</h1><p>${escapeHtml(work.caption)}</p><div class="grid">${figures}</div></html>\n`,
  );
  return workId;
}

async function generateContactSheets(works) {
  if (selectedWorkNumber !== null && !Number.isInteger(selectedWorkNumber)) {
    fail("--work 必须是作品编号，例如 --work=12");
  }
  const selected = selectedWorkNumber === null
    ? works
    : works.filter((work) => work.number === selectedWorkNumber);
  if (!selected.length) fail(`找不到 ${selectedWorkNumber} 号作品`);
  await mkdir(contactSheetRoot, { recursive: true });
  for (const work of selected) {
    const workId = await generateContactSheet(work);
    console.log(`已生成 ${workId} 联系表`);
  }
  const sheetDirectories = (await readdir(contactSheetRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && /^work-\d{3}$/u.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const links = sheetDirectories
    .map((workId) => `<li><a href="${workId}/index.html">${workId}</a></li>`)
    .join("");
  await writeFile(
    path.join(contactSheetRoot, "index.html"),
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>媒体联系表</title><style>body{padding:24px;font:16px system-ui}li{margin:8px 0}</style><h1>媒体联系表</h1><ul>${links}</ul></html>\n`,
  );
  console.log(`入口：${path.relative(root, path.join(contactSheetRoot, "index.html"))}`);
}

function catalogCore(catalog) {
  return {
    version: catalog.version,
    samplingConfigHash: catalog.samplingConfigHash,
    works: catalog.works,
  };
}

async function main() {
  assertBinary("ffmpeg");
  assertBinary("ffprobe");
  const sourceManifest = JSON.parse(await readFile(sourceManifestPath, "utf8"));
  const works = sourceManifest.works;
  if (!Array.isArray(works) || works.length !== 33) {
    fail("catalog-source.json 必须包含 33 条作品");
  }
  const hashes = await validateNumberedFiles(works);
  if (contactSheetMode) {
    await generateContactSheets(works);
    return;
  }

  const previousState = (await exists(statePath))
    ? JSON.parse(await readFile(statePath, "utf8"))
    : { works: {} };
  if (!checkOnly) await mkdir(outputRoot, { recursive: true });
  const results = [];
  for (const work of works) {
    const hash = [...hashes.entries()].find(([, number]) => number === work.number)?.[0];
    results.push(
      await processWork(work, hash, previousState.works?.[work.number], works.length),
    );
  }

  const nextCore = {
    version: catalogVersion,
    samplingConfigHash: configHash(
      results.map((result) => ({
        workId: result.work.workId,
        samplingConfigHash: result.work.analysis.samplingConfigHash,
      })),
    ),
    works: results.map((result) => result.work),
  };
  const previousCatalog = (await exists(catalogPath))
    ? JSON.parse(await readFile(catalogPath, "utf8"))
    : null;

  if (checkOnly) {
    const catalogStat = await stat(catalogPath);
    if (!catalogStat.isFile()) fail("catalog.json 不存在");
    if (JSON.stringify(catalogCore(previousCatalog)) !== JSON.stringify(nextCore)) {
      fail("catalog.json 与权威 analysis 配置不一致，请运行 npm run media:prepare");
    }
    console.log(
      `检查通过：${results.length} 条作品，共 ${results.reduce((sum, result) => sum + result.work.analysis.samples.length, 0)} 张权威分析图`,
    );
    return;
  }

  const unchangedCatalog =
    previousCatalog &&
    JSON.stringify(catalogCore(previousCatalog)) === JSON.stringify(nextCore);
  const catalog = {
    ...nextCore,
    generatedAt: unchangedCatalog
      ? previousCatalog.generatedAt
      : new Date().toISOString(),
  };
  await writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`);
  await writeFile(
    statePath,
    `${JSON.stringify({
      pipelineVersion,
      works: Object.fromEntries(results.map((result) => [result.work.order, result.state])),
    }, null, 2)}\n`,
  );
  console.log(
    `完成：${results.length} 条作品，共 ${results.reduce((sum, result) => sum + result.work.analysis.samples.length, 0)} 张权威分析图`,
  );
}

await main();
