#!/usr/bin/env bash
set -euo pipefail
mode=${1:?unit or types}
cd apps/api
conf=$(mktemp -p . .w002-ready-draft.XXXXXXXX.mts)
typeconf=$(mktemp -p . .w002-ready-draft.XXXXXXXX.json)
trap 'rm -f -- "$conf" "$typeconf"' EXIT
if [[ $mode == unit ]]; then
  cat > "$conf" <<'CONFIG'
export default { test: { include: ["tests/workflow/w002-trial-composition.test.ts"] } };
CONFIG
  pnpm exec vitest run --config "$conf"
else
  cat > "$typeconf" <<'CONFIG'
{"extends":"./tsconfig.json","include":["src/application/work-content/deterministic-w002-ready-draft.ts","tests/workflow/w002-trial-composition.test.ts"]}
CONFIG
  pnpm exec tsc --project "$typeconf"
fi
