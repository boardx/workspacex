#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.s086-journal-runtime-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/skill/execute-trial-run.ts",
    "src/application/skill/prepare-audit-journal-control.ts",
    "src/interface/controllers/skill-trial-run.controller.ts",
    "tests/work-content/s086-journal-control.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
