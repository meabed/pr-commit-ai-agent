import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { $, type Server } from 'bun';
import { configPath } from '../config';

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
  response_format?: { type: string };
  messages: { content: string | { text: string }[] }[];
}[] = [];
let stopReason = 'end_turn';
let exitCode = 0;

const git = (...args: string[]) => $`git ${args}`.cwd(join(dir, 'repo')).text();

const run = async (provider: string, env: Record<string, string>, ...args: string[]) => {
  requests = [];
  const proc = Bun.spawn(['bun', resolve('bin/run.ts'), '--yes', '--provider', provider, ...args], {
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
  const output = await proc.stdout.text();
  exitCode = await proc.exited;
  return output;
};

// The settings file of the command, whose home is the test directory.
const settingsPath = () =>
  process.platform === 'linux'
    ? join(dir, 'pr-commit-ai-agent-nodejs/config.json')
    : configPath.replace(homedir(), dir);

const runClaude = (...args: string[]) =>
  run('anthropic', { ANTHROPIC_API_KEY: 'test', ANTHROPIC_BASE_URL: server.url.origin }, ...args);

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ggpr-'));
  server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const path = new URL(request.url).pathname;
      requests.push({ ...((await request.json()) as Omit<(typeof requests)[number], 'path'>), path });
      const answer = {
        commitMessage: 'feat: from the model',
        suggestedBranchName: 'feat/branch',
        prTitle: 'feat: a title',
        prDescription: 'A description'
      };
      const text = `\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``;
      if (path.endsWith('/responses')) {
        return Response.json({
          id: 'resp_1',
          created_at: 1,
          model: 'test',
          output: [
            { type: 'message', role: 'assistant', id: 'm', content: [{ type: 'output_text', text, annotations: [] }] }
          ],
          usage: { input_tokens: 7, output_tokens: 8 }
        });
      }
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

test('fails, keeps the changes and makes no pull request when the model stops early', async () => {
  stopReason = 'max_tokens';
  await writeFile(join(dir, 'repo/new file.txt'), 'brand new content\n');
  await runClaude('--pr');
  stopReason = 'end_turn';
  expect(exitCode).toBe(1);
  expect(requests).toHaveLength(1);
  expect((await git('log', '-1', '--format=%s')).trim()).toBe('init');
  expect((await git('status', '--porcelain')).trim()).toBe('?? "new file.txt"');
});

test('commits a change that has only a new file, with its content in the prompt', async () => {
  await runClaude();
  expect(exitCode).toBe(0);
  expect((await git('log', '-1', '--format=%s')).trim()).toBe('feat: from the model');
  expect((await git('status', '--porcelain')).trim()).toBe('');
  expect(JSON.stringify(requests[0]?.messages)).toContain('+brand new content');
  expect(requests[0]?.model).toBe('claude-sonnet-5-6');
  expect(requests[0]?.max_tokens).toBe(16000);
  expect(requests[0]).not.toHaveProperty('temperature');
});

test('commits a deleted file', async () => {
  await unlink(join(dir, 'repo/old.txt'));
  await runClaude();
  expect(JSON.stringify(requests[0]?.messages)).toContain('-old content');
  expect((await git('ls-files')).trim()).toBe('new file.txt');
});

test.each(['/v1', '/v1/chat/completions'])('commits with DeepSeek at base URL %s', async (base) => {
  await writeFile(join(dir, 'repo/new file.txt'), `for ${base}\n`);
  const env = { DEEPSEEK_API_KEY: 'test', DEEPSEEK_BASE_URL: server.url.origin + base };
  const output = await run('deepseek', env, '--log-request');
  expect(requests.map((request) => request.path)).toEqual(['/v1/chat/completions']);
  expect(requests[0]?.model).toBe('deepseek-flash');
  expect(requests[0]).not.toHaveProperty('max_tokens');
  expect(output).toContain('Input tokens: 1234, Output tokens: 56');
  const [log = ''] = await readdir(join(dir, '.llm-logs'));
  const { response } = await Bun.file(join(dir, '.llm-logs', log)).json();
  expect(response.usage.prompt_tokens).toBe(1234);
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

test('asks a compatible service for JSON, and saves the settings for the next run', async () => {
  await writeFile(join(dir, 'repo/new file.txt'), 'compatible\n');
  await run('openai', { OPENAI_API_KEY: 'saved-key', OPENAI_BASE_URL: `${server.url.origin}/v1`, MODEL: 'glm' });
  expect(requests[0]).toMatchObject({
    path: '/v1/chat/completions',
    model: 'glm',
    temperature: 0.1,
    response_format: { type: 'json_object' }
  });
  expect((await stat(settingsPath())).mode & 0o777).toBe(0o600);

  await writeFile(join(dir, 'repo/new file.txt'), 'compatible again\n');
  await run('openai', {});
  expect(requests[0]).toMatchObject({ path: '/v1/chat/completions', model: 'glm' });
});

test('uses the Responses API for OpenAI itself', async () => {
  await writeFile(join(dir, 'repo/new file.txt'), 'openai\n');
  const output = await run('openai', {
    OPENAI_API_KEY: 'test',
    OPENAI_BASE_URL: `${server.url.origin}/api.openai.com`
  });
  expect(requests.map((request) => request.path)).toEqual(['/api.openai.com/responses']);
  expect(requests[0]).not.toHaveProperty('temperature');
  expect(output).toContain('Input tokens: 7, Output tokens: 8');
});

test('reads settings that are incomplete or of the wrong type', async () => {
  await writeFile(settingsPath(), JSON.stringify({ llmProvider: 'deepseek', model: null, openai: 'x', extra: 1 }));
  await writeFile(join(dir, 'repo/new file.txt'), 'settings\n');
  await run('openai', { OPENAI_API_KEY: 'test', OPENAI_BASE_URL: `${server.url.origin}/v1` });
  expect(requests[0]?.model).toBe('gpt-6.2-sol');
  const saved = await Bun.file(settingsPath()).json();
  expect(saved.llmProvider).toBe('deepseek');
  expect(saved.openai.apiKey).toBe('test');
});

test('opens a pull request with the GitHub CLI', async () => {
  const bin = join(dir, 'bin');
  await mkdir(bin);
  await writeFile(
    join(bin, 'gh'),
    `#!/bin/sh
printf '%s\\n' "$*" >> '${join(dir, 'gh.log')}'
case "$1 $2" in
  'auth status') echo 'Logged in to github.com' ;;
  'pr list') echo '[]' ;;
  'pr create') echo 'https://github.com/o/r/pull/1' ;;
esac
`
  );
  await chmod(join(bin, 'gh'), 0o755);
  await writeFile(join(dir, 'repo/new file.txt'), 'pull request\n');
  const output = await run(
    'deepseek',
    { DEEPSEEK_API_KEY: 'test', DEEPSEEK_BASE_URL: `${server.url.origin}/v1`, PATH: `${bin}:${process.env.PATH}` },
    '--pr'
  );
  expect(await readFile(join(dir, 'gh.log'), 'utf8')).toContain(
    'pr create --title feat: a title --body A description --base master'
  );
  expect(output).toContain('https://github.com/o/r/pull/1');
  expect(exitCode).toBe(0);

  await writeFile(
    join(bin, 'gh'),
    `#!/bin/sh
case "$1 $2" in
  'auth status') echo 'Logged in to github.com' ;;
  'pr list') echo '[]' ;;
  'pr create') exit 1 ;;
esac
`
  );
  await writeFile(join(dir, 'repo/new file.txt'), 'refused pull request\n');
  await run(
    'deepseek',
    { DEEPSEEK_API_KEY: 'test', DEEPSEEK_BASE_URL: `${server.url.origin}/v1`, PATH: `${bin}:${process.env.PATH}` },
    '--pr'
  );
  expect(exitCode).toBe(1);
});

test('names the providers for an unknown one, without a stack trace', async () => {
  const { exitCode, stderr } = await $`bun ${resolve('bin/run.ts')} info`
    .cwd(join(dir, 'repo'))
    .env({ PATH: process.env.PATH, HOME: dir, XDG_CONFIG_HOME: dir, LLM_PROVIDER: 'opnai' })
    .quiet()
    .nothrow();
  expect(exitCode).toBe(1);
  expect(stderr.toString()).toContain('Unknown provider: opnai. Use one of openai, anthropic');
  expect(stderr.toString()).not.toContain('setConfig');
});
