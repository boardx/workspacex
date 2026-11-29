#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/work-content/loopback-content-skill.test.ts tests/work-content/problem-to-prd-e2e.test.ts tests/work-content/prd-question-publication.test.ts tests/work-content/prd-question-read-snapshot.test.ts tests/work-content/prd-stage-selection.test.ts tests/work-content/prd-file-publication.test.ts tests/work-content/product-workflow-definitions.test.ts tests/work-eval/gates-counterproof.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r38-components-summary.json
