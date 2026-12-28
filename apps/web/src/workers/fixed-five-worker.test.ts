import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import {
  FIXED_FIVE_WORKER_WIRE_VERSION,
  seedSchema,
  type FixedFiveWorkerMessage,
} from '@hoop-rush/data-contracts';
import { buildEraSimulationProfile, buildLegalSimulationTeam } from '@hoop-rush/test-fixtures';

const originalSelf = (globalThis as { self?: unknown }).self;
const fakeSelf = {
  postMessage: (() => {}) as (message: FixedFiveWorkerMessage) => void,
  onmessage: null as ((event: { data: unknown }) => void) | null,
};

beforeAll(async () => {
  (globalThis as { self?: unknown }).self = fakeSelf;
  await import('./fixed-five-worker.ts');
});

afterAll(() => {
  if (originalSelf === undefined) delete (globalThis as { self?: unknown }).self;
  else (globalThis as { self?: unknown }).self = originalSelf;
});

describe('fixed-five worker streaming progress', () => {
  it('forces a final progress message and flushes the complete duel', async () => {
    const posted: FixedFiveWorkerMessage[] = [];
    let settle: (() => void) | null = null;
    const completed = new Promise<void>((resolve) => {
      settle = resolve;
    });
    fakeSelf.postMessage = (message) => {
      posted.push(message);
      if (message.type === 'fixed-five-complete' || message.type === 'fixed-five-error') {
        settle?.();
      }
    };
    fakeSelf.onmessage?.({
      data: {
        schemaVersion: FIXED_FIVE_WORKER_WIRE_VERSION,
        type: 'fixed-five-duel',
        requestId: 'fixed-five-stream',
        rootSeed: seedSchema.parse('a'.repeat(32)),
        p1Team: buildLegalSimulationTeam({ teamId: 'p1-team', displayName: 'P1' }),
        p2Team: buildLegalSimulationTeam({ teamId: 'p2-team', displayName: 'P2' }),
        profile: buildEraSimulationProfile(),
        dataVersion: 'data-v1',
        engineVersion: 'engine-v1',
      },
    });
    await completed;
    expect(posted.find((message) => message.type === 'fixed-five-error')).toBeUndefined();
    const complete = posted.find((message) => message.type === 'fixed-five-complete');
    if (complete?.type !== 'fixed-five-complete') throw new Error('expected completion');
    expect(complete.cancelled).toBe(false);
    expect(complete.gamesDelivered).toBeGreaterThan(0);
    const results = posted.filter((message) => message.type === 'fixed-five-results');
    const delivered = results.reduce((total, message) => total + message.entries.length, 0);
    expect(delivered).toBe(complete.gamesDelivered);
    const progress = posted.filter((message) => message.type === 'fixed-five-progress');
    expect(progress.at(-1)).toMatchObject({
      type: 'fixed-five-progress',
      completedGames: complete.gamesDelivered,
      totalGames: 7,
    });
    expect(posted.at(-1)).toBe(complete);
  }, 60_000);
});
