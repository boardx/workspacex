#!/usr/bin/env bash
set -euo pipefail
cd apps/api
conf="$(mktemp -p . .chat-skill-handoff.XXXXXXXX.mts)"
trap 'rm -f -- "$conf"' EXIT
cat > "$conf" <<'CONFIG'
export default { test: { include: ["tests/agent-runtime/deep-agent-resume-forwards-skills.test.ts", "tests/agent-runtime/deep-agent-model-provider.test.ts"] } };
CONFIG
pnpm exec vitest run --config "$conf"
