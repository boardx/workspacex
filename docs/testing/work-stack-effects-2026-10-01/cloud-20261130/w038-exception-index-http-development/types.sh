#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.w038-exception-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/skill/execute-trial-run.ts",
    "src/application/skill/read-current-audit-evidence-draft.ts",
    "src/interface/controllers/skill-trial-run.controller.ts",
    "tests/files/w038-audit-evidence-finance-runtime.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
