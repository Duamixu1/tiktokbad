# 项目协作说明

## 产品边界

这是“音爆（IN BOOM）”的手机竖屏 H5 Demo，面向抖音图文作品的音乐收藏与推荐场景。当前版本包含 43 条本地视频、49 张人工确认的权威分析样本、3 张固定演示照片、网页相机、音爆馆收藏和由 Next.js 服务端调用托管 AI API 的视觉语义推荐。

项目暂不包含真实抖音接口、账号、数据库或正式发布。浏览器状态使用 `localStorage`；服务端不保存用户照片，但照片会发送给所配置的第三方 AI API。

## 修改原则

- 保持现有单页状态机，除非需求明确需要新路由。
- 前端只调用同源 HTTP API，不直接导入 `lib/ai/` 或读取服务端环境变量。
- AI 能力按分析、向量、精排分别实现；不要假设供应商接口可以互换。
- 比赛版本冻结为 DashScope：分析与精排使用 `qwen3-vl-flash-2026-01-22`，向量使用 `qwen3-vl-embedding`；不再进行其他 Provider、付费 `qwen3-vl-rerank` 或视频直读选型。
- 比赛版本冻结当前 `scene-analysis-v2`、提示词 v6、1024 维索引、35/50/15 公式和 60 分低置信度阈值；没有新增独立人工标注时不做消融或调权，阶段 5/6 延期到赛后。
- 接口变化先同步 `docs/api-contract.md`。
- 不删除 `video/`、`name/`、`media/`、`public/media/catalog/`、`public/media/presets/photo-1.jpg`～`photo-3.jpg` 或 `data/ai-evaluation/queries/photo-1-v1.jpg`。
- `media/catalog-source.json` 的 `analysis.samples` 是算法采样的权威配置；每篇 1～3 张且必须恰有一个 `primary`，不得恢复固定均匀抽帧。
- 不删除“抖音原收藏”和“收藏到音爆馆”中的任意一个，两者是独立状态。
- 保持 `360–430px` 手机宽度、全面屏安全区和桌面居中预览可用。
- API Key 只能用于服务端，禁止放入 `NEXT_PUBLIC_*`、客户端代码、日志或响应。
- 普通测试必须使用 Provider mock，不访问公网；开发脚本中的真实调用只放在 `ai:index`、`ai:eval` 与 `ai:smoke`，运行时仅由同源推荐路由调用 Provider。
- `data/ai-index/index.json` 不进入 Git；部署真实推荐前必须明确索引如何进入运行环境，不能把 UI 构建成功当作推荐链路可用。

## 完成检查

```bash
npm run lint
npm test
npm run build
git diff --check
```

本机具备原始媒体时追加 `npm run media:check`；已经生成索引时追加 `npm run ai:index:check`。涉及真实 AI 时，配置 `.env.local` 后另行执行：

```bash
npm run ai:index
npm run demo:check
npm run ai:smoke
```

涉及交互或样式时，还要以生产模式在 360、390、430px 检查完整主流程和弹层底部内容。
