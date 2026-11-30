#!/usr/bin/env bash
set -euo pipefail
mode=${1:?unit or types}
cd apps/api
conf=$(mktemp -p . .native-s006-dispatch.XXXXXXXX.mts)
typeconf=$(mktemp -p . .native-s006-dispatch.XXXXXXXX.json)
trap 'rm -f -- "$conf" "$typeconf"' EXIT
if [[ $mode == unit ]]; then
  cat > "$conf" <<'CONFIG'
export default { test: { include: ["tests/agent-run/execute-native-meeting-notes.test.ts"] } };
CONFIG
  pnpm exec vitest run --config "$conf"
else
  cat > "$typeconf" <<'CONFIG'
{"extends":"./tsconfig.json","include":["src/infrastructure/agent-run/execute-native-meeting-notes.ts","tests/agent-run/execute-native-meeting-notes.test.ts"]}
CONFIG
  pnpm exec tsc --project "$typeconf"
fi
