import esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-electron');

const commonOptions = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron'],
  sourcemap: true,
};

await Promise.all([
  esbuild.build({
    ...commonOptions,
    entryPoints: [path.join(rootDir, 'electron/main.ts')],
    outfile: path.join(outDir, 'main.cjs'),
  }),
  esbuild.build({
    ...commonOptions,
    entryPoints: [path.join(rootDir, 'electron/preload.ts')],
    outfile: path.join(outDir, 'preload.cjs'),
  }),
  esbuild.build({
    ...commonOptions,
    entryPoints: [path.join(rootDir, 'electron/webview-preload.ts')],
    outfile: path.join(outDir, 'webview-preload.cjs'),
  }),
]);

console.log('[build-electron] Built main.cjs, preload.cjs, webview-preload.cjs');
