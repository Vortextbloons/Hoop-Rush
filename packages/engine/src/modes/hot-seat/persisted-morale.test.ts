import { describe, expect, test } from 'bun:test';
import {
  commandIdSchema,
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatPlayer,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import {
  advancePersistedMorale,
  applyHotSeatCommand,
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  isPersistedMoraleEnabled,
  moodAdjustedRatings,
  type HotSeatCommandEnvironment,
} from './index.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.500Z';
const USER_TEAM = franchiseIdSchema.parse('team-user');
const OPP_TEAM = franchiseIdSchema.parse('team-opp');
const ENV: HotSeatCommandEnvironment = {
  nowIso: NOW,
  profile: DEFAULT_ERA_SIM_PROFILE,
  context: createEngineContext(),
};

function buildLeague(persistedMorale = true, variant?: HotSeatState['variant']): HotSeatState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams = [
    {
      teamId: USER_TEAM,
      displayName: 'User Team',
      abbreviation: 'USR',
      conference: 'east' as const,
    },
    { teamId: OPP_TEAM, displayName: 'Opponent', abbreviation: 'OPP', conference: 'west' as const },
  ];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C'] as const;
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      const overall = team.teamId === USER_TEAM ? 88 - index * 2 : 80 - index;
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `${team.abbreviation} Player ${String(index)}`,
          teamId: team.teamId,
          age: 25 + (index % 5),
          primaryPosition: position,
          playablePositions: [position],
          overall,
          seed: seedSchema.parse(seedFromString(`persisted-morale-test:${playerId}`)),
          trajectorySeed: seedSchema.parse(seedFromString(`persisted-career:${playerId}`)),
          contract: {
            salaryDollars: 4_000_000 + overall * 100_000,
            yearsRemaining: 2,
            optionType: 'none',
            rookieScale: false,
            birdRights: index % 2 === 0,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createHotSeatState({
    runId: 'hot-seat-persisted-morale-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: USER_TEAM,
    clockYears: 4,
    teams,
    players,
    persistedMorale,
    ...(variant === undefined ? {} : { variant }),
  });
}

function seedMinutes(state: HotSeatState): void {
  state.season.playerStats = state.players.map((player) => {
    const userIndex = state.players
      .filter((entry) => entry.teamId === player.teamId)
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)
      .findIndex((entry) => entry.playerId === player.playerId);
    const mpg = Math.max(6, 34 - userIndex * 3);
    return {
      playerId: player.playerId,
      teamId: player.teamId,
      gamesPlayed: 20,
      starts: userIndex < 5 ? 20 : 0,
      seconds: Math.round(mpg * 60 * 20),
      points: 0,
      rebounds: 0,
      offRebounds: 0,
      assists: 0,
      steals: 0,
      blocks: 0,
      turnovers: 0,
      fouls: 0,
      fgm: 0,
      fga: 0,
      tpm: 0,
      tpa: 0,
      ftm: 0,
      fta: 0,
    };
  });
}

function pushGame(state: HotSeatState, index: number, userWins: boolean): void {
  state.season.games.push({
    gameId: `persisted-test-game-${String(index)}`,
    phase: 'regular',
    slot: index + 1,
    round: null,
    seriesId: null,
    gameOrdinal: null,
    dayOffset: index,
    homeTeamId: USER_TEAM,
    awayTeamId: OPP_TEAM,
    homePoints: userWins ? 112 : 92,
    awayPoints: userWins ? 100 : 118,
    overtimePeriods: 0,
  });
}

function starOf(state: HotSeatState): HotSeatPlayer {
  const star = state.players
    .filter((p) => p.teamId === USER_TEAM)
    .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
  if (star === undefined) throw new Error('persisted morale test: no user star');
  return star;
}

describe('persisted morale store', () => {
  test('every MyNBA variant starts with the store — universal franchise, not Hot-Seat-clock only', () => {
    for (const variant of ['hot-seat', 'franchise', 'historical', 'fantasy-draft'] as const) {
      const state = buildLeague(true, variant);
      expect(state.variant).toBe(variant);
      expect(state.persistedMorale).toBeDefined();
      expect(isPersistedMoraleEnabled(state)).toBe(true);
    }
  });
  test('new runs enable it; opt-out and legacy shapes stay derived-only and parse', () => {
    const enabled = buildLeague(true);
    expect(isPersistedMoraleEnabled(enabled)).toBe(true);
    expect(enabled.persistedMorale?.teamChemistry[String(USER_TEAM)]).toBe(62);

    const disabled = buildLeague(false);
    expect(isPersistedMoraleEnabled(disabled)).toBe(false);
    advancePersistedMorale(disabled);
    expect(starOf(disabled).persistedMood).toBeUndefined();

    const legacy = structuredClone(enabled);
    delete legacy.persistedMorale;
    for (const player of legacy.players) {
      delete player.persistedMood;
      delete player.demandStage;
      delete player.moodSeasonYear;
    }
    expect(hotSeatStateSchema.parse(legacy).persistedMorale).toBeUndefined();
    expect(hotSeatStateSchema.parse(enabled).persistedMorale).toBeDefined();
  });

  test('a losing slide drags the star mood down and escalates his stage; winning does the opposite', () => {
    const losing = buildLeague(true);
    seedMinutes(losing);
    for (let slot = 0; slot < 40; slot += 1) {
      pushGame(losing, slot, false);
      advancePersistedMorale(losing);
    }
    const losingStar = starOf(losing);
    expect(losingStar.persistedMood).toBeDefined();
    expect(losingStar.demandStage).not.toBe('content');

    const winning = buildLeague(true);
    seedMinutes(winning);
    for (let slot = 0; slot < 40; slot += 1) {
      pushGame(winning, slot, true);
      advancePersistedMorale(winning);
    }
    const winningStar = starOf(winning);
    expect(winningStar.persistedMood ?? 0).toBeGreaterThan(losingStar.persistedMood ?? 100);
    expect(winningStar.demandStage).toBe('content');
  });

  test('updates are deterministic for identical seeded inputs', () => {
    const run = (): { mood: number | undefined; stage: string | undefined } => {
      const state = buildLeague(true);
      seedMinutes(state);
      for (let slot = 0; slot < 25; slot += 1) {
        pushGame(state, slot, slot % 3 !== 0);
        advancePersistedMorale(state);
      }
      const star = starOf(state);
      return { mood: star.persistedMood, stage: star.demandStage };
    };
    expect(run()).toEqual(run());
  });

  test('mood teeth adjust sim ratings only when persistence is on', () => {
    const state = buildLeague(true);
    const star = starOf(state);
    expect(moodAdjustedRatings(state, star)).toBeUndefined();

    star.persistedMood = 12;
    const adjusted = moodAdjustedRatings(state, star);
    expect(adjusted).toBeDefined();
    if (adjusted === undefined) return;
    expect(adjusted.tendencies.isolationRate).toBeGreaterThan(star.tendencies.isolationRate);
    expect(adjusted.ratings.offensiveIq).toBeLessThan(star.detailedRatings.offensiveIq);

    star.persistedMood = 92;
    const lockedIn = moodAdjustedRatings(state, star);
    expect(lockedIn?.tendencies.passRate).toBeGreaterThan(star.tendencies.passRate);
    expect(lockedIn?.ratings.defensiveIq).toBeGreaterThanOrEqual(star.detailedRatings.defensiveIq);

    delete state.persistedMorale;
    expect(moodAdjustedRatings(state, star)).toBeUndefined();
  });

  test('the regular-season command advances persisted mood; opt-out runs stay untouched', () => {
    const enabled = buildLeague(true);
    const outcome = applyHotSeatCommand(
      enabled,
      {
        type: 'advance-hot-seat-regular',
        commandId: commandIdSchema.parse('cmd-persisted-1'),
        runId: enabled.runId,
        expectedRevision: enabled.revision,
        slots: 10,
      },
      ENV,
    );
    expect(outcome.result.status).toBe('accepted');
    const userPlayers = outcome.state.players.filter((p) => p.teamId === USER_TEAM);
    expect(userPlayers.some((p) => p.persistedMood !== undefined)).toBe(true);

    const disabled = buildLeague(false);
    const optedOut = applyHotSeatCommand(
      disabled,
      {
        type: 'advance-hot-seat-regular',
        commandId: commandIdSchema.parse('cmd-persisted-2'),
        runId: disabled.runId,
        expectedRevision: disabled.revision,
        slots: 10,
      },
      ENV,
    );
    expect(optedOut.result.status).toBe('accepted');
    expect(optedOut.state.players.every((p) => p.persistedMood === undefined)).toBe(true);
    expect(optedOut.state.persistedMorale).toBeUndefined();
  });
});
