#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const mode = process.argv[2] === 'standalone' ? 'standalone' : 'embedded';
const apiBase = mode === 'standalone' ? '/api' : '/_aidt/api';
const req = createRequire(import.meta.url);
const viteCli = join(dirname(req.resolve('vite/package.json')), 'bin', 'vite.js');

const res = spawnSync(process.execPath, [viteCli, 'build'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_AIDT_ENTRY_MODE: mode,
    VITE_AIDT_API_BASE: apiBase,
  },
});

if (res.error) {
  throw res.error;
}
process.exit(res.status ?? 1);
