// Bun build configuration
await Bun.build({
  entrypoints: ['./bin/run.ts'],
  outdir: './dist',
  // ES module output: several dependencies are ESM only, and Node.js before 22.12 cannot require() them.
  naming: '[name].mjs',
  target: 'node',
  format: 'esm',
  minify: process.env.NODE_ENV === 'production',
  sourcemap: process.env.NODE_ENV !== 'production' ? 'external' : 'none',
  external: [
    'yargs',
    'simple-git',
    'openai',
    '@anthropic-ai/sdk',
    '@ai-sdk/google',
    'execa',
    'conf',
    'consola',
    'dotenv',
    'ai',
    'llm-cost',
    'uuid',
    'giget'
  ]
});

console.log('Build completed successfully!');

export {};
