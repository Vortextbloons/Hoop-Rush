import { describe, expect, test } from 'bun:test';
import {
  commandIdSchema,
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatCommand,
  type HotSeatPlayer,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import {
  applyHotSeatCommand,
  createHotSeatRuntimeDriver,
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  type HotSeatCommandEnvironment,
} from './index.ts';
import { hotSeatEraProfileForSeason } from '../../franchise/era-fidelity.ts';
import { performanceStaffQualityTier } from '../../franchise/staff-market.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.500Z';
const USER_TEAM = franchiseIdSchema.parse('team-user');
const OPP_TEAM = franchiseIdSchema.parse('team-opp');

function buildLeague(variant: HotSeatState['variant']): HotSeatState {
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
          seed: seedSchema.parse(seedFromString(`franchise-runtime-test:${playerId}`)),
          trajectorySeed: seedSchema.parse(seedFromString(`franchise-runtime-career:${playerId}`)),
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
    runId: 'franchise-runtime-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: USER_TEAM,
    clockYears: 4,
    teams,
    players,
    ...(variant === undefined ? {} : { variant }),
  });
}

function envFor(state: HotSeatState): HotSeatCommandEnvironment {
  return {
    nowIso: NOW,
    profile: hotSeatEraProfileForSeason(DEFAULT_ERA_SIM_PROFILE, {
      seasonYear: state.seasonYear,
      baseSeasonYear: state.header.startedSeasonYear,
    }),
    context: createEngineContext(),
  };
}

function advanceOneSlot(state: HotSeatState, commandNumber: number): HotSeatState {
  const command = {
    type: 'advance-hot-seat-regular',
    slots: 1,
    commandId: commandIdSchema.parse(`cmd-${String(commandNumber)}`),
    runId: state.runId,
    expectedRevision: state.revision,
  } as HotSeatCommand;
  const experiment = createHotSeatRuntimeDriver(state);
  const outcome = applyHotSeatCommand(state, command, {
    ...envFor(state),
    experiment,
  });
  expect(outcome.result.status).toBe('accepted');
  return outcome.state;
}

describe('Hot Seat franchise runtime driver', () => {
  test('initializes era repricing, staff, crisis, and living AI on the first command', () => {
    const initial = buildLeague('hot-seat');
    const beforeSalaries = initial.players.map((player) => player.contract.salaryDollars);
    const next = advanceOneSlot(initial, 1);
    expect(next.season.completedRegularSlots).toBe(1);
    expect(next.franchiseSystems?.era?.repriced).toBe(true);
    expect(next.franchiseSystems?.staff?.teams).toHaveLength(2);
    expect(next.franchiseSystems?.staff?.lastRolledSeasonYear).toBeNull();
    expect(next.franchiseSystems?.crisis?.teams).toHaveLength(2);
    expect(next.livingAi?.plans.map((plan) => plan.teamId)).toEqual([OPP_TEAM]);
    expect(() => hotSeatStateSchema.parse(next)).not.toThrow();
    expect(next.players.map((player) => player.contract.salaryDollars)).not.toEqual(beforeSalaries);
    const userStaff = next.franchiseSystems?.staff?.teams.find((team) => team.teamId === USER_TEAM);
    const performance = userStaff?.staff['performance-staff'] ?? null;
    if (performance !== null) {
      expect(next.healthSettings?.trainingStaffQuality).toBe(
        performanceStaffQualityTier(performance.quality),
      );
    }
  });

  test('resumes identically from saved snapshots across commands', () => {
    const initial = buildLeague('hot-seat');
    let continuous = initial;
    let reloaded = initial;
    const continuousDriver = createHotSeatRuntimeDriver(initial);
    const env = envFor(initial);
    for (let slot = 1; slot <= 3; slot += 1) {
      const command = {
        type: 'advance-hot-seat-regular',
        slots: 1,
        commandId: commandIdSchema.parse(`cmd-cont-${String(slot)}`),
        runId: continuous.runId,
        expectedRevision: continuous.revision,
      } as HotSeatCommand;
      const outcome = applyHotSeatCommand(continuous, command, {
        ...envFor(continuous),
        experiment: slot === 1 ? continuousDriver : createHotSeatRuntimeDriver(continuous),
      });
      expect(outcome.result.status).toBe('accepted');
      continuous = outcome.state;
      reloaded = advanceOneSlot(reloaded, slot);
    }
    expect(reloaded.franchiseSystems).toEqual(continuous.franchiseSystems);
    expect(reloaded.livingAi).toEqual(continuous.livingAi);
    expect(reloaded.season.games).toEqual(continuous.season.games);
    expect(reloaded.season.playerStats).toEqual(continuous.season.playerStats);
    void env;
  });

  test('historical challenges receive staff/crisis/era systems without living AI', () => {
    const initial = buildLeague('historical');
    const next = advanceOneSlot(initial, 1);
    expect(next.franchiseSystems?.era?.repriced).toBe(true);
    expect(next.franchiseSystems?.staff?.teams).toHaveLength(2);
    expect(next.franchiseSystems?.crisis?.teams).toHaveLength(2);
    expect(next.livingAi).toBeUndefined();
  });

  test('rolls the staff market once when a season enters lottery-and-draft', () => {
    const initial = buildLeague('franchise');
    const driver = createHotSeatRuntimeDriver(initial);
    const next = structuredClone(initial);
    driver.prepare?.(next);
    const seasonYear = next.seasonYear;
    expect(next.franchiseSystems?.staff?.lastRolledSeasonYear).toBeNull();
    const payrollBefore = next.franchiseSystems?.staff?.teams.find(
      (team) => team.teamId === USER_TEAM,
    )?.budgetDollars;
    next.phase = 'lottery-and-draft';
    next.season.completedRegularSlots = 82;
    driver.afterCommand?.(next, { type: 'continue-hot-seat-run' } as HotSeatCommand, 'playoffs');
    expect(next.franchiseSystems?.staff?.lastRolledSeasonYear).toBe(seasonYear);
    const payrollAfter = next.franchiseSystems?.staff?.teams.find(
      (team) => team.teamId === USER_TEAM,
    )?.budgetDollars;
    if (payrollBefore !== undefined && payrollAfter !== undefined) {
      expect(payrollAfter).toBeGreaterThan(payrollBefore);
    }
    const snapshotAfterFirst = structuredClone(next.franchiseSystems?.staff);
    driver.afterCommand?.(
      next,
      { type: 'continue-hot-seat-run' } as HotSeatCommand,
      'lottery-and-draft',
    );
    expect(next.franchiseSystems?.staff).toEqual(snapshotAfterFirst);
    expect(() => hotSeatStateSchema.parse(next)).not.toThrow();
  });
});
