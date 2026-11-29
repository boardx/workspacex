#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORK_STACK_BROWSER_BUILD_CACHE_SEED='/workspace/.tooling/cache/workspacex-r19-next-cache/build.6XTngmwc'
export WORKSPACEX_REUSE_INFRA=1 WORK_STACK_BROWSER_BUILD_CACHE_DIR=/workspace/.tooling/cache/workspacex-r19-retry-next-cache
pnpm --filter web exec playwright test --config playwright.work-stack-r19-final.config.ts --list > /tmp/workspacex-r19-final-browser-list.log 2>&1
pnpm --filter web exec playwright test --config playwright.work-stack-r19-final.config.ts --max-failures=1
