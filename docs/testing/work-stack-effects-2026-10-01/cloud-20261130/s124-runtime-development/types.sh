#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.s124-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/skill/execute-trial-run.ts",
    "src/application/skill/prepare-privacy-impact-assessment-trial.ts",
    "src/interface/controllers/skill-trial-run.controller.ts",
    "tests/work-content/s124-privacy-impact-assessment-source-binding.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
