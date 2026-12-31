import { describe, expect, test } from 'bun:test';
import { franchiseIdSchema, playerIdSchema, type Position } from '@hoop-rush/data-contracts';
import {
  FANTASY_DRAFT_REQUIRED_PICKS,
  fantasyDraftStartingFive,
  fantasySlotPoolCounts,
  filterFantasyPool,
  summarizeFantasySelection,
  toggleFantasyPick,
} from './fantasy-draft-selection.ts';
import type { MyNbaSeasonPlayer } from '../../entry/universe-types.js';

function player(
  playerId: string,
  position: Position,
  playable: readonly Position[],
  overall: number,
  teamId = 'thunder',
): MyNbaSeasonPlayer {
  return {
    playerId: playerIdSchema.parse(playerId),
    name: playerId,
    displayName: playerId,
    teamId: franchiseIdSchema.parse(teamId),
    position,
    playable,
    overall,
  };
}

const pool: readonly MyNbaSeasonPlayer[] = [
  player('pg-star', 'PG', ['PG', 'SG'], 95),
  player('pg-backup', 'PG', ['PG'], 78),
  player('sg-star', 'SG', ['SG', 'SF'], 92),
  player('sf-star', 'SF', ['SF', 'PF'], 90, 'heat'),
  player('pf-star', 'PF', ['PF', 'C'], 88, 'heat'),
  player('c-star', 'C', ['C'], 93, 'rockets'),
  player('combo-wing', 'SF', ['SG', 'SF', 'PF'], 84, 'rockets'),
];

const ids = (...names: string[]) => names;

describe('summarizeFantasySelection', () => {
  test('coverage counts playable slots; matcher decides legality', () => {
    const summary = summarizeFantasySelection(pool, ids('pg-backup', 'pg-star', 'c-star'));
    expect(summary.coverage).toEqual({ PG: 2, SG: 1, SF: 0, PF: 0, C: 1 });
    expect(summary.missingSlots).toEqual(['SF', 'PF']);
    expect(summary.canFieldFive).toBe(false);
    expect(summary.previewStarters).toEqual([]);
    expect(summary.complete).toBe(false);
  });

  test('a playable-only PG (natural SG) satisfies the engine matcher', () => {
    // No natural PG picked: combo guard covers PG+SG, freeing sg-star logic.
    const tricky = [
      player('guard-flex', 'SG', ['PG', 'SG'], 96),
      player('pg-only', 'PG', ['PG'], 70),
      player('sg-only', 'SG', ['SG'], 71),
      player('sf-only', 'SF', ['SF'], 72),
      player('pf-only', 'PF', ['PF'], 73),
      player('c-only', 'C', ['C'], 74),
    ];
    const summary = summarizeFantasySelection(tricky, ids(...tricky.map((p) => p.displayName)));
    expect(summary.canFieldFive).toBe(true);
    expect(summary.previewStarters.map((p) => p.displayName)).toEqual([
      'guard-flex',
      'sg-only',
      'sf-only',
      'pf-only',
      'c-only',
    ]);
    // Greedy overall order would start pg-only at PG; matching reassigns.
    expect(fantasyDraftStartingFive(tricky)[0]?.displayName).toBe('guard-flex');
  });

  test('twelve picks with a legal five are complete; eleven are not', () => {
    const extras = Array.from({ length: 7 }, (_, i) =>
      player(`extra-${String(i)}`, 'SF', ['SF'], 60 + i),
    );
    const fullPool = [...pool, ...extras];
    const picks = fullPool.slice(0, FANTASY_DRAFT_REQUIRED_PICKS).map((p) => p.playerId);
    expect(picks).toHaveLength(FANTASY_DRAFT_REQUIRED_PICKS);
    const summary = summarizeFantasySelection(fullPool, picks);
    expect(summary.canFieldFive).toBe(true);
    expect(summary.complete).toBe(true);
    expect(summary.averageOverall).not.toBeNull();
    expect(summarizeFantasySelection(fullPool, picks.slice(0, 11)).complete).toBe(false);
  });

  test('twelve picks that cannot field five distinct starters are incomplete', () => {
    const noCenter = pool.filter((p) => !p.playable.includes('C'));
    const extras = Array.from({ length: 8 }, (_, i) =>
      player(`bench-${String(i)}`, 'SF', ['SF'], 60 + i),
    );
    const fullPool = [...noCenter, ...extras];
    const picks = fullPool.slice(0, FANTASY_DRAFT_REQUIRED_PICKS).map((p) => p.playerId);
    const summary = summarizeFantasySelection(fullPool, picks);
    expect(summary.missingSlots).toEqual(['C']);
    expect(summary.canFieldFive).toBe(false);
    expect(summary.complete).toBe(false);
  });
});

describe('toggleFantasyPick and pool helpers', () => {
  test('toggles on/off and caps at the required roster size', () => {
    const a = 'p-a';
    const b = 'p-b';
    expect(toggleFantasyPick([], a)).toEqual([a]);
    expect(toggleFantasyPick([a], a)).toEqual([]);
    const full = Array.from({ length: FANTASY_DRAFT_REQUIRED_PICKS }, (_, i) => `p-${String(i)}`);
    expect(toggleFantasyPick(full, b)).toEqual(full);
    expect(toggleFantasyPick(full, full[0] ?? b)).toHaveLength(FANTASY_DRAFT_REQUIRED_PICKS - 1);
  });

  test('pool counts and filters use playable positions, best first', () => {
    expect(fantasySlotPoolCounts(pool)).toEqual({ PG: 2, SG: 3, SF: 3, PF: 3, C: 2 });
    // combo-wing is a natural SF but playable at SG — filter finds him there.
    expect(filterFantasyPool(pool, '', 'SG').map((p) => p.displayName)).toContain('combo-wing');
    expect(filterFantasyPool(pool, 'HEAT', 'all').map((p) => p.displayName)).toEqual([
      'sf-star',
      'pf-star',
    ]);
    expect(filterFantasyPool(pool, '', 'all')[0]?.displayName).toBe('pg-star');
  });
});
