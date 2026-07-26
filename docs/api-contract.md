# HTTP API 契约

浏览器只访问同源 Next Route Handler。服务端校验请求、读取本地向量索引，并按能力调用所配置的第三方 AI API。

所有失败响应使用：

```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "可供用户阅读的错误说明"
  }
}
```

## `POST /api/recommendations`

请求为 `multipart/form-data`：

```text
image: JPEG | PNG | WebP，必填且最大 2MB
source: camera | preset
libraryWorkIds: JSON 字符串数组，例如 ["work-001","work-007"]
```

约束：

- `libraryWorkIds` 去重后最多 100 个，只允许 `work-NNN` 格式。
- 空馆藏返回 `LIBRARY_EMPTY`；前端正常情况下会直接展示空状态而不请求。
- 目录中不存在的作品返回 `UNKNOWN_LIBRARY_WORK`。
- 图片只在请求内存中处理，不写入磁盘或持久缓存。

成功响应：

```json
{
  "requestId": "req-001",
  "queryAnalysis": {
    "semantics": {
      "event": "drink_still_life",
      "eventLabel": "饮品静物",
      "subjects": ["饮品"],
      "scene": ["室内", "桌面"],
      "objects": ["玻璃杯"],
      "lighting": ["柔光"]
    },
    "mood": {
      "primary": "清冷高级",
      "secondary": ["温柔治愈"],
      "scores": {
        "阳光青春": 0.08,
        "温柔治愈": 0.46,
        "甜美元气": 0.12,
        "浪漫松弛": 0.28,
        "清冷高级": 0.82,
        "怀旧伤感": 0.18,
        "酷燃热血": 0.03
      }
    },
    "evidence": ["透明玻璃杯", "低饱和桌面", "柔和侧光"],
    "summary": "检测到饮品静物，主情绪为清冷高级；目前音乐馆暂无强相关匹配，以下为相对接近结果。"
  },
  "lowConfidence": true,
  "totalLibraryWorks": 7,
  "returnedCount": 7,
  "items": [
    {
      "rank": 1,
      "workId": "work-003",
      "matchedSampleId": "work-003-sample-01",
      "matchScore": 48,
      "breakdown": {
        "visual": 52,
        "rerank": 44,
        "mood": 51
      },
      "reason": "饮品画面元素相近，清冷高级情绪相近",
      "coverUrl": "/media/catalog/work-003/poster.jpg",
      "music": {
        "id": "music-003",
        "title": "Bunny2oneKiss7的原声",
        "artist": "Bunny2oneKiss7",
        "durationSeconds": 166,
        "previewUrl": "/media/catalog/work-003/audio.m4a"
      }
    }
  ]
}
```

响应保证：

- `returnedCount === totalLibraryWorks`，返回当前有效收藏范围内的全部作品。
- 每个作品只占一个结果；服务端把上传整图分别与该作品的每张完整权威样本比较，`matchedSampleId` 是综合视觉与精排分最高的单一样本。
- `breakdown.visual` 和 `breakdown.rerank` 均来自 `matchedSampleId`，不得分别取不同样本的最高值，也不得因无关 supporting 样本参与平均而降低。
- 按未取整综合分降序排列；综合分完全相同时按 `workId` 升序，`matchScore` 是其取整展示值。
- `breakdown` 三项和 `matchScore` 均为 `0–100` 整数。
- `queryAnalysis` 必须包含事件语义、七类情绪完整分布和可见画面证据；七类情绪键固定且分数均在 `[0,1]`。
- 没有可见主体的纯色或抽象图片允许 `subjects=[]`；`scene` 和 `evidence` 仍必须包含可见依据。
- 综合分为 `35% 视觉 + 50% 精排 + 15% 七类情绪相似度`；它是产品分，不是统计概率。
- 当前固定候选库最多包含 43 篇、49 张人工确认的权威样本；服务端在一次 `qwen3-vl-flash` 多图请求中返回逐样本精排分，不调用 `qwen3-vl-rerank` 专用接口。
- 精排首次返回的 JSON 或逐项分数未通过结构校验时，服务端允许使用同一模型追加一次仅修复 JSON、字段类型与候选覆盖的请求；若完整结果中恰有一个未知 ID、一个缺失 ID 且其余 ID 全部合法无重复，可只替换该无歧义的候选 ID，原分数保持不变。不得借此改变模型、候选范围或匹配公式。
- 49 图精排单次调用最多等待 210 秒；它仍受推荐接口 230 秒端到端预算约束，不能无限等待。
- 推荐处理使用 230 秒端到端预算；浏览器在 240 秒兜底结束等待并允许用户重新分析，反向代理必须在应用预算之后超时。
- 最高分低于 60 时 `lowConfidence=true`，但仍返回全部相对接近结果。
- 理由由结构化场景标签模板生成，不允许模型自由编造。
- Provider 或索引失败时返回明确错误，前端展示重试，不返回静态替代结果。

常见错误：

| HTTP | code | 含义 |
|---|---|---|
| 400 | `INVALID_MULTIPART` | 无法解析 multipart 请求 |
| 400 | `IMAGE_REQUIRED` / `INVALID_SOURCE` | 图片或来源字段错误 |
| 400 | `LIBRARY_REQUIRED` / `INVALID_LIBRARY` / `LIBRARY_EMPTY` | 音乐馆范围字段错误或为空 |
| 400 | `UNKNOWN_LIBRARY_WORK` | 请求包含目录中不存在的作品 |
| 413 | `IMAGE_TOO_LARGE` | 图片超过 2MB |
| 415 | `UNSUPPORTED_IMAGE` | 图片格式不支持 |
| 503 | `SERVICE_NOT_CONFIGURED` | 服务端缺少 AI 配置 |
| 503 | `INDEX_NOT_READY` | 本地索引不存在、过期或配置不匹配 |
| 502 | `AI_PROVIDER_ERROR` | 第三方 AI API 调用失败 |
| 422 | `MATCHING_FAILED` | 匹配数据不完整或无法计算 |
| 500 | `INTERNAL_ERROR` | 未分类的服务端异常 |

## 隐私说明

本项目服务端不保存用户照片，但会把照片以内存/Base64 形式发送给所配置的第三方 AI API，用于场景分析、图片向量和候选精排。第三方的数据使用与保留策略以其服务条款为准。

## 尚未确定

- 登录方式及用户身份字段
- 抖音授权和正式发布接口
- 服务端用户音乐馆持久化

这些信息确定后再扩展契约，避免前后端各自猜测。
