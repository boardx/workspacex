#!/usr/bin/env node
/**
 * Repository size and large-file audit script.
 *
 * Measures git-tracked file counts, logical disk footprint by top-level directory,
 * historical archive candidates, and source files exceeding the 2000-line guideline.
 *
 * Usage:
 *   node scripts/audit/repo-size.mjs [--json]
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const LARGE_FILE_WARN_LINES = 1500;
const LARGE_FILE_LIMIT_LINES = 2000;

export function getTrackedFiles(cwd = process.cwd()) {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd, maxBuffer: 64 * 1024 * 1024 });
  return out
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
}

export function scanRepositorySize(cwd = process.cwd()) {
  const files = getTrackedFiles(cwd);
  const topLevel = new Map();
  let totalBytes = 0;

  const archiveBuckets = {
    'phases/*/ui-preview*': { files: 0, bytes: 0 },
    'phases/*/evidence/': { files: 0, bytes: 0 },
    'phases/*/sprints/': { files: 0, bytes: 0 },
    'evidence/': { files: 0, bytes: 0 },
    'docs/evidence/': { files: 0, bytes: 0 },
    'docs/design/': { files: 0, bytes: 0 },
    'requirements/': { files: 0, bytes: 0 },
    'skills/starter-packs/': { files: 0, bytes: 0 },
    'reference/': { files: 0, bytes: 0 },
  };

  const largeCodeFiles = [];

  for (const rel of files) {
    const abs = path.join(cwd, rel);
    if (!existsSync(abs)) continue;
    let st;
    try {
      st = statSync(abs);
    } catch {
      continue;
    }
    if (!st.isFile()) continue;

    const bytes = st.size;
    totalBytes += bytes;

    const top = rel.includes('/') ? rel.split('/')[0] : '<root>';
    const entry = topLevel.get(top) ?? { files: 0, bytes: 0 };
    entry.files += 1;
    entry.bytes += bytes;
    topLevel.set(top, entry);

    if (rel.startsWith('phases/') && rel.includes('ui-preview')) {
      archiveBuckets['phases/*/ui-preview*'].files += 1;
      archiveBuckets['phases/*/ui-preview*'].bytes += bytes;
    } else if (rel.startsWith('phases/') && rel.includes('/evidence/')) {
      archiveBuckets['phases/*/evidence/'].files += 1;
      archiveBuckets['phases/*/evidence/'].bytes += bytes;
    } else if (rel.startsWith('phases/') && rel.includes('/sprints/')) {
      archiveBuckets['phases/*/sprints/'].files += 1;
      archiveBuckets['phases/*/sprints/'].bytes += bytes;
    } else if (rel.startsWith('evidence/')) {
      archiveBuckets['evidence/'].files += 1;
      archiveBuckets['evidence/'].bytes += bytes;
    } else if (rel.startsWith('docs/evidence/')) {
      archiveBuckets['docs/evidence/'].files += 1;
      archiveBuckets['docs/evidence/'].bytes += bytes;
    } else if (rel.startsWith('docs/design/')) {
      archiveBuckets['docs/design/'].files += 1;
      archiveBuckets['docs/design/'].bytes += bytes;
    } else if (rel.startsWith('requirements/')) {
      archiveBuckets['requirements/'].files += 1;
      archiveBuckets['requirements/'].bytes += bytes;
    } else if (rel.startsWith('skills/starter-packs/')) {
      archiveBuckets['skills/starter-packs/'].files += 1;
      archiveBuckets['skills/starter-packs/'].bytes += bytes;
    } else if (rel.startsWith('reference/')) {
      archiveBuckets['reference/'].files += 1;
      archiveBuckets['reference/'].bytes += bytes;
    }

    if ((rel.startsWith('apps/') || rel.startsWith('packages/')) && CODE_EXTENSIONS.has(path.extname(rel))) {
      const content = readFileSync(abs, 'utf8');
      const lines = content.split('\n').length;
      if (lines >= LARGE_FILE_WARN_LINES) {
        largeCodeFiles.push({
          file: rel,
          lines,
          exceedsLimit: lines > LARGE_FILE_LIMIT_LINES,
        });
      }
    }
  }

  largeCodeFiles.sort((a, b) => b.lines - a.lines);

  const topLevelSorted = [...topLevel.entries()]
    .map(([dir, stats]) => ({
      dir,
      files: stats.files,
      bytes: stats.bytes,
      megabytes: Number((stats.bytes / (1024 * 1024)).toFixed(2)),
    }))
    .sort((a, b) => b.bytes - a.bytes);

  return {
    generatedAt: new Date().toISOString(),
    totalTrackedFiles: files.length,
    totalBytes,
    totalMegabytes: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    topLevel: topLevelSorted,
    archiveCandidates: Object.entries(archiveBuckets).map(([bucket, stats]) => ({
      bucket,
      files: stats.files,
      bytes: stats.bytes,
      megabytes: Number((stats.bytes / (1024 * 1024)).toFixed(2)),
    })),
    largeCodeFiles,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const asJson = process.argv.includes('--json');
  const report = scanRepositorySize(process.cwd());
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Tracked files : ${report.totalTrackedFiles}`);
    console.log(`Logical size  : ${report.totalMegabytes} MB (${report.totalBytes} bytes)\n`);
    console.log('Top directories by size:');
    for (const row of report.topLevel.slice(0, 15)) {
      console.log(`  ${row.dir.padEnd(22)} files=${String(row.files).padStart(6)}  size=${String(row.megabytes).padStart(8)} MB`);
    }
    console.log('\nArchive candidates:');
    for (const row of report.archiveCandidates) {
      console.log(`  ${row.bucket.padEnd(24)} files=${String(row.files).padStart(6)}  size=${String(row.megabytes).padStart(8)} MB`);
    }
    const overLimit = report.largeCodeFiles.filter((f) => f.exceedsLimit);
    console.log(`\nSource files > ${LARGE_FILE_LIMIT_LINES} lines: ${overLimit.length}`);
    for (const f of overLimit.slice(0, 15)) {
      console.log(`  ${String(f.lines).padStart(6)}  ${f.file}`);
    }
  }
}
