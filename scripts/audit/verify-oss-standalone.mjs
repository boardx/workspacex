#!/usr/bin/env node
/**
 * Standalone OSS Core Build Verification (TD-015, Refs #8248).
 *
 * Verifies that WorkSpaceX's open-source core packages pass all repository
 * boundary checks and maintain zero dependencies on the 10 internal
 * operations-plane packages.
 *
 * Checks executed:
 *   1. Boundary lints:
 *      - .harness/scripts/lint-production-not-on-ops.mjs
 *      - .harness/scripts/lint-contracts-no-workspace-deps.mjs
 *      - .harness/scripts/lint-ee-boundary.mjs
 *      - .harness/scripts/lint-self-host-compose.mjs
 *   2. Workspace manifest audit:
 *      - Verifies core OSS package.json manifests contain zero references to
 *        any of the 10 internal operations-plane packages.
 *   3. Optional typecheck (--typecheck):
 *      - Runs `pnpm exec turbo run typecheck` filtered strictly to the core
 *        OSS packages (excluding all ops-plane packages and desktop).
 *
 * Usage:
 *   node scripts/audit/verify-oss-standalone.mjs [--typecheck]
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expandOpsDirs } from '../../.harness/scripts/lib/ops-plane.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '..', '..');

const BOUNDARY_LINTS = [
  {
    name: 'lint-production-not-on-ops',
    script: '.harness/scripts/lint-production-not-on-ops.mjs',
  },
  {
    name: 'lint-contracts-no-workspace-deps',
    script: '.harness/scripts/lint-contracts-no-workspace-deps.mjs',
  },
  {
    name: 'lint-ee-boundary',
    script: '.harness/scripts/lint-ee-boundary.mjs',
  },
  {
    name: 'lint-self-host-compose',
    script: '.harness/scripts/lint-self-host-compose.mjs',
  },
];

const CORE_OSS_PACKAGES = [
  { name: '@repo/contracts', dir: 'packages/contracts' },
  { name: '@repo/whiteboard-core', dir: 'packages/whiteboard-core' },
  { name: '@repo/fabric-markdown', dir: 'packages/fabric-markdown' },
  { name: '@repo/local-runtime', dir: 'packages/local-runtime' },
  { name: '@repo/api', dir: 'apps/api' },
  { name: 'web', dir: 'apps/web' },
];

const EXPLICIT_OPS_PACKAGE_NAMES = new Set([
  'coord-gateway',
  '@repo/coord-gateway',
  'devportal',
  '@repo/devportal',
  'ops-console',
  '@repo/ops-console',
  'ops-telemetry',
  '@repo/ops-telemetry',
]);

const DEP_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

function isOpsPackageName(pkgName, dynamicOpsNames) {
  if (dynamicOpsNames.has(pkgName)) return true;
  if (EXPLICIT_OPS_PACKAGE_NAMES.has(pkgName)) return true;
  if (pkgName.startsWith('@repo/coord-') || pkgName.startsWith('coord-')) return true;
  return false;
}

function collectOpsPlanePackageNames(repoRoot) {
  const opsDirs = expandOpsDirs(repoRoot, readdirSync, existsSync, join, dirname);
  const names = new Set();
  for (const relDir of opsDirs) {
    const manifestPath = join(repoRoot, relDir, 'package.json');
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (manifest.name) {
      names.add(manifest.name);
    }
  }
  return { opsDirs, opsNames: names };
}

function runCommandStep(label, command, args, cwd) {
  console.log(`\n==> [${label}] ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: process.env,
  });

  if (result.error) {
    console.error(`FAIL [${label}]: ${result.error.message}`);
    return false;
  }
  if (result.status !== 0) {
    console.error(`FAIL [${label}]: exited with code ${result.status}`);
    return false;
  }
  console.log(`PASS [${label}]`);
  return true;
}

function verifyCoreManifestsNoOpsDeps(repoRoot) {
  const label = 'core-manifests-zero-ops-deps';
  console.log(`\n==> [${label}] Checking ${CORE_OSS_PACKAGES.length} core OSS package manifests`);

  const { opsDirs, opsNames } = collectOpsPlanePackageNames(repoRoot);
  if (opsDirs.length === 0 || opsNames.size === 0) {
    console.error(`FAIL [${label}]: could not resolve ops-plane packages from .harness/scripts/lib/ops-plane.mjs`);
    return false;
  }

  const violations = [];

  for (const entry of CORE_OSS_PACKAGES) {
    const manifestRel = `${entry.dir}/package.json`;
    const manifestPath = join(repoRoot, manifestRel);
    if (!existsSync(manifestPath)) {
      violations.push(`${manifestRel}: file not found`);
      continue;
    }

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (manifest.name !== entry.name) {
      violations.push(
        `${manifestRel}: expected package name "${entry.name}", found "${manifest.name ?? '(missing)'}"`,
      );
    }

    for (const field of DEP_FIELDS) {
      const deps = manifest[field];
      if (!deps || typeof deps !== 'object') continue;
      for (const depName of Object.keys(deps)) {
        if (isOpsPackageName(depName, opsNames)) {
          violations.push(`${manifestRel}: ${field} references ops-plane package "${depName}"`);
        }
      }
    }
  }

  console.log(
    `Checked ${CORE_OSS_PACKAGES.length} core OSS manifests against ${opsNames.size} ops-plane packages (${opsDirs.length} directories). Violations: ${violations.length}`,
  );

  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`  - ${v}`);
    }
    console.error(`FAIL [${label}]`);
    return false;
  }

  console.log(`PASS [${label}]`);
  return true;
}

function main() {
  const args = new Set(process.argv.slice(2));
  const runTypecheck = args.has('--typecheck');

  let allPassed = true;

  for (const lint of BOUNDARY_LINTS) {
    const ok = runCommandStep(lint.name, process.execPath, [lint.script], REPO_ROOT);
    if (!ok) allPassed = false;
  }

  if (!verifyCoreManifestsNoOpsDeps(REPO_ROOT)) {
    allPassed = false;
  }

  if (runTypecheck) {
    const filterArgs = CORE_OSS_PACKAGES.map((pkg) => `--filter=${pkg.name}`);
    const ok = runCommandStep(
      'core-oss-typecheck',
      'pnpm',
      ['exec', 'turbo', 'run', 'typecheck', ...filterArgs],
      REPO_ROOT,
    );
    if (!ok) allPassed = false;
  }

  console.log('');
  if (!allPassed) {
    console.error('OSS standalone verification FAILED.');
    process.exit(1);
  }

  console.log(
    runTypecheck
      ? 'OSS standalone verification PASSED (boundary lints + core manifests + core typecheck).'
      : 'OSS standalone verification PASSED (boundary lints + core manifests).',
  );
}

main();
