#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1 WORK_STACK_BROWSER_BUILD_CACHE_DIR=/workspace/.tooling/cache/workspacex-r21c-next-cache
export WORK_STACK_BROWSER_BUILD_CACHE_SEED=/workspace/.tooling/cache/workspacex-r21b-next-cache/build.REngTYK3
pnpm --filter web exec playwright test --config playwright.work-stack-r21.config.ts --list > /tmp/workspacex-r21-browser-boundary-list.log 2>&1
pnpm --filter web exec playwright test --config playwright.work-stack-r21.config.ts --max-failures=1
