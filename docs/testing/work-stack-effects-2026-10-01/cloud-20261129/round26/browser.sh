#!/usr/bin/env bash
set -euo pipefail
unset WORK_STACK_BROWSER_BUILD_CACHE_SEED
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1 WORK_STACK_BROWSER_BUILD_CACHE_DIR=/workspace/.tooling/cache/workspacex-r26-next-cache
pnpm --filter web exec playwright test --config playwright.work-stack-r26.config.ts --list > /tmp/workspacex-r26-browser-list.log 2>&1
pnpm --filter web exec playwright test --config playwright.work-stack-r26.config.ts --max-failures=1
