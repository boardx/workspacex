#!/usr/bin/env bash
set -euo pipefail
export WORKSPACEX_WEB_TEST_MAX_WORKERS=1
pnpm --filter web exec vitest run tests/ui/agent-detail.test.tsx
