import type { StorySpark, WireEra, WireFeed } from '@hoop-rush/data-contracts';
import { buildWirePrompt, parseWireFeedResponse } from '@hoop-rush/engine';

/**
 * Optional AI generation for Hoop Wire, kept entirely in the CLI.
 *
 * Talks the OpenAI Chat Completions v1 API
 * (`POST {baseUrl}/chat/completions`, default base
 * `https://api.openai.com/v1`) — the same `/v1` surface every
 * OpenAI-compatible provider (OpenRouter, LM Studio, Ollama, ...) speaks.
 * There is no public v2 Chat Completions API; new models still ride v1.
 */
export const DEFAULT_WIRE_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_WIRE_MODEL = 'gpt-4o-mini';
export const DEFAULT_WIRE_TIMEOUT_MS = 30_000;
/**
 * Fixed for every provider call. A little reasoning helps the model pick
 * the absurd detail and keep numbers straight. Full thinking modes burn
 * most of the response time on internal reasoning (the NVIDIA probe
 * spent 23k chars reasoning against 2.4k of post text).
 */
export const WIRE_REASONING_EFFORT = 'low' as const;

export class WireConfigError extends Error {}
export class WireAiError extends Error {}

export interface WireAiConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

export interface WireAiOverrides {
  /** Name of the env var holding the key (keeps secrets out of argv). */
  apiKeyEnv?: string;
  baseUrl?: string;
  model?: string;
}

export type WireFetchFn = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export function chatCompletionsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
}

function parseTimeout(env: Record<string, string | undefined>): number {
  const raw = env['HOOP_RUSH_WIRE_TIMEOUT_MS'];
  if (raw === undefined || raw.trim() === '') return DEFAULT_WIRE_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new WireConfigError(
      `HOOP_RUSH_WIRE_TIMEOUT_MS must be a positive integer (got "${raw}")`,
    );
  }
  return Math.min(parsed, 120_000);
}

/**
 * Resolve AI config from env (preferred `HOOP_RUSH_WIRE_*`, falling back
 * to the conventional `OPENAI_*` names). Returns null when no API key is
 * configured, which the caller treats as "run the template feed".
 */
export function resolveWireAiConfig(
  env: Record<string, string | undefined> = process.env,
  overrides: WireAiOverrides = {},
): WireAiConfig | null {
  let apiKey: string | undefined;
  if (overrides.apiKeyEnv !== undefined) {
    apiKey = env[overrides.apiKeyEnv];
    if (apiKey === undefined || apiKey.trim() === '') return null;
  } else {
    apiKey =
      env['HOOP_RUSH_WIRE_API_KEY'] ??
      env['OPENAI_API_KEY'] ??
      env['NVIDIA_API_KEY'] ??
      env['OPENCODE_API_KEY'];
    if (apiKey === undefined || apiKey.trim() === '') return null;
  }
  const baseUrl = (
    overrides.baseUrl ??
    env['HOOP_RUSH_WIRE_BASE_URL'] ??
    env['OPENAI_BASE_URL'] ??
    DEFAULT_WIRE_BASE_URL
  ).trim();
  try {
    // Validate now so a typo fails as a usage error, not mid-feed.
    new URL(baseUrl);
  } catch {
    throw new WireConfigError(`invalid AI base URL: "${baseUrl}"`);
  }
  const model = (
    overrides.model ??
    env['HOOP_RUSH_WIRE_MODEL'] ??
    env['OPENAI_MODEL'] ??
    DEFAULT_WIRE_MODEL
  ).trim();
  if (model === '') throw new WireConfigError('AI model must not be empty');
  return {
    apiKey,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    model,
    timeoutMs: parseTimeout(env),
  };
}

const defaultFetch: WireFetchFn = (url, init) => fetch(url, init);

export async function generateWireFeedWithAi(input: {
  sparks: readonly StorySpark[];
  era: WireEra;
  config: WireAiConfig;
  fetchFn?: WireFetchFn;
  /**
   * Stable per-conversation session ID sent as `x-opencode-session`.
   * OpenCode Go requires it to route traffic. Other providers ignore it.
   */
  sessionId?: string;
}): Promise<WireFeed> {
  const { sparks, era, config, sessionId } = input;
  const fetchFn = input.fetchFn ?? defaultFetch;
  const prompt = buildWirePrompt(sparks, era);
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, config.timeoutMs);
  let response: { ok: boolean; status: number; text(): Promise<string> };
  try {
    response = await fetchFn(chatCompletionsUrl(config.baseUrl), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.apiKey}`,
        'user-agent': 'hoop-rush-wire/1.0',
        ...(sessionId === undefined ? {} : { 'x-opencode-session': sessionId }),
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.85,
        reasoning_effort: WIRE_REASONING_EFFORT,
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new WireAiError(`model request timed out after ${String(config.timeoutMs)} ms`);
    }
    throw new WireAiError(
      `model request failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    clearTimeout(timer);
  }
  const text = await response.text();
  if (!response.ok) {
    throw new WireAiError(
      `model request failed (${String(response.status)}): ${text.slice(0, 200)}`,
    );
  }
  let content: unknown;
  try {
    const parsed = JSON.parse(text) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    content = parsed.choices?.[0]?.message?.content;
  } catch {
    throw new WireAiError('model response is not valid JSON');
  }
  if (typeof content !== 'string' || content.trim() === '') {
    throw new WireAiError('model response has no message content');
  }
  return parseWireFeedResponse(content, sparks, era, config.model);
}
