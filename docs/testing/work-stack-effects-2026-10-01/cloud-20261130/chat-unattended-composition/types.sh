#!/usr/bin/env bash
set -euo pipefail
cd apps/web
config=$(mktemp -p . .ordinary-chat-types.XXXXXXXX.json)
trap 'rm -f -- "$config"' EXIT
echo '{"extends":"./tsconfig.json","include":["e2e/work-stack-project-board-composition-browser.spec.ts","playwright.work-stack-r108-chat.config.ts"],"compilerOptions":{"incremental":false}}' > "$config"
node_modules/.bin/tsc --project "$config"
