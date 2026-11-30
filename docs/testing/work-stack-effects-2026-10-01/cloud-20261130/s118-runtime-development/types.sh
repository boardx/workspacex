#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.s118-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/skill/execute-trial-run.ts",
    "src/application/skill/prepare-internal-investigation-trial.ts",
    "src/interface/controllers/skill-trial-run.controller.ts",
    "tests/work-content/s118-internal-investigation-source-binding.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
