#!/usr/bin/env bash
set -euo pipefail
mode=${1:?unit or types}
cd apps/api
testconf=$(mktemp -p . .s180-checklist.XXXXXXXX.mts)
typeconf=$(mktemp -p . .s180-checklist.XXXXXXXX.json)
trap 'rm -f -- "$testconf" "$typeconf"' EXIT
if [[ $mode == unit ]]; then
  cat > "$testconf" <<'CONFIG'
export default { test: { include: ["tests/work-content/s180-defensive-evidence-candidate.test.ts"] } };
CONFIG
  pnpm exec tsx scripts/build-work-security-review-evidence-candidate.ts --check
  pnpm exec vitest run --config "$testconf"
else
  cat > "$typeconf" <<'CONFIG'
{"extends":"./tsconfig.json","include":["scripts/build-work-security-review-evidence-candidate.ts","tests/work-content/s180-defensive-evidence-candidate.test.ts"]}
CONFIG
  pnpm exec tsc --project "$typeconf"
fi
