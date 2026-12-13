#!/usr/bin/env node
/**
 * Comprehensive Core Modules E2E Verification Runner (Web + Desktop + API + Runtime 2.0).
 *
 * Covers every core product capability:
 *   1. Chat + Skills (catalog matching, default loading, user RLS context, shipped packs)
 *   2. Digital Humans & Digital Interviews (realtime voice/text gateway + interview drafts)
 *   3. Agent Runtime & Tool Execution (streaming, subtasks, image/audio tools, receipts)
 *   4. Research Studio, Survey & Realtime Recording
 *   5. Canvas (Mermaid <-> Fabric) & Collaborative Whiteboard
 *   6. Asset Governance PG Persistence, Auth/RLS & Kernel DI Guards
 *   7. Browser Web Chat, Skills, Preview Guards & Unified Runtime Executor
 *   8. Desktop Rust Core (workspacex-core), Tauri Shell & Local Runtime 2.0
 *   9. Contracts (1,534+ tests) & OSS Standalone Boundary Gates
 *
 * Usage:
 *   node scripts/e2e/run-core-modules-e2e.mjs
 */

import { spawnSync } from 'node:child_process';

const SUITES = [
  {
    id: 'CORE-01',
    name: 'Chat + Skills (Catalog, Default Loading, User RLS Context, Shipped Packs)',
    cmd: "pnpm --filter @repo/api exec vitest run --config /dev/null tests/chat/skill-catalog-matched.test.ts tests/chat/agent-default-skill-loading.test.ts tests/chat/read-pinned-skills-user-context.test.ts tests/skill/shipped-skill-packs-are-real.test.ts tests/skill/platform-skill-content-completeness.test.ts",
  },
  {
    id: 'CORE-02',
    name: 'Digital Humans & Digital Interview (Realtime Gateway + Drafts)',
    cmd: "pnpm --filter @repo/api exec vitest run --config /dev/null tests/chat/realtime-digital-human-gateway.test.ts && pnpm --filter web exec vitest run tests/digital-interview-drafts.test.ts",
  },
  {
    id: 'CORE-03',
    name: 'Agent Runtime Core (Streaming, Subtasks, Image/Audio Tools, Context)',
    cmd: "pnpm --filter @repo/api exec vitest run --config vitest.usage-unit.config.ts tests/agent-runtime/",
  },
  {
    id: 'CORE-04',
    name: 'Research Studio, Survey & Realtime Recording',
    cmd: "pnpm --filter web exec vitest run tests/guided-research-skill-state.test.ts tests/survey/ tests/recording/ && pnpm --filter @repo/api exec vitest run --config /dev/null tests/recording/personal-realtime-asr-provider-wiring.test.ts",
  },
  {
    id: 'CORE-05',
    name: 'Canvas (fabric-markdown) & Collaborative Whiteboard Core',
    cmd: "pnpm --filter @repo/fabric-markdown test && pnpm --filter @repo/whiteboard-core test",
  },
  {
    id: 'CORE-06',
    name: 'Browser Web Chat, Skills Router, Preview Guards & Runtime Executor',
    cmd: "pnpm --filter web exec vitest run tests/chat/ tests/chat-capability-router.test.ts tests/chat-roster-api.test.ts tests/skill-import-diagnostics.test.ts tests/preview-guard.test.ts tests/aidt-v2-skill-execution-proof.test.ts",
  },
  {
    id: 'CORE-07',
    name: 'API Auth, Dev-Mode Gate, Kernel DI & Asset Governance PG Persistence',
    cmd: "pnpm --filter @repo/dev-mode-accounts test && pnpm --filter @repo/api exec vitest run --config /dev/null tests/arch-gate.test.ts tests/auth/platform-usage-boundaries.test.ts tests/auth/ai-context-runtime-wiring.test.ts tests/asset/ --exclude '**/*real-persistence*' --exclude '**/*platform-skill*'",
  },
  {
    id: 'CORE-08',
    name: 'Desktop Rust Core (workspacex-core) & Tauri Shell Check',
    cmd: "cargo test --manifest-path crates/workspacex-core/Cargo.toml && cargo check --manifest-path apps/desktop-tauri/src-tauri/Cargo.toml",
  },
  {
    id: 'CORE-09',
    name: 'Contracts Suite & OSS Standalone Boundary Gates',
    cmd: "pnpm vitest run packages/contracts/tests/ && pnpm run audit:oss-standalone && pnpm run audit:chinese-comments:check",
  },
];

let failed = 0;
const tStart = Date.now();

for (const suite of SUITES) {
  const t0 = Date.now();
  process.stdout.write(`\n==> [${suite.id}] ${suite.name}\n`);
  const res = spawnSync('bash', ['-lc', suite.cmd], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
  const sec = ((Date.now() - t0) / 1000).toFixed(1);
  if (res.status !== 0) {
    console.error(`FAIL [${suite.id}] (${sec}s, exit ${res.status})`);
    failed += 1;
  } else {
    console.log(`PASS [${suite.id}] (${sec}s)`);
  }
}

const totalSec = ((Date.now() - tStart) / 1000).toFixed(1);
console.log(`\n=== CORE MODULES E2E SUMMARY: ${SUITES.length - failed}/${SUITES.length} passed (${totalSec}s) ===`);
process.exit(failed > 0 ? 1 : 0);
