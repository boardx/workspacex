#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/mcp/mcp-execution-worker-real-protocol.test.ts tests/mcp/mcp-execution-snapshot-real-db.test.ts tests/mcp/pg-mcp-server-persistence-real-db.test.ts tests/mcp/new-tool-defaults-closed.test.ts tests/mcp/tool-scope-narrower-than-server.test.ts --maxWorkers=1 --minWorkers=1
