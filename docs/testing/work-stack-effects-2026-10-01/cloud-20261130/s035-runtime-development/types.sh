#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.s035-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/skill/execute-trial-run.ts",
    "src/application/skill/prepare-account-health-trial.ts",
    "src/interface/controllers/skill-trial-run.controller.ts",
    "tests/work-content/s035-account-health-source-binding.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
