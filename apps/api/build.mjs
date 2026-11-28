// Bundle the API (plus the TS-only @r2r/shared workspace) into dist/; keep real npm deps external.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  sourcemap: true,
  plugins: [{
    name: 'externalize-npm',
    setup(b) {
      b.onResolve({ filter: /^[^./]/ }, (args) => (args.path.startsWith('@r2r/') ? undefined : { path: args.path, external: true }));
    },
  }],
});
mkdirSync('dist', { recursive: true });
copyFileSync('src/schema.graphql', 'dist/schema.graphql');
console.log('api built → dist/index.js');
