#!/usr/bin/env bash
set -euo pipefail
cd apps/api
conf="$(mktemp -p . .chat-skill-handoff-tsconfig.XXXXXXXX.json)"
trap 'rm -f -- "$conf"' EXIT
cat > "$conf" <<'CONFIG'
{"extends":"./tsconfig.json","include":["src/infrastructure/agent-run/pg-native-run-inputs.ts","src/application/agent-run/execute-run.ts","tests/agent-runtime/native-artifact-continuation-input.test.ts"]}
CONFIG
pnpm exec tsc --project "$conf"
