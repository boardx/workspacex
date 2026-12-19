import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const root = resolve(import.meta.dirname, '..');
const contracts = resolve(root, 'packages/contracts');
const compiler = resolve(contracts, 'node_modules/typescript/bin/tsc');
const cacheDir = '/var/cache/workspacex-contracts-tsc';
const releaseFlags = (file) => ['-p', 'tsconfig.release.json', '--incremental', '--tsBuildInfoFile', file, '--diagnostics'];

test('image contracts check works without phases and still rejects production type errors', () => {
  const temporary = mkdtempSync(resolve(tmpdir(), 'wsx-contracts-release-'));
  const isolated = resolve(temporary, 'packages/contracts');
  try {
    cpSync(contracts, isolated, { recursive: true, filter: (path) => !path.includes('/node_modules') });
    symlinkSync(resolve(contracts, 'node_modules'), resolve(isolated, 'node_modules'), 'dir');
    const check = (args) => spawnSync(process.execPath, [compiler, ...args], {
      cwd: isolated, encoding: 'utf8', timeout: 600_000,
    });
    const full = check(['-p', 'tsconfig.json']);
    assert.notEqual(full.status, 0);
    assert.match(full.stdout, /billing-team-operations-design.test.ts.*TS2307/);
    const info = resolve(temporary, 'contracts.tsbuildinfo');
    const release = check(releaseFlags(info));
    assert.equal(release.status, 0, release.stdout + release.stderr);
    assert.ok(statSync(info).size > 0);
    writeFileSync(resolve(isolated, 'src/release-type-error.ts'), 'export const invalid: string = 42;\n');
    const invalid = check(releaseFlags(info));
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stdout, /release-type-error.ts.*TS2322/);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});

test('both images use the release check and repository CI retains the full check', () => {
  for (const [service, application] of [['api', 'build'], ['web', 'builder']]) {
    const docker = readFileSync(resolve(root, `deploy/aliyun/images/${service}.Dockerfile`), 'utf8');
    const stage = (declaration) => docker.split(`FROM ${declaration}\n`)[1].split(/^FROM /m)[0];
    const check = stage('build-dependencies AS contracts-check').replace(/\s*\\\r?\n\s*/g, ' ');
    assert.ok(check.includes('COPY packages/contracts/src ./packages/contracts/src'));
    assert.ok(check.includes('COPY packages/contracts/tsconfig.json packages/contracts/tsconfig.release.json ./packages/contracts/'));
    assert.doesNotMatch(check, /pnpm install|COPY .*apps\//);
    const flags = releaseFlags(`${cacheDir}/contracts.tsbuildinfo`).join(' ');
    const run = check.split('\n').filter(line => line.startsWith('RUN '));
    assert.deepEqual(run, [
      `RUN --network=none --mount=type=cache,id=workspacex-contracts-tsc-v1,target=${cacheDir},sharing=locked ` +
      `pnpm --filter @repo/contracts exec tsc ${flags} && printf typechecked > /contracts-typecheck.ok`
    ]);
    const app = stage(`build-dependencies AS ${application}`);
    const gate = 'COPY --from=contracts-check /contracts-typecheck.ok /contracts-typecheck.ok';
    assert.ok(app.split('\n').includes(gate) && app.indexOf(gate) > app.lastIndexOf('\nRUN '));
    const runtime = docker.split(' AS runtime\n')[1];
    assert.ok(runtime.includes(`COPY --from=${application} `));
    assert.doesNotMatch(runtime, /contracts-typecheck\.ok|workspacex-contracts-tsc/);
  }
  const manifest = JSON.parse(readFileSync(resolve(contracts, 'package.json'), 'utf8'));
  assert.equal(manifest.scripts.typecheck, 'tsc --noEmit');
});
