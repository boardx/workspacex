#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
export CHAT_E2E_TASK_GATES_RECEIPT_FILE="$(mktemp /tmp/wsx-r104-revocation.XXXXXXXX)"
trap 'rm -f "$CHAT_E2E_TASK_GATES_RECEIPT_FILE"' EXIT
pnpm --filter web exec playwright test --config playwright.work-stack-r104-chat.config.ts
