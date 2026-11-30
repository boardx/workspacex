#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.w006-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/work-content/w006-project-capture-approval.ts",
    "tests/work-content/w006-project-capture-approval.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
