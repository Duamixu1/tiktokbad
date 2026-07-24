# HTTP API 契约草案

本文描述下一阶段的前后端协作边界，接口尚未实现。路径以同仓库的 Next Route Handlers 为例；若后端独立部署，只需替换 API base URL。

所有响应使用 JSON。失败响应统一为：

```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "可供用户阅读的错误说明"
  }
}
```

## 音乐馆

### `GET /api/library`

返回当前用户收藏的图文作品及其音乐：

```json
{
  "items": [
    {
      "workId": "work-001",
      "title": "把今天的温柔装进相册里",
      "coverUrl": "https://cdn.example.com/work-001.jpg",
      "music": {
        "id": "music-01",
        "title": "晚风收藏家",
        "artist": "Lumi",
        "durationSeconds": 166,
        "previewUrl": "https://cdn.example.com/music-01.mp3"
      }
    }
  ]
}
```

### `POST /api/library`

请求：

```json
{ "workId": "work-001" }
```

重复收藏应返回成功，避免用户重复点击产生错误。

### `DELETE /api/library/:workId`

移除一条收藏。目标不存在时也应返回成功。

## AI 音乐推荐

### `POST /api/recommendations`

请求：

```json
{
  "imageUrls": ["https://cdn.example.com/upload/image-01.jpg"],
  "limit": 10
}
```

响应：

```json
{
  "items": [
    {
      "rank": 1,
      "match": 98,
      "reason": "柔和光线与松弛叙事高度契合",
      "music": {
        "id": "music-01",
        "title": "晚风收藏家",
        "artist": "Lumi",
        "durationSeconds": 166,
        "coverUrl": "https://cdn.example.com/music-01.jpg",
        "previewUrl": "https://cdn.example.com/music-01.mp3"
      }
    }
  ]
}
```

`match` 为 `0–100` 的演示评分，`items` 按匹配度降序排列。首版可同步返回；只有真实推理稳定超过普通 HTTP 超时时间后，再引入任务 ID 和轮询。

## 尚未确定

- 登录方式及用户身份字段
- 抖音授权和正式发布接口
- 上传凭证、文件大小与格式限制
- 分页策略和数据保留周期

这些信息确定后再扩展契约，避免前后端各自猜测。
