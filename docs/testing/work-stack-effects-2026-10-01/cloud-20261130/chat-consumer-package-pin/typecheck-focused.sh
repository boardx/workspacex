#!/usr/bin/env bash
set -euo pipefail
cd apps/api
conf="$(mktemp -p . .chat-skill-handoff-tsconfig.XXXXXXXX.json)"
trap 'rm -f -- "$conf"' EXIT
cat > "$conf" <<'CONFIG'
{"extends":"./tsconfig.json","include":["src/infrastructure/agent-run/deep-agent-model-provider.ts","tests/agent-runtime/deep-agent-model-provider.test.ts","tests/agent-runtime/deep-agent-resume-forwards-skills.test.ts"]}
CONFIG
pnpm exec tsc --project "$conf"
