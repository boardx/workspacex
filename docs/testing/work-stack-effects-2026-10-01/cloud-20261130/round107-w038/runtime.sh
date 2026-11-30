#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/files/w038-audit-evidence-runtime.test.ts tests/files/w038-audit-evidence-document-runtime.test.ts tests/files/w038-audit-evidence-finance-runtime.test.ts
