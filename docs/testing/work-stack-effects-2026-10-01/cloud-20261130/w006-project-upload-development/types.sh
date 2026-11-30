#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.w006-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/work-content/w006-project-upload-precheck.ts",
    "tests/work-content/w006-project-upload-precheck.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
