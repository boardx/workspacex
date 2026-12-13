#!/usr/bin/env node
/**
 * Structured E2E round runner and evidence recorder for WorkSpaceX.
 *
 * Executes a named round command, records exit code, duration, and summary tail,
 * and appends an auditable row to `docs/testing/e2e-rounds-ledger.md`.
 *
 * Usage:
 *   node scripts/e2e/run-e2e-round.mjs --campaign pre-r2 --round 1 --name "Desktop Rust Core" --cmd "cargo test ..."
 */

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

function argVal(flag, fallback = '') {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const campaign = argVal('--campaign', 'pre-r2');
const round = argVal('--round', '1');
const name = argVal('--name', 'Unnamed Round');
const cmd = argVal('--cmd', '');
const ledgerPath = argVal('--ledger', 'docs/testing/e2e-rounds-ledger.md');

if (!cmd) {
  console.error('Missing --cmd');
  process.exit(2);
}

const startedAt = new Date().toISOString();
const t0 = Date.now();
const result = spawnSync('bash', ['-lc', cmd], {
  cwd: process.cwd(),
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
});
const durationSec = ((Date.now() - t0) / 1000).toFixed(1);
const passed = result.status === 0;

const combined = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
const summaryLines = combined
  .split('\n')
  .filter((l) => /Test Files|Tests\s+\d+|test result:|PASSED|PASS|FAIL|error\[/i.test(l))
  .slice(-4)
  .map((l) => l.trim().replace(/\|/g, '/'))
  .join(' ; ');

const absLedger = path.join(process.cwd(), ledgerPath);
mkdirSync(path.dirname(absLedger), { recursive: true });
if (!existsSync(absLedger)) {
  writeFileSync(
    absLedger,
    '# WorkSpaceX E2E Rounds Execution Ledger\n\n| Timestamp | Campaign | Round | Scope | Result | Duration | Evidence Summary |\n|---|---|---|---|---|---:|---|\n',
    'utf8',
  );
}

appendFileSync(
  absLedger,
  `| ${startedAt} | ${campaign} | R${round} | ${name} | ${passed ? 'PASS' : 'FAIL'} (exit ${result.status}) | ${durationSec}s | ${summaryLines || 'exit ' + result.status} |\n`,
  'utf8',
);

console.log(`[E2E ${campaign} R${round}] ${name}: ${passed ? 'PASS' : 'FAIL'} (${durationSec}s)`);
if (summaryLines) console.log(`  Summary: ${summaryLines}`);
if (!passed) {
  console.error('--- FAILURE TAIL ---');
  console.error(combined.slice(-2500));
  process.exit(result.status ?? 1);
}
