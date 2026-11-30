#!/usr/bin/env bash
set -euo pipefail
cd apps/api
conf="$(mktemp -p . .chat-skill-handoff.XXXXXXXX.mts)"
trap 'rm -f -- "$conf"' EXIT
cat > "$conf" <<'CONFIG'
export default { test: { include: ["tests/agent-runtime/native-skill-artifact-handoff.test.ts","tests/agent-runtime/native-artifact-continuation-input.test.ts"] } };
CONFIG
pnpm exec vitest run --config "$conf"
