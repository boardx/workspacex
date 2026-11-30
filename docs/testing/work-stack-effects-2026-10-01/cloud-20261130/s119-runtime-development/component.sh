#!/usr/bin/env bash
set -euo pipefail
isolated_config=$(mktemp /tmp/wsx-s086-vitest-XXXXXX.mjs)
trap 'rm -f "$isolated_config"' EXIT
printf 'export default { test: { fileParallelism: false } };\n' > "$isolated_config"
pnpm --filter @repo/api exec vitest run --config "$isolated_config" tests/work-content/s117-escalation-routing-source-binding.test.ts tests/work-content/s119-legal-chronology-output-binding.test.ts tests/work-content/s119-legal-chronology-source-binding.test.ts tests/work-content/s119-legal-chronology-candidate.test.ts
