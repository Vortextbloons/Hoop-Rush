import { describe, expect, it } from 'bun:test';
import { type HoopLegacyCareerRole, type SimulationPlayer } from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import { fullCourtGameDigest, type FullCourtGameResult } from '../full-court/game.ts';
import { fullCourtTestRoster, fullCourtTestSeed } from '../full-court/game-test-support.ts';
import {
  applyHoopLegacyApproach,
  careerGamePlayer,
  hoopLegacyRoleMinuteTargets,
  type HoopLegacyApproach,
  type HoopLegacyApproachPlan,
} from './approach.ts';
import {
  runHoopLegacyFixture,
  simulateHoopLegacyFixture,
  simulateRecordedHoopLegacyFixture,
  type HoopLegacyFixtureInput,
  type HoopLegacyTeamInput,
} from './game.ts';
import { resolveHoopLegacyGameDayRoster } from './roster.ts';

const ctx = createEngineContext();

const HOME_ROSTER = fullCourtTestRoster('legacy-home', 16, (index) => ({
  rating: index === 1 ? 68 : 72,
  usageRate: index === 1 ? 16 : 20,
  minutesPerGame: 24,
}));
const ACTIVE_HOME = HOME_ROSTER.slice(0, 12).map((player) => player.playerId);
const AWAY_ROSTER = fullCourtTestRoster('legacy-away', 15, (index) => ({
  rating: index === 0 ? 80 : 72,
  usageRate: index === 0 ? 34 : 20,
  minutesPerGame: 24,
}));
function requirePlayerId(
  roster: readonly SimulationPlayer[],
  index: number,
): SimulationPlayer['playerId'] {
  const player = roster[index];
  if (player === undefined)
    throw new Error(`approach test roster is missing index ${String(index)}`);
  return player.playerId;
}
const CONTROLLED_ID = requirePlayerId(HOME_ROSTER, 1);
const AWAY_STAR_ID = requirePlayerId(AWAY_ROSTER, 0);

function role(minutesPerGame: number, assignment: HoopLegacyCareerRole['assignment'] = 'rotation') {
  return { assignment, minutesPerGame };
}

function gameDayOf(roster: readonly SimulationPlayer[], teamId: string) {
  return resolveHoopLegacyGameDayRoster({
    teamId,
    roster,
    ...(teamId === 'home' ? { activePlayerIds: ACTIVE_HOME } : {}),
  });
}

function planOf(
  approach: HoopLegacyApproach,
  minutes: number,
  assignment: HoopLegacyCareerRole['assignment'] = 'rotation',
): HoopLegacyApproachPlan {
  const home = gameDayOf(HOME_ROSTER, 'home');
  const away = gameDayOf(AWAY_ROSTER, 'away');
  return applyHoopLegacyApproach({
    athlete: { playerId: CONTROLLED_ID, approach, role: role(minutes, assignment) },
    roster: home.players,
    availability: home.availability,
    opponent: { teamId: 'away', roster: away.players },
  });
}

function fixtureInput(
  fixtureId: string,
  home: Partial<HoopLegacyTeamInput> = {},
  away: Partial<HoopLegacyTeamInput> = {},
): HoopLegacyFixtureInput {
  return {
    schemaVersion: 1,
    runSeed: fullCourtTestSeed('hoop-legacy-approach'),
    fixtureId,
    gameNumber: 1,
    dataVersion: 'data-v1',
    profile: DEFAULT_ERA_SIM_PROFILE,
    home: {
      teamId: 'home',
      displayName: 'Home',
      roster: HOME_ROSTER,
      activePlayerIds: ACTIVE_HOME,
      ...home,
    },
    away: { teamId: 'away', displayName: 'Away', roster: AWAY_ROSTER, ...away },
  };
}

function inputFor(
  fixtureId: string,
  plan: HoopLegacyApproachPlan,
  withAthlete: boolean,
): HoopLegacyFixtureInput {
  if (plan.rotation === undefined) throw new Error('approach plan is missing its rotation');
  const home: Partial<HoopLegacyTeamInput> = {
    rotation: plan.rotation,
    ...(withAthlete
      ? {
          controlledAthlete: {
            playerId: CONTROLLED_ID,
            approach: plan.approach,
            role: plan.role,
          },
        }
      : {}),
  };
  return fixtureInput(fixtureId, home);
}

function playerLine(result: FullCourtGameResult, playerId: string) {
  const line = result.home.players.find((player) => player.playerId === playerId);
  if (line === undefined) throw new Error(`missing player line ${playerId}`);
  return line;
}

function attemptsOf(result: FullCourtGameResult): number {
  return playerLine(result, CONTROLLED_ID).fieldGoals.attempted;
}

function teamAssistsOf(result: FullCourtGameResult): number {
  return result.home.box.assists;
}

function secondsOf(result: FullCourtGameResult): number {
  return playerLine(result, CONTROLLED_ID).seconds;
}

describe('hoop legacy pregame approach', () => {
  it('leaves the baseline game untouched when the controlled athlete is not dressed', () => {
    const active = HOME_ROSTER.filter((player) => player.playerId !== CONTROLLED_ID)
      .slice(0, 10)
      .map((player) => player.playerId);
    const base = fixtureInput('approach-not-dressed', { activePlayerIds: active });
    const treatment = fixtureInput('approach-not-dressed', {
      activePlayerIds: active,
      controlledAthlete: { playerId: CONTROLLED_ID, approach: 'scoring-load', role: role(30) },
    });

    const before = simulateHoopLegacyFixture(base, ctx);
    const after = simulateHoopLegacyFixture(treatment, ctx);
    expect(fullCourtGameDigest(after.result)).toBe(fullCourtGameDigest(before.result));
    expect(after.approaches?.home?.applied).toBe(false);
    expect(after.approaches?.home?.note).toBe('not-dressed');
  });

  it('does not apply an approach to an unavailable athlete', () => {
    const home = gameDayOf(HOME_ROSTER, 'home');
    const away = gameDayOf(AWAY_ROSTER, 'away');
    const plan = applyHoopLegacyApproach({
      athlete: { playerId: CONTROLLED_ID, approach: 'scoring-load', role: role(28) },
      roster: home.players,
      availability: home.players.map((player) => ({
        playerId: player.playerId,
        available: player.playerId !== CONTROLLED_ID,
      })),
      opponent: { teamId: 'away', roster: away.players },
    });

    expect(plan.applied).toBe(false);
    expect(plan.note).toBe('unavailable');
    expect(plan.rotation).toBeUndefined();
    expect(plan.hierarchy).toBeUndefined();
  });

  it('bounds aggressive requests by skill and role and preserves the saved player', () => {
    const rookie = HOME_ROSTER[1];
    if (rookie === undefined) throw new Error('missing test rookie');
    const aggressive = {
      ...rookie,
      tendencies: {
        ...rookie.tendencies,
        shotRate: 100,
        threePointRate: 100,
        passRate: 0,
        isolationRate: 100,
        rimFrequency: 100,
      },
    };
    const star = {
      ...aggressive,
      ratings: { ...aggressive.ratings, threePoint: 95, offensiveIq: 90, ballHandling: 92 },
    };
    const starter = role(34, 'starter');
    const young = careerGamePlayer(aggressive, starter);
    const elite = careerGamePlayer(star, starter);
    expect(young.tendencies.shotRate).toBeLessThan(45);
    expect(young.tendencies.threePointRate).toBeLessThan(50);
    expect(young.tendencies.passRate).toBeGreaterThan(0);
    expect(young.tendencies.turnoverRate).toBeGreaterThan(
      careerGamePlayer(rookie, starter).tendencies.turnoverRate,
    );
    expect(elite.tendencies.shotRate).toBeGreaterThan(young.tendencies.shotRate);
    expect(careerGamePlayer(star, role(12, 'bench')).tendencies.shotRate).toBeLessThan(
      elite.tendencies.shotRate,
    );
    expect(aggressive.tendencies.shotRate).toBe(100);
    expect(young.ratings).toEqual(rookie.ratings);
    const scoring = (player: SimulationPlayer, workload: HoopLegacyCareerRole) =>
      applyHoopLegacyApproach({
        athlete: { playerId: player.playerId, approach: 'scoring-load', role: workload },
        roster: HOME_ROSTER.map((p) => (p.playerId === player.playerId ? player : p)),
      }).hierarchy;
    expect(scoring(aggressive, starter)?.secondaryPlayerId).toBe(CONTROLLED_ID);
    expect(scoring(star, starter)?.primaryPlayerId).toBe(CONTROLLED_ID);
    expect(scoring(star, role(18))?.primaryPlayerId).toBeUndefined();
  });

  it('raises the controlled athlete’s shot volume without changing team accounting', () => {
    const plan = planOf('scoring-load', 28);
    let baselineAttempts = 0;
    let approachAttempts = 0;
    let baselineTeamAttempts = 0;
    let approachTeamAttempts = 0;

    for (let index = 0; index < 6; index += 1) {
      const fixtureId = `approach-scoring-${String(index)}`;
      const baseline = simulateHoopLegacyFixture(inputFor(fixtureId, plan, false), ctx);
      const treatment = simulateHoopLegacyFixture(inputFor(fixtureId, plan, true), ctx);
      baselineAttempts += attemptsOf(baseline.result);
      approachAttempts += attemptsOf(treatment.result);
      baselineTeamAttempts += baseline.result.home.box.fieldGoals.attempted;
      approachTeamAttempts += treatment.result.home.box.fieldGoals.attempted;
    }

    expect(approachAttempts).toBeGreaterThan(baselineAttempts * 1.06);
    expect(approachAttempts).toBeLessThan(baselineAttempts * 1.8);
    expect(
      Math.abs(approachTeamAttempts - baselineTeamAttempts) / baselineTeamAttempts,
    ).toBeLessThan(0.1);
  });

  it('turns the creation approach into more team assists while keeping the same roster', () => {
    const plan = planOf('creation-load', 26);
    let baselineAssists = 0;
    let approachAssists = 0;

    for (let index = 0; index < 12; index += 1) {
      const fixtureId = `approach-creation-${String(index)}`;
      baselineAssists += teamAssistsOf(
        simulateHoopLegacyFixture(inputFor(fixtureId, plan, false), ctx).result,
      );
      approachAssists += teamAssistsOf(
        simulateHoopLegacyFixture(inputFor(fixtureId, plan, true), ctx).result,
      );
    }

    expect(approachAssists).toBeGreaterThan(baselineAssists);
  });

  it('assigns the defensive approach to the opponent’s primary option', () => {
    const plan = planOf('defensive-assignment', 24);
    expect(plan.applied).toBe(true);
    expect(plan.assignedOpponentPlayerId).toBe(AWAY_STAR_ID);
    expect(plan.defensiveMatchups?.opponentTeamId).toBe('away');
    expect(plan.defensiveMatchups?.assignments).toEqual([
      { opponentPlayerId: AWAY_STAR_ID, defenderPlayerId: CONTROLLED_ID },
    ]);

    const differsAcrossSeeds = [0, 1, 2, 3, 4, 5].some((index) => {
      const fixtureId = `approach-defense-${String(index)}`;
      const before = simulateHoopLegacyFixture(inputFor(fixtureId, plan, false), ctx);
      const after = simulateHoopLegacyFixture(inputFor(fixtureId, plan, true), ctx);
      return fullCourtGameDigest(after.result) !== fullCourtGameDigest(before.result);
    });
    expect(differsAcrossSeeds).toBe(true);
  });

  it('makes role minutes visible for starter, rotation, specialist, and bench workloads', () => {
    const workloads: HoopLegacyCareerRole[] = [
      role(34, 'starter'),
      role(18, 'rotation'),
      role(12, 'bench'),
      role(6, 'reserve'),
    ];
    const averageSeconds = workloads.map((workload) => {
      const plan = planOf('scoring-load', workload.minutesPerGame, workload.assignment);
      let played = 0;
      for (let index = 0; index < 5; index += 1) {
        const fixtureId = `approach-role-${String(workload.minutesPerGame)}-${String(index)}`;
        played += secondsOf(simulateHoopLegacyFixture(inputFor(fixtureId, plan, true), ctx).result);
      }
      return played / 5;
    });

    const [starter, rotation, bench, reserve] = averageSeconds;
    if (
      starter === undefined ||
      rotation === undefined ||
      bench === undefined ||
      reserve === undefined
    ) {
      throw new Error('role workload test is missing an average');
    }
    expect(starter).toBeGreaterThan(rotation);
    expect(rotation).toBeGreaterThan(bench);
    expect(bench).toBeGreaterThan(reserve);
    expect(starter).toBeGreaterThan(30 * 60);
    expect(reserve).toBeLessThan(12 * 60);
  });

  it('builds the same seed, roster, plan, and compact facts on the recorded and fast paths', () => {
    const plan = planOf('scoring-load', 28);
    const input = inputFor('approach-parity', plan, true);
    const fast = runHoopLegacyFixture(input, ctx, { lineupFacts: true });
    const recorded = runHoopLegacyFixture(input, ctx, { record: true, lineupFacts: true });
    const replay = simulateHoopLegacyFixture(input, ctx);
    const broadcast = simulateRecordedHoopLegacyFixture(input, ctx);

    expect(fast.tape).toBeNull();
    expect(recorded.tape?.length).toBeGreaterThan(0);
    expect(recorded.seed).toBe(fast.seed);
    expect(recorded.homeGameDay).toEqual(fast.homeGameDay);
    expect(recorded.awayGameDay).toEqual(fast.awayGameDay);
    expect(recorded.approaches).toEqual(fast.approaches);
    expect(fullCourtGameDigest(recorded.result)).toBe(fullCourtGameDigest(fast.result));
    expect(recorded.lineupFacts).toEqual(fast.lineupFacts);
    expect(fullCourtGameDigest(replay.result)).toBe(fullCourtGameDigest(fast.result));
    expect(fullCourtGameDigest(broadcast.result)).toBe(fullCourtGameDigest(fast.result));
    expect(broadcast.approaches).toEqual(fast.approaches);
    expect(broadcast.tape).toEqual(recorded.tape ?? []);
  });

  it('allocates the role workload without changing unrelated coach targets', () => {
    const roster = gameDayOf(HOME_ROSTER, 'home').players;
    const targets = hoopLegacyRoleMinuteTargets({
      roster,
      playerId: CONTROLLED_ID,
      minutesPerGame: 28,
      rotation: {
        minuteTargets: Object.fromEntries(
          roster.map((player) => [player.playerId, player.playerId === CONTROLLED_ID ? 4 : 24]),
        ),
      },
    });
    const total = Object.values(targets).reduce((sum, minutes) => sum + minutes, 0);
    expect(targets[CONTROLLED_ID]).toBe(28);
    expect(Math.abs(total - 240)).toBeLessThan(1e-9);
    expect(targets[roster[0]?.playerId ?? '']).toBeGreaterThan(0);
  });
});
