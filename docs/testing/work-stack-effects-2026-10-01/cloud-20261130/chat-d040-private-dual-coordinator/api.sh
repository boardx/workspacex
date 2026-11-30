#!/usr/bin/env bash
set -euo pipefail
mode=${1:?unit or types}
cd apps/api
testconf=$(mktemp -p . .chat-native-method.XXXXXXXX.mts)
typeconf=$(mktemp -p . .chat-native-method.XXXXXXXX.json)
trap 'rm -f -- "$testconf" "$typeconf"' EXIT
if [[ $mode == unit ]]; then
  cat > "$testconf" <<'CONFIG'
export default { test: { include: ["tests/agent-run/native-skill-method-admission.test.ts","tests/work-content/persist-native-kpi-design.test.ts","tests/work-content/plan-chat-kpi-verification.test.ts","tests/work-content/plan-kpi-verification.test.ts","tests/work-content/run-kpi-verification-candidate.test.ts","tests/agent-runtime/native-session-transport.test.ts", "tests/agent-run/parent-run-control-unit.test.ts", "tests/agent-run/tool-approval-resume-security.test.ts"] } };
CONFIG
  node_modules/.bin/vitest run --config "$testconf"
else
  cat > "$typeconf" <<'CONFIG'
{"extends":"./tsconfig.json","include":["src/interface/controllers/native-session.controller.ts","src/kernel.module.ts","src/infrastructure/agent-run/pg-native-session-owner.ts","tests/agent-run/native-skill-method-admission.test.ts","tests/work-content/persist-native-kpi-design.test.ts","tests/work-content/plan-chat-kpi-verification.test.ts","tests/work-content/plan-kpi-verification.test.ts","tests/work-content/run-kpi-verification-candidate.test.ts","tests/agent-runtime/native-session-transport.test.ts"]}
CONFIG
  node_modules/.bin/tsc --project "$typeconf"
fi
