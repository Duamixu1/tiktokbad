# 抖音音乐小助手 H5 Demo

手机竖屏优先的产品演示，用静态数据和浏览器本地状态模拟“浏览图文 → 收藏到音乐馆 → 发布作品 → AI 推荐音乐 → 发布成功”的完整闭环。

- 在线演示：[douyin-phi-drab.vercel.app](https://douyin-phi-drab.vercel.app/)
- 当前阶段：纯前端 Demo，不接入抖音、账号、数据库或真实 AI
- 状态保存：仅使用 `localStorage`，不同设备之间不会同步

## 本地开发

需要 Node.js `>=22.13.0`。

```bash
npm install
npm run dev
```

常用检查：

```bash
npm run lint
npm test
npm run build:vercel
```

`npm test` 会先生成 Sites/vinext 构建，再检查服务端渲染结果和关键移动端样式。Vercel 使用 `npm run build:vercel`。

## 项目结构

```text
app/
  page.tsx          单页演示状态机、静态作品及音乐数据
  globals.css       手机画布、页面及弹层样式
  layout.tsx        页面元数据和移动端 viewport
docs/
  architecture.md   当前架构和前后端协作边界
  api-contract.md   下一阶段建议的 HTTP 接口契约
public/media/       已压缩的演示视频和封面
tests/              构建产物与关键交互结构检查
worker/             Sites/vinext 运行入口
```

原始 `example.mp4` 仅作为本地素材保留并已加入 `.gitignore`；网页加载的是 `public/media/example-web.m4v`。

## 两人协作建议

- 前端负责 `app/`、浏览器状态、交互和样式。
- 后端优先在同一仓库的 `app/api/` 中实现接口，按 [`docs/api-contract.md`](docs/api-contract.md) 对接；不要让页面直接依赖数据库代码。
- 一项功能一个分支，通过 Pull Request 合并；提交前至少运行 `npm run lint` 和 `npm test`。
- 接入真实后端时，先新增一个薄的 API client，再逐步替换 `page.tsx` 中的静态数据和 `localStorage`，无需重写页面状态机。

详细决策见 [`docs/architecture.md`](docs/architecture.md)。

## 部署

Vercel 是对外演示的主部署：

```bash
vercel --prod
```

项目同时保留 `.openai/hosting.json` 和 vinext 配置，以便继续通过 Sites 构建和部署。
