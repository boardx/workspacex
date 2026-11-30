#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.s084-subledger-candidate-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "scripts/build-work-month-end-close-subledger-candidate.ts",
    "tests/work-content/s084-subledger-close-candidate.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
