# D004 当前锁文件复验

基线 `066982b84cfc9b4dda6f20086cf2a5a82b042aba`，D004 合同、领域代码、适配器、HTTP 用例和锁文件未改。使用已有本地镜像创建独立 PostgreSQL、Redis 和 MinIO 容器，仅发布至回环地址。合成用户通过产品 HTTP 测试入口访问真实 API 和隔离 PostgreSQL。

在仓库根目录启动：

```bash
PGPORT=56542 REDIS_PORT=56579 MINIO_PORT=56500 MINIO_CONSOLE_PORT=56501 docker compose -f apps/api/docker-compose.dev.yml -p wsx-role-d004-dec01 up -d --no-build --pull never --wait postgres redis minio
```

在 `apps/api` 运行：

```bash
COMPOSE_PROJECT_NAME=wsx-role-d004-dec01 WORKSPACEX_REUSE_INFRA=1 PGPORT=56542 REDIS_PORT=56579 MINIO_PORT=56500 WORKSPACEX_DB=wsx_d004_dec01 ./node_modules/.bin/vitest run tests/files/growth-candidates-http.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/wsx-role-d004-vt.json
```

退出 **1**，**5/6**。输入差异、持久产物回读和服务端审计、权限边界、跨组织拒绝、复制工件拒绝均通过。唯一失败为 D004 身份坐标的锁文件摘要。旧固定摘要为 `bf21f34ec54344b94b45183cf6973d10bab76caae7ec0bab3b707574d719a5c1`，当前摘要为 `cbd0e57da657d66302c0c6b06d39a97575be7ed6b34c91414385959c91c82839`。领域和适配器摘要均匹配。

运行时保持历史版本合同。当前精确坐标与浏览器两项均无新增通过。隔离运行前可用磁盘 353 MiB，未启动需重建前端的 Chromium harness。只清理本次专用 compose 项目，容器列表筛查为空。原始测试 JSON、日志与清理回执附后。
