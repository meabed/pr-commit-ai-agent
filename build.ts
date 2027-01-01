// Bun build configuration
import { dependencies } from './package.json';

await Bun.build({
  entrypoints: ['./bin/run.ts'],
  outdir: './dist',
  // ES module output: several dependencies are ESM only, and Node.js before 22.12 cannot require() them.
  naming: '[name].mjs',
  target: 'node',
  format: 'esm',
  minify: process.env.NODE_ENV === 'production',
  sourcemap: process.env.NODE_ENV !== 'production' ? 'external' : 'none',
  // Packages in devDependencies are bundled.
  external: Object.keys(dependencies)
});

console.log('Build completed successfully!');
