#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.s084-journal-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/work-content/read-s084-journal-control.ts",
    "tests/work-content/s084-journal-control.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
