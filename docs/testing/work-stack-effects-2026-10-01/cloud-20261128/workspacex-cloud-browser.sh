#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter web exec playwright test --config playwright.work-stack-browser.config.ts --project=work-stack-digital-human --project=work-stack-workflow --max-failures=1
