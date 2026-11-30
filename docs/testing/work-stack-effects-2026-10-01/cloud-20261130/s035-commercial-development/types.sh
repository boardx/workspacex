#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.s035-commercial-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/work-content/read-s035-commercial-evidence.ts",
    "tests/work-content/s035-commercial-evidence.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
