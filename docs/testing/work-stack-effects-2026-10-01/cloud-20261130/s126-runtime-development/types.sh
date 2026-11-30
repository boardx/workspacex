#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.s126-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/skill/execute-trial-run.ts",
    "src/application/skill/prepare-ai-vendor-review-trial.ts",
    "src/interface/controllers/skill-trial-run.controller.ts",
    "tests/work-content/s126-ai-vendor-review-source-binding.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
