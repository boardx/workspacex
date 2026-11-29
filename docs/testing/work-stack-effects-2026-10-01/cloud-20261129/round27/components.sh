#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/work-content/prd-question-read-snapshot.test.ts tests/work-content/growth-funnel.test.ts tests/work-content/process-redesign.test.ts tests/files/growth-candidates-http.test.ts tests/files/redesign-candidates-http.test.ts tests/work-content/prd-question-publication.test.ts tests/work-content/prd-revision-definition.test.ts tests/work-content/prd-revision-replay.test.ts tests/work-content/prd-approval-readback.test.ts tests/work-content/problem-to-prd-e2e.test.ts tests/work-content/controlled-sprint.test.ts tests/work-content/w030-content-unavailable.test.ts tests/project/project-creation-provenance-http.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r27-components-summary.json
