/**
 * Browser-direct DeepSeek API client (OpenAI-compatible Chat Completions).
 * Matches Fieldwork's BYOK architecture:
 * - API key is stored ONLY in localStorage under `cruxlab.deepseekApiKey.v1`
 *   (and synced separately via encrypted `/api/sync/secrets`, never in `CoachSettings`).
 * - Supports `deepseek-chat` (default), `deepseek-reasoner`, `deepseek-flash`,
 *   `deepseek-v4-pro`, and `custom`.
 * - Supports OpenAI function calling (`tools` / `tool_calls`) with clean fallback
 *   if a model rejects `tools`, plus `reasoning_content` handling for reasoner models.
 */

import type {
  CoachModelId,
  CoachSettings,
  DeepSeekCallOptions,
  DeepSeekCallResponse,
  DeepSeekChatMessage,
  DeepSeekModelPreset,
  DeepSeekTestResult,
  DeepSeekToolCall,
} from './types';

export const DEEPSEEK_STORAGE_KEY = 'cruxlab.deepseekApiKey.v1';
export const DEFAULT_DEEPSEEK_BASE_URL = 'https://api.deepseek.com';

export const DEEPSEEK_MODELS: DeepSeekModelPreset[] = [
  {
    id: 'deepseek-chat',
    label: 'DeepSeek Chat',
    shortLabel: 'Chat',
    note: 'Default balanced climbing coach with full tool calling',
  },
  {
    id: 'deepseek-reasoner',
    label: 'DeepSeek Reasoner',
    shortLabel: 'Reasoner',
    note: 'Deep multi-step periodization & telemetry reasoning',
  },
  {
    id: 'deepseek-flash',
    label: 'DeepSeek Flash',
    shortLabel: 'Flash',
    note: 'Fast daily check-ins, readiness & quick adjustments',
  },
  {
    id: 'deepseek-v4-pro',
    label: 'DeepSeek V4 Pro',
    shortLabel: 'V4 Pro',
    note: 'High-precision multi-constraint training & cross-lab review',
  },
  {
    id: 'custom',
    label: 'Custom Model',
    shortLabel: 'Custom',
    note: 'Specify any OpenAI-compatible DeepSeek model ID',
  },
];

const VALID_MODEL_IDS = new Set<CoachModelId>(DEEPSEEK_MODELS.map((m) => m.id));

export type DeepSeekErrorCode =
  | 'AUTH_ERROR'
  | 'RATE_LIMIT'
  | 'MODEL_ERROR'
  | 'NETWORK_ERROR'
  | 'API_ERROR';

export class DeepSeekError extends Error {
  readonly code: DeepSeekErrorCode;
  readonly status: number;
  readonly detail: string;

  constructor(
    code: DeepSeekErrorCode,
    message: string,
    opts: { status?: number; detail?: string } = {},
  ) {
    super(message);
    this.name = 'DeepSeekError';
    this.code = code;
    this.status = opts.status ?? 0;
    this.detail = opts.detail ?? '';
  }
}

export function getStoredDeepSeekApiKey(): string {
  if (typeof window === 'undefined' || !window.localStorage) return '';
  try {
    return (window.localStorage.getItem(DEEPSEEK_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setStoredDeepSeekApiKey(apiKey: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const trimmed = String(apiKey || '').trim();
  try {
    if (!trimmed) {
      window.localStorage.removeItem(DEEPSEEK_STORAGE_KEY);
    } else {
      window.localStorage.setItem(DEEPSEEK_STORAGE_KEY, trimmed);
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearStoredDeepSeekApiKey(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(DEEPSEEK_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function normalizeCoachSettings(raw?: Partial<CoachSettings> | null): CoachSettings {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawModel = typeof src.model === 'string' ? (src.model.trim() as CoachModelId) : 'deepseek-chat';
  const model: CoachModelId = VALID_MODEL_IDS.has(rawModel) ? rawModel : 'deepseek-chat';
  const customModel = typeof src.customModel === 'string' ? src.customModel.trim() : undefined;
  const rawBaseUrl = typeof src.baseUrl === 'string' ? src.baseUrl.trim() : '';
  const baseUrl = rawBaseUrl ? rawBaseUrl.replace(/\/+$/, '') : DEFAULT_DEEPSEEK_BASE_URL;

  return {
    model,
    ...(customModel ? { customModel } : {}),
    baseUrl,
  };
}

export function resolveModelName(settings?: Partial<CoachSettings> | null): string {
  const normalized = normalizeCoachSettings(settings);
  if (normalized.model === 'custom') {
    return normalized.customModel || 'deepseek-chat';
  }
  return normalized.model || 'deepseek-chat';
}

function classifyHttpError(status: number, bodyText = '', model = ''): DeepSeekError {
  const lower = String(bodyText || '').toLowerCase();
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('invalid api key') ||
    lower.includes('authentication')
  ) {
    return new DeepSeekError(
      'AUTH_ERROR',
      'DeepSeek rejected your API key. Check your key in Coach Settings.',
      { status, detail: bodyText },
    );
  }
  if (status === 429 || lower.includes('rate limit') || lower.includes('quota')) {
    return new DeepSeekError(
      'RATE_LIMIT',
      'DeepSeek rate limit reached. Try again shortly or switch to DeepSeek Flash.',
      { status, detail: bodyText },
    );
  }
  if (
    status === 404 ||
    (status === 400 &&
      (lower.includes('model') || lower.includes('not exist') || lower.includes('unknown')))
  ) {
    return new DeepSeekError(
      'MODEL_ERROR',
      `Model "${model}" was not accepted by the API endpoint. Try switching models in Coach Settings.`,
      { status, detail: bodyText },
    );
  }
  return new DeepSeekError('API_ERROR', `DeepSeek API returned HTTP ${status || 'error'}.`, {
    status,
    detail: bodyText,
  });
}

function isToolsUnsupportedError(status: number, bodyText = ''): boolean {
  if (status !== 400) return false;
  const lower = String(bodyText || '').toLowerCase();
  return (
    lower.includes('tool') ||
    lower.includes('function_call') ||
    lower.includes('function calling') ||
    lower.includes('not support')
  );
}

function extractCleanContent(message: DeepSeekChatMessage): {
  content: string;
  reasoningContent: string | null;
} {
  const rawContent = typeof message.content === 'string' ? message.content.trim() : '';
  const rawReasoning =
    typeof message.reasoning_content === 'string' ? message.reasoning_content.trim() : '';
  const reasoningContent = rawReasoning || null;

  if (rawContent) {
    return { content: rawContent, reasoningContent };
  }
  // Reasoner models occasionally return content in reasoning_content if max_tokens cut off final text
  if (rawReasoning) {
    return { content: rawReasoning, reasoningContent };
  }
  return { content: '', reasoningContent };
}

export async function callDeepSeek({
  apiKey,
  settings: rawSettings,
  messages,
  tools = [],
  temperature = 0.35,
  maxTokens = 900,
  signal,
  fetchImpl = globalThis.fetch,
}: DeepSeekCallOptions): Promise<DeepSeekCallResponse> {
  const trimmedKey = String(apiKey || '').trim();
  if (!trimmedKey) {
    throw new DeepSeekError('AUTH_ERROR', 'No DeepSeek API key configured.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new DeepSeekError('NETWORK_ERROR', 'Fetch is unavailable in this environment.');
  }

  const settings = normalizeCoachSettings(rawSettings);
  const model = resolveModelName(settings);
  const baseUrl = (settings.baseUrl || DEFAULT_DEEPSEEK_BASE_URL).replace(/\/+$/, '');
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;
  const isReasoner = model.toLowerCase().includes('reasoner');

  const buildPayload = (includeTools: boolean): Record<string, unknown> => {
    const body: Record<string, unknown> = {
      model,
      messages,
      max_tokens: maxTokens,
    };
    if (!isReasoner) {
      body.temperature = temperature;
    }
    if (includeTools && Array.isArray(tools) && tools.length > 0) {
      body.tools = tools;
      body.tool_choice = 'auto';
    }
    return body;
  };

  const doPost = async (
    includeTools: boolean,
  ): Promise<
    | { ok: false; status: number; text: string }
    | DeepSeekCallResponse
  > => {
    let resp: Response;
    try {
      resp = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${trimmedKey}`,
        },
        body: JSON.stringify(buildPayload(includeTools)),
        signal,
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      const detail = err instanceof Error ? err.message : String(err);
      throw new DeepSeekError(
        'NETWORK_ERROR',
        'Could not reach DeepSeek API. Using local coach instead.',
        { detail },
      );
    }

    const text = await resp.text();
    if (!resp.ok) {
      return { ok: false, status: resp.status, text };
    }

    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      throw new DeepSeekError('API_ERROR', 'DeepSeek returned invalid JSON.', {
        status: resp.status,
        detail: text.slice(0, 200),
      });
    }

    const choice = json?.choices?.[0];
    const rawMsg = choice?.message as DeepSeekChatMessage | undefined;
    if (!rawMsg || typeof rawMsg !== 'object') {
      throw new DeepSeekError('API_ERROR', 'DeepSeek response did not include a message.', {
        status: resp.status,
      });
    }

    const toolCalls: DeepSeekToolCall[] = Array.isArray(rawMsg.tool_calls)
      ? rawMsg.tool_calls
      : [];
    const { content, reasoningContent } = extractCleanContent(rawMsg);

    return {
      ok: true,
      message: rawMsg,
      content,
      reasoningContent,
      toolCalls,
      usage: json?.usage && typeof json.usage === 'object' ? json.usage : null,
      model: typeof json?.model === 'string' && json.model ? json.model : model,
    };
  };

  const first = await doPost(true);
  if (first.ok) return first;

  // Retry once without `tools` if the selected model rejects function calling
  if (Array.isArray(tools) && tools.length > 0 && isToolsUnsupportedError(first.status, first.text)) {
    const retry = await doPost(false);
    if (retry.ok) return retry;
    throw classifyHttpError(retry.status, retry.text, model);
  }

  throw classifyHttpError(first.status, first.text, model);
}

export async function testDeepSeekConnection(
  apiKey: string,
  settings?: Partial<CoachSettings> | null,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<DeepSeekTestResult> {
  const model = resolveModelName(settings);
  const trimmedKey = String(apiKey || '').trim();
  if (!trimmedKey) {
    return {
      ok: false,
      model,
      latencyMs: 0,
      error: 'Enter a DeepSeek API key first.',
      code: 'AUTH_ERROR',
    };
  }
  const t0 = Date.now();
  try {
    const res = await callDeepSeek({
      apiKey: trimmedKey,
      settings,
      messages: [
        { role: 'system', content: 'Reply with OK.' },
        { role: 'user', content: 'Ping' },
      ],
      tools: [],
      maxTokens: 16,
      temperature: 0,
      fetchImpl,
    });
    return {
      ok: true,
      model: res.model || model,
      latencyMs: Math.max(1, Date.now() - t0),
      error: null,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Connection test failed.';
    const code = err instanceof DeepSeekError ? err.code : 'API_ERROR';
    return {
      ok: false,
      model,
      latencyMs: Math.max(1, Date.now() - t0),
      error: message,
      code,
    };
  }
}
