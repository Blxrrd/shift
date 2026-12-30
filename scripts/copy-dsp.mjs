import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, 'node_modules/signalsmith-stretch/SignalsmithStretch.mjs');
const outDir = resolve(root, 'public/dsp');
const dest = resolve(outDir, 'SignalsmithStretch.mjs');

if (!existsSync(src)) {
  console.warn('[copy-dsp] signalsmith-stretch not installed yet, skipping.');
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
copyFileSync(src, dest);
console.log('[copy-dsp] Copied SignalsmithStretch.mjs to public/dsp/');
