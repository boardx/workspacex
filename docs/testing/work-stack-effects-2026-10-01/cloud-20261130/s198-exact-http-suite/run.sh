#!/usr/bin/env bash
set -euo pipefail
: "${WORK_STACK_S198_HTTP_EVIDENCE:?Provide the absolute path for the evidence JSON}"
export WORK_STACK_S198_HTTP_EVIDENCE WORKSPACEX_REUSE_INFRA=1
./node_modules/.bin/tsx .harness/scripts/with-test-isolation.ts -- bash -c '
set -e
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
cd apps/api
./node_modules/.bin/vitest run tests/files/s198-source-runtime.test.ts --maxWorkers=1 --minWorkers=1
'
