#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.s084-cutoff-candidate-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "scripts/build-work-month-end-close-cutoff-candidate.ts",
    "tests/work-content/s084-cutoff-close-candidate.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
