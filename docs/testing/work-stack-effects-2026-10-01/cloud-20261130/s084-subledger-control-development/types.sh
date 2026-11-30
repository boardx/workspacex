#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.s084-subledger-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/work-content/read-s084-subledger-control.ts",
    "tests/work-content/s084-subledger-control.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
