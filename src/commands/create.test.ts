import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { $, type Server } from 'bun';

// A Git hook passes its own index and directory on; the repositories here must not use them.
for (const name of Object.keys(process.env)) {
  if (name.startsWith('GIT_')) {
    delete process.env[name];
  }
}

// Runs the real command in a real repository, against a local server in place of the provider's API.
let dir: string;
let server: Server<undefined>;
let requests: {
  path: string;
  model: string;
  max_tokens?: number;
  temperature?: number;
  messages: { content: string }[];
}[] = [];
let stopReason = 'end_turn';

const git = (...args: string[]) => $`git ${args}`.cwd(join(dir, 'repo')).text();

const run = async (provider: string, env: Record<string, string>) => {
  requests = [];
  const proc = Bun.spawn(['bun', resolve('bin/run.ts'), '--yes', '--provider', provider], {
    cwd: join(dir, 'repo'),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'ignore',
    env: {
      PATH: process.env.PATH,
      HOME: dir,
      XDG_CONFIG_HOME: dir,
      ...env
    }
  });
  return proc.stdout.text();
};

const runClaude = () => run('anthropic', { ANTHROPIC_API_KEY: 'test', ANTHROPIC_BASE_URL: server.url.origin });

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ggpr-'));
  server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const path = new URL(request.url).pathname;
      requests.push({ ...((await request.json()) as Omit<(typeof requests)[number], 'path'>), path });
      const text = `\`\`\`json\n${JSON.stringify({ commitMessage: 'feat: from the model' })}\n\`\`\``;
      if (path.endsWith('/chat/completions')) {
        return Response.json({
          choices: [{ message: { role: 'assistant', content: text } }],
          usage: { prompt_tokens: 1234, completion_tokens: 56 }
        });
      }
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
  await runClaude();
  stopReason = 'end_turn';
  expect(requests).toHaveLength(1);
  expect((await git('log', '-1', '--format=%s')).trim()).toBe('init');
  expect((await git('status', '--porcelain')).trim()).toBe('?? "new file.txt"');
});

test('commits a change that has only a new file, with its content in the prompt', async () => {
  await runClaude();
  expect((await git('log', '-1', '--format=%s')).trim()).toBe('feat: from the model');
  expect((await git('status', '--porcelain')).trim()).toBe('');
  expect(requests[0]?.messages[0]?.content).toContain('+brand new content');
  expect(requests[0]?.model).toBe('claude-sonnet-5-6');
  expect(requests[0]?.max_tokens).toBe(16000);
  expect(requests[0]).not.toHaveProperty('temperature');
});

test('commits a deleted file', async () => {
  await unlink(join(dir, 'repo/old.txt'));
  await runClaude();
  expect(requests[0]?.messages[0]?.content).toContain('-old content');
  expect((await git('ls-files')).trim()).toBe('new file.txt');
});

test.each(['/v1', '/v1/chat/completions'])('commits with DeepSeek at base URL %s', async (base) => {
  await writeFile(join(dir, 'repo/new file.txt'), `for ${base}\n`);
  const output = await run('deepseek', { DEEPSEEK_API_KEY: 'test', DEEPSEEK_BASE_URL: server.url.origin + base });
  expect(requests.map((request) => request.path)).toEqual(['/v1/chat/completions']);
  expect(requests[0]?.model).toBe('deepseek-flash');
  expect(requests[0]).not.toHaveProperty('max_tokens');
  expect(output).toContain('Input tokens: 1234, Output tokens: 56');
  expect((await git('status', '--porcelain')).trim()).toBe('');
});

test('prints its own version inside another project', async () => {
  await writeFile(join(dir, 'repo/package.json'), JSON.stringify({ name: 'other', version: '9.9.9' }));
  const { version } = await Bun.file(resolve('package.json')).json();
  const output = await $`bun ${resolve('bin/run.ts')} --version`
    .cwd(join(dir, 'repo'))
    .env({ PATH: process.env.PATH, HOME: dir, XDG_CONFIG_HOME: dir })
    .text();
  expect(output.trim()).toBe(version);
});
