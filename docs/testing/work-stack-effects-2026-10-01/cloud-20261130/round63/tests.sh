#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/work-eval/immutable-version-coexistence.test.ts tests/work-eval/gates-counterproof.test.ts tests/work-eval/gates-g0-g4.test.ts tests/work-eval/eval-runner.test.ts tests/work-eval/subject-version-selection.test.ts
