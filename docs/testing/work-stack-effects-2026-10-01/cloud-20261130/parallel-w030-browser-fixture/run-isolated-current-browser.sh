#!/usr/bin/env bash
set -euo pipefail
: "${WORKSPACEX_ISOLATION_ID:?required}"
: "${COMPOSE_PROJECT_NAME:?required}"
: "${WORKSPACEX_WEB_PORT:?required}"
local_fixture=$(mktemp -d /tmp/wsx-w030-carryover.XXXXXX)
export W030_CARRYOVER_FIXTURE_RECEIPT="$local_fixture/receipt.json"
config=$(mktemp -p apps/web .playwright-w030-carryover.XXXXXXXX.ts)
export W030_NEXT_DEV_DIST=".next-w030-browser-$WORKSPACEX_ISOLATION_ID"
out="docs/testing/work-stack-effects-2026-10-01/cloud-20261130/parallel-w030-browser-fixture"
cleanup() {
  if [[ -f $W030_CARRYOVER_FIXTURE_RECEIPT ]]; then cp -- "$W030_CARRYOVER_FIXTURE_RECEIPT" "$out/synthetic-receipt.json"; fi
  rm -f -- "$config" "$W030_CARRYOVER_FIXTURE_RECEIPT"
  rmdir -- "$local_fixture"
  rm -rf -- "apps/web/$W030_NEXT_DEV_DIST"
  # Next dev appends its generated types include. Remove only this run's entry.
  python - "$W030_NEXT_DEV_DIST" <<'PY_CLEANUP'
import sys
from pathlib import Path
path = Path("apps/web/tsconfig.json")
text = path.read_text()
entry = ',\n    "' + sys.argv[1] + '/types/**/*.ts"'
if entry in text:
    path.write_text(text.replace(entry, "", 1))
PY_CLEANUP
}
trap cleanup EXIT
cat > "$config" <<'CONFIG'
import { defineConfig } from "@playwright/test";
import prior from "./playwright.work-stack-r25-focused.config";
import { FULLSTACK_E2E as F } from "./e2e/fullstack-smoke-fixture";
const names = ["release-product", "r21-member-revise", "r24-prd-user-revision", "r25-controlled-sprint"];
const projects = names.map((name, i) => ({ ...prior.projects!.find(item => item.name === name)!, dependencies: i ? [names[i-1]!] : [] }));
const servers = Array.isArray(prior.webServer) ? prior.webServer : [];
export default defineConfig({
  ...prior, projects, workers: 1, outputDir: "test-results/work-stack-w030-carryover",
  reporter: [["list"], ["json", {outputFile:"test-results/work-stack-w030-carryover-summary.json"}]],
  webServer: servers.map(server => {
    if (server.command.includes("start-fullstack-smoke-api.ts")) return {
      ...server, command: server.command.replace("start-fullstack-smoke-api.ts", "start-w030-carryover-browser-fixture.ts"),
      env: { ...server.env, W030_CARRYOVER_BROWSER_FIXTURE: "1", W030_CARRYOVER_FIXTURE_ORG: F.orgId,
        W030_CARRYOVER_FIXTURE_MEMBER: F.guidedResearchUserId, W030_CARRYOVER_FIXTURE_ADMIN: F.adminUserId,
        W030_CARRYOVER_FIXTURE_PROJECT_ADMIN: F.userId, W030_CARRYOVER_FIXTURE_RECEIPT: process.env.W030_CARRYOVER_FIXTURE_RECEIPT! },
    };
    if (server.command.includes("next build")) return {
      ...server, command: `next dev -H 127.0.0.1 -p ${process.env.WORKSPACEX_WEB_PORT}`,
      env: { ...server.env, NEXT_DIST_DIR: process.env.W030_NEXT_DEV_DIST! },
    };
    return server;
  }),
});
CONFIG
docker compose -f apps/api/docker-compose.dev.yml -p "$COMPOSE_PROJECT_NAME" up -d --no-build --pull never --wait postgres redis minio
export WORKSPACEX_REUSE_INFRA=1
pnpm --filter web exec playwright test --config "${config##*/}" --project r25-controlled-sprint --max-failures=1
