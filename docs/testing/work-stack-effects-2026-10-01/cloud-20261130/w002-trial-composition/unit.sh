#!/usr/bin/env bash
set -euo pipefail
cd apps/api
conf="$(mktemp -p . .w002-notes-unit.XXXXXXXX.mts)"
trap 'rm -f -- "$conf"' EXIT
cat > "$conf" <<'CONFIG'
export default { test: { include: ["tests/workflow/w002-trial-composition.test.ts"] } };
CONFIG
pnpm exec vitest run --config "$conf"
