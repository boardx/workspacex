#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/work-content/iam-path-review.test.ts tests/work-content/emissions-ledger.test.ts tests/files/iam-candidates-http.test.ts tests/files/emissions-candidates-http.test.ts tests/work-content/controlled-sprint.test.ts tests/work-content/prd-approval-readback.test.ts tests/work-content/problem-to-prd-e2e.test.ts tests/work-content/w030-content-unavailable.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r25-components-summary.json
