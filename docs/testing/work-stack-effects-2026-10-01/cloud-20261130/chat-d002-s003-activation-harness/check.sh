#!/usr/bin/env bash
set -euo pipefail
mode=${1:?preflight, fixture, list, types, or browser}
evidence=docs/testing/work-stack-effects-2026-10-01/cloud-20261130/chat-d002-s003-activation-harness
case "$mode" in
 preflight) exec node_modules/.bin/tsx "$evidence/readiness.ts" ;;
 fixture)
  cd apps/api
  config=$(mktemp -p . .d002-s003-tool-fixture.XXXXXXXX.mts)
  trap 'rm -f -- "$config"' EXIT
  echo 'export default { test: { include: ["tests/agent-run/loopback-cite-scenario.test.ts"] } };' > "$config"
  node_modules/.bin/vitest run --config "$config"
  ;;
 list)
  export WORKSPACEX_API_PORT=41100 WORKSPACEX_WEB_PORT=41101 WORKSPACEX_MODEL_PROVIDER_PORT=41102
  export WORKSPACEX_DEEP_AGENT_PROVIDER_PORT=41103 WORKSPACEX_LOOPBACK_SANDBOX_PORT=41104
  export WORKSPACEX_ASR_PROVIDER_PORT=41105 WORKSPACEX_VISION_PROVIDER_PORT=41106
  cd apps/web
  exec node_modules/.bin/playwright test --list --config playwright.work-stack-d002-s003-chat.config.ts
  ;;
 types)
  cd apps/web
  config=$(mktemp -p . .d002-s003-browser-types.XXXXXXXX.json)
  trap 'rm -f -- "$config"' EXIT
  echo '{"extends":"./tsconfig.json","include":["e2e/work-stack-d002-s003-chat-browser.spec.ts","playwright.work-stack-d002-s003-chat.config.ts"],"compilerOptions":{"incremental":false}}' > "$config"
  node_modules/.bin/tsc --project "$config"
  ;;
 browser)
  node_modules/.bin/tsx "$evidence/readiness.ts"
  test "${WORKSPACEX_D002_ISOLATED_ACCEPTANCE:-}" = 1
  cd apps/web
  exec node_modules/.bin/playwright test --config playwright.work-stack-d002-s003-chat.config.ts
  ;;
esac
