#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
export WORK_STACK_W038_SOURCE_AUTH_EVIDENCE=/tmp/workspacex-s086-runtime.json
cd apps/api
./node_modules/.bin/vitest run tests/files/w038-audit-evidence-finance-runtime.test.ts
