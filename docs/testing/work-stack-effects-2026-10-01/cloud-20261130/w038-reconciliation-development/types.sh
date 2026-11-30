#!/usr/bin/env bash
set -euo pipefail
cd apps/api
config=$(mktemp "$PWD/.w038-reconciliation-types-XXXXXX.json")
trap 'rm -f "$config"' EXIT
cat > "$config" <<'CONFIG'
{
  "extends": "./tsconfig.json",
  "include": [
    "src/application/skill/prepare-audit-evidence-trial.ts",
    "tests/work-content/w038-audit-reconciliation.test.ts"
  ]
}
CONFIG
pnpm exec tsc -p "$config"
