# 阶段 0：AI 配对优化前基线

记录日期：2026-07-25
基准提交：`949d2cc`（`origin/main`）

## 基线范围

本阶段只固化开始 AI 配对测试与优化前已经存在的产品修改，不引入新的匹配算法。

当前产品修改包括：

- 产品名称更新为“音爆（IN BOOM）”。
- Feed 点赞、收藏、分享及相关图标和交互调整。
- 个人页、快捷入口和服务插件界面调整。
- AI 推荐交互文案和试听行为调整。
- 媒体管线增加水印区域遮蔽、真实内容区检测和裁剪。
- 媒体管线版本提升到 3，目录版本提升到 4。
- 33 条现有网页视频、封面及分析样本按新裁剪流程重新生成。
- 对应结构测试、架构说明和协作说明同步更新。
- 新增 AI 配对测试与优化总计划 `plan.md`。

阶段 1 才会把作品目录从 33 条扩展到 43 条。

## 文件与数据边界

- `.env.local` 被 Git 忽略，没有进入待提交文件。
- `data/ai-index/index.json` 被 Git 忽略。
- `video/`、`name/`、`photo/` 原始素材被 Git 忽略。
- `public/logo/.DS_Store` 被 Git 忽略。
- 新增 Logo 均为本地 SVG；其中 `public/logo/title.svg` 约 2.5 MB。
- 未发现常见格式的 API Key 或私钥进入待提交文本和 SVG。

## 基线检查

### `npm run lint`

通过，无 error；保留 6 个既有的 `@next/next/no-img-element` warning。

### `npm test`

通过：

- tests: 11
- pass: 11
- fail: 0

这些测试只证明当前结构、mock Provider 和匹配公式按预期运行，不代表真实 AI 推荐效果已经得到验证。

### `npm run build`

通过。Next.js 生产构建、TypeScript 检查和静态页面生成均成功。

### `git diff --check`

通过。

### `npm run ai:index:check`

通过：

- 作品：33
- 分析样本：33
- 向量模型：`qwen3-vl-embedding`
- 维度：1024
- 索引生成时间：`2026-07-25T08:22:28.870Z`

### `npm run media:check`

预期失败。

原因是原始 `video/` 和 `name/` 已包含 34～43，但当前 `media/catalog-source.json` 仍只声明 1～33。该失败是阶段 1 的明确输入，不在阶段 0 中通过放宽检查或忽略多余素材来掩盖。

## 阶段 0 结论

当前 33 条产品基线可以通过普通测试、索引检查和生产构建。媒体检查唯一已知失败是 34～43 尚未进入权威目录。阶段 1 可以在此基线上开始 43 条媒体接入与抽帧透明化。
