#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/files/s188-support-reply-runtime.test.ts tests/work-content/s188-support-reply-development.test.ts tests/work-content/s188-versioned-eval.test.ts
