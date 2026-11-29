#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/files/finance-candidates-http.test.ts tests/files/procurement-candidates-http.test.ts tests/work-content/profit-bridge.test.ts tests/work-content/procurement-compare.test.ts tests/files/s010-caller-coexistence.test.ts tests/work-eval/immutable-version-coexistence.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r15-components-summary.json
