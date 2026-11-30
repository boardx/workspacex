#!/usr/bin/env bash
set -euo pipefail
: "${COMPOSE_PROJECT_NAME:?Set a dedicated test project}"
compose=(docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME")
cleanup() {
  local status=$?
  "${compose[@]}" down --volumes --remove-orphans > /tmp/wsx-s142-http/cleanup.log 2>&1 || status=1
  exit "$status"
}
trap cleanup EXIT
"${compose[@]}" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1 WORK_STACK_S142_HTTP_EVIDENCE=/tmp/wsx-s142-http/receipt.json
cd apps/api
./node_modules/.bin/vitest run tests/files/s142-deadline-source-runtime.test.ts
