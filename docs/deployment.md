# 部署说明

## 运行要求

项目使用原生 Next.js App Router，需要支持 Node.js `>=22.13.0` 和 Route Handler 的运行环境：

```bash
npm install
npm run build
npm run start
```

`public/media/catalog/` 已随 Git 提交，普通克隆和构建可以直接展示 43 条视频 Feed。原始 `video/`、`name/`、`photo/` 不参与运行时部署。

## 服务端环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DASHSCOPE_API_KEY` | 无 | 必填，只能保存在服务端 |
| `AI_ANALYSIS_PROVIDER` | `dashscope` | 当前只支持 `dashscope` |
| `AI_EMBEDDING_PROVIDER` | `dashscope` | 当前只支持 `dashscope` |
| `AI_RERANK_PROVIDER` | `dashscope` | 当前只支持 `dashscope` |
| `AI_ANALYSIS_MODEL` | `qwen3-vl-flash` | 场景分析模型 |
| `AI_EMBEDDING_MODEL` | `qwen3-vl-embedding` | 图片向量模型 |
| `AI_EMBEDDING_DIMENSION` | `1024` | 必须与索引维度一致 |
| `AI_RERANK_MODEL` | `qwen3-vl-flash` | 多图视觉语义精排模型；不得配置为付费专用的 `qwen3-vl-rerank` |
| `AI_INDEX_PATH` | `data/ai-index/index.json` | 运行时索引路径 |
| `DASHSCOPE_BASE_URL` | `https://dashscope.aliyuncs.com` | 百炼区域端点 |

禁止使用 `NEXT_PUBLIC_*` 暴露上述配置。

## AI 索引

AI 索引是可重建产物，默认被 Git 忽略。只从 Git 自动部署时，网页和 Feed 可以运行，但推荐接口会返回 `INDEX_NOT_READY`。

完整部署必须选择一种索引供应方式：

1. 在受控构建阶段运行 `npm run ai:index`。
2. 将验证过的索引作为不公开的构建产物注入。
3. 在启动阶段从私有对象存储下载到 `AI_INDEX_PATH`。

对于无持久磁盘的 Serverless 平台，索引必须被包含在推荐路由的部署产物中或在每个运行实例启动时可读取；不要依赖请求期间写入本地文件。

无论采用哪种方式，部署后都应执行等价于以下命令的检查：

```bash
npm run ai:index:check
npm run ai:smoke
```

`ai:smoke` 默认把第一篇作品的权威样本原帧放回全部 43 篇作品中检索；追加 `-- --representative` 后会检查 7 个固定代表样本。每个用例都要求原作品 Top 1、视觉分 100、综合分不低于 95。命令会调用真实 DashScope API 并消耗配额。当前精排复用 `qwen3-vl-flash` 的独立免费额度，但该额度有有效期和用量上限；部署前应在百炼控制台确认剩余额度。

## 部署验收

- 首页 43 条视频、封面和音轨均可读取。
- 服务端环境中不存在 `NEXT_PUBLIC_DASHSCOPE_API_KEY`。
- `POST /api/recommendations` 不返回 `SERVICE_NOT_CONFIGURED` 或 `INDEX_NOT_READY`。
- 完成“收藏到音乐馆 → 拍照/样片 → 推荐 → 选择音乐 → 发布成功”流程。
