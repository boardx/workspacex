#!/usr/bin/env bash
set -euo pipefail
isolated_config=$(mktemp /tmp/wsx-s086-vitest-XXXXXX.mjs)
trap 'rm -f "$isolated_config"' EXIT
printf 'export default { test: { fileParallelism: false } };\n' > "$isolated_config"
pnpm --filter @repo/api exec vitest run --config "$isolated_config" tests/work-content/s111-policy-drafting-source-binding.test.ts tests/work-content/s110-policy-monitoring-source-binding.test.ts tests/work-content/s109-regulatory-gap-analysis-source-binding.test.ts tests/work-content/s108-regulatory-monitoring-source-binding.test.ts tests/work-content/s107-legal-research-source-binding.test.ts tests/work-content/s106-dpa-review-source-binding.test.ts tests/work-content/s105-vendor-agreement-source-binding.test.ts tests/work-content/s114-matter-intake-source-binding.test.ts tests/work-content/s104-nda-review-source-binding.test.ts tests/work-content/s103-contract-review-source-binding.test.ts tests/work-content/s102-data-pack-source-binding.test.ts
