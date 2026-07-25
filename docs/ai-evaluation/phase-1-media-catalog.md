# 阶段 1：43 条媒体目录与抽帧透明化

## 2026-07-26 work-001 素材替换

- 原始 `video/1.mp4` 与 `name/1.jpg` 经确认被有意替换。
- 作者更新为“冉鲸鱼”，文案更新为“音乐一响，夏天登场。#海边”，音乐标题随之更新为“冉鲸鱼的原声”。
- 新视频为 24.056 秒的海边人像作品；根据 12 帧联系表，从 `single_image` 改为 `video_style`。
- 人工选择 1.203 秒为 primary，13.012 秒和 20.885 秒为 supporting，分别覆盖主画面、全身远景和近景人像。
- 全库权威样本从 47 张增加为 49 张；媒体检查通过。
- AI 索引只新增计算 work-001 的 3 张样本，其余 46 张复用。真实同帧 smoke 中 work-001 Top 1、视觉分 100、综合分 99。

日期：2026-07-25

## 交付结果

- `media/catalog-source.json` 已从 33 条扩展到 43 条。
- `public/media/catalog/catalog.json` 已生成 43 篇作品、47 张权威分析样本。
- 所有作品均显式配置 1～3 张样本，且恰有一个 `primary`，未使用回退抽帧。
- 媒体脚本不再写死作品总数，改为校验作品编号必须从 1 连续递增，并要求作者与文案非空。
- 43 篇作品的 12 帧联系表已生成，检查入口为 `media/contact-sheets/index.html`。
- `npm run media:prepare` 现在还会生成 `artifacts/media-analysis/<run-id>/index.html` 和 `manifest.json`，展示候选帧、最终样本、角色、时间点、裁剪区域、输出尺寸、SHA-256 和实际运行路径。
- 联系表与分析报告都是本地可重建检查产物，默认不进入 Git；最终网页媒体继续随仓库版本管理。

## 34～43 人工采样决定

| 作品 | 类型 | 权威样本 |
|---|---|---|
| 34 | `multi_image` | 1.353s supporting；10.206s primary；25.698s supporting |
| 35 | `single_image` | 13.012s primary |
| 36 | `video_style` | 2.708s supporting；6.857s primary |
| 37 | `single_image` | 16.252s primary |
| 38 | `single_image` | 16.252s primary |
| 39 | `single_image` | 14.632s primary |
| 40 | `single_image` | 15.172s primary |
| 41 | `single_image` | 16.252s primary |
| 42 | `single_image` | 12.459s primary |
| 43 | `single_image` | 13.012s primary |

选择依据：

- 34 是包含多张网球照片的图集，三张样本分别覆盖正面人物、网球动作和持拍姿态，动态网球画面作为 primary。
- 36 是从日常服装过渡到学士服的连续风格视频，supporting 保留转场前状态，primary 使用稳定的学士服画面。
- 35、37～43 的 12 帧内容没有实质变化，因此每篇只保留一张中段稳定帧，避免重复样本放大同一作品权重。

## 多图修正

复查报告时确认 `work-015` 实际是双图作品，已从 `single_image` 修正为 `multi_image`：

- 2.289s：人物与海面完整画面，`primary`
- 4.274s：礁石海浪完整画面，`supporting`

匹配器同步改为把上传整图分别与作品的每张完整样本计算视觉和精排分，再采用最终分最高的单一样本。无关 supporting 样本不会通过均值稀释已有强匹配；返回的 `matchedSampleId`、视觉分和精排分也不会来自不同样本。

## 验收记录

| 检查 | 结果 |
|---|---|
| `npm run media:check` | 通过：43 条作品、47 张权威分析图 |
| `npm test` | 通过：13/13 |
| `npm run lint` | 通过：0 error、6 个既有 `<img>` warning |
| `npm run build` | 通过 |
| `git diff --check` | 通过 |
| HTML 报告资源检查 | 43 篇、47 张样本、516 张候选帧；607 个本地引用全部存在 |

本机阶段 0 的 AI 索引仍只有 33 条。`npm run ai:index:check` 已按预期拒绝该旧索引并提示“媒体目录或权威采样配置已变化”。阶段 1 没有调用真实 AI API；43 条 Qwen 索引会在阶段 4 的基线评测中重建。

## 阶段边界

本阶段证明媒体目录、人工选帧、产物哈希和检查报告可复现，不证明 AI 匹配效果。七类情绪与深层语义契约从阶段 2 开始，真实效果评测从阶段 3～5 完成。
