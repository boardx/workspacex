#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter @repo/api exec vitest run tests/work-content/loopback-content-skill.test.ts tests/work-content/research-to-brief-graph.test.ts tests/work-content/research-brief-publication.test.ts tests/work-content/prd-file-publication.test.ts tests/work-content/discovery-execution.test.ts --maxWorkers=1 --minWorkers=1
