#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
if [[ "${1:-}" == "--list" ]]; then
  export WORKSPACEX_API_PORT=41100 WORKSPACEX_WEB_PORT=41101 WORKSPACEX_MODEL_PROVIDER_PORT=41102
  export WORKSPACEX_DEEP_AGENT_PROVIDER_PORT=41103 WORKSPACEX_LOOPBACK_SANDBOX_PORT=41104
  export WORKSPACEX_ASR_PROVIDER_PORT=41105 WORKSPACEX_VISION_PROVIDER_PORT=41106
  exec pnpm --filter web exec playwright test --list --config playwright.work-stack-r108-chat.config.ts
fi
if [[ "$#" -ne 0 ]]; then
  echo "Usage: $0 [--list]" >&2
  exit 2
fi
if [[ -z "${WORKSPACEX_ISOLATION_ID:-}" ]]; then
  exec pnpm exec tsx .harness/scripts/with-test-isolation.ts -- bash .harness/scripts/run-work-stack-chat-composition.sh
fi
test "${PGHOST:-}" = 127.0.0.1
[[ "${WORKSPACEX_DB:-}" == wsx_* && "${COMPOSE_PROJECT_NAME:-}" == wsx-* ]]
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis
export WORKSPACEX_REUSE_INFRA=1
exec pnpm --filter web exec playwright test --config playwright.work-stack-r108-chat.config.ts
