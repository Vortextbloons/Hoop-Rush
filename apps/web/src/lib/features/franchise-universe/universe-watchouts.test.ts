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
    const health = (state.season.health[state.userTeamId] ??= { teamId: state.userTeamId, players: {}, trainingLoad: 20 });
    for (const player of userPlayers.slice(0, 3)) {
      health.players[player.playerId] = { injuryGamesRemaining: 20 } as never;
    }
    state.incomingTradeOffers.push({ offerId: 'offer-soon', status: 'pending', partnerTeamName: 'Rival GMs', expiresSlot: 41 } as never);
    const watchouts = watchoutsForRun(state);
    const ids = watchouts.map((watchout) => watchout.id);
    expect(ids).toContain('injury-crisis');
    expect(ids).toContain('long-injury');
    expect(ids).toContain('expiring-offers');
    const ranks = watchouts.map((watchout) => (watchout.severity === 'danger' ? 0 : watchout.severity === 'warning' ? 1 : 2));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(watchouts.find((watchout) => watchout.id === 'expiring-offers')?.severity).toBe('danger');
  });

  test('a gassed rotation pillar with games coming surfaces a rest decision', () => {
    const state = buildLeague();
    const star = state.players
      .filter((player) => player.teamId === state.userTeamId)
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
    if (star === undefined) throw new Error('missing user star');
    const health = (state.season.health[state.userTeamId] ??= { teamId: state.userTeamId, players: {}, trainingLoad: 20 });
    health.players[star.playerId] = { fatigue: 85 } as never;

    const watchouts = watchoutsForRun(state);
    const rest = watchouts.find((watchout) => watchout.id === 'rest-decision');
    expect(rest).toBeDefined();
    expect(rest?.title).toContain(star.displayName);
    expect(rest?.detail).toContain('games in the next 4 days');
  });

  test('second-apron payroll surfaces as the top danger', () => {
    const state = buildLeague();
    for (const player of state.players.filter((entry) => entry.teamId === state.userTeamId)) {
      player.contract.salaryDollars = 30_000_000;
    }
    const watchouts = watchoutsForRun(state);
    const apron = watchouts.find((watchout) => watchout.id === 'apron-risk');
    expect(apron).toBeDefined();
    expect(apron?.severity).toBe('danger');
    expect(apron?.title).toContain('Second-apron');
  });

  test('a star on expiring money and waiting option decisions surface in season and offseason', () => {
    const state = buildLeague();
    const star = state.players
      .filter((player) => player.teamId === state.userTeamId)
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
    if (star === undefined) throw new Error('missing user star');
    star.contract.yearsRemaining = 1;
    star.contract.rookieScale = false;

    let watchouts = watchoutsForRun(state);
    expect(watchouts.find((watchout) => watchout.id === 'expiring-star')?.title).toContain(star.displayName);

    state.offseason = {
      pendingOptions: [
        {
          playerId: star.playerId,
          displayName: star.displayName,
          teamId: state.userTeamId,
          optionType: 'team',
          salaryDollars: star.contract.salaryDollars,
          recommendation: 'Pick it up.',
        },
      ],
    } as never;
    watchouts = watchoutsForRun(state);
    const options = watchouts.find((watchout) => watchout.id === 'option-decisions');
    expect(options).toBeDefined();
    expect(options?.detail).toContain(star.displayName);
    expect(options?.detail).toContain('before free agency opens');
  });

  test('a head coach on the final year of his deal surfaces a coach-clock watch-out', () => {
    const state = buildLeague();
    state.franchiseSystems = {
      staff: {
        teams: [
          {
            teamId: state.userTeamId,
            staff: { 'head-coach': { displayName: 'Coach Test', quality: 72, salaryDollars: 6_000_000, yearsRemaining: 1 } },
          },
        ],
      },
    } as never;
    const watchouts = watchoutsForRun(state);
    const coach = watchouts.find((watchout) => watchout.id === 'coach-clock');
    expect(coach).toBeDefined();
    expect(coach?.severity).toBe('warning');
    expect(coach?.title).toContain('Coach Test');
    expect(coach?.detail).toContain('staff desk');
  });

  test('a protected first owed away and a full roster both surface', () => {
    const state = buildLeague();
    const rivalTeam = state.teams.find((team) => team.teamId !== state.userTeamId);
    if (rivalTeam === undefined) throw new Error('missing rival team');
    state.draftAssets.push({
      pickId: 'owed-first-2028',
      kind: 'pick',
      round: 1,
      draftYear: 2028,
      protection: 'top-3',
      ownerTeamId: rivalTeam.teamId,
      originalTeamId: state.userTeamId,
    } as never);
    const base = state.players.find((player) => player.teamId === state.userTeamId);
    if (base === undefined) throw new Error('missing user player');
    for (let index = 0; index < 5; index += 1) {
      state.players.push({
        ...base,
        playerId: playerIdSchema.parse(`extra-user-${String(index)}`),
        displayName: `Extra User ${String(index)}`,
      } as never);
    }

    const watchouts = watchoutsForRun(state);
    const owed = watchouts.find((watchout) => watchout.id === 'protected-pick');
    expect(owed?.severity).toBe('note');
    expect(owed?.title).toContain('2028');
    expect(owed?.detail).toContain('Top-3 protected');
    const crunch = watchouts.find((watchout) => watchout.id === 'roster-crunch');
    expect(crunch?.severity).toBe('warning');
    expect(crunch?.detail).toContain('15 standard slots');
  });
});
