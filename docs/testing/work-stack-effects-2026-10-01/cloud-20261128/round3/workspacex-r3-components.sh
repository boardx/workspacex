#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/billing/work-stack-credit-admission-pg.test.ts tests/billing/credit-model-gateway.test.ts tests/work-content/loopback-content-skill.test.ts --maxWorkers=1 --minWorkers=1
