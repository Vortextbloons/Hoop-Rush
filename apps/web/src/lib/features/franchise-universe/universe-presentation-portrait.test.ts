import { describe, expect, test } from 'bun:test';
import type { ProspectPortraitDescriptor } from '@hoop-rush/data-contracts';
import { portraitByPlayerIdOf } from './universe-presentation.js';

const deck = (portraitId: string): ProspectPortraitDescriptor =>
  ({
    portraitId,
    tier: 'standard',
    regionBucket: 'us',
    styleTag: null,
    recipe: { cropVariant: 'standard', mirror: false, faceGear: 'none' },
  }) as unknown as ProspectPortraitDescriptor;

describe('portraitByPlayerIdOf', () => {
  test('keys dealt descriptors by playerId and skips historical players', () => {
    const generated = deck('pp-hero-001');
    const run = {
      players: [{ playerId: 'gen-1', portrait: generated }, { playerId: 'hist-1' }, { playerId: 'gen-2', portrait: deck('pp-hero-002') }],
    } as Parameters<typeof portraitByPlayerIdOf>[0];

    const byPlayerId = portraitByPlayerIdOf(run);

    expect(byPlayerId.get('gen-1')).toBe(generated);
    expect(byPlayerId.get('gen-2')?.portraitId).toBe('pp-hero-002');
    expect(byPlayerId.has('hist-1')).toBe(false);
    expect(byPlayerId.size).toBe(2);
  });

  test('empty roster yields an empty map', () => {
    const run = { players: [] } as Parameters<typeof portraitByPlayerIdOf>[0];
    expect(portraitByPlayerIdOf(run).size).toBe(0);
  });
});
