import { expect, test } from 'bun:test';
import {
  commandIdSchema,
  fullCourtCreateDraftCommandSchema,
  fullCourtDraftStateSchema,
  idSchema,
  seedSchema,
} from '@hoop-rush/data-contracts';
import {
  applyFullCourtCommand,
  createFullCourtDraftState,
  fullCourtDraftIndexOf,
  fullCourtEligibleCandidates,
  fullCourtSalaryDollarsOf,
} from '@hoop-rush/engine';
import { buildCapRushTestCatalog, capRushTestCatalogSource } from '@hoop-rush/test-fixtures';
import {
  fullCourtGameProfileStats,
  fullCourtPlayerById,
  fullCourtScoutProfile,
  fullCourtScoutingOwned,
  fullCourtSeasonProfileStats,
} from './full-court-scout-profile.ts';

function setup() {
  const catalog = buildCapRushTestCatalog();
  const source = capRushTestCatalogSource(catalog);
  const index = fullCourtDraftIndexOf(catalog, source);
  let state = createFullCourtDraftState(
    fullCourtCreateDraftCommandSchema.parse({
      command: 'create-full-court-draft',
      commandId: commandIdSchema.parse('cmd-scout-profile'),
      runId: idSchema.parse('run-scout-profile'),
      runSeed: seedSchema.parse('abc123def4567890'),
      variant: 'standard',
      catalog: source,
    }),
    index,
  );
  const player = fullCourtEligibleCandidates(index, state)[0];
  if (player === undefined) throw new Error('Missing draft candidate');
  state = fullCourtDraftStateSchema.parse({
    ...state,
    picks: [{ pickOrdinal: 0, player, salaryDollars: fullCourtSalaryDollarsOf(player) }],
    spending: [
      {
        entryId: `fcs-${'0'.repeat(32)}`,
        kind: 'salary',
        dollars: fullCourtSalaryDollarsOf(player),
        commandId: commandIdSchema.parse('cmd-scout-pick'),
        playerVersionId: player.playerVersionId,
      },
    ],
  });
  return { index, state, player };
}

test('scouting ownership follows the purchased report', () => {
  const { index, state } = setup();
  expect(fullCourtScoutingOwned(state)).toBe(false);

  const purchased = applyFullCourtCommand(
    fullCourtDraftStateSchema.parse({
      ...state,
      perkOffers: ['player-scouting', 'extra-board', 'second-opinion', 'lineup-fit'],
    }),
    {
      command: 'purchase-full-court-report',
      commandId: commandIdSchema.parse('cmd-scout-report'),
      runId: state.runId,
      expectedRevision: state.revision,
      target: { kind: 'player-scouting' },
    },
    { index },
  ).state;
  expect(fullCourtScoutingOwned(purchased)).toBe(true);
});

test('scout profile includes the same strengths and limitations as the draft', () => {
  const { index, player } = setup();
  const { profile, report } = fullCourtScoutProfile(index, player, null);

  expect(profile.archetype.length).toBeGreaterThan(0);
  expect(report.usage.usageRate).toBeGreaterThanOrEqual(0);
  expect(Array.isArray(report.strengths)).toBe(true);
  expect(Array.isArray(report.limitations)).toBe(true);
  expect(report.shotProfile.length).toBeGreaterThan(0);
});

test('resolves any league player from the catalog, preferring the exact version', () => {
  const { index } = setup();
  const player = index.catalog.candidates[0];
  if (player === undefined) throw new Error('Missing catalog candidate');

  expect(fullCourtPlayerById(index, player.playerId)?.playerId).toBe(player.playerId);
  expect(fullCourtPlayerById(index, player.playerId, player.playerVersionId)?.playerVersionId).toBe(
    player.playerVersionId,
  );
  expect(fullCourtPlayerById(index, 'missing-player')).toBeNull();
});

test('adapts season and single-game rows into profile production', () => {
  const season = fullCourtSeasonProfileStats({
    playerId: 'p-season',
    displayName: 'Season Player',
    positions: ['PG'],
    teamId: 'lal',
    teamName: 'Lakers',
    games: 82,
    starts: 82,
    minutes: 2788,
    mpg: 34,
    ppg: 21.4,
    rpg: 4.8,
    apg: 6.1,
    spg: 1.5,
    bpg: 0.3,
    topg: 2.6,
    tpmPg: 2.2,
    fgPct: 0.47,
    tpPct: 0.38,
    ftPct: 0.81,
    tsPct: 0.58,
    points: 1755,
    rebounds: 394,
    offRebounds: 60,
    defRebounds: 334,
    assists: 500,
    steals: 123,
    blocks: 25,
    turnovers: 213,
    fouls: 180,
    fgm: 640,
    fga: 1362,
    tpm: 180,
    tpa: 474,
    ftm: 295,
    fta: 364,
    gameScorePg: 16.2,
  });
  expect(season.gamesPlayed).toBe(82);
  expect(season.points).toBe(21.4);
  expect(season.efgPct).toBeCloseTo((640 + 0.5 * 180) / 1362, 5);

  const game = fullCourtGameProfileStats({
    minutes: 30,
    points: 20,
    rebounds: { total: 5 },
    assists: 4,
    steals: 1,
    blocks: 1,
    turnovers: 2,
    fieldGoals: { made: 7, attempted: 12 },
    threes: { made: 2, attempted: 5 },
    freeThrows: { made: 4, attempted: 4 },
  } as Parameters<typeof fullCourtGameProfileStats>[0]);
  expect(game.gamesPlayed).toBe(1);
  expect(game.points).toBe(20);
  expect(game.fgPct).toBeCloseTo(7 / 12, 5);
  expect(game.efgPct).toBeCloseTo((7 + 0.5 * 2) / 12, 5);
  expect(game.tsPct).toBeGreaterThan(0);
});
