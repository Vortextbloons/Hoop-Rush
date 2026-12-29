import { describe, expect, it } from 'bun:test';
import type { HavocLockedInputs, HavocRunState } from '@hoop-rush/data-contracts';
import { canonicalJson, seasonDigestHex } from '@hoop-rush/data-contracts';
import { buildHavocLockedInputs, buildHavocRunStateLocked } from '@hoop-rush/test-fixtures';
import type { HavocStoredGame } from './api.ts';
import { compareHavocSeasons, havocSeasonTotalsOf } from './comparison.ts';
import {
  GAME_COUNT,
  aggregateOf,
  buildStoredSet as buildSharedStoredSet,
  mutationRollup,
  type SyntheticSpec,
} from './havoc-test-support.ts';
import { deriveHavocReport } from './report.ts';

function buildStoredSet(
  locked: HavocLockedInputs,
  variant: 'havoc' | 'normal',
  specFor: (gameNumber: number) => SyntheticSpec,
  count = GAME_COUNT,
): HavocStoredGame[] {
  return buildSharedStoredSet(locked, variant, specFor, {
    count,
    inputDigest: 'b'.repeat(32),
  });
}

function stateFor(
  locked: HavocLockedInputs,
  havocGames: readonly HavocStoredGame[],
  normalGames: readonly HavocStoredGame[],
  overrides: Partial<HavocRunState> = {},
): HavocRunState {
  const havocTotals = havocSeasonTotalsOf(havocGames);
  return buildHavocRunStateLocked({
    locked,
    havocCursor: havocGames.length,
    normalCursor: normalGames.length,
    havocAggregate: aggregateOf(havocGames),
    normalAggregate: aggregateOf(normalGames),
    perfectSeason: havocTotals.games === GAME_COUNT && havocTotals.losses === 0,
    ...overrides,
  });
}

describe('deriveHavocReport pending comparison', () => {
  it('reports havoc-only data while the comparison is pending', () => {
    const locked = buildHavocLockedInputs();
    const havocGames = buildStoredSet(locked, 'havoc', (gameNumber) =>
      gameNumber === 1
        ? { humanScore: 90, opponentScore: 100, humanAdjustments: -4 }
        : { humanScore: 100, opponentScore: 90, humanAdjustments: 2 },
    );
    const state = stateFor(locked, havocGames, []);
    const report = deriveHavocReport({
      state,
      havocGames,
      normalGames: [],
      comparison: null,
    });
    expect(report.status).toBe('comparison-pending');
    expect(report.normal).toBeNull();
    expect(report.mvp).toBeNull();
    expect(report.comparison).toBeNull();
    expect(report.topGains).toEqual([]);
    expect(report.topLosses).toEqual([]);
    expect(report.havoc).toEqual(havocSeasonTotalsOf(havocGames));
    expect(report.havoc.wins).toBe(81);
    expect(report.havoc.losses).toBe(1);
    expect(report.perfectSeason).toBe(false);
    expect(report.lineup).toHaveLength(5);
    expect(report.lineup.map((entry) => entry.slot)).toEqual(['PG', 'SG', 'SF', 'PF', 'C']);
    for (const entry of report.lineup) {
      expect(entry.nickname.length).toBeGreaterThan(0);
      expect(entry.mutations.length).toBeGreaterThanOrEqual(1);
      expect([1, 2, 3]).toContain(entry.tier);
    }
  });

  it('derives wildest games and direct mutation points from havoc games alone', () => {
    const locked = buildHavocLockedInputs();
    const owner = locked.human.starters[0]?.instanceId ?? '';
    const margins = new Map<number, number>([
      [1, 30],
      [2, 20],
      [3, 10],
      [4, 5],
      [5, 1],
      [6, 25],
    ]);
    const havocGames = buildStoredSet(locked, 'havoc', (gameNumber) => {
      const margin = margins.get(gameNumber) ?? 0;
      return {
        humanScore: 100 + margin,
        opponentScore: 90,
        humanAdjustments: margin,
        rollups: [mutationRollup('four-point-dunk', owner, { triggers: 1, pointsDelta: 2 })],
      };
    });
    const state = stateFor(locked, havocGames, []);
    const report = deriveHavocReport({
      state,
      havocGames,
      normalGames: [],
      comparison: null,
    });
    expect(report.wildestGames.map((game) => game.gameNumber)).toEqual([1, 6, 2, 3, 4]);
    expect(report.wildestGames.map((game) => game.absoluteMargin)).toEqual([40, 35, 30, 20, 15]);
    expect(report.wildestGames[0]?.adjustments).toBe(30);
    expect(report.wildestGames[0]?.opponentId).toBe(locked.schedule[0]?.opponentId);
    expect(report.directMutationPoints).toBe(82 * 2);
    expect(report.directMutationPoints).not.toBe(report.havoc.pointsFor - 82 * 90);
  });

  it('reports a mid-season run with fewer stored games', () => {
    const locked = buildHavocLockedInputs();
    const havocGames = buildStoredSet(
      locked,
      'havoc',
      () => ({
        humanScore: 100,
        opponentScore: 90,
      }),
      10,
    );
    const state = stateFor(locked, havocGames, []);
    const report = deriveHavocReport({
      state,
      havocGames,
      normalGames: [],
      comparison: null,
    });
    expect(report.havoc.games).toBe(10);
    expect(report.havoc.wins).toBe(10);
    expect(report.perfectSeason).toBe(false);
    expect(report.wildestGames).toHaveLength(5);
  });
});

describe('deriveHavocReport complete comparison', () => {
  it('embeds the comparison, normal totals, MVP, and ranked differences', () => {
    const locked = buildHavocLockedInputs();
    const havocGames = buildStoredSet(locked, 'havoc', (gameNumber) =>
      gameNumber <= 41
        ? { humanScore: 100, opponentScore: 90 }
        : { humanScore: 90, opponentScore: 100 },
    );
    const normalGames = buildStoredSet(locked, 'normal', () => ({
      humanScore: 100,
      opponentScore: 90,
    }));
    const comparison = compareHavocSeasons({
      runId: locked.runId,
      locked,
      havocGames,
      normalGames,
    });
    const state = stateFor(locked, havocGames, normalGames, {
      comparisonStatus: 'complete',
      completionState: 'complete',
    });
    const report = deriveHavocReport({
      state,
      havocGames,
      normalGames,
      comparison,
    });
    expect(report.status).toBe('complete');
    expect(report.normal).toEqual(comparison.normal);
    expect(report.mvp).toEqual(comparison.mvp);
    expect(report.comparison).toEqual(comparison);
    expect(report.topGains).toEqual(comparison.largestPositiveDifferences);
    expect(report.topLosses).toEqual(comparison.largestNegativeDifferences);
    expect(report.havoc).toEqual(comparison.havoc);
  });

  it('accepts a comparison without re-supplied normal games', () => {
    const locked = buildHavocLockedInputs();
    const havocGames = buildStoredSet(locked, 'havoc', () => ({
      humanScore: 100,
      opponentScore: 90,
    }));
    const normalGames = buildStoredSet(locked, 'normal', () => ({
      humanScore: 95,
      opponentScore: 90,
    }));
    const comparison = compareHavocSeasons({
      runId: locked.runId,
      locked,
      havocGames,
      normalGames,
    });
    const state = stateFor(locked, havocGames, normalGames, {
      comparisonStatus: 'complete',
      completionState: 'complete',
    });
    const report = deriveHavocReport({ state, havocGames, normalGames: [], comparison });
    expect(report.status).toBe('complete');
    expect(report.normal).toEqual(comparison.normal);
  });
});

describe('deriveHavocReport consistency guards', () => {
  it('throws when the state aggregate disagrees with the stored games', () => {
    const locked = buildHavocLockedInputs();
    const havocGames = buildStoredSet(locked, 'havoc', () => ({
      humanScore: 100,
      opponentScore: 90,
    }));
    const state = stateFor(locked, havocGames, []);
    const corrupted: HavocRunState = {
      ...state,
      havocAggregate: { ...state.havocAggregate, wins: state.havocAggregate.wins - 1, losses: 1 },
    };
    expect(() =>
      deriveHavocReport({ state: corrupted, havocGames, normalGames: [], comparison: null }),
    ).toThrow(/aggregate does not reconcile/);
  });

  it('throws when the perfect-season flag disagrees with the record', () => {
    const locked = buildHavocLockedInputs();
    const havocGames = buildStoredSet(locked, 'havoc', () => ({
      humanScore: 100,
      opponentScore: 90,
    }));
    const state = stateFor(locked, havocGames, []);
    const corrupted: HavocRunState = { ...state, perfectSeason: false };
    expect(() =>
      deriveHavocReport({ state: corrupted, havocGames, normalGames: [], comparison: null }),
    ).toThrow(/perfect-season/);
  });

  it('throws when the comparison belongs to another run', () => {
    const locked = buildHavocLockedInputs();
    const havocGames = buildStoredSet(locked, 'havoc', () => ({
      humanScore: 100,
      opponentScore: 90,
    }));
    const normalGames = buildStoredSet(locked, 'normal', () => ({
      humanScore: 100,
      opponentScore: 90,
    }));
    const comparison = compareHavocSeasons({
      runId: locked.runId,
      locked,
      havocGames,
      normalGames,
    });
    const state = stateFor(locked, havocGames, normalGames, {
      comparisonStatus: 'complete',
      completionState: 'complete',
    });
    const foreign = { ...comparison, runId: 'other-run' };
    expect(() =>
      deriveHavocReport({ state, havocGames, normalGames, comparison: foreign }),
    ).toThrow(/another run/);
  });
});

describe('deriveHavocReport determinism', () => {
  it('produces identical canonical JSON and digests for identical inputs', () => {
    const locked = buildHavocLockedInputs();
    const havocGames = buildStoredSet(locked, 'havoc', (gameNumber) =>
      gameNumber % 2 === 0
        ? { humanScore: 100, opponentScore: 90 }
        : { humanScore: 90, opponentScore: 100 },
    );
    const normalGames = buildStoredSet(locked, 'normal', () => ({
      humanScore: 95,
      opponentScore: 90,
    }));
    const comparison = compareHavocSeasons({
      runId: locked.runId,
      locked,
      havocGames,
      normalGames,
    });
    const state = stateFor(locked, havocGames, normalGames, {
      comparisonStatus: 'complete',
      completionState: 'complete',
    });
    const input = { state, havocGames, normalGames, comparison };
    const first = deriveHavocReport(input);
    const second = deriveHavocReport(input);
    expect(canonicalJson(first)).toBe(canonicalJson(second));
    expect(seasonDigestHex(canonicalJson(first))).toBe(seasonDigestHex(canonicalJson(second)));
    expect(first.lineup).toEqual(second.lineup);
  });
});
