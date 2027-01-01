import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { createGoogleGenerativeAI, type GoogleGenerativeAIProvider } from '@ai-sdk/google';
import Anthropic from '@anthropic-ai/sdk';
import { type GenerateObjectResult, generateObject, jsonSchema } from 'ai';
import { OpenAI } from 'openai';
import type { ChatCompletion } from 'openai/resources/chat/completions/completions';
import type { Response } from 'openai/resources/responses/responses';
import { green, red, yellow } from 'picocolors';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config';
import { logger } from '../logger';
import { getSystemPrompt } from './prompts';

// Types and Interfaces
export type LLMProvider = 'openai' | 'anthropic' | 'deepseek' | 'ollama' | 'gemini';

export interface CompletionOptions {
  prompt: string;
  temperature?: number;
  maxTokens?: number;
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

/**
 * Configuration options for Ollama model generation requests.
 * These parameters control various aspects of the text generation process.
 */
type OllamaGenerateOptions = {
  /** Number of tokens to keep from the prompt */
  num_keep?: number;
  /** Random seed for deterministic generation */
  seed?: number;
  /** Maximum number of tokens to predict */
  num_predict?: number;
  /** Limits the next token selection to the K most probable tokens */
  top_k?: number;
  /** Limits the next token selection to a subset of tokens with a cumulative probability above a threshold P */
  top_p?: number;
  /** Sets a minimum probability threshold for token selection */
  min_p?: number;
  /** Controls the diversity of generated text by sampling from more probable tokens */
  typical_p?: number;
  /** Number of previous tokens to consider for repetition penalty */
  repeat_last_n?: number;
  /** Sampling temperature, higher values make output more random, lower more deterministic (0-1) */
  temperature?: number;
  /** Penalty for repeating tokens, higher values discourage repetition */
  repeat_penalty?: number;
  /** Penalty for tokens that appear in the prompt, higher values discourage them */
  presence_penalty?: number;
  /** Penalty based on token's frequency in the generated text so far */
  frequency_penalty?: number;
  /** Enables Mirostat sampling algorithm (0, 1, or 2) */
  mirostat?: number;
  /** Mirostat target entropy parameter */
  mirostat_tau?: number;
  /** Mirostat learning rate parameter */
  mirostat_eta?: number;
  /** Whether to apply penalties to newline tokens */
  penalize_newline?: boolean;
  /** Sequences that will cause the model to stop generating further tokens */
  stop?: string[];
  /** Whether to use NUMA optimization when available */
  numa?: boolean;
  /** Size of a context window in tokens */
  num_ctx?: number;
  /** Batch size for token processing */
  num_batch?: number;
  /** Number of GPUs to use for computation */
  num_gpu?: number;
  /** Main GPU to use for computation in multi-GPU setup */
  main_gpu?: number;
  /** Optimize for low VRAM usage at the cost of performance */
  low_vram?: boolean;
  /** Only load the vocabulary, not the weights */
  vocab_only?: boolean;
  /** Use memory mapping for the model weights */
  use_mmap?: boolean;
  /** Force the system to keep the model in RAM */
  use_mlock?: boolean;
  /** Number of CPU threads to use */
  num_thread?: number;
};

// Clients and configuration
let openaiClient: OpenAI | null = null;
let anthropicClient: Anthropic | null = null;
let geminiClient: GoogleGenerativeAIProvider | null = null;
export const logDir = path.join(os.homedir(), '.llm-logs');

/**
 * Initialize LLM clients based on available API keys in config
 */
function initializeClients(): void {
  try {
    if (config.openai?.apiKey) {
      openaiClient = new OpenAI({
        apiKey: config.openai.apiKey,
        baseURL: config.openai.baseURL
      });
      logger.debug('[LLM-INIT] OpenAI client initialized successfully');
    } else {
      logger.debug('[LLM-INIT] Skipping OpenAI client initialization: No API key provided');
    }

    if (config.anthropic?.apiKey) {
      anthropicClient = new Anthropic({
        apiKey: config.anthropic.apiKey
      });
      logger.debug('[LLM-INIT] Anthropic client initialized successfully');
    } else {
      logger.debug('[LLM-INIT] Skipping Anthropic client initialization: No API key provided');
    }

    if (config.gemini?.apiKey) {
      geminiClient = createGoogleGenerativeAI({
        apiKey: config.gemini.apiKey
      });

      logger.debug('[LLM-INIT] Google Gemini client initialized successfully');
    } else {
      logger.debug('[LLM-INIT] Skipping Google Gemini client initialization: No API key provided');
    }
  } catch (error) {
    logger.error(red(`[LLM-INIT] Failed to initialize LLM clients: ${(error as Error).message}`));
    throw new Error(`LLM client initialization failed: ${(error as Error).message}`);
  }
}

/**
 * Ensure the log directory exists for storing LLM request logs
 */
async function ensureLogDirectory(): Promise<void> {
  try {
    await fs.mkdir(logDir, { recursive: true });
    logger.debug(`[LLM-LOGS] Log directory ensured at: ${logDir}`);
  } catch (error) {
    logger.error(red(`[LLM-LOGS] Failed to create log directory: ${(error as Error).message}`));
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
    logger.error(red(`[LLM-LOGS] Failed to log LLM request: ${(error as Error).message}`));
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

/**
 * Generate a completion using OpenAI
 */
async function openaiGenerate(
  options: CompletionOptions
): Promise<{ text: string; response: unknown; tokenUsage?: TokenUsage }> {
  if (!openaiClient) {
    throw new Error('OpenAI client not initialized. Check your API key.');
  }

  const model = getModelForProvider('openai', options.model);
  logger.info(yellow(`[OPENAI] Making completion request with model: ${model}`));

  logger.debug(
    `[OPENAI] Request params: temperature=${options.temperature || 0.1}, maxTokens=${options.maxTokens || 1000000}`
  );

  const clientBaseUrl = openaiClient.baseURL;
  let response: ChatCompletion | Response;
  let outputText = '';
  let tokenUsage: TokenUsage | undefined;
  try {
    if (!clientBaseUrl.includes('api.openai.com')) {
      // use chat completion for non-openai.com base URLs like openrouter.ai
      response = await openaiClient.chat.completions.create({
        model,
        messages: [
          {
            role: 'user',
            content: options.prompt
          }
        ],

        temperature: options.temperature || 0.1,
        response_format: { type: 'json_object' }
      });

      outputText = response?.choices?.[0]?.message?.content || '';
      tokenUsage = logTokens(response.usage?.prompt_tokens, response.usage?.completion_tokens);
    } else {
      response = await openaiClient.responses.create({
        model,
        input: [
          {
            role: 'user',
            content: options.prompt,
            type: 'message'
          }
        ]
      });

      outputText = response.output_text || '';
      tokenUsage = logTokens(response.usage?.input_tokens, response.usage?.output_tokens);
    }

    return { text: unwrapJsonBlock(outputText), response, tokenUsage };
  } catch (error) {
    throw new Error(`OpenAI API error: ${(error as Error).message}`);
  }
}

/**
 * Generate a completion using Anthropic
 */
async function anthropicGenerate(
  options: CompletionOptions
): Promise<{ text: string; response: unknown; tokenUsage?: TokenUsage }> {
  if (!anthropicClient) {
    throw new Error('Anthropic client not initialized. Check your API key.');
  }

  const model = getModelForProvider('anthropic', options.model);
  logger.info(yellow(`[ANTHROPIC] Making completion request with model: ${model}`));

  try {
    const response = await anthropicClient.messages.create({
      model,
      messages: [{ role: 'user', content: options.prompt }],
      max_tokens: options.maxTokens || 16000
    });

    if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') {
      throw new Error(`the response stopped early (${response.stop_reason})`);
    }

    // Thinking blocks can come before the text.
    const responseText = response.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('');

    const tokenUsage = logTokens(response.usage?.input_tokens, response.usage?.output_tokens);

    return { text: unwrapJsonBlock(responseText), response, tokenUsage };
  } catch (error) {
    throw new Error(`Anthropic API error: ${(error as Error).message}`);
  }
}

/**
 * Generate a completion using DeepSeek
 */
async function deepseekGenerate(
  options: CompletionOptions
): Promise<{ text: string; response: unknown; tokenUsage?: TokenUsage }> {
  if (!config.deepseek?.apiKey) {
    throw new Error('DeepSeek API key not configured.');
  }

  const model = getModelForProvider('deepseek', options.model);
  // Earlier versions worked only with the full endpoint as the base URL, so saved settings can hold it.
  const baseURL = config.deepseek.baseURL.replace(/\/chat\/completions\/?$/, '');
  const client = new OpenAI({ apiKey: config.deepseek.apiKey, baseURL });

  logger.info(yellow(`[DEEPSEEK] Making completion request with model: ${model}`));

  logger.debug(`[DEEPSEEK] Request params: maxTokens=${options.maxTokens ?? 'default'}, url=${baseURL}`);

  try {
    const response = await client.chat.completions.create({
      model,
      messages: [{ role: 'user', content: options.prompt }],
      max_tokens: options.maxTokens,
      response_format: { type: 'json_object' }
    });

    const responseText = response.choices?.[0]?.message?.content;
    if (!responseText) {
      throw new Error('the response has no text');
    }

    const tokenUsage = logTokens(response.usage?.prompt_tokens, response.usage?.completion_tokens);

    return { text: unwrapJsonBlock(responseText), response, tokenUsage };
  } catch (error) {
    throw new Error(`DeepSeek API error: ${(error as Error).message}`);
  }
}

/**
 * Generate a completion using Ollama
 */
async function ollamaGenerate(
  options: CompletionOptions
): Promise<{ response: unknown; text: string; tokenUsage?: TokenUsage }> {
  const model = getModelForProvider('ollama', options.model);
  const apiUrl = config.ollama?.baseURL || 'http://localhost:11434/api/generate';

  logger.info(yellow(`[OLLAMA] Making completion request with model: ${model}`));

  logger.debug(`[OLLAMA] Request params: temperature=${options.temperature || 0.1}, url=${apiUrl}`);

  try {
    const body = JSON.stringify({
      model,
      stream: false,
      prompt: options.prompt,
      format: 'json',
      // system: '',
      options: {
        temperature: options.temperature || 0.1,
        num_ctx: 32768,
        // num_batch: 8,
        top_p: 0.8
      } as OllamaGenerateOptions
    });

    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };

    // Add authorization header if API key is configured
    if (config.ollama?.apiKey) {
      headers.Authorization = `Bearer ${config.ollama.apiKey}`;
    }

    const response = await fetch(apiUrl, {
      method: 'POST',
      headers,
      body
    });

    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.status} ${response.statusText}`);
    }

    const data = (await response.json()) as unknown as {
      response?: string;
      prompt_eval_count?: number;
      eval_count?: number;
    };

    if (!data || typeof data !== 'object' || !('response' in data)) {
      throw new Error('Invalid response format from Ollama API');
    }

    const responseText = data.response || '';

    const tokenUsage = logTokens(data.prompt_eval_count, data.eval_count);

    return { response: data, text: responseText, tokenUsage };
  } catch (error) {
    throw new Error(`Ollama API error: ${(error as Error).message}`);
  }
}

/**
 * Generate a completion using Google Gemini
 */
async function geminiGenerate(options: CompletionOptions): Promise<{
  response: GenerateObjectResult<unknown>;
  text: string;
  tokenUsage: TokenUsage | undefined;
}> {
  if (!geminiClient) {
    throw new Error('Gemini client not initialized. Check your API key.');
  }

  const model = getModelForProvider('gemini', options.model);
  logger.info(yellow(`[GEMINI] Making completion request with model: ${model}`));

  logger.debug(`[GEMINI] Request params: temperature=${options.temperature || 0.1}, model=${model}`);

  try {
    // Get the generative model
    const response = await generateObject({
      model: geminiClient(model),
      schema: jsonSchema({
        type: 'object'
      }),
      prompt: options.prompt,
      temperature: options.temperature || 0.1
    });

    const object = response.object ?? {};
    const tokenUsage = logTokens(response.usage.inputTokens, response.usage.outputTokens);

    return { response, text: JSON.stringify(object), tokenUsage };
  } catch (error) {
    throw new Error(`Gemini API error: ${(error as Error).message}`);
  }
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

  // Ensure clients are initialized
  if (!openaiClient && !anthropicClient && !geminiClient) {
    initializeClients();
  }

  // Ensure log directory exists
  await ensureLogDirectory().catch((err) => {
    logger.warn(yellow(`[LLM] Failed to ensure log directory, but will continue: ${err.message}`));
  });

  const startTime = Date.now();
  const model = getModelForProvider(provider, options.model);
  const requestId = uuidv4();

  options.prompt = getSystemPrompt() + options.prompt;

  const logEntry: LLMLogEntry = {
    id: requestId,
    timestamp: new Date().toISOString(),
    provider,
    model,
    options: { ...options }
  };

  try {
    let response: unknown = {};
    let text = '';
    let tokenUsage: TokenUsage | undefined;

    switch (provider) {
      case 'openai': {
        const openaiResult = await openaiGenerate(options);
        response = openaiResult.response;
        text = openaiResult.text;
        tokenUsage = openaiResult.tokenUsage;
        break;
      }
      case 'anthropic': {
        const anthropicResult = await anthropicGenerate(options);
        response = anthropicResult.response;
        text = anthropicResult.text;
        tokenUsage = anthropicResult.tokenUsage;
        break;
      }
      case 'deepseek': {
        const deepseekResult = await deepseekGenerate(options);
        response = deepseekResult.response;
        text = deepseekResult.text;
        tokenUsage = deepseekResult.tokenUsage;
        break;
      }
      case 'ollama': {
        const ollamaResult = await ollamaGenerate(options);
        response = ollamaResult.response;
        text = ollamaResult.text;
        tokenUsage = ollamaResult.tokenUsage;
        break;
      }
      case 'gemini': {
        const geminiResult = await geminiGenerate(options);
        response = geminiResult.response;
        text = geminiResult.text;
        tokenUsage = geminiResult.tokenUsage;
        break;
      }
      default:
        throw new Error(`Unsupported LLM provider: ${provider}`);
    }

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

// Initialize on module load
initializeClients();
ensureLogDirectory().catch((err) => logger.error(red(`[LLM-LOGS] Log directory initialization error: ${err.message}`)));
