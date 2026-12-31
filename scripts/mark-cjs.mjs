// A package.json inside dist-cjs scopes "type": "commonjs" to that folder, overriding the
// package's own "type": "module". Without it Node reads the CommonJS build as ESM and the
// server cannot require core at all.
import { copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const core = join(dirname(fileURLToPath(import.meta.url)), '..', 'core');
copyFileSync(join(core, 'cjs-package.json'), join(core, 'dist-cjs', 'package.json'));
console.log('dist-cjs/package.json written');
