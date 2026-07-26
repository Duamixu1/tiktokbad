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
const sourceMediaRoot = path.join(root, "source-media");
const sourceVideoDir = path.join(sourceMediaRoot, "videos");
const sourceScreenshotDir = path.join(sourceMediaRoot, "screenshots");
const sourceManifestPath = path.join(root, "media", "catalog-source.json");
const outputRoot = path.join(root, "public", "media", "catalog");
const catalogPath = path.join(outputRoot, "catalog.json");
const statePath = path.join(outputRoot, ".media-state.json");
const contactSheetRoot = path.join(root, "media", "contact-sheets");
const mediaAnalysisReportRoot = path.join(root, "artifacts", "media-analysis");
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

function validateWorks(works) {
  if (!Array.isArray(works) || works.length === 0) {
    fail("catalog-source.json 必须包含至少一条作品");
  }
  const numbers = works.map((work) => work.number);
  const expectedNumbers = Array.from({ length: works.length }, (_, index) => index + 1);
  if (JSON.stringify(numbers) !== JSON.stringify(expectedNumbers)) {
    fail("catalog-source.json 的作品编号必须从 1 开始连续递增");
  }
  for (const work of works) {
    if (typeof work.author !== "string" || !work.author.trim()) {
      fail(`${work.number} 号作品缺少作者`);
    }
    if (typeof work.caption !== "string" || !work.caption.trim()) {
      fail(`${work.number} 号作品缺少文案`);
    }
  }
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

function resolveContentCrop(source, input, videoStream, duration) {
  if (source.contentCrop === undefined) {
    return detectContentCrop(input, videoStream, duration);
  }

  const crop = source.contentCrop;
  const fields = ["width", "height", "x", "y"];
  if (
    crop === null ||
    typeof crop !== "object" ||
    fields.some((field) => !Number.isInteger(crop[field])) ||
    crop.width <= 0 ||
    crop.height <= 0 ||
    crop.x < 0 ||
    crop.y < 0 ||
    crop.x + crop.width > videoStream.width ||
    crop.y + crop.height > videoStream.height
  ) {
    fail(`${source.number} 号作品的 contentCrop 超出视频画幅或包含无效值`);
  }
  return {
    width: crop.width,
    height: crop.height,
    x: crop.x,
    y: crop.y,
  };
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
    issues.push(`source-media/videos/ 应包含：${expectedNames.join(", ")}`);
  }
  if (JSON.stringify(screenshotNames.sort((a, b) => Number.parseInt(a) - Number.parseInt(b))) !== JSON.stringify(expectedScreenshots)) {
    issues.push(`source-media/screenshots/ 应包含：${expectedScreenshots.join(", ")}`);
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

function contactSheetTimestamps(duration) {
  return Array.from({ length: 12 }, (_, index) =>
    Number((duration * (0.05 + (0.9 * index) / 11)).toFixed(3))
  );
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
  const contentCrop = resolveContentCrop(source, input, videoStream, duration);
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
      sourceDurationSeconds: Number(duration.toFixed(3)),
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
  const contentCrop = resolveContentCrop(work, input, videoStream, duration);
  const workId = formatWorkId(work.number);
  const sheetDir = path.join(contactSheetRoot, workId);
  await rm(sheetDir, { recursive: true, force: true });
  await mkdir(sheetDir, { recursive: true });
  const timestamps = contactSheetTimestamps(duration);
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

function pathToUrl(value) {
  return value.split(path.sep).map(encodeURIComponent).join("/");
}

async function writeMediaAnalysisReport(catalog, results) {
  const runId = catalog.generatedAt.replaceAll(":", "-").replaceAll(".", "-");
  const reportDir = path.join(mediaAnalysisReportRoot, runId);
  await mkdir(reportDir, { recursive: true });
  const works = [];

  for (const [index, work] of catalog.works.entries()) {
    const result = results[index];
    const workId = work.workId;
    const candidateTimestamps = contactSheetTimestamps(result.state.sourceDurationSeconds);
    const candidates = [];
    for (const [candidateIndex, timestampSeconds] of candidateTimestamps.entries()) {
      const filename = `thumb-${String(candidateIndex + 1).padStart(2, "0")}.jpg`;
      const candidatePath = path.join(contactSheetRoot, workId, filename);
      candidates.push({
        index: candidateIndex + 1,
        timestampSeconds,
        path: path.relative(root, candidatePath).split(path.sep).join("/"),
        available: await exists(candidatePath),
      });
    }

    const samples = [];
    for (const sample of work.analysis.samples) {
      const absolutePath = path.resolve(root, sample.assetPath);
      const sampleProbe = probe(absolutePath);
      const imageStream = sampleProbe.streams.find((stream) => stream.codec_type === "video");
      samples.push({
        ...sample,
        width: imageStream.width,
        height: imageStream.height,
        sha256: await sha256(absolutePath),
        runtimePath: absolutePath,
      });
    }

    works.push({
      workId,
      number: work.order,
      author: work.author,
      caption: work.caption,
      sourceVideo: `source-media/videos/${work.order}.mp4`,
      sourceVideoSha256: result.state.sourceHash,
      sourceDurationSeconds: result.state.sourceDurationSeconds,
      contentType: work.analysis.contentType,
      samplingConfigHash: work.analysis.samplingConfigHash,
      sourceCrop: work.video.sourceCrop,
      outputVideo: {
        width: work.video.width,
        height: work.video.height,
        durationSeconds: work.video.durationSeconds,
        assetPath: work.video.assetPath,
        runtimePath: path.resolve(root, work.video.assetPath),
      },
      contactSheetPath: `media/contact-sheets/${workId}/index.html`,
      candidates,
      samples,
    });
  }

  const manifest = {
    version: 1,
    runId,
    generatedAt: catalog.generatedAt,
    catalogVersion: catalog.version,
    catalogSamplingConfigHash: catalog.samplingConfigHash,
    workCount: works.length,
    sampleCount: works.reduce((sum, work) => sum + work.samples.length, 0),
    works,
  };
  await writeFile(
    path.join(reportDir, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );

  const workSections = works.map((work) => {
    const contactSheetAbsolutePath = path.join(root, work.contactSheetPath);
    const contactSheetUrl = pathToUrl(path.relative(reportDir, contactSheetAbsolutePath));
    const sampleFigures = work.samples.map((sample) => {
      const sampleUrl = pathToUrl(path.relative(reportDir, sample.runtimePath));
      const source = sample.source === "video"
        ? `${sample.timestampSeconds.toFixed(3)}s`
        : sample.path;
      return `<figure class="sample ${sample.role}"><img src="${sampleUrl}" alt="${escapeHtml(sample.sampleId)}"><figcaption><strong>${escapeHtml(sample.role)}</strong> · ${escapeHtml(source)}<br>${sample.width}×${sample.height}<br><code>${sample.sha256}</code></figcaption></figure>`;
    }).join("\n");
    const candidateFigures = work.candidates.filter((candidate) => candidate.available)
      .map((candidate) => {
        const candidateUrl = pathToUrl(
          path.relative(reportDir, path.join(root, candidate.path)),
        );
        return `<figure><img src="${candidateUrl}" alt="候选帧 ${candidate.index}"><figcaption>${String(candidate.index).padStart(2, "0")} · ${candidate.timestampSeconds.toFixed(3)}s</figcaption></figure>`;
      }).join("\n");
    const crop = work.sourceCrop;
    return `<section>
      <header><div><h2>${escapeHtml(work.workId)} · ${escapeHtml(work.author)}</h2><p>${escapeHtml(work.caption)}</p></div><span class="type">${escapeHtml(work.contentType)}</span></header>
      <dl>
        <div><dt>原始视频</dt><dd>${escapeHtml(work.sourceVideo)} · ${work.sourceDurationSeconds.toFixed(3)}s</dd></div>
        <div><dt>内容裁剪</dt><dd>${crop.width}×${crop.height} +${crop.x}+${crop.y}</dd></div>
        <div><dt>网页视频</dt><dd>${work.outputVideo.width}×${work.outputVideo.height} · ${work.outputVideo.durationSeconds}s</dd></div>
        <div><dt>采样配置哈希</dt><dd><code>${work.samplingConfigHash}</code></dd></div>
      </dl>
      <h3>最终权威分析样本</h3>
      <div class="samples">${sampleFigures}</div>
      <div class="candidate-title"><h3>12 帧联系表候选</h3><a href="${contactSheetUrl}">打开独立联系表</a></div>
      <div class="candidates">${candidateFigures || "<p>尚未生成联系表</p>"}</div>
    </section>`;
  }).join("\n");
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width">
  <title>媒体分析报告 · ${escapeHtml(runId)}</title>
  <style>
    :root{color-scheme:dark;font-family:Inter,ui-sans-serif,system-ui,sans-serif;background:#0b0d12;color:#f4f5f7}
    *{box-sizing:border-box}body{margin:0;padding:32px}main{max-width:1440px;margin:auto}
    h1,h2,h3,p{margin-top:0}h1{margin-bottom:8px}h2{margin-bottom:6px}h3{font-size:15px;margin:20px 0 10px}
    a{color:#91b7ff}.summary{color:#aab1c0;margin-bottom:28px}section{margin:0 0 32px;padding:22px;background:#151923;border:1px solid #252b38;border-radius:16px}
    header,.candidate-title{display:flex;justify-content:space-between;gap:20px;align-items:flex-start}.type{padding:5px 9px;border-radius:999px;background:#272e3e;color:#c9d7f5;font-size:12px}
    dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 18px;margin:16px 0}dl div{min-width:0}dt{color:#8e96a7;font-size:12px}dd{margin:2px 0 0;overflow-wrap:anywhere}
    code{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;color:#b8c8ea;overflow-wrap:anywhere}
    .samples,.candidates{display:grid;gap:10px}.samples{grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}.candidates{grid-template-columns:repeat(6,minmax(0,1fr))}
    figure{margin:0;overflow:hidden;background:#0b0e14;border:1px solid #272d39;border-radius:10px}figure.primary{border-color:#65d59a;box-shadow:0 0 0 1px #65d59a}
    img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover}figcaption{padding:8px 10px;color:#aeb6c7;font-size:12px;line-height:1.5}
    .sample img{aspect-ratio:auto;max-height:360px;object-fit:contain}
    @media(max-width:800px){body{padding:14px}section{padding:14px}.candidates{grid-template-columns:repeat(2,minmax(0,1fr))}dl{grid-template-columns:1fr}header{display:block}.type{display:inline-block;margin-bottom:12px}}
  </style>
</head>
<body><main>
  <h1>媒体分析报告</h1>
  <p class="summary">${manifest.workCount} 篇作品 · ${manifest.sampleCount} 张权威样本 · 生成于 ${escapeHtml(catalog.generatedAt)} · <a href="manifest.json">manifest.json</a></p>
  ${workSections}
</main></body></html>
`;
  const reportPath = path.join(reportDir, "index.html");
  await writeFile(reportPath, html);
  return reportPath;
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
  validateWorks(works);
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
  const reportPath = await writeMediaAnalysisReport(catalog, results);
  console.log(
    `完成：${results.length} 条作品，共 ${results.reduce((sum, result) => sum + result.work.analysis.samples.length, 0)} 张权威分析图`,
  );
  console.log(`媒体分析报告：${path.relative(root, reportPath)}`);
}

await main();
