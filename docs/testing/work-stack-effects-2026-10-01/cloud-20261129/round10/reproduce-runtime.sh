#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1 WORK_STACK_R10_EVIDENCE=/tmp/workspacex-r10-runtime-evidence
pnpm --filter @repo/api exec vitest run tests/files/s086-exact-runtime-qualification.test.ts tests/mcp/kernel-mcp-transport-real-protocol.test.ts tests/mcp/mcp-execution-snapshot-real-db.test.ts tests/mcp/mcp-execution-worker-real-protocol.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r10-runtime-summary.json
