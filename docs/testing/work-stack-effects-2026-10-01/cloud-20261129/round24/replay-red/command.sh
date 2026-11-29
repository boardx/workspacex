#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/work-content/prd-revision-replay.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r24-replay-red-summary.json
