import { describe, expect, it } from 'bun:test';
import {
  eraIdSchema,
  franchiseIdSchema,
  playerIdSchema,
  type HoopRushManifest,
  type PlayersIndex,
  type RunPlayerSelection,
} from '@hoop-rush/data-contracts';
import { buildQuickPlaySandboxHref, parseQuickPlayUrl } from './quick-play-url.js';

const franchiseId = franchiseIdSchema.parse('lal');
const eraId = eraIdSchema.parse('2000s');
const slots: RunPlayerSelection[] = ['p1', 'p2', 'p3', 'p4', 'p5'].map((playerId) => ({
  playerId: playerIdSchema.parse(playerId),
  franchiseId,
  eraId,
}));
const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
const manifest = {
  modernFranchiseSlots: [{ franchiseId: 'lal' }],
  eras: [{ eraId: '2000s' }],
} as unknown as HoopRushManifest;
const index = {
  players: slots.map((slot, i) => ({
    playerId: slot.playerId,
    franchiseId: slot.franchiseId,
    eraId: slot.eraId,
    positionsPlayable: [positions[i]],
  })),
} as unknown as PlayersIndex;

describe('quick play sandbox url', () => {
  it('builds a /classic?variant=sandbox href that round-trips through the parser', () => {
    const href = buildQuickPlaySandboxHref(slots);
    expect(href.startsWith('/classic?variant=sandbox&slots=')).toBe(true);
    const parsed = parseQuickPlayUrl(new URL(href, 'http://localhost'), manifest, index);
    expect(parsed.ok).toBe(true);
    expect(parsed.state?.slots).toEqual(slots);
  });

  it('rejects a URL without slots', () => {
    const parsed = parseQuickPlayUrl(
      new URL('http://localhost/classic?variant=sandbox'),
      manifest,
      index,
    );
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain('Missing slots');
  });

  it('rejects a repeated player', () => {
    const first = slots[0];
    if (first === undefined) throw new Error('quick-play test slots are missing');
    const repeated = [...slots.slice(0, 4), first];
    const href = buildQuickPlaySandboxHref(repeated);
    const parsed = parseQuickPlayUrl(new URL(href, 'http://localhost'), manifest, index);
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain('repeat a player');
  });

  it('rejects an invalid seed', () => {
    const href = `${buildQuickPlaySandboxHref(slots)}&seed=too-short`;
    const parsed = parseQuickPlayUrl(new URL(href, 'http://localhost'), manifest, index);
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain('seed');
  });

  it('reports loading while manifest and index are both null', () => {
    const parsed = parseQuickPlayUrl(
      new URL('http://localhost/classic?variant=sandbox'),
      null,
      null,
    );
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain('still loading');
  });
});
