import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Glob } from 'bun';

import { runs } from '../lib/runs';

const root = join(import.meta.dir, '..');
const demos = join(root, 'public/demos');
// Without colors and line breaks: the terminal wraps long lines where it likes.
const shown = readdirSync(demos)
  .map((file) => {
    const [, ...events] = readFileSync(join(demos, file), 'utf8').trim().split('\n');
    return events.map((event) => JSON.parse(event)[2]).join('');
  })
  .join('')
  // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal colors start with one
  .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
  .replace(/[\s`]+/g, '');

test('every text on the home page is in a recording', () => {
  for (const { text } of runs) {
    for (const line of text.split('\n').filter(Boolean)) {
      expect(shown).toContain(line.replace(/^(Branch|Reason for improvement): /, '').replace(/[\s`]+/g, ''));
    }
  }
});

test('every recording in the pages exists', () => {
  let count = 0;
  for (const file of new Glob('content/**/*.mdx').scanSync(root)) {
    for (const [, name] of readFileSync(join(root, file), 'utf8').matchAll(/<Recording name='([^']+)'/g)) {
      expect(existsSync(join(demos, `${name}.cast`))).toBe(true);
      count++;
    }
  }
  expect(count).toBeGreaterThan(4);
});
