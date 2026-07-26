# 音爆 IN BOOM H5 Demo

手机竖屏优先的产品演示，支持“浏览作品 → 音爆馆 → 网页拍照/相册上传 → 视觉语义推荐 → 选择音乐 → 生成 MP4 → 我的作品播放”的闭环。43 条视频默认全部已入馆，也可单独移除。

当前版本包含 43 条真实视频 Feed、默认全量入馆的音爆馆、相机与真实相册入口、人工可控的媒体分析采样管线，以及由 Next.js 服务端调用阿里云百炼视觉模型的真实推荐链路。收藏状态保存在本机 `localStorage`；生成的 MP4 仅保留在当前浏览器页面会话，不包含账号、数据库、抖音接口或长期作品存储。

## 本地开发

日常开发需要 Node.js `>=22.13.0`。发布作品会调用 FFmpeg 合成 MP4；Docker 镜像已内置 FFmpeg，本机开发需自行安装。重新处理原始媒体时也需要 FFmpeg。

```bash
npm install
cp .env.example .env.local
```

仓库已包含网页播放所需的优化媒体和 3 张固定演示照片。媒体管线会遮蔽下载视频左上角与右下角的抖音水印区域，检测真实画面边界后再裁剪转码，避免水印让主体缩成小块。只有拿到共享的 `source-media/videos`、`source-media/screenshots` 原始素材并需要重新转码或选帧时，才运行 `npm run media:prepare`。

在 `.env.local` 中填写 `DASHSCOPE_API_KEY`，然后生成本地向量索引：

```bash
npm run ai:index
npm run ai:index:check
npm run ai:eval
npm run ai:smoke
npm run dev
```

`ai:index` 会读取 `public/media/catalog/catalog.json` 中每篇作品的 1～3 个权威分析样本，为每张样本分别调用真实图片向量和场景分析 API，保存事件语义、七类情绪分布与可见证据，并将索引写入被 Git 忽略的 `data/ai-index/index.json`。样本与标注未变化时会复用已有结果；执行中断时保留同目录断点，成功后自动清理；模型、分析结构、提示词、向量维度或采样配置变化时拒绝混用。

普通开发检查不访问公网，也不需要 API Key。`media:check` 只在本机具备原始媒体时执行，`ai:index:check` 只在已经生成本地索引时执行：

```bash
npm run media:check
npm run lint
npm test
npm run build
git diff --check
```

`npm run ai:eval` 使用版本化金标准运行同帧、留出帧、鲁棒性、人工照片和无关图评测，在 `artifacts/ai-evaluation/<run-id>/` 原子生成 HTML、JSON、CSV 报告。它默认运行全部套件，也可用 `npm run ai:eval -- --suite=human` 只运行人工照片；中途出现 Provider 错误时，用新的 `--run-id` 配合 `--resume-from=<旧 run-id>` 可复用旧报告中已成功的用例，只补跑失败部分。真实评测都会调用 API 并可能产生较多费用。

`npm run ai:smoke` 是 CLI 端到端在线检查；它默认把第一篇作品的权威样本原帧作为查询图，在全部 43 篇作品中以向量 Top 6 与结构化语义 Top 6 混合预筛最多 12 篇，再执行一次五维绝对精排和固定冲突校准。结构化语义同时识别东方古风与甜美萌系视觉家族；校准会区分人物性别，并让校园、海景、江南园林等具体场景优先于泛化的“绿植”标签；同图、同馆藏、同索引与同算法版本的一小时内重复请求复用进程内结果。`npm run ai:smoke -- --representative` 会进一步检查 7 个固定代表样本，覆盖 supporting 帧、work-015 人像/风景双图、运动、毕业与江南园林画面。每个用例都要求原作品 Top 1、召回分 100、综合分不低于 95。图片精排复用 `qwen3-vl-flash-2026-01-22`，不调用付费的 `qwen3-vl-rerank` 专用接口。`ai:index`、`ai:eval`、`ai:smoke` 和运行中的推荐接口都会消耗第三方 AI API 配额；免费额度有有效期和用量上限。

## 项目结构

```text
app/
  page.tsx                    单页状态机、Feed、相机和音乐交互
  api/recommendations/        同源图片校验与服务端匹配
lib/
  ai/                         能力拆分的 Provider、索引读取和匹配器
scripts/
  prepare-media.mjs           视频转码、权威采样、联系表、封面和音频生成
  ai-index.ts                 增量生成离线向量索引
  ai-index-check.ts           校验索引与媒体是否一致
  ai-eval.ts                  运行版本化真实 AI 评测并生成报告
  ai-smoke.ts                 真实托管 API 冒烟测试
  demo-check.ts               赛前检查服务端配置、索引和运行时媒体
data/ai-evaluation/           人工金标准与评测集配置
data/ai-evaluation/queries/   为复现历史报告保留的人工查询原图
media/catalog-source.json     作品信息及权威分析样本配置
source-media/                 原始视频、截图和拼豆唱片素材的英文统一入口
vinyl-artwork-source/         43 张拼豆唱片原始 PNG（由旧中文目录改名）
media/contact-sheets/         人工选帧联系表，不提交
artifacts/media-analysis/     可检查的媒体分析报告，不提交
artifacts/ai-evaluation/      可检查的 AI 排名与指标报告，不提交
public/media/                 网页视频、封面、分析样本和音频
public/media/vinyl/           43 张裁切优化后的拼豆唱片
public/media/presets/         3 张固定演示照片和相机背景素材
data/ai-index/                本地生成的 AI 索引，不提交
docs/                         架构、HTTP 契约与部署说明
tests/                        不访问公网的单元和结构测试
```

产品运行时统一读取 `public/media/catalog/catalog.json` 的 43 条作品，音爆馆不再维护另一套硬编码内容。原始素材通过 `source-media/videos`、`source-media/screenshots` 和 `source-media/vinyl-artwork` 这三个英文入口供生成脚本使用；受兼容约束，旧的本机 `video/`、`name/` 目录仍保留并由前两项软链接指向，不进入普通 Git 历史。固定演示照片位于 `public/media/presets/photo-1.jpg`～`photo-3.jpg`，网页优化媒体位于 `public/media/catalog/`，两者均随代码提交，使新成员克隆后可直接演示完整流程。媒体处理与 AI 索引仍是两条独立的增量流程。

## 标注分析样本

先生成某篇作品的缩略图联系表：

```bash
npm run media:contact-sheet -- --work=12
```

在 `media/contact-sheets/work-012/index.html` 查看明确时间点，再编辑 `media/catalog-source.json`。`single_image` 只能配置 1 张；`multi_image` 和 `video_style` 配置 2～3 张；每篇必须且只能有一个 `primary`。有原图时使用 `{ "source": "image", "path": "项目内图片路径" }`，否则使用 `{ "source": "video", "timestampSeconds": 12.5 }`。修改后依次运行：

```bash
npm run media:prepare
npm run ai:index
```

`media:prepare` 只会重建受影响作品的网页媒体和分析图，并在 `artifacts/media-analysis/<run-id>/index.html` 生成包含候选帧、最终样本、裁剪区域、尺寸和 SHA-256 的本地检查报告。`ai:index` 再增量更新受影响作品的向量与场景分析。未写 `analysis` 的新作品会警告并暂时采用视频 20%、50%、80% 三帧；该回退不应代替人工标注。

## AI 与隐私边界

- 比赛版本固定使用 DashScope：画面分析与多图精排为 `qwen3-vl-flash-2026-01-22`，图片向量为 `qwen3-vl-embedding`；后续不再进行其他 Provider/API 选型。
- 浏览器只请求同源 `POST /api/recommendations`，看不到 API Key。
- 推荐接口不把用户照片写入磁盘、索引或持久缓存；发布接口仅使用请求级临时目录并在响应前清理。
- 照片会被发送给 `.env.local` 中配置的第三方 AI API 进行分析、向量化和精排；第三方如何处理数据以其服务条款为准。
- 任何 API 或索引失败都会返回明确错误，前端不会伪造推荐结果。
- 预设照片未来可以缓存真实 API 结果；用户拍摄照片不得进入持久缓存。

## 部署

比赛现场使用本机生产模式：将阶段 4 已验证的 `data/ai-index/index.json` 和 `.env.local` 安全复制到演示机，不提交到 Git；启动前依次运行 `npm ci`、`npm run demo:check`、`npm run build` 和 `npm run start`。仅连接 Git 自动部署时，Feed 可以运行，但推荐接口会返回 `INDEX_NOT_READY`。

环境变量、索引处理和部署检查见 [`docs/deployment.md`](docs/deployment.md)。

## 两人协作

- 前端主要负责 `app/page.tsx`、浏览器状态、相机交互和样式。
- 后端主要负责 `app/api/`、`lib/ai/`、索引脚本及 [`docs/api-contract.md`](docs/api-contract.md)。
- 页面不直接导入 AI Provider；接口字段变化先同步契约和 mock 测试。
- 本地生产模式使用 `npm run build && npm run start`。

详细设计见 [`docs/architecture.md`](docs/architecture.md)。
