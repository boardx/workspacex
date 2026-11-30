#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.s084-endpoint-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/skill/execute-trial-run.ts",
    "src/application/skill/prepare-bank-month-end-close-trial.ts",
    "src/application/skill/read-current-month-end-close-draft.ts",
    "src/interface/controllers/skill-trial-run.controller.ts",
    "tests/work-skill/s084-reconciliation-binding.component.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
