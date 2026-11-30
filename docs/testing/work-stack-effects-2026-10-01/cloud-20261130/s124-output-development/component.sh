#!/usr/bin/env bash
set -euo pipefail
isolated_config=$(mktemp /tmp/wsx-s086-vitest-XXXXXX.mjs)
trap 'rm -f "$isolated_config"' EXIT
printf 'export default { test: { fileParallelism: false } };\n' > "$isolated_config"
pnpm --filter @repo/api exec vitest run --config "$isolated_config" tests/work-content/s124-privacy-impact-assessment-output-binding.test.ts tests/work-content/s124-privacy-impact-assessment-source-binding.test.ts tests/work-content/s124-privacy-impact-assessment-candidate.test.ts
