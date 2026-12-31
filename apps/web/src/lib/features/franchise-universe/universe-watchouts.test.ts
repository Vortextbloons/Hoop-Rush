import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  seasonKeySchema,
  type Seed,
} from '@hoop-rush/data-contracts';
import { createSyntheticUniversePlayer, createUniverseBaseState } from '@hoop-rush/engine';
import { watchoutsForRun } from './universe-watchouts.js';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`universe-watchouts-test:${label}`));
}

function buildLeague() {
  const teamIds = ['team-00', 'team-01', 'team-02', 'team-03'] as const;
  const teams = teamIds.map((teamId, index) => ({
    teamId: franchiseIdSchema.parse(teamId),
    displayName: `Team ${String(index)}`,
    abbreviation: `T${String(index)}`,
    conference: index < 2 ? ('east' as const) : ('west' as const),
  }));
  const players = teams.flatMap((team, teamIndex) =>
    Array.from({ length: 10 }, (_, playerIndex) => {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(playerIndex)}`);
      const primary = POSITIONS[playerIndex % POSITIONS.length] ?? 'SF';
      return createSyntheticUniversePlayer({
        playerId,
        playerVersionId: playerVersionId(playerId, team.teamId, 'universe', '2026-27'),
        displayName: `Team ${String(teamIndex)} Player ${String(playerIndex)}`,
        teamId: team.teamId,
        age: 24 + (playerIndex % 6),
        primaryPosition: primary,
        playablePositions: [primary],
        overall: 70 + ((teamIndex * 3 + playerIndex) % 14),
        seed: testSeed(`profile:${playerId}`),
        trajectorySeed: testSeed(`career:${playerId}`),
        contract: {
          salaryDollars: 4_000_000,
          yearsRemaining: 2,
          optionType: 'none',
          rookieScale: false,
          birdRights: true,
          signedSeasonKey: seasonKeySchema.parse('2026-27'),
        },
        isRookie: false,
        draftYear: null,
      });
    }),
  );
  const state = createUniverseBaseState({
    runId: 'universe-watchouts-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear: 2026,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    teams,
    players,
  });
  state.season.completedRegularSlots = 40;
  for (const player of state.players) player.starPatience = 80;
  return state;
}

describe('watchoutsForRun', () => {
  test('a settled league flags nothing', () => {
    const state = buildLeague();
    expect(watchoutsForRun(state)).toEqual([]);
  });

  test('a fracturing star surfaces as the top danger', () => {
    const state = buildLeague();
    const star = state.players
      .filter((player) => player.teamId === state.userTeamId)
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
    if (star === undefined) throw new Error('missing user star');
    star.starPatience = 28;
    const watchouts = watchoutsForRun(state);
    expect(watchouts[0]?.id).toBe('star-patience');
    expect(watchouts[0]?.severity).toBe('danger');
    expect(watchouts[0]?.title).toContain(star.displayName);
  });

  test('injury crisis, long absence, and expiring offers rank by severity', () => {
    const state = buildLeague();
    const userPlayers = state.players.filter((player) => player.teamId === state.userTeamId);
    const health = (state.season.health[state.userTeamId] ??= {
      teamId: state.userTeamId,
      players: {},
      trainingLoad: 20,
    });
    for (const player of userPlayers.slice(0, 3)) {
      health.players[player.playerId] = { injuryGamesRemaining: 20 } as never;
    }
    state.incomingTradeOffers.push({
      offerId: 'offer-soon',
      status: 'pending',
      partnerTeamName: 'Rival GMs',
      expiresSlot: 41,
    } as never);
    const watchouts = watchoutsForRun(state);
    const ids = watchouts.map((watchout) => watchout.id);
    expect(ids).toContain('injury-crisis');
    expect(ids).toContain('long-injury');
    expect(ids).toContain('expiring-offers');
    const ranks = watchouts.map((watchout) =>
      watchout.severity === 'danger' ? 0 : watchout.severity === 'warning' ? 1 : 2,
    );
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(watchouts.find((watchout) => watchout.id === 'expiring-offers')?.severity).toBe(
      'danger',
    );
  });
});
