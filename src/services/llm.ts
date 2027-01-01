import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { generateText, type LanguageModelMiddleware, wrapLanguageModel } from 'ai';
import { green, red, yellow } from 'picocolors';
import { config } from '../config';
import { logger } from '../logger';
import { getSystemPrompt } from './prompts';

// Types and Interfaces
export type LLMProvider = 'openai' | 'anthropic' | 'deepseek' | 'ollama' | 'gemini';

export interface CompletionOptions {
  prompt: string;
  model?: string;
  logRequest?: boolean;
}

interface LLMLogEntry {
  id: string;
  timestamp: string;
  provider: LLMProvider;
  model: string;
  options: CompletionOptions;
  response?: unknown;
  text?: string;
  error?: string;
  executionTimeMs?: number;
  tokenUsage?: TokenUsage;
}

export const logDir = path.join(os.homedir(), '.llm-logs');

/**
 * Ensure the log directory exists for storing LLM request logs
 */
async function ensureLogDirectory(): Promise<void> {
  try {
    await fs.mkdir(logDir, { recursive: true });
    logger.debug(`[LLM-LOGS] Log directory ensured at: ${logDir}`);
  } catch (error) {
    logger.warn(yellow(`[LLM-LOGS] Failed to create log directory: ${(error as Error).message}`));
    throw new Error(`Log directory creation failed: ${(error as Error).message}`);
  }
}

/**
 * Log an LLM request to a file system for later reference
 *
 * @param logEntry The log entry to write
 * @returns The request ID of the logged entry
 */
async function logRequest(logEntry: LLMLogEntry): Promise<string> {
  try {
    // Create a separate JSON file for this specific request for easy manual testing
    const requestFileName = `request-${new Date().toISOString().split('T')[0]}-${logEntry.id}.json`;
    const requestFilePath = path.join(logDir, requestFileName);

    // Save the request part separately in a structured JSON file for easy reuse
    await fs.writeFile(requestFilePath, JSON.stringify(logEntry, null, 2), { encoding: 'utf8' });

    logger.info(green(`[LLM-LOGS] Request saved as ${requestFilePath} (ID: ${logEntry.id})`));

    return logEntry.id;
  } catch (error) {
    logger.warn(yellow(`[LLM-LOGS] Failed to log LLM request: ${(error as Error).message}`));
    return logEntry.id;
  }
}

const DEFAULT_MODELS: Record<LLMProvider, string> = {
  openai: 'gpt-6.2-sol',
  anthropic: 'claude-sonnet-5-6',
  deepseek: 'deepseek-flash',
  ollama: 'llama2',
  gemini: 'gemini-4-hydrogen'
};

/** The requested model, else the configured one, else the provider's default. */
function getModelForProvider(provider: LLMProvider, customModel?: string): string {
  return customModel || config.model || DEFAULT_MODELS[provider];
}

/** Models may wrap the requested JSON in a Markdown code block. */
function unwrapJsonBlock(text: string): string {
  return text.replace(/^```json\n/, '').replace(/\n```$/, '');
}

type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
};

/** Logs the tokens that the provider counted. Some compatible services leave them out. */
function logTokens(inputTokens?: number, outputTokens?: number): TokenUsage | undefined {
  if (inputTokens == null || outputTokens == null) {
    return undefined;
  }
  logger.info(yellow(`[LLM-TOKENS] Input tokens: ${inputTokens}, Output tokens: ${outputTokens}`));
  return { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens };
}

type Completion = { text: string; response: unknown; tokenUsage?: TokenUsage };

/** Asks for a JSON object without a schema, which `generateText` has no setting for. */
const jsonResponse: LanguageModelMiddleware = {
  transformParams: async ({ params }) => ({ ...params, responseFormat: { type: 'json' } })
};

function getLanguageModel(provider: Exclude<LLMProvider, 'ollama'>, model: string) {
  const { apiKey } = config[provider];
  if (!apiKey) {
    throw new Error(`no API key. Set ${provider.toUpperCase()}_API_KEY or run ggpr config`);
  }

  switch (provider) {
    case 'anthropic': {
      // The variable is shared with other tools, which set it without the version.
      const host = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/(\/v1)?\/*$/, '');
      return createAnthropic({ apiKey, baseURL: `${host}/v1` })(model);
    }
    case 'gemini':
      return wrapLanguageModel({ model: createGoogleGenerativeAI({ apiKey })(model), middleware: jsonResponse });
    case 'openai':
      if (config.openai.baseURL.includes('api.openai.com')) {
        return createOpenAI({ apiKey, baseURL: config.openai.baseURL })(model);
      }
  }

  // DeepSeek, and the services with an OpenAI-compatible API such as openrouter.ai. Earlier versions worked with
  // DeepSeek only with the full endpoint as the base URL, so saved settings can hold it.
  const baseURL = config[provider].baseURL.replace(/\/chat\/completions\/?$/, '');
  return wrapLanguageModel({
    model: createOpenAICompatible({ name: provider, apiKey, baseURL })(model),
    middleware: jsonResponse
  });
}

async function hostedGenerate(
  provider: Exclude<LLMProvider, 'ollama'>,
  model: string,
  options: CompletionOptions
): Promise<Completion> {
  logger.info(yellow(`[${provider.toUpperCase()}] Making completion request with model: ${model}`));

  const takesTemperature =
    provider === 'gemini' || (provider === 'openai' && !config.openai.baseURL.includes('api.openai.com'));

  const { text, finishReason, rawFinishReason, usage, finalStep } = await generateText({
    model: getLanguageModel(provider, model),
    prompt: options.prompt,
    temperature: takesTemperature ? 0.1 : undefined,
    // For --log-request.
    include: { responseBody: true },
    // Claude needs a limit, and the one the AI SDK picks for a model it does not know is too low.
    maxOutputTokens: provider === 'anthropic' ? 16000 : undefined
  });

  if (finishReason === 'length' || finishReason === 'content-filter') {
    throw new Error(`the response stopped early (${rawFinishReason ?? finishReason})`);
  }
  if (!text) {
    throw new Error('the response has no text');
  }

  return {
    text: unwrapJsonBlock(text),
    response: finalStep.response.body,
    tokenUsage: logTokens(usage.inputTokens, usage.outputTokens)
  };
}

/**
 * Generate a completion using Ollama
 */
async function ollamaGenerate(model: string, options: CompletionOptions): Promise<Completion> {
  const apiUrl = config.ollama.baseURL;

  logger.info(yellow(`[OLLAMA] Making completion request with model: ${model}`));

  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(config.ollama.apiKey && { Authorization: `Bearer ${config.ollama.apiKey}` })
    },
    body: JSON.stringify({
      model,
      stream: false,
      prompt: options.prompt,
      format: 'json',
      options: { temperature: 0.1, num_ctx: 32768, top_p: 0.8 }
    })
  });

  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`);
  }

  const data = (await response.json()) as { response?: string; prompt_eval_count?: number; eval_count?: number } | null;
  if (!data?.response) {
    throw new Error('the response has no text');
  }

  return { response: data, text: data.response, tokenUsage: logTokens(data.prompt_eval_count, data.eval_count) };
}

/**
 * Main completion function to generate text from any supported LLM provider
 *
 * @param provider The LLM provider to use
 * @param options Completion options including prompt, temperature, etc.
 * @returns The generated text and a unique request ID
 */
export const generateCompletion = async (
  provider: LLMProvider,
  options: CompletionOptions
): Promise<{ response: unknown; text: string; requestId: string }> => {
  logger.info(yellow(`[LLM] Generating completion using ${provider}...`));

  // Ensure log directory exists
  await ensureLogDirectory().catch((err) => {
    logger.warn(yellow(`[LLM] Failed to ensure log directory, but will continue: ${err.message}`));
  });

  const startTime = Date.now();
  const model = getModelForProvider(provider, options.model);
  const requestId = crypto.randomUUID();

  options.prompt = getSystemPrompt() + options.prompt;

  const logEntry: LLMLogEntry = {
    id: requestId,
    timestamp: new Date().toISOString(),
    provider,
    model,
    options: { ...options }
  };

  try {
    if (!Object.hasOwn(DEFAULT_MODELS, provider)) {
      throw new Error(`Unsupported LLM provider: ${provider}`);
    }

    const { response, text, tokenUsage } =
      provider === 'ollama' ? await ollamaGenerate(model, options) : await hostedGenerate(provider, model, options);

    // Update log entry with response, execution time, and token usage
    logEntry.response = response;
    logEntry.text = text;
    logEntry.executionTimeMs = Date.now() - startTime;

    logEntry.tokenUsage = tokenUsage;

    // Only log the request if the logRequest option is true
    if (options.logRequest) {
      await logRequest(logEntry).catch((err) => {
        logger.warn(yellow(`[LLM] Failed to log request, but will continue: ${err.message}`));
      });
    }

    return { text: text, response, requestId };
  } catch (error) {
    // Log error case
    logEntry.error = (error as Error).message;
    logEntry.executionTimeMs = Date.now() - startTime;

    // Only log the error if the logRequest option is true
    if (options.logRequest) {
      await logRequest(logEntry).catch((err) => {
        logger.warn(yellow(`[LLM] Failed to log error request, but will continue: ${err.message}`));
      });
    }

    logger.error(red(`[LLM] Error generating completion with ${provider}: ${(error as Error).message}`));
    throw error;
  }
};

ensureLogDirectory().catch((err) =>
  logger.warn(yellow(`[LLM-LOGS] Log directory initialization error: ${err.message}`))
);
