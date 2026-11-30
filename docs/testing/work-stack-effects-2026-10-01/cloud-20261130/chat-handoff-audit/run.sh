#!/usr/bin/env bash
set -euo pipefail
mode=${1:?schema, api, or web}
if [[ $mode == schema ]]; then
  pnpm --filter @repo/contracts exec tsx scripts/generate-skill-activity-schema.ts
  cd packages/contracts
  paths='["tests/skill-package-manifest.test.ts"]'
elif [[ $mode == api ]]; then
  cd apps/api
  paths='["tests/agent-runtime/workbench-skill-activity.test.ts","tests/agent-runtime/skill-activity-writer.test.ts"]'
else
  cd apps/web
  paths='["tests/lib/chat-workbench/run-trace-skill-gap.test.ts","tests/lib/chat-workbench/run-trace.test.ts"]'
fi
conf=$(mktemp -p . .chat-audit.XXXXXXXX.mts)
trap 'rm -f -- "$conf"' EXIT
printf 'import { fileURLToPath } from "node:url";\nexport default { resolve:{alias:{"@":fileURLToPath(new URL(".", import.meta.url))}}, test:{ include:%s } };\n' "$paths" >"$conf"
pnpm exec vitest run --config "$conf"
