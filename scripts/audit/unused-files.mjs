#!/usr/bin/env node
/**
 * Static unused-file candidate detector for core TypeScript source directories.
 *
 * Identifies source files whose module basename is not imported anywhere in the
 * repository. Dynamic loaders, NestJS controllers/modules, Next.js route files,
 * and barrel entrypoints are excluded from the candidate list; remaining items
 * still require symbol-level and runtime verification before removal.
 *
 * Usage:
 *   node scripts/audit/unused-files.mjs [--json]
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const IMPORT_RE = /(?:from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\s*\(\s*['"]([^'"]+)['"]\s*\))/g;
const ENTRYPOINT_BASES = new Set([
  'index',
  'main',
  'app.module',
  'kernel.module',
  'cli',
  'page',
  'layout',
  'loading',
  'error',
  'global-error',
  'not-found',
  'route',
  'template',
  'default',
  'middleware',
  'providers',
]);

export function scanUnusedFiles(cwd = process.cwd()) {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd, maxBuffer: 64 * 1024 * 1024 });
  const files = out.toString('utf8').split('\0').filter(Boolean);

  const importedBases = new Set();
  for (const rel of files) {
    if (
      !(
        rel.startsWith('apps/') ||
        rel.startsWith('packages/') ||
        rel.startsWith('scripts/') ||
        rel.startsWith('.harness/')
      )
    ) {
      continue;
    }
    if (!/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(rel)) continue;
    const abs = path.join(cwd, rel);
    if (!existsSync(abs)) continue;
    const content = readFileSync(abs, 'utf8');
    let match;
    IMPORT_RE.lastIndex = 0;
    while ((match = IMPORT_RE.exec(content)) !== null) {
      const spec = match[1] || match[2] || match[3];
      if (!spec) continue;
      const base = spec.split('/').pop().replace(/\.(ts|tsx|js|jsx|mjs|cjs)$/, '');
      importedBases.add(base);
    }
  }

  const targetPrefixes = ['apps/api/src/', 'apps/web/lib/', 'apps/web/components/', 'packages/'];
  const candidates = [];

  for (const rel of files) {
    if (!targetPrefixes.some((p) => rel.startsWith(p))) continue;
    if (!/\.(ts|tsx)$/.test(rel) || rel.endsWith('.d.ts')) continue;
    if (rel.startsWith('packages/') && !rel.includes('/src/')) continue;
    if (rel.includes('.test.') || rel.includes('.spec.') || rel.includes('/__tests__/')) continue;

    const base = path.basename(rel).replace(/\.(ts|tsx)$/, '');
    if (ENTRYPOINT_BASES.has(base) || base.endsWith('.module') || base.endsWith('.controller')) {
      continue;
    }
    if (!importedBases.has(base)) {
      candidates.push(rel);
    }
  }

  candidates.sort();
  return {
    generatedAt: new Date().toISOString(),
    candidateCount: candidates.length,
    candidates,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const asJson = process.argv.includes('--json');
  const report = scanUnusedFiles(process.cwd());
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Unreferenced source file candidates: ${report.candidateCount}`);
    for (const file of report.candidates.slice(0, 50)) {
      console.log(`  ${file}`);
    }
    if (report.candidates.length > 50) {
      console.log(`  ... and ${report.candidates.length - 50} more (use --json for full list)`);
    }
  }
}
