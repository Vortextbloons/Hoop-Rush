import { describe, expect, it } from 'bun:test';
import {
  FULL_COURT_HEALTH_PROFILE_VERSION,
  FULL_COURT_HEALTH_VERSION,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  fullCourtHealthProfileSetSchema,
  fullCourtTeamHealthSchema,
  type FullCourtHealthProfileSet,
  type FullCourtTeamHealth,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import { fullCourtGameDigest } from '../full-court/game.ts';
import { fullCourtTestRoster, fullCourtTestSeed } from '../full-court/game-test-support.ts';
import {
  simulateHoopLegacyFixture,
  type HoopLegacyFixtureInput,
  type HoopLegacyTeamInput,
} from './game.ts';
import {
  carryHoopLegacyTeamHealth,
  HOOP_LEGACY_POSTSEASON_START_DAY,
  HOOP_LEGACY_PLAYOFF_GAME_SPACING_DAYS,
  HOOP_LEGACY_SEASON_CALENDAR_DAYS,
  hoopLegacyAvailabilityForDay,
  hoopLegacyPlayoffFutureGameDays,
  hoopLegacyFutureGameDays,
  hoopLegacyRebaseCarriedSeasonHealth,
  hoopLegacyRebaseRegularSeasonHealth,
  hoopLegacyPlayoffDayOffset,
  hoopLegacyRegularSeasonDayOffset,
  hoopLegacySeasonDayBase,
  prepareHoopLegacyTeamHealth,
  simulateHoopLegacyHealthFixture,
  simulateRecordedHoopLegacyHealthFixture,
  type HoopLegacyHealthFixtureOptions,
  type HoopLegacyHealthRecordedOutcome,
  type HoopLegacyHealthResultOutcome,
} from './health.ts';

const context = createEngineContext();

const homeRoster = fullCourtTestRoster('legacy-health-home', 8, (index) => ({
  rating: 82 - index,
  minutesPerGame: 30,
}));
const awayRoster = fullCourtTestRoster('legacy-health-away', 8, (index) => ({
  rating: 80 - index,
  minutesPerGame: 30,
}));

function fixtureInput(input: {
  readonly fixtureId: string;
  readonly gameNumber: number;
  readonly homeRoster?: readonly SimulationPlayer[];
  readonly awayRoster?: readonly SimulationPlayer[];
  readonly home?: Partial<HoopLegacyTeamInput>;
  readonly away?: Partial<HoopLegacyTeamInput>;
}): HoopLegacyFixtureInput {
  return {
    schemaVersion: 1,
    runSeed: fullCourtTestSeed('hoop-legacy-health'),
    fixtureId: input.fixtureId,
    gameNumber: input.gameNumber,
    dataVersion: 'data-v1',
    profile: DEFAULT_ERA_SIM_PROFILE,
    home: {
      teamId: 'home',
      displayName: 'Home',
      roster: input.homeRoster ?? homeRoster,
      ...input.home,
    },
    away: {
      teamId: 'away',
      displayName: 'Away',
      roster: input.awayRoster ?? awayRoster,
      ...input.away,
    },
  };
}

function healthProfiles(input: {
  readonly players: readonly SimulationPlayer[];
  readonly rateOf?: (player: SimulationPlayer) => number;
  readonly durationCounts?: readonly [number, number, number, number];
  readonly fallback?: boolean;
}): FullCourtHealthProfileSet {
  const rateOf = input.rateOf ?? (() => 0);
  const records: Record<string, unknown> = {};
  for (const player of input.players) {
    if (player.playerVersionId === undefined) throw new Error('Missing test player version');
    records[player.playerVersionId] = {
      cohortId: 'test-cohort',
      episodesPer10kAppearances: rateOf(player),
      playerEvidence: { source: 'population' },
    };
  }
  const durationCounts = input.durationCounts ?? ([1, 0, 0, 0] as const);
  return fullCourtHealthProfileSetSchema.parse({
    version: FULL_COURT_HEALTH_PROFILE_VERSION,
    catalogHash: 'a'.repeat(64),
    evidenceHash: 'b'.repeat(64),
    cohorts: {
      'test-cohort': { observedAppearances: 1_000, durationCounts: [...durationCounts] },
      ...(input.fallback === true
        ? { 'all-players': { observedAppearances: 1, durationCounts: [...durationCounts] } }
        : {}),
    },
    players: records,
  });
}

function teamHealth(input: {
  readonly teamId: string;
  readonly throughDay: number;
  readonly injuries: Readonly<Record<string, number>>;
}): FullCourtTeamHealth {
  return fullCourtTeamHealthSchema.parse({
    version: FULL_COURT_HEALTH_VERSION,
    teamId: input.teamId,
    throughDay: input.throughDay,
    players: Object.fromEntries(
      Object.entries(input.injuries).map(([playerId, availableFromDay]) => [
        playerId,
        { loadBasisPoints: 0, availableFromDay },
      ]),
    ),
  });
}

function played<T extends HoopLegacyHealthResultOutcome | HoopLegacyHealthRecordedOutcome>(
  outcome: T,
): Extract<T, { kind: 'played' }> {
  if (outcome.kind !== 'played') throw new Error('Expected a played fixture');
  return outcome as Extract<T, { kind: 'played' }>;
}

describe('hoop legacy injuries and recovery', () => {
  it('recovers fatigue across the two or three days between shared slates', () => {
    const target = homeRoster[0];
    if (target === undefined) throw new Error('Missing target player');
    const input = fixtureInput({ fixtureId: 'hl-health-recovery', gameNumber: 1 });
    const previous = fullCourtTeamHealthSchema.parse({
      version: FULL_COURT_HEALTH_VERSION,
      teamId: 'home',
      throughDay: hoopLegacyRegularSeasonDayOffset(1, 0),
      players: {
        [target.playerId]: {
          loadBasisPoints: 8_000,
          availableFromDay: null,
          recentLoads: [{ day: hoopLegacyRegularSeasonDayOffset(1, 0), loadBasisPoints: 8_000 }],
        },
      },
    });
    const nextDay = hoopLegacyRegularSeasonDayOffset(1, 15);
    expect(nextDay - previous.throughDay).toBe(2);
    const prepared = prepareHoopLegacyTeamHealth({
      team: input.home,
      dayOffset: nextDay,
      previous,
    });
    expect(prepared.health.players[target.playerId]?.loadBasisPoints).toBe(1_000);
    expect(prepared.health.throughDay).toBe(nextDay);
  });

  it('injures a seeded player, keeps them out for the calendar absence, then returns them', () => {
    const target = homeRoster[2];
    if (target === undefined) throw new Error('Missing target player');
    const profiles = healthProfiles({
      players: homeRoster,
      rateOf: (player) => (player.playerId === target.playerId ? 100_000 : 0),
    });
    const futureDays = [1, 2, 3, 4, 5, 6];
    const openerInput = fixtureInput({ fixtureId: 'hl-health-opener', gameNumber: 1 });
    const opener = played(
      simulateHoopLegacyHealthFixture(openerInput, context, {
        dayOffset: 0,
        injuryProfiles: profiles,
        futureGameDays: { home: futureDays, away: futureDays },
      }),
    );

    expect(opener.injuries).toHaveLength(1);
    const injury = opener.injuries[0];
    if (injury === undefined) throw new Error('Missing injury event');
    expect(injury.playerId).toBe(target.playerId);
    expect(injury.onsetDay).toBe(0);
    expect(injury.gamesMissed).toBe(1);
    expect(injury.availableFromDay).toBe(2);
    expect(injury.projected).toBe(false);
    expect(opener.health.home.players[target.playerId]?.availableFromDay).toBe(2);
    expect(fullCourtTeamHealthSchema.parse(opener.health.home)).toEqual(opener.health.home);
    const preview = hoopLegacyAvailabilityForDay(openerInput.home, 1, opener.health.home);
    expect(preview.find((entry) => entry.playerId === target.playerId)).toMatchObject({
      available: false,
      reason: 'injury',
    });

    const missed = played(
      simulateHoopLegacyHealthFixture(
        fixtureInput({ fixtureId: 'hl-health-missed', gameNumber: 2 }),
        context,
        {
          dayOffset: 1,
          health: { home: opener.health.home, away: opener.health.away },
          injuryProfiles: profiles,
          futureGameDays: { home: [2, 3, 4, 5, 6], away: [2, 3, 4, 5, 6] },
        },
      ),
    );
    expect(missed.homeGameDay.inactivePlayerIds).toContain(target.playerId);
    expect(missed.homeGameDay.players.map((player) => player.playerId)).not.toContain(
      target.playerId,
    );
    const missedAvailability = missed.availability.home.find(
      (entry) => entry.playerId === target.playerId,
    );
    expect(missedAvailability).toMatchObject({ available: false, reason: 'injury' });
    expect(missed.health.home.players[target.playerId]?.availableFromDay).toBe(2);

    const returned = played(
      simulateHoopLegacyHealthFixture(
        fixtureInput({ fixtureId: 'hl-health-returned', gameNumber: 3 }),
        context,
        {
          dayOffset: 2,
          health: { home: missed.health.home, away: missed.health.away },
          futureGameDays: { home: [3, 4, 5, 6], away: [3, 4, 5, 6] },
        },
      ),
    );
    expect(returned.homeGameDay.players.map((player) => player.playerId)).toContain(
      target.playerId,
    );
    expect(
      returned.availability.home.find((entry) => entry.playerId === target.playerId)?.available,
    ).toBe(true);
    expect(returned.health.home.players[target.playerId]?.availableFromDay ?? null).toBeNull();
    expect(returned.injuries).toEqual([]);
  });

  it('projects an absence past the supplied calendar with bounded games missed', () => {
    const target = homeRoster[0];
    if (target === undefined) throw new Error('Missing target player');
    const profiles = healthProfiles({
      players: homeRoster,
      rateOf: (player) => (player.playerId === target.playerId ? 100_000 : 0),
      durationCounts: [0, 1, 0, 0],
    });
    const outcome = played(
      simulateHoopLegacyHealthFixture(
        fixtureInput({ fixtureId: 'hl-health-projected', gameNumber: 1 }),
        context,
        {
          dayOffset: 0,
          injuryProfiles: profiles,
          futureGameDays: { home: [2], away: [2] },
        },
      ),
    );
    const injury = outcome.injuries[0];
    if (injury === undefined) throw new Error('Missing injury event');
    expect(injury.gamesMissed).toBeGreaterThanOrEqual(2);
    expect(injury.gamesMissed).toBeLessThanOrEqual(3);
    expect(injury.projected).toBe(true);
    expect(injury.availableFromDay).toBeGreaterThan(2);
  });

  it('projects playoff absences against the same series and bracket calendar', () => {
    const target = homeRoster[0];
    if (target === undefined) throw new Error('Missing target player');
    const profiles = healthProfiles({
      players: homeRoster,
      rateOf: (player) => (player.playerId === target.playerId ? 100_000 : 0),
      durationCounts: [0, 1, 0, 0],
    });
    const dayOffset = hoopLegacyPlayoffDayOffset(1, 1, 3);
    const futureGameDays = hoopLegacyPlayoffFutureGameDays(1, 1, 3);
    const outcome = played(
      simulateHoopLegacyHealthFixture(
        fixtureInput({ fixtureId: 'hl-health-playoff-projection', gameNumber: 1 }),
        context,
        {
          dayOffset,
          injuryProfiles: profiles,
          futureGameDays: { home: futureGameDays, away: futureGameDays },
        },
      ),
    );
    const injury = outcome.injuries.find((event) => event.playerId === target.playerId);
    if (injury === undefined) throw new Error('Missing playoff injury event');
    const missedThrough = futureGameDays[injury.gamesMissed - 1];
    if (missedThrough === undefined) throw new Error('Missing playoff return fixture');
    expect(injury.gamesMissed).toBeGreaterThanOrEqual(2);
    expect(injury.gamesMissed).toBeLessThanOrEqual(3);
    expect(injury.onsetDay).toBe(dayOffset);
    expect(injury.projected).toBe(false);
    expect(injury.availableFromDay).toBe(missedThrough + 1);
  });

  it('uses the packaged population cohort for generated players', () => {
    const profiles = healthProfiles({
      players: [],
      fallback: true,
    });
    const outcome = played(
      simulateHoopLegacyHealthFixture(
        fixtureInput({
          fixtureId: 'hl-health-generated',
          gameNumber: 1,
          homeRoster: fullCourtTestRoster('hl-generated', 6),
          awayRoster: fullCourtTestRoster('hl-generated-away', 6),
        }),
        context,
        {
          dayOffset: 0,
          injuryProfiles: profiles,
          futureGameDays: { home: [1, 2, 3], away: [1, 2, 3] },
        },
      ),
    );
    expect(outcome.injuries.length).toBe(
      outcome.homeGameDay.players.length + outcome.awayGameDay.players.length,
    );
    expect(outcome.injuries.every((event) => event.cohortId === 'all-players')).toBe(true);
    for (const event of outcome.injuries.filter((injury) => injury.teamId === 'home')) {
      expect(event.gamesMissed).toBe(1);
      expect(event.availableFromDay).toBe(2);
      expect(outcome.health.home.players[event.playerId]?.availableFromDay).toBe(2);
    }
  });

  it('dresses five available players before declaring a forfeit', () => {
    const [first, second] = homeRoster;
    if (first === undefined || second === undefined) throw new Error('Missing test players');
    const oneOut = played(
      simulateHoopLegacyHealthFixture(
        fixtureInput({
          fixtureId: 'hl-health-five',
          gameNumber: 1,
          homeRoster: homeRoster.slice(0, 6),
        }),
        context,
        {
          dayOffset: 2,
          health: {
            home: teamHealth({
              teamId: 'home',
              throughDay: 0,
              injuries: { [first.playerId]: 5 },
            }),
          },
        },
      ),
    );
    expect(oneOut.homeGameDay.players).toHaveLength(5);
    expect(oneOut.homeGameDay.inactivePlayerIds).toContain(first.playerId);

    const forfeited = simulateHoopLegacyHealthFixture(
      fixtureInput({
        fixtureId: 'hl-health-forfeit',
        gameNumber: 2,
        homeRoster: homeRoster.slice(0, 6),
      }),
      context,
      {
        dayOffset: 2,
        health: {
          home: teamHealth({
            teamId: 'home',
            throughDay: 0,
            injuries: { [first.playerId]: 5, [second.playerId]: 5 },
          }),
        },
      },
    );
    expect(forfeited.kind).toBe('forfeit');
    if (forfeited.kind !== 'forfeit') throw new Error('Expected a forfeit');
    expect(forfeited.sides).toEqual(['home']);
    expect(forfeited.winner).toBe('away');
    expect(forfeited.health.home.throughDay).toBe(2);
    expect(
      forfeited.availability.home.find((entry) => entry.playerId === first.playerId),
    ).toMatchObject({ available: false, reason: 'injury' });

    const bothShort = simulateHoopLegacyHealthFixture(
      fixtureInput({
        fixtureId: 'hl-health-forfeit-both',
        gameNumber: 3,
        homeRoster: homeRoster.slice(0, 6),
        awayRoster: awayRoster.slice(0, 6),
      }),
      context,
      {
        dayOffset: 2,
        health: {
          home: teamHealth({
            teamId: 'home',
            throughDay: 0,
            injuries: { [first.playerId]: 5, [second.playerId]: 5 },
          }),
          away: teamHealth({
            teamId: 'away',
            throughDay: 0,
            injuries: {
              [awayRoster[0]?.playerId ?? '']: 5,
              [awayRoster[1]?.playerId ?? '']: 5,
            },
          }),
        },
      },
    );
    expect(bothShort.kind).toBe('forfeit');
    if (bothShort.kind !== 'forfeit') throw new Error('Expected a two-sided forfeit');
    expect(bothShort.sides).toEqual(['home', 'away']);
    expect(bothShort.winner).toBeNull();
  });

  it('keeps the controlled athlete role when healthy and excludes them when injured', () => {
    const athlete = homeRoster[0];
    if (athlete === undefined) throw new Error('Missing controlled athlete');
    const role = { assignment: 'starter', minutesPerGame: 34 } as const;
    const activePlayerIds = homeRoster.slice(0, 8).map((player) => player.playerId);
    const healthy = played(
      simulateHoopLegacyHealthFixture(
        fixtureInput({
          fixtureId: 'hl-health-role',
          gameNumber: 1,
          home: {
            activePlayerIds,
            controlledAthlete: { playerId: athlete.playerId, approach: 'scoring-load', role },
          },
        }),
        context,
        { dayOffset: 0 },
      ),
    );
    expect(healthy.approaches?.home).toMatchObject({
      playerId: athlete.playerId,
      applied: true,
      requestedMinutes: 34,
    });
    const line = healthy.result.home.players.find((player) => player.playerId === athlete.playerId);
    expect(line?.seconds ?? 0).toBeGreaterThan(34 * 60 * 0.8);

    const injured = simulateHoopLegacyHealthFixture(
      fixtureInput({
        fixtureId: 'hl-health-role-injured',
        gameNumber: 2,
        home: {
          activePlayerIds,
          controlledAthlete: { playerId: athlete.playerId, approach: 'scoring-load', role },
        },
      }),
      context,
      {
        dayOffset: 2,
        health: {
          home: teamHealth({
            teamId: 'home',
            throughDay: 0,
            injuries: { [athlete.playerId]: 5 },
          }),
        },
      },
    );
    expect(injured.kind).toBe('played');
    if (injured.kind !== 'played') throw new Error('Expected a played fixture');
    expect(injured.approaches?.home).toMatchObject({
      playerId: athlete.playerId,
      applied: false,
      note: 'not-dressed',
    });
    expect(injured.result.home.players.map((player) => player.playerId)).not.toContain(
      athlete.playerId,
    );
  });
});

describe('hoop legacy health determinism', () => {
  it('leaves no-health callers unchanged', () => {
    const input = fixtureInput({ fixtureId: 'hl-health-baseline', gameNumber: 1 });
    const baseline = simulateHoopLegacyFixture(input, context);
    const outcome = played(simulateHoopLegacyHealthFixture(input, context, { dayOffset: 0 }));
    expect(fullCourtGameDigest(outcome.result)).toBe(fullCourtGameDigest(baseline.result));
    expect(outcome.homeGameDay.players.map((player) => player.playerId)).toEqual(
      baseline.homeGameDay.players.map((player) => player.playerId),
    );
    expect(outcome.health.home.throughDay).toBe(0);
  });

  it('matches watched and fast paths with injuries and recovery', () => {
    const input = fixtureInput({ fixtureId: 'hl-health-parity', gameNumber: 1 });
    const profiles = healthProfiles({
      players: [...homeRoster, ...awayRoster],
      rateOf: () => 100_000,
      durationCounts: [1, 1, 1, 0],
    });
    const options: HoopLegacyHealthFixtureOptions = {
      dayOffset: 0,
      injuryProfiles: profiles,
      futureGameDays: { home: [1, 2, 3, 4], away: [1, 2, 3, 4] },
    };
    const first = played(simulateHoopLegacyHealthFixture(input, context, options));
    const second = played(simulateHoopLegacyHealthFixture(input, context, options));
    const recorded = played(simulateRecordedHoopLegacyHealthFixture(input, context, options));

    expect(first.injuries.length).toBeGreaterThan(0);
    expect(fullCourtGameDigest(second.result)).toBe(fullCourtGameDigest(first.result));
    expect(second.health).toEqual(first.health);
    expect(second.injuries).toEqual(first.injuries);
    expect(fullCourtGameDigest(recorded.result)).toBe(fullCourtGameDigest(first.result));
    expect(recorded.health).toEqual(first.health);
    expect(recorded.injuries).toEqual(first.injuries);
    expect(recorded.seed).toBe(first.seed);
    expect(recorded.homeGameDay.players.map((player) => player.playerId)).toEqual(
      first.homeGameDay.players.map((player) => player.playerId),
    );
    expect(recorded.approaches).toEqual(first.approaches);
    expect(recorded.tape.length).toBeGreaterThan(0);
  });

  it('maps shared regular slates and playoff series onto realistic monotonic calendar days', () => {
    const seasonOneBase = hoopLegacySeasonDayBase(1);
    const seasonTwoBase = hoopLegacySeasonDayBase(2);
    const lastRegular = hoopLegacyRegularSeasonDayOffset(1, HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1);
    const regularSlateDays = Array.from({ length: 82 }, (_, slot) =>
      hoopLegacyRegularSeasonDayOffset(1, slot * 15),
    );
    const firstPlayoff = hoopLegacyPlayoffDayOffset(1, 1, 1);
    const lastPlayoff = hoopLegacyPlayoffDayOffset(1, 4, 7);
    expect(seasonOneBase).toBe(0);
    expect(hoopLegacyRegularSeasonDayOffset(1, 14)).toBe(hoopLegacyRegularSeasonDayOffset(1, 0));
    expect(new Set(regularSlateDays).size).toBe(82);
    expect(regularSlateDays[0]).toBe(0);
    expect(lastRegular).toBe(179);
    expect(
      regularSlateDays.slice(1).every((day, index) => {
        const previous = regularSlateDays[index];
        return previous !== undefined && day - previous >= 2 && day - previous <= 3;
      }),
    ).toBe(true);
    expect(firstPlayoff).toBe(HOOP_LEGACY_POSTSEASON_START_DAY);
    expect(firstPlayoff - lastRegular).toBe(5);
    for (let round = 1; round < 4; round += 1) {
      const roundDays = Array.from({ length: 7 }, (_, index) =>
        hoopLegacyPlayoffDayOffset(1, round, index + 1),
      );
      expect(
        roundDays
          .slice(1)
          .every(
            (day, index) =>
              day - (roundDays[index] ?? day) === HOOP_LEGACY_PLAYOFF_GAME_SPACING_DAYS,
          ),
      ).toBe(true);
      expect(hoopLegacyPlayoffDayOffset(1, round + 1, 1)).toBeGreaterThan(
        hoopLegacyPlayoffDayOffset(1, round, 7),
      );
    }
    const playoffFutureDays = hoopLegacyPlayoffFutureGameDays(1, 2, 4);
    expect(playoffFutureDays.slice(0, 3)).toEqual([
      hoopLegacyPlayoffDayOffset(1, 2, 5),
      hoopLegacyPlayoffDayOffset(1, 2, 6),
      hoopLegacyPlayoffDayOffset(1, 2, 7),
    ]);
    expect(playoffFutureDays.at(-1)).toBe(hoopLegacyPlayoffDayOffset(1, 4, 7));
    expect(
      playoffFutureDays.every(
        (day, index) => index === 0 || day > (playoffFutureDays[index - 1] ?? day),
      ),
    ).toBe(true);
    expect(lastPlayoff).toBeLessThan(seasonTwoBase);
    expect(hoopLegacyRegularSeasonDayOffset(2, 0)).toBe(seasonTwoBase);
    expect(seasonTwoBase).toBeGreaterThan(lastPlayoff);
    expect(seasonTwoBase - lastPlayoff - 1).toBe(96);
    expect(HOOP_LEGACY_SEASON_CALENDAR_DAYS).toBe(365);
  });

  it('rebases existing regular-season health rows without changing their schema', () => {
    const playerId = homeRoster[0]?.playerId;
    if (playerId === undefined) throw new Error('Missing test player');
    const legacy = fullCourtTeamHealthSchema.parse({
      version: FULL_COURT_HEALTH_VERSION,
      teamId: 'home',
      throughDay: 31,
      players: {
        [playerId]: {
          loadBasisPoints: 4_000,
          availableFromDay: 47,
          recentLoads: [{ day: 31, loadBasisPoints: 4_000 }],
        },
      },
    });
    const rebased = hoopLegacyRebaseRegularSeasonHealth(legacy, 1, 31);
    expect(rebased.throughDay).toBe(hoopLegacyRegularSeasonDayOffset(1, 31));
    expect(rebased.players[playerId]?.recentLoads?.[0]?.day).toBe(
      hoopLegacyRegularSeasonDayOffset(1, 31),
    );
    expect(rebased.players[playerId]?.availableFromDay).toBe(
      hoopLegacyRegularSeasonDayOffset(1, 46) + 1,
    );
    expect(fullCourtTeamHealthSchema.parse(rebased)).toEqual(rebased);
  });

  it('rebases an opener injury even though the old and new opener day are both zero', () => {
    const playerId = homeRoster[0]?.playerId;
    if (playerId === undefined) throw new Error('Missing test player');
    const legacy = fullCourtTeamHealthSchema.parse({
      version: FULL_COURT_HEALTH_VERSION,
      teamId: 'home',
      throughDay: 0,
      players: {
        [playerId]: {
          loadBasisPoints: 4_000,
          availableFromDay: 30,
          recentLoads: [{ day: 0, loadBasisPoints: 4_000 }],
        },
      },
    });
    expect(
      hoopLegacyRebaseRegularSeasonHealth(legacy, 1, 0).players[playerId]?.availableFromDay,
    ).toBe(hoopLegacyRegularSeasonDayOffset(1, 29) + 1);
    const current = fullCourtTeamHealthSchema.parse({
      ...legacy,
      players: {
        [playerId]: { ...legacy.players[playerId], availableFromDay: 3 },
      },
    });
    expect(
      hoopLegacyRebaseRegularSeasonHealth(current, 1, 0).players[playerId]?.availableFromDay,
    ).toBe(3);
  });

  it('rebases V1 carried injuries at rollover and drops injuries that expired before the new season', () => {
    const playerId = homeRoster[0]?.playerId;
    if (playerId === undefined) throw new Error('Missing test player');
    const legacyCarry = fullCourtTeamHealthSchema.parse({
      version: FULL_COURT_HEALTH_VERSION,
      teamId: 'home',
      throughDay: 1_349,
      players: {
        [playerId]: { loadBasisPoints: 0, availableFromDay: 1_355 },
      },
    });
    expect(hoopLegacyRebaseCarriedSeasonHealth(legacyCarry, 2)).toEqual(
      fullCourtTeamHealthSchema.parse({
        version: FULL_COURT_HEALTH_VERSION,
        teamId: 'home',
        throughDay: 364,
        players: { [playerId]: { loadBasisPoints: 0, availableFromDay: 370 } },
      }),
    );
    const expired = fullCourtTeamHealthSchema.parse({
      ...legacyCarry,
      players: { [playerId]: { loadBasisPoints: 0, availableFromDay: 1_350 } },
    });
    expect(hoopLegacyRebaseCarriedSeasonHealth(expired, 2)).toBeNull();
  });

  it('carries only the post-rollover remainder from a completed V1 season', () => {
    const playerId = homeRoster[0]?.playerId;
    if (playerId === undefined) throw new Error('Missing test player');
    const legacyHealth = fullCourtTeamHealthSchema.parse({
      version: FULL_COURT_HEALTH_VERSION,
      teamId: 'home',
      throughDay: 1_240,
      players: {
        [playerId]: {
          loadBasisPoints: 8_000,
          availableFromDay: 1_355,
          recentLoads: [{ day: 1_240, loadBasisPoints: 8_000 }],
        },
      },
    });
    expect(
      carryHoopLegacyTeamHealth({
        previous: { home: legacyHealth },
        teams: [{ franchiseId: 'away', playerIds: [playerId] }],
        nextDayOffset: HOOP_LEGACY_SEASON_CALENDAR_DAYS,
      }),
    ).toEqual({
      away: fullCourtTeamHealthSchema.parse({
        version: FULL_COURT_HEALTH_VERSION,
        teamId: 'away',
        throughDay: HOOP_LEGACY_SEASON_CALENDAR_DAYS - 1,
        players: { [playerId]: { loadBasisPoints: 0, availableFromDay: 370 } },
      }),
    });
  });

  it('carries a still-active injury by player identity and resets offseason fatigue', () => {
    const injured = homeRoster[0];
    if (injured === undefined) throw new Error('Missing injured player');
    const carried = carryHoopLegacyTeamHealth({
      previous: {
        home: fullCourtTeamHealthSchema.parse({
          version: FULL_COURT_HEALTH_VERSION,
          teamId: 'home',
          throughDay: 120,
          players: {
            [injured.playerId]: {
              loadBasisPoints: 8_000,
              cumulativeLoadBasisPoints: 900,
              availableFromDay: 150,
              recentLoads: [{ day: 120, loadBasisPoints: 8_000 }],
            },
          },
        }),
      },
      teams: [{ franchiseId: 'away', playerIds: [injured.playerId] }],
      nextDayOffset: 140,
    });
    expect(carried.away).toEqual(
      fullCourtTeamHealthSchema.parse({
        version: FULL_COURT_HEALTH_VERSION,
        teamId: 'away',
        throughDay: 139,
        players: {
          [injured.playerId]: { loadBasisPoints: 0, availableFromDay: 150 },
        },
      }),
    );
    expect(carried.home).toBeUndefined();
    expect(
      carryHoopLegacyTeamHealth({
        previous: {
          home: fullCourtTeamHealthSchema.parse({
            version: FULL_COURT_HEALTH_VERSION,
            teamId: 'home',
            throughDay: 120,
            players: {
              [injured.playerId]: { loadBasisPoints: 8_000, availableFromDay: 130 },
            },
          }),
        },
        teams: [{ franchiseId: 'home', playerIds: [injured.playerId] }],
        nextDayOffset: 140,
      }),
    ).toEqual({});
  });

  it('derives a team calendar strictly after the completed fixture', () => {
    const fixtures = [
      { fixtureId: 'f-0', scheduleOrder: 0, homeFranchiseId: 'home', awayFranchiseId: 'b' },
      { fixtureId: 'f-1', scheduleOrder: 1, homeFranchiseId: 'b', awayFranchiseId: 'away' },
      { fixtureId: 'f-2', scheduleOrder: 2, homeFranchiseId: 'home', awayFranchiseId: 'away' },
      { fixtureId: 'f-3', scheduleOrder: 3, homeFranchiseId: 'c', awayFranchiseId: 'home' },
    ];
    expect(hoopLegacyFutureGameDays(fixtures, 'home', 0)).toEqual([2, 3]);
    expect(hoopLegacyFutureGameDays(fixtures, 'home', 2)).toEqual([3]);
    expect(() => hoopLegacyFutureGameDays(fixtures, 'home', 3)).not.toThrow();
    expect(() =>
      hoopLegacyFutureGameDays(
        [
          ...fixtures,
          { fixtureId: 'f-4', scheduleOrder: 3, homeFranchiseId: 'home', awayFranchiseId: 'd' },
        ],
        'home',
        0,
      ),
    ).toThrow('increasing');
  });
});
