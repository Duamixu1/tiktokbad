# CI/CD 与生产部署

## 发布策略

`main` 是唯一自动发布分支。Pull Request 只运行 lint、测试和生产构建；代码合并到
`main` 后，GitHub Actions 才会进入受保护的 `production` Environment 并连接服务器。

每次发布都以完整 Git commit SHA 为不可变版本：

1. CI 使用 Node.js 22.23.1 执行 `npm ci`、lint、测试和生产构建。
2. Workflow 打包源码并生成 SHA-256，服务器校验通过后才解压；较大的媒体素材保存在
   服务器持久化目录，不随每次代码发布重复传输。
3. 服务器构建带完整 commit revision label 的 Docker 镜像。
4. 新版本使用独立 AI 索引目录。它会从当前索引增量复用，再执行生成和一致性校验；
   不会修改线上容器正在读取的索引。
5. 新镜像先监听 `127.0.0.1:3001`，检查首页、媒体目录和 API 输入校验。
6. 候选版本通过后，旧容器改名保留，新容器切换到 `127.0.0.1:3000`。
7. 新容器或 Nginx HTTPS 验收失败时，脚本自动恢复旧容器。
8. 成功后保留最近 3 个回滚容器和 5 份源码 release。

部署使用服务器锁，多个发布不会并发修改生产状态。GitHub Actions 的
`concurrency.cancel-in-progress` 为 `false`，后来的发布会排队，不会中断正在进行的切换。

## GitHub Actions 配置

Workflow 使用名为 `production` 的 Environment。Secrets 和 Variables 可以先配置在仓库级；
具备管理员权限后，建议在 `Settings → Environments` 显式创建 `production`，把配置迁移到
Environment，并启用 required reviewers，避免 `main` 上的意外提交立即触发生产变更。

Actions secrets：

| 名称 | 内容 |
|---|---|
| `DEPLOY_SSH_KEY` | 只用于该仓库和服务器的独立 SSH 私钥，不使用个人密钥 |
| `DEPLOY_KNOWN_HOSTS` | 预先核验的服务器 SSH host key，禁止在 Workflow 中临时 `ssh-keyscan` |

Actions variables：

| 名称 | 示例 | 说明 |
|---|---|---|
| `DEPLOY_HOST` | `101.35.223.4` | 服务器 IP 或主机名 |
| `DEPLOY_USER` | `root` | 部署用户 |
| `DEPLOY_PORT` | `22` | SSH 端口，可省略 |
| `DEPLOY_DOMAIN` | `douyin.sxlx.tech` | 公网验收域名 |
| `DEPLOY_AI_SMOKE` | `0` | `1` 会在切换前运行真实 AI 冒烟测试并消耗 API 配额 |

SSH 用户必须能执行 Docker，并可写入以下目录：

```text
/opt/douyin-music-helper-releases/
/opt/douyin-music-helper-data/
/opt/douyin-music-helper-data/media/
/opt/douyin-music-helper-config/.env.local
```

`.env.local` 只保存在服务器，权限应为 `600`，不通过 Actions 上传。至少包含
`DASHSCOPE_API_KEY`、Provider、模型、维度和 `AI_INDEX_PATH`。运行时索引固定挂载到
`/app/data/ai-index`。媒体目录固定挂载到 `/app/public/media`，部署前必须存在
`/opt/douyin-music-helper-data/media/catalog/catalog.json`。部署脚本会把
`AI_RERANK_MODEL` 强制覆盖为比赛冻结的 `qwen3-vl-flash`，避免服务器遗留配置启用
已停用的付费精排模型。

## 手动发布与回滚

`Actions → CI and production deploy → Run workflow` 可重新部署当前 `main`。相同 commit
重复执行时复用 release、镜像和索引，因此是幂等的。

自动回滚只处理切换期间的失败。部署完成后如需人工回滚：

```bash
docker ps -a --filter 'name=douyin-music-helper-rollback-'
docker stop douyin-music-helper
docker rename douyin-music-helper douyin-music-helper-failed
docker rename <rollback-container> douyin-music-helper
docker start douyin-music-helper
curl --fail https://douyin.sxlx.tech/
```

确认回滚成功前不要删除失败容器、旧索引或旧镜像。
