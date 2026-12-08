import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const result = await build({
  absWorkingDir: fileURLToPath(new URL('../../../', import.meta.url)),
  entryPoints: ['apps/web/scripts/board-thumbnail-render-entry.ts'],
  outfile: 'apps/api/generated/board-thumbnail-renderer.js',
  tsconfig: 'apps/web/tsconfig.json',
  bundle: true,
  platform: 'browser',
  format: 'iife',
  minify: true,
  write: !process.argv.includes('--stdout'),
  define: { 'process.env.NODE_ENV': '"production"' },
});
if (result.outputFiles) process.stdout.write(result.outputFiles[0].contents);
