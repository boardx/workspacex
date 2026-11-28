#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/mcp/mcp-execution-worker-real-protocol.test.ts tests/model/org-core-model-snapshot.test.ts tests/agent-run/capability-runtime-routing.test.ts tests/work-content/research-to-brief-e2e.test.ts tests/agent/official-role-enable-chain-http.test.ts --maxWorkers=1 --minWorkers=1
