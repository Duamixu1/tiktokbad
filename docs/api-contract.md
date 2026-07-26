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
source: camera | preset | upload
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
    "summary": "检测到饮品静物，主情绪为清冷高级；已找到画面语义与氛围相近的收藏作品。"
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
        "retrieval": 52,
        "subjectStyle": 45,
        "themeOutfit": 50,
        "sceneEvent": 55,
        "visualTone": 48,
        "mood": 42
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

- `totalLibraryWorks` 是当前有效收藏范围内的作品总数；`returnedCount` 为实际返回的预筛作品数，等于 `min(totalLibraryWorks, 12)`。
- 服务端并行取得图片向量与结构化画面分析，以“向量 Top 6 + 结构化语义 Top 6”组成最多 12 篇的混合预筛；去重不足 12 篇时按向量顺序补齐。结构化语义同时识别东方古风和甜美萌系视觉家族，入选作品的全部权威样本再参加一次多图绝对精排。
- 每个作品只占一个结果；`matchedSampleId` 是该作品五维绝对精排综合分最高的单一样本，supporting 样本不参与平均。
- `breakdown.retrieval` 仅表示 Top 12 召回所用的向量相似度，不参与最终展示分；其余五项均来自 `matchedSampleId`。
- 按未取整绝对契合分降序排列；分数完全相同时按 `workId` 升序，`matchScore` 是其取整展示值。
- `breakdown` 六项和 `matchScore` 均为 `0–100` 整数。
- `queryAnalysis` 必须包含事件语义、七类情绪完整分布和可见画面证据；七类情绪键固定且分数均在 `[0,1]`。
- 没有可见主体的纯色或抽象图片允许 `subjects=[]`；`scene` 和 `evidence` 仍必须包含可见依据。
- 综合分基础值为 `30% 主体与角色风格 + 20% 题材与服装 + 20% 场景与事件 + 15% 色彩/光线/构图 + 15% 七类情绪`；服务端再依据查询与索引中已有的结构化字段校准明显冲突：单人对群像的主体分最多 45，男女冲突的主体分最多 55，校服/毕业服/泳装等互斥题材的服装分最多 40，不相交的明确场景分最多 50；校园、海景、江南园林等具体场景冲突，以及东方园林与校服/毕业/海景的审美冲突，综合分最多 69。它是固定产品标尺上的绝对契合分，不是统计概率，也不受同批候选相对排名影响。
- 当前固定候选库最多包含 43 篇、49 张人工确认的权威样本；服务端使用已有 1024 维索引与索引中的结构化分析混合预筛最多 12 篇作品，再由一次 `qwen3-vl-flash-2026-01-22` 多图请求返回逐样本五维分，不调用 `qwen3-vl-rerank` 专用接口。
- 精排首次返回的 JSON 或逐项维度分未通过结构校验时，服务端允许使用同一模型追加一次仅修复 JSON、字段类型与候选覆盖的请求；根对象、候选项或维度对象中的无害额外字段会被忽略，但候选覆盖、ID 唯一性和五个必需维度仍严格校验。若完整结果中恰有一个未知 ID、一个缺失 ID 且其余 ID 全部合法无重复，可只替换该无歧义的候选 ID，原分数保持不变。不得借此改变模型、候选范围或匹配公式。
- Top 12 精排单次调用最多等待 210 秒；它仍受推荐接口 230 秒端到端预算约束，不能无限等待。
- 推荐处理使用 230 秒端到端预算；浏览器在 240 秒兜底结束等待并允许用户重新分析，反向代理必须在应用预算之后超时。
- 相同图片字节、相同馆藏作品集合、相同索引版本与相同匹配算法版本在同一服务进程的一小时内复用结果；缓存最多保留 32 组，只保存图片 SHA-256 键和结构化响应，不保存图片正文。缓存命中仍生成新的 `requestId`。
- 最高分低于 60 时 `lowConfidence=true`，但仍返回全部排序结果。
- 理由由结构化场景标签模板生成，不允许模型自由编造。
- Provider 或索引失败时返回明确错误，前端展示重试，不返回静态替代结果。

常见错误：

| HTTP | code | 含义 |
|---|---|---|
| 400 | `INVALID_MULTIPART` | 无法解析 multipart 请求 |
| 400 | `IMAGE_REQUIRED` / `INVALID_SOURCE` | 图片或来源字段错误 |
| 400 | `LIBRARY_REQUIRED` / `INVALID_LIBRARY` / `LIBRARY_EMPTY` | 音爆馆范围字段错误或为空 |
| 400 | `UNKNOWN_LIBRARY_WORK` | 请求包含目录中不存在的作品 |
| 413 | `IMAGE_TOO_LARGE` | 图片超过 2MB |
| 415 | `UNSUPPORTED_IMAGE` | 图片格式不支持 |
| 503 | `SERVICE_NOT_CONFIGURED` | 服务端缺少 AI 配置 |
| 503 | `INDEX_NOT_READY` | 本地索引不存在、过期或配置不匹配 |
| 502 | `AI_PROVIDER_ERROR` | 第三方 AI API 调用失败 |
| 422 | `MATCHING_FAILED` | 匹配数据不完整或无法计算 |
| 500 | `INTERNAL_ERROR` | 未分类的服务端异常 |

## 隐私说明

推荐接口不保存用户照片，但会把照片以内存/Base64 形式发送给所配置的第三方 AI API，用于场景分析、图片向量和候选精排。第三方的数据使用与保留策略以其服务条款为准。

## `POST /api/published-works`

请求为 `multipart/form-data`：

```text
image: JPEG | PNG | WebP，必填且最大 2MB
workId: work-NNN，必填且必须存在于媒体目录
```

服务端只从受控媒体目录读取 `workId` 对应的 `audio.m4a`，不接受客户端提供音频路径或任意文件路径。照片与目录音轨由 FFmpeg 合成为 720×1280、H.264/AAC 的 MP4；静态照片按比例居中填充画面，输出时长跟随完整音轨。

成功响应为：

```text
HTTP 200
Content-Type: video/mp4
Cache-Control: no-store
X-Content-Type-Options: nosniff
```

照片、生成中间文件和 MP4 只存在于当前请求的临时目录，响应完成或失败后均删除。浏览器仅在当前页面会话内持有返回的 MP4 Blob；服务端不保存作品记录。

常见错误：

| HTTP | code | 含义 |
|---|---|---|
| 400 | `INVALID_MULTIPART` / `IMAGE_REQUIRED` / `WORK_REQUIRED` | 表单字段缺失或格式错误 |
| 400 | `UNKNOWN_WORK` | 作品不在受控媒体目录中 |
| 413 | `IMAGE_TOO_LARGE` | 图片超过 2MB |
| 415 | `UNSUPPORTED_IMAGE` | 图片格式不支持 |
| 503 | `PUBLISHER_NOT_READY` | 运行环境缺少 FFmpeg 或目录音轨 |
| 502 | `VIDEO_GENERATION_FAILED` | MP4 合成失败或超时 |
| 500 | `INTERNAL_ERROR` | 未分类的服务端异常 |

## 尚未确定

- 登录方式及用户身份字段
- 抖音授权和正式发布接口
- 服务端用户音爆馆持久化

这些信息确定后再扩展契约，避免前后端各自猜测。
