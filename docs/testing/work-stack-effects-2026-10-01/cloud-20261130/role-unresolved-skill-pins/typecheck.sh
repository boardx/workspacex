#!/usr/bin/env bash
set -euo pipefail
cd apps/web
conf="$(mktemp -p . .role-unresolved-skill-tsconfig.XXXXXXXX.json)"
trap 'rm -f -- "$conf"' EXIT
cat > "$conf" <<'CONFIG'
{"extends":"./tsconfig.json","compilerOptions":{"incremental":false},"include":["next-env.d.ts","components/agent/agent-detail.tsx","tests/setup-dom.ts","tests/ui/agent-detail.test.tsx"]}
CONFIG
pnpm exec tsc --project "$conf"
