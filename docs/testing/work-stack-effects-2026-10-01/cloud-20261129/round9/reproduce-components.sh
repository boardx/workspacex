#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/files/governance-candidates-http.test.ts tests/files/control-drafts-http.test.ts tests/work-content/governance-drafts.test.ts tests/work-content/policy-program-drafts.test.ts tests/work-content/audit-support-candidate.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r9-components-summary.json
