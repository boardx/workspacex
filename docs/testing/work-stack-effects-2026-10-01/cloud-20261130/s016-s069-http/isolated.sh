#!/usr/bin/env bash
set -euo pipefail
: "${COMPOSE_PROJECT_NAME:?Set a dedicated test project}"
compose=(docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME")
cleanup() {
  local status=$?
  "${compose[@]}" down --volumes --remove-orphans > "${WORK_STACK_BATCH_CLEANUP:?}" 2>&1 || status=1
  exit "$status"
}
trap cleanup EXIT
"${compose[@]}" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/files/s016-capture-source-runtime.test.ts tests/files/s069-roadmap-source-runtime.test.ts --maxWorkers=1 --minWorkers=1
