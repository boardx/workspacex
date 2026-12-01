# D014 1.0.1 精确锁与历史回执

基线 `f83181f2504881e70ad46a161c02da4a911eb7ca` 加本批 D014 合同和 HTTP 回归差异。1.0.1 固定当前仓库锁摘要 `cbd0e57da657d66302c0c6b06d39a97575be7ed6b34c91414385959c91c82839`。业务内核和适配器字节保持。1.0.0 保留为严格匹配的可读历史坐标，不能新建。服务端继续校验项目权限、内容摘要、创建者和真实执行审计。

从仓库根启动专用回环服务，不拉取或重建镜像：

```bash
PGPORT=56442 REDIS_PORT=56479 MINIO_PORT=56400 MINIO_CONSOLE_PORT=56401 docker compose -f apps/api/docker-compose.dev.yml -p wsx-role-d014-dec01 up -d --no-build --pull never --wait postgres redis minio
```

从 `apps/api` 运行：

```bash
COMPOSE_PROJECT_NAME=wsx-role-d014-dec01 WORKSPACEX_REUSE_INFRA=1 PGPORT=56442 REDIS_PORT=56479 MINIO_PORT=56400 WORKSPACEX_DB=wsx_d014_dec01 ./node_modules/.bin/vitest run tests/files/redesign-candidates-http.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/wsx-role-d014-vt.json
```

直接通过更新后的 `Receipt` 合同解析 R27 原始 Chromium 产物：`first 1.0.0`、`corrected 1.0.0`、`negative 1.0.0`，退出 0。此项解析使用历史来源文件，不代表在隔离数据库重放历史记录。

HTTP/PG 退出 **0**，**6/6**。当前版本执行、回读与审计、不同输入产物、拒绝旧版本创建、主体授权边界、拒绝无审计副本、跨组织拒绝均通过。未运行 Chromium，尚无当前候选角色通过或正式验收增量。专用容器已清理。
