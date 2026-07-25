# 架构说明

## 运行结构

项目使用原生 Next.js App Router，保持一个客户端单页状态机：

```text
浏览器 UI
  ↓ 同源 multipart
Next Route Handler
  ├─ 服务端调用托管视觉分析 / 图片向量 / 图片精排 API
  └─ 读取本机只读向量索引，完成余弦计算和综合排序
```

- `app/page.tsx` 在 Feed、个人页、音乐馆、相机、发布确认和成功页之间切换。
- 原收藏、音乐馆收藏、选中音乐及发布结果写入 `localStorage`；两类收藏相互独立。
- 浏览器拍摄或选择样片后，经 Canvas 压缩和重编码，最长边 1280px、JPEG 质量 0.85。
- `app/api/recommendations/route.ts` 校验文件和馆藏范围，并在服务端直接执行匹配。
- API Key 只由服务端读取，不使用 `NEXT_PUBLIC_*`，不进入客户端 bundle、日志或响应。
- 当前没有登录、数据库、抖音授权和正式作品上传。

## 能力拆分

`lib/ai/` 不假设所有供应商拥有相同能力，而是定义三个独立边界：

```ts
analyzeImage(image)                    // SceneAnalysis
embedImage(image)                      // number[]
rerankImages(query, candidates)        // candidate scores
```

目前三个能力均由 `providers/dashscope.ts` 实现，使用原生 `fetch`。比赛版本已冻结为分析/精排使用 `qwen3-vl-flash`、向量使用 `qwen3-vl-embedding`，不再安排其他 Provider、付费专用 rerank 或视频直读选型；三个能力边界继续保留，便于独立测试和失败归因。

## 媒体与离线索引

1. `media/catalog-source.json` 为每篇作品声明 `contentType` 和 1～3 个权威样本；每篇必须且只能有一个 `primary`。
2. 有原图的样本直接读取项目内原图；视频样本按人工指定的 `timestampSeconds` 抽取。单图只用 1 张，多图或风格视频使用 2～3 张。
3. `npm run media:contact-sheet -- --work=12` 生成带时间点的缩略图联系表，辅助人工选帧。未标注的新作品会警告并保守回退到视频 20%、50%、80%。
4. `npm run media:prepare` 先遮蔽下载素材两角的抖音水印并检测真实内容区，再生成网页视频、主样本封面、分析样本和 AAC 原声音轨；标注变化时只重建受影响作品的分析资产。
5. `npm run ai:index` 对每个分析样本分别调用图片向量和视觉分析 API；每张样本独立保存向量、事件语义、七类情绪分布与可见证据。
6. `primary` 只决定封面和默认代表图，不会覆盖 supporting 样本的独立分析，也不直接增加匹配权重。
7. v3 索引记录分析结构版本、提示词版本、模型、维度、目录版本、全局及作品采样配置哈希、图片哈希，以及逐样本向量和结构化画面分析；v2 及更早索引被明确拒绝。
8. 样本哈希与作品采样哈希未变化且模型、维度一致时复用旧结果；处理中断时通过临时断点继续，完整索引落盘后删除断点。
9. 旧的固定抽帧索引、模型或维度不同的索引均被明确拒绝，禁止混用。

索引位于 `data/ai-index/index.json`，是可重建的本地生成产物，不需要向量数据库，也不进入 Git。

## 在线匹配

1. 路由只接受 JPEG、PNG、WebP，最大 2MB；照片只保留在请求内存中。
2. 服务端并行获取查询场景分析与查询向量。
3. 上传整图分别与每篇作品的 1～3 张完整权威样本计算余弦视觉分，不对不同内容样本的向量或分数求平均。
4. 当前比赛 Demo 的候选库固定为 43 篇、49 张经人工确认的完整样本；一次把当前收藏范围内的全部候选样本交给 `qwen3-vl-flash`，以严格 JSON 返回逐样本视觉语义精排分。在线链路不再调用需要付费的 `qwen3-vl-rerank` 专用接口。
5. 查询分析与每张样本分析的七类情绪完整分布计算平均绝对差相似度。
6. 每张样本分别计算 `35% 视觉 + 50% 精排 + 15% 七类情绪`，作品只采用最终分最高的单一样本；返回的 `matchedSampleId` 和三个分项始终来自该样本。
7. 返回全部收藏作品，按最终分降序、`workId` 升序稳定排列。

`matchScore` 是便于演示的综合产品分，不是概率。最高分低于 60 时返回低匹配提示，但仍展示全部相对接近结果。匹配理由由结构化字段套用模板生成，不让模型自由编写。

## 数据与隐私

- Next.js 服务端不保存查询照片；请求结束后不再持有图片正文。
- 查询照片会发送给所配置的第三方 AI API。第三方的数据保留与合规策略不由本项目控制。
- 作品的权威分析样本会在离线建索引和在线精排时发送给第三方 API。
- 正常单元测试全部注入 Provider mock，不访问公网。
- 离线命令 `ai:index`、`ai:eval`、`ai:smoke` 和运行时 `/api/recommendations` 都会调用真实 API 并消耗配额。`qwen3-vl-flash` 的免费额度是限时、限量配额，不代表该模型永久免费。

## 可复现评测

- `data/ai-evaluation/gold-v1.json` 保存版本化人工金标准。未被人工点名的候选保持 `unjudged`，不会伪装成已经确认的 0 分负例。
- `npm run ai:eval` 从媒体目录动态建立 49 个同帧用例，并按金标准生成 3 个留出帧、12 个鲁棒性变体、3 张人工照片和 2 张无关合成图。
- 人工照片在发送前缩放到最长边 1280px；生成输入保存在本次本地报告中，原始查询路径和实际查询哈希同时记录。
- 每张人工照片运行两次，报告 Top 1 一致性和 Top 5 Jaccard；其他用例默认运行一次，控制真实 API 成本。
- 指标包含 Recall@1/3/5、MRR、已标注候选内部的 NDCG@5、事件概念、主情绪、情绪 Top 2、低置信度、延迟、请求错误率和 Provider 调用次数。未配置三项估算单价时，费用明确显示为“未配置”，不猜测账单。
- 输出先写入同级临时目录，HTML、JSON 和 CSV 全部完成后再原子重命名为 `artifacts/ai-evaluation/<run-id>/`。已有运行不会被覆盖，中断不会破坏历史报告。
- 普通 `npm test` 只测试数据校验、指标和报告生成，使用 mock 结果且不访问公网；只有显式 `ai:eval` 会运行真实评测。

## 部署边界

- `public/media/catalog/` 已进入 Git，可随普通 Next.js 构建发布。
- `data/ai-index/index.json` 是被 Git 忽略的本地生成产物；运行时缺少它会返回 `INDEX_NOT_READY`。
- 完整部署必须通过构建生成、受控构建产物或私有存储下载为运行环境提供索引，具体操作见 [`deployment.md`](deployment.md)。
- 当前没有 Sites、Vinext、Vite、Cloudflare Worker、Modal 或 FastAPI 运行时依赖。
