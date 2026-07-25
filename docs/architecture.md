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

目前三个能力均由 `providers/dashscope.ts` 实现，使用原生 `fetch`。未来可以分别替换其中任意能力，而不改变路由、索引格式或页面契约。

## 媒体与离线索引

1. `media/catalog-source.json` 为每篇作品声明 `contentType` 和 1～3 个权威样本；每篇必须且只能有一个 `primary`。
2. 有原图的样本直接读取项目内原图；视频样本按人工指定的 `timestampSeconds` 抽取。单图只用 1 张，多图或风格视频使用 2～3 张。
3. `npm run media:contact-sheet -- --work=12` 生成带时间点的缩略图联系表，辅助人工选帧。未标注的新作品会警告并保守回退到视频 20%、50%、80%。
4. `npm run media:prepare` 同时生成网页视频、主样本封面、分析样本和 AAC 原声音轨；标注变化时只重建受影响作品的分析资产。
5. `npm run ai:index` 对每个分析样本调用图片向量 API并归一化；作品向量为其 1～3 个样本向量的归一化均值。
6. `primary` 样本由视觉分析 API生成主体、场景与五个 `[0,1]` 氛围维度。
7. v2 索引记录模型、维度、目录版本、全局及作品采样配置哈希、图片哈希、样本向量、作品向量和场景标签。
8. 样本哈希与作品采样哈希未变化且模型、维度一致时复用旧结果；处理中断时通过临时断点继续，完整索引落盘后删除断点。
9. 旧的固定抽帧索引、模型或维度不同的索引均被明确拒绝，禁止混用。

索引位于 `data/ai-index/index.json`，是可重建的本地生成产物，不需要向量数据库，也不进入 Git。

## 在线匹配

1. 路由只接受 JPEG、PNG、WebP，最大 2MB；照片只保留在请求内存中。
2. 服务端并行获取查询场景分析与查询向量。
3. 对音乐馆全部作品计算：
   `视觉分 = 60% × 最高样本余弦分 + 40% × 作品均值余弦分`。
4. 每篇选择最相近的最多 3 个权威样本；每 4 篇、最多 12 张图片调用一次图片精排。每篇统一限制为最多 3 张，避免视频作品因样本数量获得额外优势。
5. 场景分析与索引标签计算五维氛围相似度。
6. 最终分为 `35% 视觉 + 50% 精排 + 15% 氛围`，各分量限制在 `[0,1]`。
7. 返回全部收藏作品，按最终分降序、`workId` 升序稳定排列。

`matchScore` 是便于演示的综合产品分，不是概率。最高分低于 60 时返回低匹配提示，但仍展示全部相对接近结果。匹配理由由结构化字段套用模板生成，不让模型自由编写。

## 数据与隐私

- Next.js 服务端不保存查询照片；请求结束后不再持有图片正文。
- 查询照片会发送给所配置的第三方 AI API。第三方的数据保留与合规策略不由本项目控制。
- 作品的权威分析样本会在离线建索引和在线精排时发送给第三方 API。
- 正常单元测试全部注入 Provider mock，不访问公网。
- 离线命令 `ai:index`、`ai:smoke` 和运行时 `/api/recommendations` 都会调用真实 API 并消耗配额。

## 部署边界

- `public/media/catalog/` 已进入 Git，可随普通 Next.js 构建发布。
- `data/ai-index/index.json` 是被 Git 忽略的本地生成产物；运行时缺少它会返回 `INDEX_NOT_READY`。
- 完整部署必须通过构建生成、受控构建产物或私有存储下载为运行环境提供索引，具体操作见 [`deployment.md`](deployment.md)。
- 当前没有 Sites、Vinext、Vite、Cloudflare Worker、Modal 或 FastAPI 运行时依赖。
