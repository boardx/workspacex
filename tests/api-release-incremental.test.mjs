import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

const root = resolve(import.meta.dirname, '..');
const images = join(root, 'deploy/aliyun/images');
const modules = join(root, 'apps/api/node_modules');

test('API edits keep the contracts layer, but the API compiler sees the whole application', () => {
  const dockerfile = readFileSync(join(images, 'api.Dockerfile'), 'utf8');
  const dependencies = dockerfile.split('FROM sources AS build-dependencies\n')[1].split(/^FROM /m)[0];
  assert.match(dependencies, /pnpm install --frozen-lockfile --filter @repo\/api\.\.\. --filter web\.\.\./);
  assert.doesNotMatch(dependencies, /COPY --from=api-source|COPY .*apps\/api\/src/);
  const build = dockerfile.split('FROM build-dependencies AS build\n')[1].split(/^FROM /m)[0];
  const application = build.split('COPY --from=api-source --chown=node:node /opt/workspacex/ ./\n')[1];
  assert.match(application, /pnpm --filter @repo\/api exec tsc [^\n]+\n\s*&& printf typechecked > \/api-typecheck\.ok/);
  const ignore = readFileSync(join(images, 'api.Dockerfile.dockerignore'), 'utf8').split('\n');
  assert.ok(ignore.includes('apps/api/tests/**/*.test.ts'));
  assert.ok(!ignore.includes('apps/api/tests') && !ignore.includes('apps/api/tests/support'));
});

test('API release checks reject a changed transitive contract even with a warm cache', (t) => {
  const dockerfile = readFileSync(join(images, 'api.Dockerfile'), 'utf8').replace(/\\\r?\n/g, ' ');
  const run = dockerfile.split('\n').find(line => line.startsWith('RUN ') && line.includes('pnpm --filter @repo/api exec tsc '));
  assert.ok(run, 'missing API release type check');
  const flags = run.split('pnpm --filter @repo/api exec tsc ')[1].split('&&')[0].trim().split(/\s+/);
  const cacheIndex = flags.indexOf('--tsBuildInfoFile') + 1;
  const buildInfo = flags[cacheIndex];
  assert.match(buildInfo, /^\/.*\/[^/]+\.tsbuildinfo$/);
  assert.deepEqual(flags.filter(flag => flag !== '--diagnostics'),
    ['-p', 'tsconfig.release.json', '--incremental', '--tsBuildInfoFile', buildInfo]);
  const mount = run.match(/--mount=type=cache,\S+/)?.[0];
  assert.ok(mount?.split(',').includes('target=' + dirname(buildInfo)));
  assert.ok(mount.split(',').includes('sharing=locked'));

  const workspace = mkdtempSync(join(tmpdir(), 'wsx-api-incremental-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const api = join(workspace, 'apps/api');
  const contract = join(workspace, 'packages/contracts/src/message.ts');
  mkdirSync(dirname(contract), { recursive: true });
  mkdirSync(join(api, 'src'), { recursive: true });
  mkdirSync(join(api, 'node_modules/@types'), { recursive: true });
  symlinkSync(join(modules, '@types/node'), join(api, 'node_modules/@types/node'), 'dir');
  copyFileSync(join(root, 'apps/api/tsconfig.json'), join(api, 'tsconfig.json'));
  copyFileSync(join(images, 'api.tsconfig.json'), join(api, 'tsconfig.release.json'));
  writeFileSync(join(api, 'src/protocol.ts'), "export type { Message } from '../../../packages/contracts/src/message';\n");
  writeFileSync(join(api, 'src/gateway.ts'), "import type { Message } from './protocol';\nexport const message: Message = 'ready';\n");

  // Only remap the container's cache path. Reuse one file across separate tsc processes.
  const cache = join(workspace, 'cache', basename(buildInfo));
  mkdirSync(dirname(cache));
  flags[cacheIndex] = cache;
  function check(valid) {
    const result = spawnSync(process.execPath, [join(modules, 'typescript/bin/tsc'), ...flags], {
      cwd: api, encoding: 'utf8', timeout: 60_000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    const output = result.stdout + result.stderr;
    if (valid) assert.equal(result.status, 0, output);
    else {
      assert.notEqual(result.status, 0, 'cached success concealed a broken contract');
      assert.match(output, /gateway\.ts.*TS2322/);
    }
    assert.ok(statSync(cache).size > 0);
  }

  writeFileSync(contract, 'export type Message = string;\n');
  check(true);
  check(true);
  writeFileSync(contract, 'export type Message = number;\n');
  check(false);
  check(false);
  writeFileSync(contract, 'export type Message = string;\n');
  check(true);
});
