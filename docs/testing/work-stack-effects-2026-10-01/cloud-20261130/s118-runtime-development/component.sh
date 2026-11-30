#!/usr/bin/env bash
set -euo pipefail
isolated_config=$(mktemp /tmp/wsx-s086-vitest-XXXXXX.mjs)
trap 'rm -f "$isolated_config"' EXIT
printf 'export default { test: { fileParallelism: false } };\n' > "$isolated_config"
pnpm --filter @repo/api exec vitest run --config "$isolated_config" tests/work-content/s119-legal-chronology-source-binding.test.ts tests/work-content/s118-internal-investigation-output-binding.test.ts tests/work-content/s118-internal-investigation-source-binding.test.ts tests/work-content/s118-internal-investigation-candidate.test.ts
