#!/usr/bin/env bash
set -euo pipefail
cd apps/api
conf="$(mktemp -p . .chat-skill-handoff-tsconfig.XXXXXXXX.json)"
trap 'rm -f -- "$conf"' EXIT
cat > "$conf" <<'CONFIG'
{"extends":"./tsconfig.json","include":["src/application/work-content/w002-trial-composition.ts","tests/workflow/w002-trial-composition.test.ts"]}
CONFIG
pnpm exec tsc --project "$conf"
