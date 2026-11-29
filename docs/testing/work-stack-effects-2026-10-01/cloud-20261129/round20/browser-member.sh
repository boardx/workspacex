#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORK_STACK_BROWSER_BUILD_CACHE_SEED='/workspace/.tooling/cache/workspacex-r20-next-cache/build.gB3SM2BU'
export WORKSPACEX_REUSE_INFRA=1 WORK_STACK_BROWSER_BUILD_CACHE_DIR=/workspace/.tooling/cache/workspacex-r20b-next-cache
pnpm --filter web exec playwright test --config playwright.work-stack-r20-member.config.ts --list > /tmp/workspacex-r20-member-browser-list.log 2>&1
pnpm --filter web exec playwright test --config playwright.work-stack-r20-member.config.ts --max-failures=1
