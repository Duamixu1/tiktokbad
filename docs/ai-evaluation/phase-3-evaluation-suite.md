# 阶段 3：可复现 AI 匹配评测工具

日期：2026-07-25

## 交付结果

- 新增版本化金标准 `data/ai-evaluation/gold-v1.json`。
- 新增显式真实评测命令 `npm run ai:eval`，默认覆盖：
  - 47 个权威样本同帧回查。
  - work-015、034、036 的 3 个未索引留出帧。
  - 3 张权威样本的 JPEG 重压缩、中心裁剪、缩放、亮度/对比度，共 12 个鲁棒性变体。
  - `data/ai-evaluation/queries/photo-1-v1.jpg`、`public/media/presets/photo-2.jpg` 和 `photo-3.jpg` 三张人工照片，每张重复运行两次。
  - 纯灰图和测试图案两个无关图片。
- 每次运行在 `artifacts/ai-evaluation/<run-id>/` 生成：
  - `report.html`：查询图、语义、七类情绪、验收结论和全部候选排名。
  - `summary.json`：机器可读配置、指标、调用、延迟和逐用例结果。
  - `rankings.csv`：每个查询的全部作品排名和人工相关度。
- 输出先写入新的临时目录，三个报告文件完整生成后再原子重命名。已有 run-id 禁止覆盖，失败或中断不会损坏历史报告。
- 报告记录数据集哈希、Git commit、目录和索引版本、分析结构、提示词版本、三个模型、维度、评分公式、调用次数及延迟。
- 三项 Provider 单次调用估算价格全部配置时才计算费用；未配置时明确显示“未配置”，不猜测供应商账单。
- AI 索引增加 `analysisPromptVersion`。提示词改变时旧样本分析会被拒绝复用，保证不同报告配置可比较。

## 人工金标准 v1

未点名作品保持 `unjudged`，不冒充已经人工确认的 0 分负例。Recall 和名次约束仍按完整排名计算；NDCG@5 只比较已经标注的候选内部顺序。

| 查询 | 语义与情绪 | 人工相关度 | 硬验收 |
|---|---|---|---|
| `data/ai-evaluation/queries/photo-1-v1.jpg` | 雨天窗边人像；怀旧伤感 + 清冷高级 | 4、23 为 3 级；8、24 为 2 级 | 四条全部进入 Top 7 |
| `public/media/presets/photo-2.jpg` | 单人毕业照；酷燃热血 + 阳光青春 | 34 为 3 级；35、37 为 2 级；36、38 为 1 级 | 34 必须 Top 1 |
| `public/media/presets/photo-3.jpg` | 江南园林旅行人像；温柔治愈 + 浪漫松弛 | 40、41 为 3 级；39、42、43 为 2 级 | 40 或 41 Top 1；五条全部进入 Top 7 |

`public/media/presets/photo-2.jpg` 的标准已经更正阶段 2 的暂定判断：事件仍是毕业照，但主情绪不是普通“阳光青春”，而是单人直视、强明暗和坚定状态形成的“酷燃热血”；“阳光青春”降为次情绪。

## 指标和通过条件

报告聚合：

- Recall@1、Recall@3、Recall@5。
- MRR。
- 已标注候选内部的 NDCG@5。
- 事件概念准确率。
- 主情绪准确率和情绪 Top 2 准确率。
- 人工组 Top K 覆盖。
- 同帧目标作品 Top 1 和视觉分 100。
- 无关图片 `lowConfidence`。
- 人工图片重复 Top 1 一致率和 Top 5 Jaccard。
- 单次请求延迟及分析、向量、精排调用数。

单个用例的所有显式硬验收都满足时才显示“通过”。即使某个用例 Provider 失败，评测器也会记录错误并继续后续用例，最终报告不会用静态结果补齐。

## 运行方式

完整评测：

```bash
npm run ai:eval
```

只运行一个或多个套件：

```bash
npm run ai:eval -- --suite=human
npm run ai:eval -- --suite=same_frame,robustness
```

可选固定 run-id：

```bash
npm run ai:eval -- --suite=human --run-id=qwen-human-baseline
```

若真实 Provider 在长评测中途失败，可从旧报告续跑：

```bash
npm run ai:eval -- --run-id=qwen-full-r2 --resume-from=qwen-full-r1
```

续跑会严格校验数据集、索引、模型配置、套件与用例哈希，仅复用所有尝试均成功的用例；算法验收未通过但请求完整的结果也会复用，避免选择性重跑美化指标。

完整 67 个用例包含 70 次推荐执行；每次需要分析、向量和对 43 篇作品的分批精排，因此会产生较多真实调用。正式运行前先用 `--suite=human` 检查配置和成本，再运行完整基线。

## 阶段验收

| 检查 | 结果 |
|---|---|
| `npm test` | 通过：18/18，全部使用 mock 结果且不访问公网 |
| 金标准测试 | 通过：三张照片的更正标签、分级相关度和 Top K 约束已冻结 |
| 指标测试 | 通过：分级 NDCG、事件/情绪、重复一致性和失败约束 |
| 报告测试 | 通过：HTML、JSON、CSV 原子生成，已有 run-id 不覆盖 |
| `npx tsc --noEmit` | 通过 |
| `npm run lint` | 通过：0 error、6 个既有 `<img>` warning |
| `npm run build` | 通过 |
| `git diff --check` | 通过 |
| `npm run ai:index:check` | 按预期拒绝本机旧索引；阶段 4 重建 |

阶段 3 没有调用公网。当前本地 AI 索引仍是阶段 0 的旧版本，真实 `ai:eval` 会按预期拒绝它；阶段 4 将先生成包含 47 张样本分析和提示词版本的新 v3 索引，再运行 Qwen 真实基线。

## 阶段边界

本阶段证明评测数据、输入生成、指标和报告链路可以复现，不证明现有 Qwen 排名已经达到金标准。具体成功率、失败案例、真实延迟和费用必须以阶段 4 生成的报告为准。
