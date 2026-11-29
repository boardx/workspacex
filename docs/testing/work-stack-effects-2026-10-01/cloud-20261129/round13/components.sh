#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1 WORK_STACK_R13_EVIDENCE=/tmp/workspacex-r13-runtime-evidence
pnpm --filter @repo/api exec vitest run tests/files/compliance-candidates-http.test.ts tests/work-content/compliance-gap.test.ts tests/work-eval/subject-version-selection.test.ts tests/work-eval/s010-runtime-subject.test.ts tests/work-eval/eval-runner.test.ts tests/work-eval/gates-g0-g4.test.ts tests/work-eval/gates-counterproof.test.ts tests/work-content/risk-assessment-candidate.test.ts tests/files/s010-candidate-runtime.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r13-components-summary.json
