#!/usr/bin/env bash
set -euo pipefail
isolated_config=$(mktemp /tmp/wsx-w038-vitest-XXXXXX.mjs)
trap 'rm -f "$isolated_config"' EXIT
printf 'export default { test: { fileParallelism: false } };\n' > "$isolated_config"
pnpm --filter @repo/api exec vitest run --config "$isolated_config" tests/work-content/w038-audit-finance-bridge.test.ts tests/work-eval/s086-four-receipt-developer.test.ts tests/work-content/w038-audit-model-sums.test.ts tests/work-content/w038-audit-reconciliation.test.ts tests/work-content/w038-current-audit-evidence.test.ts
