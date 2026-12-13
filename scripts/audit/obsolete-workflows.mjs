#!/usr/bin/env node
/**
 * GitHub Actions workflow inventory and consolidation audit.
 *
 * Classifies `.github/workflows/*.{yml,yaml}` by trigger types and target
 * consolidation lane (ci, regression, security, build, release, deploy,
 * self-host, desktop, maintenance, legacy) to guide workflow convergence.
 *
 * Usage:
 *   node scripts/audit/obsolete-workflows.mjs [--json]
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

function classifyLane(filename) {
  const lower = filename.toLowerCase();
  if (lower.includes('desktop') || lower.includes('macos') || lower.includes('electron')) return 'desktop';
  if (lower.includes('self-host') || lower.includes('selfhost')) return 'self-host';
  if (lower.includes('security') || lower.includes('secret') || lower.includes('license') || lower.includes('sbom')) return 'security';
  if (lower.includes('deploy') || lower.includes('cn-') || lower.includes('us-') || lower.includes('devapp')) return 'deploy';
  if (lower.includes('release') || lower.includes('publish') || lower.includes('promote')) return 'release';
  if (lower.includes('build') || lower.includes('docker') || lower.includes('image')) return 'build';
  if (lower.includes('e2e') || lower.includes('smoke') || lower.includes('eval') || lower.includes('regression') || lower.includes('real-model')) return 'regression';
  if (lower.includes('ci') || lower.includes('lint') || lower.includes('verify') || lower.includes('test') || lower.includes('check')) return 'ci';
  return 'maintenance';
}

function detectTriggers(content) {
  const triggers = [];
  for (const key of ['push', 'pull_request', 'merge_group', 'workflow_dispatch', 'workflow_call', 'schedule', 'issues', 'issue_comment']) {
    const re = new RegExp(`(^|\\n)\\s{0,4}${key}\\s*:`, 'm');
    if (re.test(content)) triggers.push(key);
  }
  return triggers;
}

export function scanWorkflows(cwd = process.cwd()) {
  const out = execFileSync('git', ['ls-files', '-z', '.github/workflows'], { cwd });
  const files = out
    .toString('utf8')
    .split('\0')
    .filter((f) => f && /\.(ya?ml)$/.test(f))
    .sort();

  const byLane = {};
  const workflows = [];

  for (const rel of files) {
    const abs = path.join(cwd, rel);
    if (!existsSync(abs)) continue;
    const content = readFileSync(abs, 'utf8');
    const nameMatch = content.match(/^name:\s*(.+)$/m);
    const triggers = detectTriggers(content);
    const lane = classifyLane(path.basename(rel));
    byLane[lane] = (byLane[lane] ?? 0) + 1;
    workflows.push({
      file: rel,
      name: nameMatch ? nameMatch[1].trim().replace(/^['"]|['"]$/g, '') : path.basename(rel),
      lane,
      triggers,
      manualOnly: triggers.length === 1 && triggers[0] === 'workflow_dispatch',
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    totalWorkflows: workflows.length,
    targetRange: '10-15',
    byLane,
    manualOnlyCount: workflows.filter((w) => w.manualOnly).length,
    workflows,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const asJson = process.argv.includes('--json');
  const report = scanWorkflows(process.cwd());
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`GitHub Actions workflows: ${report.totalWorkflows} (target: ${report.targetRange})`);
    console.log(`Manual-only (workflow_dispatch) workflows: ${report.manualOnlyCount}\n`);
    console.log('By consolidation lane:');
    for (const [lane, count] of Object.entries(report.byLane).sort((a, b) => b[1] - a[1])) {
      console.log(`  ${lane.padEnd(16)} ${count}`);
    }
  }
}
