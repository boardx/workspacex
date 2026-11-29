#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1 WORK_STACK_R20_EVIDENCE=/tmp/workspacex-r20-s067-evidence
pnpm --filter @repo/api exec vitest run tests/files/s067-contract-import.test.ts tests/work-content/prd-contract-candidate.test.ts tests/files/traceability-candidates-http.test.ts tests/files/process-candidates-http.test.ts tests/work-content/requirements-trace.test.ts tests/work-content/process-critical-path.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r20-components-summary.json
