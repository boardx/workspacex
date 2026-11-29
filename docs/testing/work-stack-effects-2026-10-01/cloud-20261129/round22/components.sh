#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/files/riskquant-candidates-http.test.ts tests/files/construction-candidates-http.test.ts tests/work-content/loss-scenarios.test.ts tests/work-content/earned-value.test.ts tests/work-content/w030-content-unavailable.test.ts tests/workflow/stage-attempts-exhausted.test.ts tests/work-content/problem-to-prd-e2e.test.ts tests/work-content/product-workflow-definitions.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r22-components-summary.json
