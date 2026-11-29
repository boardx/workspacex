#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/files/usability-candidates-http.test.ts tests/files/editorial-candidates-http.test.ts tests/work-content/usability-observations.test.ts tests/work-content/editorial-coverage.test.ts tests/work-content/problem-to-prd-e2e.test.ts tests/work-content/prd-approval-readback.test.ts tests/workflow/human-gate-approve-deny.test.ts tests/workflow/stage-attempts-exhausted.test.ts tests/work-content/prd-file-publication.test.ts tests/work-content/w030-content-unavailable.test.ts tests/work-content/prd-revision-definition.test.ts tests/work-content/prd-revision-replay.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r24-components-summary.json
