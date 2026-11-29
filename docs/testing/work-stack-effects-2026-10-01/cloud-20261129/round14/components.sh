#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1 WORK_STACK_R14_EVIDENCE=/tmp/workspacex-r14-runtime-evidence WORK_STACK_R13_EVIDENCE=/tmp/workspacex-r14-s010-evidence
pnpm --filter @repo/api exec vitest run tests/files/supply-candidates-http.test.ts tests/work-content/supply-plan.test.ts tests/files/s010-caller-coexistence.test.ts tests/files/s010-candidate-runtime.test.ts tests/work-eval/immutable-version-coexistence.test.ts tests/work-eval/gates-counterproof.test.ts tests/work-eval/gates-g0-g4.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r14-components-summary.json
