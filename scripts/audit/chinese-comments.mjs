#!/usr/bin/env node
/**
 * Core runtime Chinese comment scanner and regression gate.
 *
 * Uses a lightweight lexical scanner to inspect single-line (`//`) and block
 * (`/* ... *\/`) comments in TypeScript/JavaScript source files while ignoring
 * string literals, template literals, and JSX UI copy.
 *
 * Usage:
 *   node scripts/audit/chinese-comments.mjs [--json]
 *   node scripts/audit/chinese-comments.mjs --check-clean <prefix1> [prefix2 ...]
 *   node scripts/audit/chinese-comments.mjs --baseline <path>
 *   node scripts/audit/chinese-comments.mjs --write-baseline <path>
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const CJK_RE = /[\u4e00-\u9fff]/;
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs']);
const DEFAULT_CORE_PREFIXES = [
  'apps/api/src/',
  'apps/web/app/',
  'apps/web/components/',
  'apps/web/lib/',
  'packages/',
];

export function extractCjkComments(source) {
  const n = source.length;
  const hits = [];
  let i = 0;
  let line = 1;

  while (i < n) {
    const c = source[i];
    if (c === '\n') {
      line += 1;
      i += 1;
      continue;
    }

    // Single-line comment
    if (c === '/' && i + 1 < n && source[i + 1] === '/') {
      const start = i;
      const startLine = line;
      i += 2;
      while (i < n && source[i] !== '\n') i += 1;
      const text = source.slice(start, i);
      if (CJK_RE.test(text)) {
        hits.push({ line: startLine, kind: 'line', preview: text.trim().slice(0, 100) });
      }
      continue;
    }

    // Block comment
    if (c === '/' && i + 1 < n && source[i + 1] === '*') {
      const start = i;
      const startLine = line;
      i += 2;
      while (i < n - 1 && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i = Math.min(n, i + 2);
      const text = source.slice(start, i);
      if (CJK_RE.test(text)) {
        hits.push({
          line: startLine,
          kind: 'block',
          preview: text.replace(/\s+/g, ' ').trim().slice(0, 100),
        });
      }
      continue;
    }

    // Single or double quoted string literal
    if (c === "'" || c === '"') {
      const quote = c;
      i += 1;
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === '\n') {
          line += 1;
          // Unterminated string on line (e.g. JSX apostrophe in text) — bail out of string mode
          break;
        }
        i += 1;
      }
      i += 1;
      continue;
    }

    // Template literal
    if (c === '`') {
      i += 1;
      while (i < n && source[i] !== '`') {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i += 1;
      continue;
    }

    i += 1;
  }

  return hits;
}

function isCoreRuntimeFile(rel, prefixes) {
  if (!prefixes.some((p) => rel.startsWith(p))) return false;
  if (!SOURCE_EXTENSIONS.has(path.extname(rel))) return false;
  if (
    rel.includes('/tests/') ||
    rel.includes('/__tests__/') ||
    rel.includes('/__fixtures__/') ||
    rel.includes('.test.') ||
    rel.includes('.spec.')
  ) {
    return false;
  }
  if (rel.startsWith('packages/') && !rel.includes('/src/')) return false;
  return true;
}

export function scanChineseComments(cwd = process.cwd(), prefixes = DEFAULT_CORE_PREFIXES) {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd, maxBuffer: 64 * 1024 * 1024 });
  const files = out.toString('utf8').split('\0').filter(Boolean);

  const byBucket = new Map();
  const matchedFiles = [];
  let totalComments = 0;

  for (const rel of files) {
    if (!isCoreRuntimeFile(rel, prefixes)) continue;
    const abs = path.join(cwd, rel);
    if (!existsSync(abs)) continue;
    const src = readFileSync(abs, 'utf8');
    const hits = extractCjkComments(src);
    if (hits.length === 0) continue;

    const bucket = rel.split('/').slice(0, 2).join('/');
    const stats = byBucket.get(bucket) ?? { files: 0, comments: 0 };
    stats.files += 1;
    stats.comments += hits.length;
    byBucket.set(bucket, stats);

    totalComments += hits.length;
    matchedFiles.push({ file: rel, bucket, count: hits.length });
  }

  matchedFiles.sort((a, b) => b.count - a.count || a.file.localeCompare(b.file));

  const buckets = [...byBucket.entries()]
    .map(([bucket, stats]) => ({ bucket, ...stats }))
    .sort((a, b) => b.comments - a.comments);

  return {
    generatedAt: new Date().toISOString(),
    prefixes,
    totalFiles: matchedFiles.length,
    totalComments,
    buckets,
    files: matchedFiles,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');

  const checkCleanIdx = args.indexOf('--check-clean');
  if (checkCleanIdx !== -1) {
    const targets = args.slice(checkCleanIdx + 1).filter((a) => !a.startsWith('--'));
    if (targets.length === 0) {
      console.error('Usage: --check-clean <prefix1> [prefix2 ...]');
      process.exit(2);
    }
    const report = scanChineseComments(process.cwd(), targets);
    if (report.totalComments > 0) {
      console.error(
        `FAIL: Found ${report.totalComments} Chinese comment(s) across ${report.totalFiles} file(s) in clean-enforced paths:`
      );
      for (const f of report.files.slice(0, 30)) {
        console.error(`  ${String(f.count).padStart(4)}  ${f.file}`);
      }
      process.exit(1);
    }
    console.log(`PASS: Zero Chinese comments in ${targets.join(', ')}`);
    process.exit(0);
  }

  const writeBaselineIdx = args.indexOf('--write-baseline');
  if (writeBaselineIdx !== -1) {
    const targetPath = args[writeBaselineIdx + 1];
    if (!targetPath) {
      console.error('Usage: --write-baseline <path>');
      process.exit(2);
    }
    const report = scanChineseComments(process.cwd());
    const baseline = {
      generatedAt: report.generatedAt,
      totalFiles: report.totalFiles,
      totalComments: report.totalComments,
      cleanEnforcedPrefixes: [
        'packages/whiteboard-core/src/',
        'packages/fabric-markdown/src/',
        'packages/cloud-deploy/src/',
        'packages/dev-mode-accounts/src/',
      ],
      byBucket: Object.fromEntries(report.buckets.map((b) => [b.bucket, { files: b.files, comments: b.comments }])),
    };
    mkdirSync(path.dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, `${JSON.stringify(baseline, null, 2)}\n`, 'utf8');
    console.log(`Wrote Chinese comment baseline to ${targetPath} (${baseline.totalFiles} files, ${baseline.totalComments} comments)`);
    process.exit(0);
  }

  const baselineIdx = args.indexOf('--baseline');
  if (baselineIdx !== -1) {
    const baselinePath = args[baselineIdx + 1];
    if (!baselinePath || !existsSync(baselinePath)) {
      console.error(`Baseline file not found: ${baselinePath}`);
      process.exit(2);
    }
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    const report = scanChineseComments(process.cwd());
    const failures = [];

    if (report.totalComments > baseline.totalComments) {
      failures.push(`Total Chinese comments regressed: ${report.totalComments} > baseline ${baseline.totalComments}`);
    }
    if (report.totalFiles > baseline.totalFiles) {
      failures.push(`Files with Chinese comments regressed: ${report.totalFiles} > baseline ${baseline.totalFiles}`);
    }
    if (Array.isArray(baseline.cleanEnforcedPrefixes) && baseline.cleanEnforcedPrefixes.length > 0) {
      const cleanReport = scanChineseComments(process.cwd(), baseline.cleanEnforcedPrefixes);
      if (cleanReport.totalComments > 0) {
        failures.push(
          `Clean-enforced paths contain ${cleanReport.totalComments} Chinese comment(s): ${cleanReport.files
            .map((f) => f.file)
            .join(', ')}`
        );
      }
    }

    if (failures.length > 0) {
      for (const msg of failures) console.error(`FAIL: ${msg}`);
      process.exit(1);
    }
    console.log(
      `PASS: Chinese comments (${report.totalComments} blocks / ${report.totalFiles} files) <= baseline (${baseline.totalComments} / ${baseline.totalFiles}), clean-enforced packages at 0.`
    );
    process.exit(0);
  }

  const report = scanChineseComments(process.cwd());
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Core runtime files with Chinese comments : ${report.totalFiles}`);
    console.log(`Total Chinese comment blocks             : ${report.totalComments}\n`);
    console.log('Breakdown by app/package:');
    for (const b of report.buckets) {
      console.log(`  ${b.bucket.padEnd(32)} files=${String(b.files).padStart(4)}  comments=${String(b.comments).padStart(5)}`);
    }
    console.log('\nTop 15 files:');
    for (const f of report.files.slice(0, 15)) {
      console.log(`  ${String(f.count).padStart(4)}  ${f.file}`);
    }
  }
}
