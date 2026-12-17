import type { AIConfig, AIProviderType } from './types';
import { httpFetch } from '../platform/io';

export interface OpenAICompatiblePreset {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  models: string[];
}

export const OPENAI_COMPATIBLE_PRESETS: OpenAICompatiblePreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6-luna',
    models: ['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.2-astra'],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-flash',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-6-luna',
    models: [
      'openai/gpt-6-luna',
      'anthropic/claude-haiku-5.5',
      'google/gemini-4-hydrogen',
      'deepseek/deepseek-v4.1-flash',
    ],
  },
  {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-20b',
    models: [
      'openai/gpt-oss-20b',
      'qwen/qwen3.8-27b',
      'llama-3.3-70b-versatile',
      'moonshotai/kimi-k2-instruct',
    ],
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    models: [],
  },
];

export const PROVIDER_QUICK_MODELS: Record<AIProviderType, string[]> = {
  gemini: ['gemini-4-hydrogen', 'gemini-4-neon', 'gemini-4-carbon', 'gemini-4-argon'],
  anthropic: [
    'claude-haiku-5-5',
    'claude-sonnet-5-5',
    'claude-opus-5-5',
    'claude-fable-5-2',
  ],
  ollama: ['qwen3.8', 'gpt-oss:20b', 'deepseek-v4.1-flash', 'gemma4'],
  openai: ['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.2-astra'],
};

function isAllowedBaseUrl(candidate: string): boolean {
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  if (url.protocol !== 'http:') return false;
  const host = url.hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

export function normalizeBaseUrl(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/\/+$/, '');
  if (!cleaned) return fallback;
  return isAllowedBaseUrl(cleaned) ? cleaned : fallback;
}

export function normalizeOllamaBaseUrl(raw: string): string {
  return normalizeBaseUrl(raw, 'http://localhost:11434').replace(/\/v1$/i, '');
}

function isLocalUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/|$)/i.test(
    url
  );
}

function dedupeStrings(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function parseGeminiModels(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return [];
  const models = (payload as { models?: unknown }).models;
  if (!Array.isArray(models)) return [];

  const result: string[] = [];
  for (const entry of models) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as { name?: unknown; supportedGenerationMethods?: unknown };
    if (typeof record.name !== 'string') continue;
    if (
      Array.isArray(record.supportedGenerationMethods) &&
      record.supportedGenerationMethods.length > 0 &&
      !record.supportedGenerationMethods.includes('generateContent')
    ) {
      continue;
    }
    result.push(record.name.replace(/^models\//, ''));
  }
  return dedupeStrings(result);
}

export function parseOpenAIModels(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as { data?: unknown; models?: unknown };
  const list = Array.isArray(obj.data)
    ? obj.data
    : Array.isArray(obj.models)
      ? obj.models
      : [];

  const result: string[] = [];
  for (const entry of list) {
    if (typeof entry === 'string') {
      result.push(entry);
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as { id?: unknown; name?: unknown };
    if (typeof record.id === 'string') {
      result.push(record.id);
    } else if (typeof record.name === 'string') {
      result.push(record.name);
    }
  }
  return dedupeStrings(result);
}

export function parseOllamaModels(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return [];
  const models = (payload as { models?: unknown }).models;
  if (!Array.isArray(models)) return [];

  const result: string[] = [];
  for (const entry of models) {
    if (!entry || typeof entry !== 'object') continue;
    const name = (entry as { name?: unknown }).name;
    if (typeof name === 'string') {
      result.push(name);
    }
  }
  return dedupeStrings(result);
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `HTTP ${response.status}`;
    const json = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
    if (typeof json.error === 'string') return json.error;
    if (json.error && typeof json.error.message === 'string') return json.error.message;
    if (typeof json.message === 'string') return json.message;
    return `HTTP ${response.status}: ${text.slice(0, 120)}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

async function fetchJsonWithTimeout(
  url: string,
  init?: RequestInit,
  externalSignal?: AbortSignal
): Promise<unknown> {
  if (externalSignal?.aborted) {
    const abortErr = new Error('Запрос отменён');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 10000);

  try {
    const response = await httpFetch(url, {
      ...init,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(await readErrorMessage(response));
    }
    const text = await response.text();
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new Error('Провайдер вернул некорректный JSON');
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      if (timedOut) {
        throw new Error('Таймаут запроса (10 сек)');
      }
      throw err;
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function fetchProviderModels(
  ai: AIConfig,
  signal?: AbortSignal
): Promise<string[]> {
  if (ai.provider === 'gemini') {
    const key = ai.geminiApiKey.trim();
    if (!key) {
      throw new Error('Нет API-ключа для загрузки моделей');
    }
    const payload = await fetchJsonWithTimeout(
      'https://generativelanguage.googleapis.com/v1beta/models',
      { headers: { 'x-goog-api-key': key } },
      signal
    );
    const models = parseGeminiModels(payload);
    if (models.length === 0) {
      throw new Error('Провайдер не вернул доступных моделей');
    }
    return models;
  }

  if (ai.provider === 'anthropic') {
    const key = ai.anthropicApiKey.trim();
    if (!key) {
      throw new Error('Нет API-ключа для загрузки моделей');
    }
    const payload = await fetchJsonWithTimeout(
      'https://api.anthropic.com/v1/models',
      {
        headers: {
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
      },
      signal
    );
    const models = parseOpenAIModels(payload);
    if (models.length === 0) {
      throw new Error('Anthropic не вернул список моделей');
    }
    return models;
  }

  if (ai.provider === 'ollama') {
    const base = normalizeOllamaBaseUrl(ai.ollamaBaseUrl);
    const payload = await fetchJsonWithTimeout(`${base}/api/tags`, undefined, signal);
    const models = parseOllamaModels(payload);
    if (models.length === 0) {
      throw new Error('В Ollama не найдено установленных моделей');
    }
    return models;
  }

  const base = normalizeBaseUrl(ai.openaiBaseUrl, 'https://api.openai.com/v1');
  const key = ai.openaiApiKey.trim();
  if (!key && !isLocalUrl(base)) {
    throw new Error('Нет API-ключа для загрузки моделей');
  }
  const headers: Record<string, string> = {};
  if (key) {
    headers.Authorization = `Bearer ${key}`;
  }
  const payload = await fetchJsonWithTimeout(`${base}/models`, { headers }, signal);
  const models = parseOpenAIModels(payload);
  if (models.length === 0) {
    throw new Error('Провайдер не вернул доступных моделей');
  }
  return models;
}
