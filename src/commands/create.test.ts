import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { $, type Server } from 'bun';

// Runs the real command in a real repository, against a local server in place of the Claude API.
let dir: string;
let server: Server<undefined>;
let requests: { model: string; max_tokens: number; temperature?: number; messages: { content: string }[] }[] = [];
let stopReason = 'end_turn';

const git = (...args: string[]) => $`git ${args}`.cwd(join(dir, 'repo')).text();

const run = async () => {
  requests = [];
  const proc = Bun.spawn(['bun', resolve('bin/run.ts'), '--yes', '--provider', 'anthropic'], {
    cwd: join(dir, 'repo'),
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
    env: {
      PATH: process.env.PATH,
      HOME: dir,
      XDG_CONFIG_HOME: dir,
      ANTHROPIC_API_KEY: 'test',
      ANTHROPIC_BASE_URL: server.url.origin
    }
  });
  await proc.exited;
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ggpr-'));
  server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      requests.push((await request.json()) as (typeof requests)[number]);
      const text = `\`\`\`json\n${JSON.stringify({ commitMessage: 'feat: from the model' })}\n\`\`\``;
      return Response.json({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'test',
        stop_reason: stopReason,
        usage: { input_tokens: 1, output_tokens: 1 },
        content: [
          { type: 'thinking', thinking: '', signature: 'x' },
          { type: 'text', text }
        ]
      });
    }
  });

  await $`git init -q --bare remote.git && git init -q -b master repo`.cwd(dir);
  await git('config', 'user.name', 'Test');
  await git('config', 'user.email', 'test@example.com');
  await git('config', 'commit.gpgsign', 'false');
  await git('config', 'core.hooksPath', '/dev/null');
  await writeFile(join(dir, 'repo/old.txt'), 'old content\n');
  await git('add', '.');
  await git('commit', '-qm', 'init');
  await git('remote', 'add', 'origin', join(dir, 'remote.git'));
  await git('push', '-q', '-u', 'origin', 'master');
});

afterAll(async () => {
  server.stop(true);
  await rm(dir, { recursive: true, force: true });
});

test('keeps the changes when the model stops early', async () => {
  stopReason = 'max_tokens';
  await writeFile(join(dir, 'repo/new file.txt'), 'brand new content\n');
  await run();
  stopReason = 'end_turn';
  expect(requests).toHaveLength(1);
  expect((await git('log', '-1', '--format=%s')).trim()).toBe('init');
  expect((await git('status', '--porcelain')).trim()).toBe('?? "new file.txt"');
});

test('commits a change that has only a new file, with its content in the prompt', async () => {
  await run();
  expect((await git('log', '-1', '--format=%s')).trim()).toBe('feat: from the model');
  expect((await git('status', '--porcelain')).trim()).toBe('');
  expect(requests[0]?.messages[0]?.content).toContain('+brand new content');
  expect(requests[0]?.model).toBe('claude-sonnet-5-6');
  expect(requests[0]?.max_tokens).toBe(16000);
  expect(requests[0]).not.toHaveProperty('temperature');
});

test('commits a deleted file', async () => {
  await unlink(join(dir, 'repo/old.txt'));
  await run();
  expect(requests[0]?.messages[0]?.content).toContain('-old content');
  expect((await git('ls-files')).trim()).toBe('new file.txt');
});
