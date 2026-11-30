#!/usr/bin/env bash
set -euo pipefail
cd apps/web
export WORKSPACEX_WEB_TEST_MAX_WORKERS=2
exec pnpm exec vitest run tests/ui/workbench-handoff-cold-replay.test.tsx tests/ui/workbench-trace-acceptance.test.tsx tests/ui/workbench-trace-tail.test.tsx tests/lib/chat-workbench/run-trace-skill-gap.test.ts
