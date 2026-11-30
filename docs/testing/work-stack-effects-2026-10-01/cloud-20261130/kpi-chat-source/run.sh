#!/usr/bin/env bash
set -euo pipefail
mode=${1:?unit or types}
cd apps/api
conf=$(mktemp -p . .kpi-chat-source.XXXXXXXX.mts)
typeconf=$(mktemp -p . .kpi-chat-source.XXXXXXXX.json)
trap 'rm -f -- "$conf" "$typeconf"' EXIT
if [[ $mode == unit ]]; then
  cat > "$conf" <<'CONFIG'
export default { test: { include: ["tests/work-content/prepare-kpi-chat-source.test.ts", "tests/work-content/plan-kpi-verification.test.ts", "tests/work-content/run-kpi-verification-candidate.test.ts"] } };
CONFIG
  pnpm exec vitest run --config "$conf"
else
  cat > "$typeconf" <<'CONFIG'
{"extends":"./tsconfig.json","include":["src/application/work-content/run-kpi-verification-candidate.ts","tests/work-content/prepare-kpi-chat-source.test.ts","tests/work-content/run-kpi-verification-candidate.test.ts"]}
CONFIG
  pnpm exec tsc --project "$typeconf"
fi
