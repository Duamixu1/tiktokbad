# 部署说明

## 运行要求

项目使用原生 Next.js App Router，需要支持 Node.js `>=22.13.0`、FFmpeg 和 Route Handler 的运行环境：

```bash
npm install
npm run build
npm run start
```

仓库 Dockerfile 已在运行镜像中安装 FFmpeg，用于把用户照片与目录 AAC 原声合成为请求级 MP4。非 Docker 部署必须确保 `ffmpeg` 位于服务进程的 `PATH`；生成文件只使用操作系统临时目录并在请求结束时删除。

`public/media/catalog/` 和 `public/media/presets/photo-1.jpg`～`photo-3.jpg` 已随 Git 提交，普通克隆和构建可以直接展示 43 条视频 Feed 并使用 3 张固定演示照片。原始 `video/`、`name/` 不参与运行时部署。

三张固定演示照片合计约 16.9 MiB，部分文件保留 EXIF 源信息。当前本机比赛模式接受这一体积；公开仓库或远程部署前必须确认人物素材授权与元数据隐私。阶段 3/4 使用的旧雨天查询图保存在 `data/ai-evaluation/queries/photo-1-v1.jpg`，不由网页直接加载；替换产品样片不会静默改变历史人工基准。

## 服务端环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DASHSCOPE_API_KEY` | 无 | 必填，只能保存在服务端 |
| `AI_ANALYSIS_PROVIDER` | `dashscope` | 当前只支持 `dashscope` |
| `AI_EMBEDDING_PROVIDER` | `dashscope` | 当前只支持 `dashscope` |
| `AI_RERANK_PROVIDER` | `dashscope` | 当前只支持 `dashscope` |
| `AI_ANALYSIS_MODEL` | `qwen3-vl-flash-2026-01-22` | 场景分析模型 |
| `AI_EMBEDDING_MODEL` | `qwen3-vl-embedding` | 图片向量模型 |
| `AI_EMBEDDING_DIMENSION` | `1024` | 必须与索引维度一致 |
| `AI_RERANK_MODEL` | `qwen3-vl-flash-2026-01-22` | 多图视觉语义精排模型；不得配置为付费专用的 `qwen3-vl-rerank` |
| `AI_INDEX_PATH` | `data/ai-index/index.json` | 运行时索引路径 |
| `DASHSCOPE_BASE_URL` | `https://dashscope.aliyuncs.com` | 百炼区域端点 |

禁止使用 `NEXT_PUBLIC_*` 暴露上述配置。

## AI 索引

AI 索引是可重建产物，默认被 Git 忽略。只从 Git 自动部署时，网页和 Feed 可以运行，但推荐接口会返回 `INDEX_NOT_READY`。

比赛现场采用已确定的本机生产模式：由项目维护者将已经通过阶段 4 验证的 `data/ai-index/index.json` 和 `.env.local` 安全复制到演示机，执行赛前检查后启动。它们不进入 Git，也不通过浏览器下载。

```bash
npm ci
npm run demo:check
npm run build
npm run start
```

`demo:check` 不访问公网，会确认 Key 只存在于服务端配置、模型和维度符合冻结版本、目录恰有 43 篇作品、索引恰有 49 个样本，并验证视频、封面、音轨、分析样本和预设照片均可读取。它通过后仍需执行一次真实 API 检查，以确认账户和网络状态：

```bash
npm run ai:smoke -- --representative
```

如果比赛改为远程 Node.js 主机，使用相同的受控产物注入策略：把同一份已验证索引复制到服务器的 `AI_INDEX_PATH`，把环境变量配置在平台服务端，然后执行相同检查。不要在远程环境重新生成一份未经评测的新索引。

对于无持久磁盘的 Serverless 平台，索引必须被包含在推荐路由的部署产物中或在每个运行实例启动时可读取；不要依赖请求期间写入本地文件。

远程主机的反向代理必须让应用先结束推荐请求。当前应用预算为 230 秒、浏览器兜底为 240 秒，Nginx 对 `/api/recommendations` 的 `proxy_read_timeout` 应设置为 250 秒或更长；不要保留低于应用预算的默认值，否则慢请求会被代理提前返回 504。

需要重新生成索引时，先运行：

```bash
npm run ai:index
npm run ai:index:check
```

`ai:smoke` 默认把第一篇作品的权威样本原帧放回全部 43 篇作品中检索；追加 `-- --representative` 后会检查 7 个固定代表样本。每个用例都要求原作品 Top 1、视觉分 100、综合分不低于 95。命令会调用真实 DashScope API 并消耗配额。当前精排使用 `qwen3-vl-flash-2026-01-22` 的独立免费额度，但该额度有有效期和用量上限；比赛前应在百炼控制台确认剩余额度。

## 部署验收

- 首页 43 条视频、封面和音轨均可读取。
- 服务端环境中不存在 `NEXT_PUBLIC_DASHSCOPE_API_KEY`。
- `POST /api/recommendations` 不返回 `SERVICE_NOT_CONFIGURED` 或 `INDEX_NOT_READY`。
- 确认 43 条作品默认全部已入馆，再完成“拍照/样片 → 推荐 → 选择音乐 → 发布成功”流程。
