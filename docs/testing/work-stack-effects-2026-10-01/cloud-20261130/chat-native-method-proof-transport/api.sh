#!/usr/bin/env bash
set -euo pipefail
mode=${1:?unit or types}
cd apps/api
testconf=$(mktemp -p . .chat-native-method.XXXXXXXX.mts)
typeconf=$(mktemp -p . .chat-native-method.XXXXXXXX.json)
trap 'rm -f -- "$testconf" "$typeconf"' EXIT
if [[ $mode == unit ]]; then
  cat > "$testconf" <<'CONFIG'
export default { test: { include: ["tests/agent-run/native-skill-method-admission.test.ts","tests/agent-run/native-skill-method-proof.test.ts","tests/agent-runtime/native-session-transport.test.ts", "tests/agent-run/parent-run-control-unit.test.ts", "tests/agent-run/tool-approval-resume-security.test.ts"] } };
CONFIG
  node_modules/.bin/vitest run --config "$testconf"
else
  cat > "$typeconf" <<'CONFIG'
{"extends":"./tsconfig.json","include":["src/interface/controllers/native-session.controller.ts","tests/agent-run/native-skill-method-admission.test.ts","tests/agent-run/native-skill-method-proof.test.ts","tests/agent-runtime/native-session-transport.test.ts"]}
CONFIG
  node_modules/.bin/tsc --project "$typeconf"
fi
