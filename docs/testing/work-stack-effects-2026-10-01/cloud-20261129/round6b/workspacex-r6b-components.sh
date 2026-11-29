#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/mcp/agent-tool-binding-http.test.ts tests/mcp/synthetic-crm-real-protocol.test.ts tests/mcp/mcp-execution-snapshot-real-db.test.ts tests/chat/generate-followup-suggestions.test.ts --maxWorkers=1 --minWorkers=1
