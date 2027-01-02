import { describe, expect, test } from 'bun:test';
import {
  calibrateLeague,
  decomposeMarginVariance,
  type CalibrateLeagueBlowoutPayload,
  type CalibrateLeaguePayload,
} from './calibrate-league.ts';

describe('league margin variance decomposition', () => {
  test('keeps canonical team orientation across venues and separates home edge', () => {
    const games = [
      // Team a outclasses team b by 10 at a neutral site; home edge is 5.
      { homeTeamId: 'a', awayTeamId: 'b', homePoints: 115, awayPoints: 100 },
      { homeTeamId: 'b', awayTeamId: 'a', homePoints: 100, awayPoints: 105 },
      // Team c trails team d by 8 at a neutral site.
      { homeTeamId: 'c', awayTeamId: 'd', homePoints: 100, awayPoints: 103 },
      { homeTeamId: 'd', awayTeamId: 'c', homePoints: 110, awayPoints: 97 },
    ];
    const variance = decomposeMarginVariance(games);
    expect(variance.homeCourtIdentified).toBe(true);
    expect(variance.homeCourtAdvantagePoints).toBeCloseTo(5, 6);
    expect(variance.dfWithin).toBe(1);
    expect(variance.withinMatchupVariance).toBeCloseTo(0, 6);
    expect(variance.matchupVarianceAdjusted).toBeCloseTo(162, 6);
    expect(variance.matchupMeansObservedSd).toBeCloseTo(Math.sqrt(162), 4);
    expect(variance.venueAdjustedTotalVariance).toBeCloseTo(108, 4);
    expect(variance.reconstructedVariance).toBeCloseTo(162, 4);
    expect(variance.reconciliationVarianceDelta).toBeCloseTo(54, 4);
  });

  test('does not treat venue as within-matchup variance for a dominant team', () => {
    const games = [];
    for (let round = 0; round < 3; round += 1) {
      games.push({ homeTeamId: 'strong', awayTeamId: 'weak', homePoints: 120, awayPoints: 100 });
      games.push({ homeTeamId: 'weak', awayTeamId: 'strong', homePoints: 100, awayPoints: 118 });
    }
    const variance = decomposeMarginVariance(games);
    expect(variance.homeCourtAdvantagePoints).toBeCloseTo(1, 6);
    expect(variance.withinMatchupSd).toBeCloseTo(0, 6);
    expect(variance.matchupMeansObservedSd).toBeCloseTo(0, 6);
    expect(variance.matchupVarianceAdjusted).toBeCloseTo(0, 6);
  });
});

describe('calibrate league tiny run', () => {
  test('produces a report with consistent possession denominators and per-game rows', () => {
    const report = calibrateLeague({ teams: '6', seeds: '1', slots: '1', seed: 'cal-league-test' });
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const parsed = report.payload as CalibrateLeaguePayload;
    expect(parsed.games).toBe(3);
    expect(parsed.invariantFailures).toBe(0);
    expect(parsed.perGame).toHaveLength(3);
    expect(parsed.teamRows).toHaveLength(6);
    expect(parsed.zones).toHaveLength(5);
    expect(parsed.league.tripsPerTeamGame).toBeGreaterThan(50);
    expect(parsed.league.estimatedPossessionsPerTeamGame).toBeGreaterThan(50);
    expect(Number.isFinite(parsed.league.pace48Converted)).toBe(true);
  });

  test('rejects invalid team and slot counts', () => {
    expect(() => calibrateLeague({ teams: '7' })).toThrow('--teams');
    expect(() => calibrateLeague({ slots: '83' })).toThrow('--slots');
    expect(() => calibrateLeague({ seeds: '0' })).toThrow('--seeds');
  });

  test('runs the controlled blowout isolation suite', () => {
    const report = calibrateLeague({ teams: '6', seed: 'cal-blowout-test', blowouts: true, 'experiment-games': '4' });
    expect(report.ok).toBe(true);
    const payload = report.payload as CalibrateLeagueBlowoutPayload;
    expect(payload.suite).toBe('blowout');
    expect(payload.experimentGames).toBe(4);
    expect(payload.invariantFailures).toBe(0);
    expect(payload.experiments.map((experiment) => experiment.id)).toEqual([
      'baseline',
      'five-player',
      'no-fatigue',
      'neutral-venue',
      'no-interaction',
      'league-full',
      'league-equalized',
    ]);
    expect(payload.experiments.find((experiment) => experiment.id === 'league-equalized')?.pairedControlId).toBe('league-full');
    for (const experiment of payload.experiments) {
      expect(experiment.games).toBe(4);
      expect(Number.isFinite(experiment.marginSd)).toBe(true);
      expect(Number.isFinite(experiment.pairedAbsMarginDelta)).toBe(true);
    }
    expect(payload.experiments[0]?.pairedAbsMarginDelta).toBe(0);
  });
});
