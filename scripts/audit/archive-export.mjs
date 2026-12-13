#!/usr/bin/env node
/**
 * archive-export.mjs — Safe, dry-run-by-default archive exporter for historical repository artifacts.
 *
 * Scans predefined artifact buckets (e.g., evidence, docs-evidence, phases-ui-preview,
 * phases-evidence, phases-sprints, docs-design, requirements, skills-starter-packs),
 * computes exact file lists, byte totals, and SHA-256 digests, and optionally copies
 * files + writes an ARCHIVE-INDEX.json manifest when `--apply --dest <dir>` is passed.
 *
 * Safety guarantees:
 * - Dry-run by default: never writes or copies files unless `--apply` is explicitly set.
 * - Non-destructive: NEVER deletes or modifies files in the source git repository.
 * - Zero external dependencies: pure ESM using Node.js built-ins only.
 *
 * Usage:
 *   node scripts/audit/archive-export.mjs --bucket <name> [--dest <dir>] [--apply] [--json]
 *   node scripts/audit/archive-export.mjs --list-buckets
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..", "..");

/**
 * Parse active shipped starter pack paths from STANDARD_PLATFORM_PACKS so
 * `skills-starter-packs` excludes them by default and never breaks lint:shipped-pack-version.
 */
function loadActiveShippedStarterPacks(repoRoot) {
  const seeder = join(
    repoRoot,
    "apps/api/src/infrastructure/skill/ensure-standard-skill-packs.ts",
  );
  if (!existsSync(seeder)) return new Set();
  const source = readFileSync(seeder, "utf8");
  const block = /STANDARD_PLATFORM_PACKS\s*=\s*\[([\s\S]*?)\]\s*as const/.exec(source)?.[1];
  if (!block) return new Set();
  const active = new Set();
  const re = /packId\s*:\s*['"]([^'"]+)['"]\s*,\s*packVersion\s*:\s*['"]([^'"]+)['"]/g;
  let match;
  while ((match = re.exec(block)) !== null) {
    active.add(`skills/starter-packs/${match[1]}/${match[2]}.json`);
  }
  return active;
}

/**
 * Recursively collect regular files under a directory, returning sorted repo-relative POSIX paths.
 * Symbolic links are skipped and recorded as warnings to avoid escaping the repository root.
 */
function collectFilesRecursive(absDir, repoRoot, files, skippedSymlinks) {
  if (!existsSync(absDir)) return;
  const entries = readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    const fullPath = join(absDir, entry.name);
    const relPath = relative(repoRoot, fullPath).replaceAll("\\", "/");
    if (entry.isSymbolicLink()) {
      skippedSymlinks.push(relPath);
      continue;
    }
    if (entry.isDirectory()) {
      collectFilesRecursive(fullPath, repoRoot, files, skippedSymlinks);
    } else if (entry.isFile()) {
      files.push(relPath);
    }
  }
}

/**
 * Collect matching subdirectories directly under `phases/<phase>/`.
 */
function collectPhaseSubdirs(repoRoot, predicate) {
  const phasesRoot = join(repoRoot, "phases");
  if (!existsSync(phasesRoot)) return [];
  const dirs = [];
  for (const phaseEntry of readdirSync(phasesRoot, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!phaseEntry.isDirectory() || phaseEntry.isSymbolicLink()) continue;
    const phaseDir = join(phasesRoot, phaseEntry.name);
    for (const subEntry of readdirSync(phaseDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (!subEntry.isDirectory() || subEntry.isSymbolicLink()) continue;
      if (predicate(subEntry.name)) {
        dirs.push(join(phaseDir, subEntry.name));
      }
    }
  }
  return dirs;
}

/**
 * Bucket registry. Each bucket defines how to discover its repo-relative files and
 * which paths (if any) are intentionally retained in-repo.
 */
const BUCKETS = {
  "phases-ui-preview": {
    description: "Historical UI preview screenshots and assets under phases/*/ui-preview*",
    blockerNote: "Blocked by lint:ui-material until archive-index reader support is added.",
    collect(repoRoot) {
      const files = [];
      const skippedSymlinks = [];
      for (const dir of collectPhaseSubdirs(repoRoot, (name) => name.startsWith("ui-preview"))) {
        collectFilesRecursive(dir, repoRoot, files, skippedSymlinks);
      }
      return { files, excludedPaths: [], skippedSymlinks };
    },
  },
  "phases-evidence": {
    description: "Phase-level readiness evidence under phases/*/evidence/",
    blockerNote: "Blocked by lib/phase-readiness-fs.ts and harness doctor until archive-index fallback is added.",
    collect(repoRoot) {
      const files = [];
      const skippedSymlinks = [];
      for (const dir of collectPhaseSubdirs(repoRoot, (name) => name === "evidence")) {
        collectFilesRecursive(dir, repoRoot, files, skippedSymlinks);
      }
      return { files, excludedPaths: [], skippedSymlinks };
    },
  },
  "phases-sprints": {
    description: "Sprint artifacts and verify logs under phases/*/sprints/ (includes sprints/*/evidence/)",
    blockerNote: "Blocked by harness doctor, lib/evidence-integration.ts, and lint-feature-transition until archive-index fallback is added.",
    collect(repoRoot) {
      const files = [];
      const skippedSymlinks = [];
      for (const dir of collectPhaseSubdirs(repoRoot, (name) => name === "sprints")) {
        collectFilesRecursive(dir, repoRoot, files, skippedSymlinks);
      }
      return { files, excludedPaths: [], skippedSymlinks };
    },
  },
  "phases-sprints-evidence": {
    description: "Sprint verification evidence logs only (phases/*/sprints/*/evidence/)",
    blockerNote: "Blocked by harness doctor and lib/evidence-integration.ts until archive-index fallback is added.",
    collect(repoRoot) {
      const files = [];
      const skippedSymlinks = [];
      for (const sprintsDir of collectPhaseSubdirs(repoRoot, (name) => name === "sprints")) {
        for (const sprintEntry of readdirSync(sprintsDir, { withFileTypes: true }).sort((a, b) =>
          a.name.localeCompare(b.name),
        )) {
          if (!sprintEntry.isDirectory() || sprintEntry.isSymbolicLink()) continue;
          const evDir = join(sprintsDir, sprintEntry.name, "evidence");
          if (existsSync(evDir) && lstatSync(evDir).isDirectory()) {
            collectFilesRecursive(evDir, repoRoot, files, skippedSymlinks);
          }
        }
      }
      return { files, excludedPaths: [], skippedSymlinks };
    },
  },
  evidence: {
    description: "Top-level ad-hoc verification and acceptance artifacts under evidence/",
    blockerNote: "No hard harness blockers; ready for immediate archive export.",
    collect(repoRoot) {
      const files = [];
      const skippedSymlinks = [];
      collectFilesRecursive(join(repoRoot, "evidence"), repoRoot, files, skippedSymlinks);
      return { files, excludedPaths: [], skippedSymlinks };
    },
  },
  "docs-evidence": {
    description: "Historical documentation evidence artifacts under docs/evidence/",
    blockerNote: "No hard harness blockers; ready for immediate archive export.",
    collect(repoRoot) {
      const files = [];
      const skippedSymlinks = [];
      collectFilesRecursive(join(repoRoot, "docs/evidence"), repoRoot, files, skippedSymlinks);
      return { files, excludedPaths: [], skippedSymlinks };
    },
  },
  "docs-design": {
    description: "Historical design drafts and screenshots under docs/design/",
    blockerNote: "Review active proposals before deletion; no hard verify:harness blockers.",
    collect(repoRoot) {
      const files = [];
      const skippedSymlinks = [];
      collectFilesRecursive(join(repoRoot, "docs/design"), repoRoot, files, skippedSymlinks);
      return { files, excludedPaths: [], skippedSymlinks };
    },
  },
  requirements: {
    description: "Superseded requirements under requirements/work-stack-v1/ (excludes active requirements/work-stack-v2/)",
    blockerNote: "requirements/work-stack-v2/ is excluded because lint:work-stack-graph strictly gates it.",
    collect(repoRoot) {
      const files = [];
      const skippedSymlinks = [];
      const excludedPaths = ["requirements/work-stack-v2"];
      const reqRoot = join(repoRoot, "requirements");
      if (existsSync(reqRoot)) {
        for (const entry of readdirSync(reqRoot, { withFileTypes: true }).sort((a, b) =>
          a.name.localeCompare(b.name),
        )) {
          if (entry.name === "work-stack-v2") continue;
          const full = join(reqRoot, entry.name);
          if (entry.isSymbolicLink()) {
            skippedSymlinks.push(`requirements/${entry.name}`);
          } else if (entry.isDirectory()) {
            collectFilesRecursive(full, repoRoot, files, skippedSymlinks);
          } else if (entry.isFile()) {
            files.push(`requirements/${entry.name}`);
          }
        }
      }
      return { files, excludedPaths, skippedSymlinks };
    },
  },
  "skills-starter-packs": {
    description: "Historical starter-pack snapshots under skills/starter-packs/ (excludes active STANDARD_PLATFORM_PACKS)",
    blockerNote: "Active shipped versions in STANDARD_PLATFORM_PACKS are excluded; verify API tests before deleting test-pinned work-*/aidt-* versions.",
    collect(repoRoot) {
      const allFiles = [];
      const skippedSymlinks = [];
      const activeShipped = loadActiveShippedStarterPacks(repoRoot);
      collectFilesRecursive(
        join(repoRoot, "skills/starter-packs"),
        repoRoot,
        allFiles,
        skippedSymlinks,
      );
      const files = [];
      const excludedPaths = [];
      for (const rel of allFiles) {
        if (activeShipped.has(rel)) {
          excludedPaths.push(rel);
        } else {
          files.push(rel);
        }
      }
      return { files, excludedPaths: excludedPaths.sort(), skippedSymlinks };
    },
  },
};

function sha256File(absPath) {
  const hash = createHash("sha256");
  hash.update(readFileSync(absPath));
  return hash.digest("hex");
}

function getSourceCommit(repoRoot) {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function printHelp() {
  console.log(`Usage:
  node scripts/audit/archive-export.mjs --bucket <name> [--dest <dir>] [--apply] [--json]
  node scripts/audit/archive-export.mjs --list-buckets

Options:
  --bucket <name>   Bucket to scan/export (required unless --list-buckets is set)
  --dest <dir>      Destination directory for exported files and ARCHIVE-INDEX.json (required with --apply)
  --apply           Perform file copy and write ARCHIVE-INDEX.json (default is dry-run)
  --json            Emit machine-readable JSON summary to stdout
  --list-buckets    List all supported bucket names and descriptions
  --help, -h        Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    bucket: null,
    dest: null,
    apply: false,
    json: false,
    listBuckets: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--bucket") {
      opts.bucket = argv[++i] ?? null;
    } else if (arg === "--dest") {
      opts.dest = argv[++i] ?? null;
    } else if (arg === "--apply") {
      opts.apply = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--list-buckets") {
      opts.listBuckets = true;
    } else if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function buildBucketManifest(bucketName, repoRoot) {
  const def = BUCKETS[bucketName];
  if (!def) {
    throw new Error(
      `Unknown bucket "${bucketName}". Valid buckets: ${Object.keys(BUCKETS).join(", ")}`,
    );
  }
  const { files, excludedPaths, skippedSymlinks } = def.collect(repoRoot);
  const sortedFiles = [...files].sort();
  let totalBytes = 0;
  const manifestEntries = [];

  for (const relPath of sortedFiles) {
    const absPath = join(repoRoot, relPath);
    const bytes = statSync(absPath).size;
    totalBytes += bytes;
    manifestEntries.push({
      path: relPath,
      bytes,
      sha256: sha256File(absPath),
    });
  }

  return {
    bucket: bucketName,
    description: def.description,
    blockerNote: def.blockerNote,
    exportedAt: new Date().toISOString(),
    fileCount: manifestEntries.length,
    totalBytes,
    excludedPaths,
    skippedSymlinks,
    files: manifestEntries,
  };
}

function writeArchiveToDest(bucketManifest, destDir, repoRoot, sourceCommit) {
  const resolvedDest = resolve(destDir);
  mkdirSync(resolvedDest, { recursive: true });

  for (const entry of bucketManifest.files) {
    const srcPath = join(repoRoot, entry.path);
    const dstPath = join(resolvedDest, entry.path);
    mkdirSync(dirname(dstPath), { recursive: true });
    copyFileSync(srcPath, dstPath);
  }

  const indexPath = join(resolvedDest, "ARCHIVE-INDEX.json");
  let indexDoc = {
    schemaVersion: 1,
    sourceRepo: "boardx/workspacex",
    sourceCommit,
    generatedAt: bucketManifest.exportedAt,
    buckets: {},
  };

  if (existsSync(indexPath)) {
    try {
      const existing = JSON.parse(readFileSync(indexPath, "utf8"));
      if (existing && typeof existing === "object" && existing.buckets) {
        indexDoc = {
          ...existing,
          sourceCommit,
          generatedAt: bucketManifest.exportedAt,
        };
      }
    } catch {
      // Overwrite malformed index file cleanly.
    }
  }

  indexDoc.buckets[bucketManifest.bucket] = {
    description: bucketManifest.description,
    exportedAt: bucketManifest.exportedAt,
    fileCount: bucketManifest.fileCount,
    totalBytes: bucketManifest.totalBytes,
    excludedPaths: bucketManifest.excludedPaths,
    files: bucketManifest.files,
  };

  writeFileSync(indexPath, `${JSON.stringify(indexDoc, null, 2)}\n`, "utf8");
  return indexPath;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }

  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  if (opts.listBuckets) {
    for (const [name, def] of Object.entries(BUCKETS)) {
      console.log(`${name.padEnd(25)} ${def.description}`);
    }
    process.exit(0);
  }

  if (!opts.bucket) {
    console.error("Error: --bucket <name> is required (or pass --list-buckets).");
    process.exit(1);
  }

  if (opts.apply && !opts.dest) {
    console.error("Error: --dest <dir> is required when --apply is set.");
    process.exit(1);
  }

  const sourceCommit = getSourceCommit(REPO_ROOT);
  let bucketManifest;
  try {
    bucketManifest = buildBucketManifest(opts.bucket, REPO_ROOT);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }

  let writtenIndexPath = null;
  if (opts.apply) {
    writtenIndexPath = writeArchiveToDest(bucketManifest, opts.dest, REPO_ROOT, sourceCommit);
  }

  const summary = {
    mode: opts.apply ? "apply" : "dry-run",
    bucket: bucketManifest.bucket,
    sourceCommit,
    fileCount: bucketManifest.fileCount,
    totalBytes: bucketManifest.totalBytes,
    totalMiB: Number((bucketManifest.totalBytes / (1024 * 1024)).toFixed(2)),
    excludedCount: bucketManifest.excludedPaths.length,
    skippedSymlinksCount: bucketManifest.skippedSymlinks.length,
    manifestDigest: createHash("sha256")
      .update(JSON.stringify(bucketManifest.files))
      .digest("hex"),
    dest: opts.apply ? resolve(opts.dest) : null,
    indexPath: writtenIndexPath,
    blockerNote: bucketManifest.blockerNote,
  };

  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
    process.exit(0);
  }

  console.log(`[archive-export] mode=${summary.mode} bucket=${summary.bucket}`);
  console.log(`  source commit : ${summary.sourceCommit}`);
  console.log(`  files matched : ${summary.fileCount}`);
  console.log(`  total size    : ${summary.totalBytes} bytes (${formatMiB(summary.totalBytes)})`);
  console.log(`  excluded paths: ${summary.excludedCount}`);
  if (summary.skippedSymlinksCount > 0) {
    console.log(`  skipped links : ${summary.skippedSymlinksCount}`);
  }
  console.log(`  manifest sha256: ${summary.manifestDigest}`);
  console.log(`  blocker note  : ${summary.blockerNote}`);
  if (opts.apply) {
    console.log(`  exported to   : ${summary.dest}`);
    console.log(`  index written : ${summary.indexPath}`);
  } else {
    console.log(`  dry-run only  : no files were copied or deleted. Pass --apply --dest <dir> to export.`);
  }
}

main();
