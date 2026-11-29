#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/files/revenue-candidates-http.test.ts tests/files/learning-candidates-http.test.ts tests/work-content/revenue-funnel.test.ts tests/work-content/learning-alignment.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r19-components-summary.json
