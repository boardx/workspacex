#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1 SKILL_STARTER_PACK_ROOT="$PWD/skills/starter-packs"
pnpm --filter @repo/api exec vitest run tests/chat/chat-skill-mount-produces-pptx-real-stack.test.ts tests/agent-runtime/chat-skill-package-inputs.test.ts tests/agent-runtime/chat-skill-script-execution.test.ts
