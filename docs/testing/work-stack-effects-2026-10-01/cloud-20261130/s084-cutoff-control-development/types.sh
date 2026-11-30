#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.s084-cutoff-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/work-content/read-s084-cutoff-control.ts",
    "tests/work-content/s084-cutoff-control.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
