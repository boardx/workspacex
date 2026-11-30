#!/usr/bin/env bash
set -euo pipefail
isolated_config=$(mktemp /tmp/wsx-s086-vitest-XXXXXX.mjs)
trap 'rm -f "$isolated_config"' EXIT
printf 'export default { test: { fileParallelism: false } };\n' > "$isolated_config"
pnpm --filter @repo/api exec vitest run --config "$isolated_config" tests/work-content/s113-s115-exact-matter-trials.test.ts tests/work-content/s113-matter-management-output-binding.test.ts tests/work-content/s115-matter-update-output-binding.test.ts tests/work-content/s115-matter-update-source-binding.test.ts tests/work-content/s115-matter-update-candidate.test.ts
