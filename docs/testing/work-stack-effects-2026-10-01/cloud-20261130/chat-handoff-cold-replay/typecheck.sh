#!/usr/bin/env bash
set -euo pipefail
cd apps/web
config=$(mktemp -p . .trace-replay.XXXXXXXX.json)
trap 'rm -f -- "$config"' EXIT
cat > "$config" <<'CONFIG'
{"extends":"./tsconfig.json","include":["lib/chat-workbench/execution-events-api.ts","tests/ui/workbench-handoff-cold-replay.test.tsx"],"compilerOptions":{"incremental":false}}
CONFIG
pnpm exec tsc --project "$config"
