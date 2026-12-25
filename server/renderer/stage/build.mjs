// Bundles the 3D stage (stage.js with the parts of three.js it uses) into runtime/vt-stage.js, one classic script a drawn scene can load offline.
// Run: node server/renderer/stage/build.mjs
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
await build({
  entryPoints: [path.join(here, 'stage.js')],
  outfile: path.join(here, '..', 'runtime', 'vt-stage.js'),
  bundle: true, format: 'iife', minify: true, target: 'chrome110', legalComments: 'eof',
  banner: { js: '/* The 3D stage for drawn scenes: built from server/renderer/stage/stage.js by build.mjs. Do not edit by hand. Contains three.js, MIT, Copyright 2010-2026 three.js authors. */' },
});
console.log('built runtime/vt-stage.js');
