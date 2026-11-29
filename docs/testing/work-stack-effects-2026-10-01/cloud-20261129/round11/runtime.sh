#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1 WORK_STACK_R11_EVIDENCE=/tmp/workspacex-r11-runtime-evidence
pnpm --filter @repo/api exec vitest run tests/files/s086-registered-runtime-eval.test.ts tests/work-eval/s086-runtime-subject.test.ts tests/files/s086-exact-runtime-qualification.test.ts tests/work-eval/eval-runner.test.ts tests/work-eval/gates-g0-g4.test.ts tests/work-eval/gates-counterproof.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r11-runtime-summary.json
