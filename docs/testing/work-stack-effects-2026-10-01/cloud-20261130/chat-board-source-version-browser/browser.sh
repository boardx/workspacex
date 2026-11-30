#!/usr/bin/env bash
set -euo pipefail
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis
export WORKSPACEX_REUSE_INFRA=1
config=$(mktemp -p apps/web .playwright-board-source-version.XXXXXXXX.ts)
trap 'rm -f -- "$config"' EXIT
cat > "$config" <<'CONFIG'
import { defineConfig } from "@playwright/test";
import r108 from "./playwright.work-stack-r108-chat.config";
export default defineConfig({
  ...r108,
  outputDir: "test-results/work-stack-chat-board-source-version",
  reporter: [["list"], ["json", { outputFile: "test-results/work-stack-chat-board-source-version-summary.json" }]],
});
CONFIG
pnpm --filter web exec playwright test --config "${config##*/}"
