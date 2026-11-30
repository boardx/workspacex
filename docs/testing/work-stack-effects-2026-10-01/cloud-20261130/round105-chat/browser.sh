#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
export CHAT_E2E_W002_LIVE_ROLLOVER=1
export WORKSPACEX_OBJECT_STORE=fs
export WORKSPACEX_OBJECT_ROOT="$(mktemp -d /tmp/wsx-r105-objects.XXXXXXXX)"
export CHAT_E2E_TASK_GATES_RECEIPT_FILE="$(mktemp /tmp/wsx-r105-rollover.XXXXXXXX)"
trap 'rm -f -- "$CHAT_E2E_TASK_GATES_RECEIPT_FILE" "$CHAT_E2E_TASK_GATES_RECEIPT_FILE.rollover"; rm -rf -- "$WORKSPACEX_OBJECT_ROOT"' EXIT
pnpm --filter web exec playwright test --config playwright.work-stack-r105-chat.config.ts
