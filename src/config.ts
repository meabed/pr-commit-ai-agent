import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { logger } from './logger';

const defaults = {
  llmProvider: 'openai',
  model: '',
  openai: { apiKey: '', baseURL: 'https://api.openai.com/v1' },
  anthropic: { apiKey: '' },
  deepseek: { apiKey: '', baseURL: 'https://api.deepseek.com/v1' },
  ollama: { baseURL: 'http://localhost:11434/api/generate', apiKey: '' },
  gemini: { apiKey: '' }
};

type Config = typeof defaults;

const providers = ['openai', 'anthropic', 'deepseek', 'ollama', 'gemini'] as const;

const configDirs: Partial<Record<NodeJS.Platform, string>> = {
  darwin: join(homedir(), 'Library/Preferences/pr-commit-ai-agent-nodejs'),
  win32: join(process.env.APPDATA || join(homedir(), 'AppData/Roaming'), 'pr-commit-ai-agent-nodejs/Config')
};

export const configPath = join(
  configDirs[process.platform] ??
    join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'pr-commit-ai-agent-nodejs'),
  'config.json'
);

/** The saved settings over the defaults. A value of the wrong type counts as missing. */
function readConfig(): Config {
  const result = structuredClone(defaults);
  let saved: unknown;
  try {
    saved = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return result;
    }
    throw new Error(`Cannot read the settings in ${configPath}. Fix or delete the file. ${(error as Error).message}`);
  }
  merge(result, saved);
  return result;
}

function merge(target: Record<string, unknown>, source: unknown) {
  if (typeof source !== 'object' || source === null) {
    return;
  }
  for (const [key, value] of Object.entries(target)) {
    const next = (source as Record<string, unknown>)[key];
    if (typeof value === 'object') {
      merge(value as Record<string, unknown>, next);
    } else if (typeof next === 'string') {
      target[key] = next;
    }
  }
}

function saveConfig() {
  mkdirSync(dirname(configPath), { recursive: true });
  // Renamed into place, so that a run at the same time never reads half a file. Only the user can read the keys.
  const temporary = `${configPath}.${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, configPath);
}

/** Changes and saves one setting, such as `model` or `openai.apiKey`. */
export function setConfig(key: string, value: string) {
  const [section = '', name] = key.split('.');
  const target = (name ? config[section as keyof Config] : config) as Record<string, string>;
  const property = name ?? section;

  if (typeof target?.[property] !== 'string') {
    throw new Error(`Unknown setting: ${key}`);
  }
  if (key === 'llmProvider' && !providers.some((provider) => provider === value)) {
    throw new Error(`Unknown provider: ${value}. Use one of ${providers.join(', ')}`);
  }
  if (property === 'baseURL' && !URL.canParse(value)) {
    throw new Error(`${key} is not a URL: ${value}`);
  }
  if (target[property] === value) {
    return;
  }
  target[property] = value;
  saveConfig();
}

export function resetConfig() {
  Object.assign(config, structuredClone(defaults));
  saveConfig();
  applyEnvironment();
}

/** A variable wins over the saved setting, and replaces it. */
function applyEnvironment() {
  const { env } = process;
  if (env.LLM_PROVIDER) {
    setConfig('llmProvider', env.LLM_PROVIDER.toLowerCase());
  }
  if (env.MODEL) {
    setConfig('model', env.MODEL);
  }
  for (const provider of providers) {
    for (const [name, suffix] of [
      ['apiKey', 'API_KEY'],
      ['baseURL', 'BASE_URL']
    ]) {
      const value = env[`${provider.toUpperCase()}_${suffix}`];
      if (value && name && name in config[provider]) {
        setConfig(`${provider}.${name}`, value);
      }
    }
  }
}

/** The settings load on import, where no command can catch an error. */
function orExit<T>(load: () => T): T {
  try {
    return load();
  } catch (error) {
    logger.error((error as Error).message);
    process.exit(1);
  }
}

export const config = orExit(readConfig);

try {
  process.loadEnvFile();
} catch (error) {
  // The `.env` file is optional.
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
    throw error;
  }
}
orExit(applyEnvironment);
