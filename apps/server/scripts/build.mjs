// Bundles the server and the workspace packages it uses (@tycoon/*) into dist/. Third-party
// packages stay external and are loaded from node_modules.
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const external = Object.keys(pkg.dependencies).filter((name) => !name.startsWith('@tycoon/'));

await build({
  entryPoints: { main: 'src/main.ts', migrate: 'src/migrate.ts', admin: 'src/admin/main.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  external,
});
console.log('built dist/main.js, dist/migrate.js and dist/admin.js');
