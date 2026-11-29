#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORK_STACK_NATIVE_PYTHON=/tmp/workspacex-r16-python-env/bin/python
export WORKSPACEX_REUSE_INFRA=1 WORK_STACK_R14_EVIDENCE=/tmp/workspacex-r17-s010-evidence
pnpm --filter @repo/api exec vitest run tests/files/quality-candidates-http.test.ts tests/files/analytics-candidates-http.test.ts tests/work-content/fmea-review.test.ts tests/work-content/metric-denominators.test.ts tests/files/s010-caller-coexistence.test.ts tests/agent-run/parent-run-control.test.ts tests/agent-run/run-control-unit.test.ts tests/work-eval/s010-runtime-subject.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=/tmp/workspacex-r17-components-summary.json
pnpm --filter @repo/contracts exec vitest run tests/tool-authority-schema.test.ts --reporter=default
