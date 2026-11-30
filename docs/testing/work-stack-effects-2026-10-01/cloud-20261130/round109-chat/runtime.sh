#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres
pnpm --filter @repo/api exec vitest run tests/workflow/w002-notes-intake-pg.test.ts
