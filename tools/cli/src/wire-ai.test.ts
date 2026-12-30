import { describe, expect, test } from 'bun:test';
import type { StorySpark } from '@hoop-rush/data-contracts';
import {
  WireAiError,
  WireConfigError,
  chatCompletionsUrl,
  generateWireFeedWithAi,
  resolveWireAiConfig,
  type WireFetchFn,
} from './wire-ai.ts';
import { buildTemplateFeed } from '@hoop-rush/engine';

const SPARK: StorySpark = {
  schemaVersion: 1,
  sparkId: 'spark-monster-night-p-1-game-1',
  kind: 'monster-night',
  dramaScore: 88,
  title: '45 PTS vs Team B',
  summary: 'Player One scored 45 points against Team B.',
  playerId: 'p-1',
  playerName: 'Player One',
  teamId: 'team-a',
  teamName: 'Team A',
  opponentTeamId: 'team-b',
  opponentTeamName: 'Team B',
  gameIds: ['game-1'],
  slotRange: { first: 1, last: 1 },
  facts: { points: 45, fieldGoalsMade: 17, fieldGoalsAttempted: 28, won: true },
};

describe('wire ai config', () => {
  test('defaults to the OpenAI v1 Chat Completions surface', () => {
    const config = resolveWireAiConfig({ OPENAI_API_KEY: 'sk-test' });
    expect(config?.baseUrl).toBe('https://api.openai.com/v1');
    expect(config?.model).toBe('gpt-4o-mini');
    expect(config?.timeoutMs).toBe(30_000);
    expect(chatCompletionsUrl(config?.baseUrl ?? '')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
    expect(chatCompletionsUrl('http://localhost:11434/v1/')).toBe(
      'http://localhost:11434/v1/chat/completions',
    );
  });

  test('HOOP_RUSH_WIRE_* env wins over OPENAI_*; no key means offline config', () => {
    expect(resolveWireAiConfig({})).toBeNull();
    expect(resolveWireAiConfig({ NVIDIA_API_KEY: 'nvapi-test' })?.apiKey).toBe('nvapi-test');
    expect(resolveWireAiConfig({ OPENCODE_API_KEY: 'oc-test' })?.apiKey).toBe('oc-test');
    const config = resolveWireAiConfig({
      OPENAI_API_KEY: 'sk-default',
      OPENAI_BASE_URL: 'https://example.invalid/v1',
      OPENAI_MODEL: 'default-model',
      HOOP_RUSH_WIRE_API_KEY: 'sk-wire',
      HOOP_RUSH_WIRE_BASE_URL: 'https://wire.example/v1/',
      HOOP_RUSH_WIRE_MODEL: 'wire-model',
      HOOP_RUSH_WIRE_TIMEOUT_MS: '5000',
    });
    expect(config?.apiKey).toBe('sk-wire');
    expect(config?.baseUrl).toBe('https://wire.example/v1');
    expect(config?.model).toBe('wire-model');
    expect(config?.timeoutMs).toBe(5000);
  });

  test('named env var, flag overrides, and invalid values', () => {
    expect(resolveWireAiConfig({ MY_KEY: 'sk-named' }, { apiKeyEnv: 'MY_KEY' })?.apiKey).toBe(
      'sk-named',
    );
    expect(resolveWireAiConfig({}, { apiKeyEnv: 'MISSING_KEY' })).toBeNull();
    const overridden = resolveWireAiConfig(
      { OPENAI_API_KEY: 'sk-test', OPENAI_MODEL: 'env-model' },
      { model: 'flag-model', baseUrl: 'https://flag.example/v1' },
    );
    expect(overridden?.model).toBe('flag-model');
    expect(overridden?.baseUrl).toBe('https://flag.example/v1');
    expect(() =>
      resolveWireAiConfig({ OPENAI_API_KEY: 'sk', OPENAI_BASE_URL: 'not a url' }),
    ).toThrow(WireConfigError);
    expect(() =>
      resolveWireAiConfig({ OPENAI_API_KEY: 'sk', HOOP_RUSH_WIRE_TIMEOUT_MS: 'soon' }),
    ).toThrow(WireConfigError);
  });
});

describe('generateWireFeedWithAi', () => {
  test('posts a grounded prompt to /v1/chat/completions and parses the reply', async () => {
    const template = buildTemplateFeed([SPARK], 'modern');
    const aiPosts = template.posts.map((post) => ({
      persona: post.persona,
      sparkId: post.sparkId,
      playerName: post.playerName,
      teamName: post.teamName,
      headline: post.headline,
      body: post.body,
    }));
    let seenUrl = '';
    let seenAuth = '';
    let seenBody = '';
    let seenHeaders: Record<string, string> = {};
    const fetchFn: WireFetchFn = (url, init) => {
      seenUrl = url;
      seenAuth = init.headers['authorization'] ?? '';
      seenHeaders = init.headers;
      seenBody = init.body;
      return Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              choices: [{ message: { content: JSON.stringify({ posts: aiPosts }) } }],
            }),
          ),
      });
    };
    const config = resolveWireAiConfig({ OPENAI_API_KEY: 'sk-test' });
    if (config === null) throw new Error('missing config');
    const feed = await generateWireFeedWithAi({
      sparks: [SPARK],
      era: 'modern',
      config,
      fetchFn,
      sessionId: 'hoop-wire-test-session',
    });
    expect(seenUrl).toBe('https://api.openai.com/v1/chat/completions');
    expect(seenAuth).toBe('Bearer sk-test');
    expect(seenHeaders['user-agent']).toBe('hoop-rush-wire/1.0');
    expect(seenHeaders['x-opencode-session']).toBe('hoop-wire-test-session');
    const parsedBody = JSON.parse(seenBody) as {
      model: string;
      reasoning_effort?: string;
      messages: Array<{ role: string; content: string }>;
    };
    expect(parsedBody.model).toBe('gpt-4o-mini');
    expect(parsedBody.reasoning_effort).toBe('low');
    expect(parsedBody.messages[0]?.content).toContain('Never invent');
    expect(parsedBody.messages[0]?.content).toContain('a couple in a feed is fine');
    expect(parsedBody.messages[0]?.content).toContain('Use plain words');
    expect(parsedBody.messages[0]?.content).toContain('Prefer active voice');
    expect(parsedBody.messages[1]?.content).toContain(SPARK.sparkId);
    expect(feed.source).toBe('ai');
    expect(feed.model).toBe('gpt-4o-mini');
    expect(feed.posts).toHaveLength(6);
  });

  test('surfaces HTTP and transport failures as WireAiError for template fallback', async () => {
    const config = resolveWireAiConfig({ OPENAI_API_KEY: 'sk-test' });
    if (config === null) throw new Error('missing config');
    await expect(
      generateWireFeedWithAi({
        sparks: [SPARK],
        era: 'classic',
        config,
        fetchFn: () =>
          Promise.resolve({ ok: false, status: 503, text: () => Promise.resolve('down') }),
      }),
    ).rejects.toThrow(/503/);
    await expect(
      generateWireFeedWithAi({
        sparks: [SPARK],
        era: 'classic',
        config,
        fetchFn: () => Promise.reject(new Error('connection refused')),
      }),
    ).rejects.toBeInstanceOf(WireAiError);
  });
});
