#!/usr/bin/env bash
set -euo pipefail
cd apps/api
conf="$(mktemp -p . .chat-skill-handoff-tsconfig.XXXXXXXX.json)"
trap 'rm -f -- "$conf"' EXIT
cat > "$conf" <<'CONFIG'
{"extends":"./tsconfig.json","include":["src/application/agent-run/prepare-native-skill-artifact-handoff.ts","tests/agent-runtime/native-skill-artifact-handoff.test.ts"]}
CONFIG
pnpm exec tsc --project "$conf"
