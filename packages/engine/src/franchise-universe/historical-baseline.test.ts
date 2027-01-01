import { describe, expect, test } from 'bun:test';
import type { UniverseHistoricalCatalog } from './scenarios/types.ts';
import { historicalBaselineSeasonLines, stampHistoricalCareerBaselines } from './scenarios/historical-baseline.ts';
import type { UniverseState } from '@hoop-rush/data-contracts';

function anchors(gamesPlayed: number, pointsPerGame: number) {
  return {
    gamesPlayed,
    minutesPerGame: 30,
    pointsPerGame,
    fieldGoalAttemptsPerGame: 15,
    reboundsPerGame: 5,
    offensiveReboundsPerGame: 1.5,
    defensiveReboundsPerGame: 3.5,
    assistsPerGame: 4,
    stealsPerGame: 1,
    blocksPerGame: 0.5,
    turnoversPerGame: 2,
    fieldGoalPct: 0.5,
    threePointPct: 0.4,
    freeThrowPct: 0.75,
    threePointAttemptRate: 0.2,
    freeThrowAttemptRate: 0.25,
  };
}

function rosterEntry(playerId: string, externalId: string, franchiseId: string, seasonKey: string, versionId: string) {
  return { playerId, playerExternalId: externalId, franchiseId, seasonKey, playerVersionId: versionId };
}

const catalog = {
  schemaVersion: 1,
  catalogVersion: 'test',
  seasons: [
    {
      seasonKey: '2025-26',
      seasonYear: 2025,
      teams: [
        {
          teamId: 'team-00',
          displayName: 'Team 0',
          abbreviation: 'T0',
          conference: 'east',
          roster: [{ ...rosterEntry('p-1', 'ext-1', 'team-00', '2025-26', 'pv-1a'), anchors: anchors(80, 25) }],
        },
      ],
    },
    {
      seasonKey: '2026-27',
      seasonYear: 2026,
      teams: [
        {
          teamId: 'team-00',
          displayName: 'Team 0',
          abbreviation: 'T0',
          conference: 'east',
          roster: [{ ...rosterEntry('p-1', 'ext-1', 'team-00', '2026-27', 'pv-1b'), anchors: anchors(82, 27) }],
        },
      ],
    },
    {
      seasonKey: '2027-28',
      seasonYear: 2027,
      teams: [
        {
          teamId: 'team-01',
          displayName: 'Team 1',
          abbreviation: 'T1',
          conference: 'east',
          roster: [{ ...rosterEntry('p-1', 'ext-1', 'team-01', '2027-28', 'pv-1c'), anchors: anchors(82, 99) }],
        },
      ],
    },
  ],
} as unknown as UniverseHistoricalCatalog;

describe('historical baseline seeding', () => {
  test('only pre-start seasons seed, with exact recovered totals', () => {
    const lines = historicalBaselineSeasonLines(catalog, 'ext-1', 2026);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.seasonKey).toBe('2025-26');
    expect(lines[0]?.regular.points).toBe(2000);
    expect(lines[0]?.regular.gamesPlayed).toBe(80);
    expect(lines[0]?.regular.fgm).toBe(600);
    expect(lines[0]?.regular.tpm).toBe(96);
  });

  test('stamping marks the baseline and leaves unmatched players untouched', () => {
    const state = {
      header: { startedSeasonYear: 2026 },
      players: [
        { playerId: 'p-1', playerVersionId: 'pv-1b', careerTotals: undefined },
        { playerId: 'p-other', playerVersionId: 'pv-other', careerTotals: undefined },
      ],
      freeAgentPlayers: [],
    } as unknown as UniverseState;
    stampHistoricalCareerBaselines(state, catalog);
    expect(state.players[0]?.careerTotals?.historicalBaseline).toBe(true);
    expect(state.players[0]?.careerTotals?.regular.points).toBe(2000);
    expect(state.players[1]?.careerTotals).toBeUndefined();
  });
});
