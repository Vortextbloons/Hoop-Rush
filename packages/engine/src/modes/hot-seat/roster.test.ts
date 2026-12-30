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
  type Seed,
} from '@hoop-rush/data-contracts';
import { OFFSEASON_VETERAN_MINIMUM_DOLLARS } from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { offseasonCapRulesFor } from '../../offseason/index.ts';
import { createEngineContext } from '../../sim/kernel.ts';
import {
  applyHotSeatCommand,
  buildHotSeatCapSummary,
  convertRosterSlot,
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  hotSeatTwoWayLockedIds,
  maintainAiRosters,
  processRosterExpirations,
  resolveHotSeatRotation,
  rosterCountsForTeam,
  rosterSlotOf,
  signFreeAgentToTeam,
  advanceHotSeatNextSeason,
  type HotSeatCommandEnvironment,
  type HotSeatInitialTeam,
} from './index.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const USER = franchiseIdSchema.parse('team-user');
const OPP = franchiseIdSchema.parse('team-opp');

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined)
    throw new Error(`roster test: expected ${label} to be defined`);
  return value;
}
function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-roster-test:${label}`));
}

function makePlayer(input: {
  readonly label: string;
  readonly teamId: typeof USER;
  readonly overall?: number;
  readonly age?: number;
  readonly salaryDollars?: number;
  readonly yearsRemaining?: number;
}): HotSeatPlayer {
  const seasonKey = seasonKeyForYear(2026);
  const playerId = playerIdSchema.parse(`player-${input.label}`);
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  const primary = positions[Math.abs(input.label.length) % positions.length] ?? 'SF';
  return createSyntheticHotSeatPlayer({
    playerId,
    playerVersionId: playerVersionId(playerId, input.teamId, 'hot-seat', seasonKey),
    displayName: `Player ${input.label}`,
    teamId: input.teamId,
    age: input.age ?? 24,
    primaryPosition: primary,
    playablePositions: [primary],
    overall: input.overall ?? 72,
    seed: testSeed(`profile:${input.label}`),
    trajectorySeed: testSeed(`career:${input.label}`),
    contract: {
      salaryDollars: input.salaryDollars ?? 4_000_000,
      yearsRemaining: input.yearsRemaining ?? 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      signedSeasonKey: seasonKey,
    },
    isRookie: false,
    draftYear: null,
  });
}

function buildState(userCount = 14, oppCount = 14): HotSeatState {
  const teams: HotSeatInitialTeam[] = [
    { teamId: USER, displayName: 'User Team', abbreviation: 'USR', conference: 'east' },
    { teamId: OPP, displayName: 'Opponent', abbreviation: 'OPP', conference: 'west' },
  ];
  const players: HotSeatPlayer[] = [];
  for (let index = 0; index < userCount; index += 1) {
    players.push(makePlayer({ label: `user-${String(index)}`, teamId: USER, overall: 84 - index }));
  }
  for (let index = 0; index < oppCount; index += 1) {
    players.push(makePlayer({ label: `opp-${String(index)}`, teamId: OPP, overall: 80 - index }));
  }
  return createHotSeatState({
    runId: 'hot-seat-roster-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear: 2026,
    userTeamId: USER,
    clockYears: 4,
    teams,
    players,
  });
}

const ENV: HotSeatCommandEnvironment = {
  nowIso: NOW,
  profile: DEFAULT_ERA_SIM_PROFILE,
  context: createEngineContext(),
};

function apply(
  state: HotSeatState,
  payload: Record<string, unknown> & { type: HotSeatCommand['type'] },
) {
  return applyHotSeatCommand(
    state,
    {
      ...payload,
      commandId: commandIdSchema.parse(
        `cmd-${String(state.revision + 1)}-${payload.type.slice(0, 12)}`,
      ),
      runId: state.runId,
      expectedRevision: state.revision,
    } as unknown as HotSeatCommand,
    ENV,
  );
}

function addToPool(state: HotSeatState, player: HotSeatPlayer): void {
  state.freeAgentPlayers = [...state.freeAgentPlayers, player].sort(
    (a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating,
  );
}

describe('hot seat roster slots', () => {
  test('factory players default to standard slots and counts split by slot', () => {
    const state = buildState();
    const counts = rosterCountsForTeam(state, USER);
    expect(counts).toEqual({
      standard: 14,
      tenDay: 0,
      standardSlotsUsed: 14,
      twoWay: 0,
      total: 14,
    });
    expect(rosterSlotOf(must(state.players[0], 'first player'))).toBe('standard');
  });

  test('standard-minimum signing fills a slot at the veteran minimum and respects the 15 cap', () => {
    const state = buildState(14, 14);
    const fa = makePlayer({ label: 'fa-std', teamId: OPP, overall: 70 });
    addToPool(state, fa);
    const outcome = signFreeAgentToTeam({
      state,
      teamId: USER,
      playerId: fa.playerId,
      contractKind: 'standard-minimum',
      years: 2,
    });
    expect(outcome.salaryDollars).toBe(OFFSEASON_VETERAN_MINIMUM_DOLLARS);
    expect(outcome.yearsRemaining).toBe(2);
    expect(rosterCountsForTeam(state, USER).standardSlotsUsed).toBe(15);
    expect(state.freeAgentPlayers.some((p) => p.playerId === fa.playerId)).toBe(false);

    const fa2 = makePlayer({ label: 'fa-std-2', teamId: OPP, overall: 69 });
    addToPool(state, fa2);
    expect(() =>
      signFreeAgentToTeam({
        state,
        teamId: USER,
        playerId: fa2.playerId,
        contractKind: 'standard-minimum',
      }),
    ).toThrow('standard slots are full');
  });

  test('roster pricing grows with the cap from the opening season', () => {
    const state = buildState(12, 12);
    // Opening season (2026 == startedSeasonYear) keeps the static minimum.
    const openingFa = makePlayer({ label: 'fa-opening', teamId: OPP, overall: 70 });
    addToPool(state, openingFa);
    const opening = signFreeAgentToTeam({
      state,
      teamId: USER,
      playerId: openingFa.playerId,
      contractKind: 'standard-minimum',
    });
    expect(opening.salaryDollars).toBe(OFFSEASON_VETERAN_MINIMUM_DOLLARS);

    // Later seasons price standard, 10-day, and two-way deals off the
    // dynamic minimum grown from the run's opening season.
    state.seasonYear = 2030;
    const minimum = offseasonCapRulesFor(2030, 2026).veteranMinimumDollars;
    expect(minimum).toBeGreaterThan(OFFSEASON_VETERAN_MINIMUM_DOLLARS);

    const standardFa = makePlayer({ label: 'fa-grown-std', teamId: OPP, overall: 70 });
    addToPool(state, standardFa);
    expect(
      signFreeAgentToTeam({
        state,
        teamId: USER,
        playerId: standardFa.playerId,
        contractKind: 'standard-minimum',
      }).salaryDollars,
    ).toBe(minimum);

    const tenDayFa = makePlayer({ label: 'fa-grown-ten', teamId: OPP, overall: 69, age: 26 });
    addToPool(state, tenDayFa);
    expect(
      signFreeAgentToTeam({
        state,
        teamId: USER,
        playerId: tenDayFa.playerId,
        contractKind: 'ten-day',
      }).salaryDollars,
    ).toBe(Math.round((minimum * 10) / 180));

    const twoWayFa = makePlayer({ label: 'fa-grown-two', teamId: OPP, overall: 68, age: 21 });
    addToPool(state, twoWayFa);
    expect(
      signFreeAgentToTeam({
        state,
        teamId: USER,
        playerId: twoWayFa.playerId,
        contractKind: 'two-way',
      }).salaryDollars,
    ).toBe(Math.round(minimum / 2));
  });

  test('two-way slots cap at two and require eligibility', () => {
    const state = buildState(12, 12);
    const young = makePlayer({ label: 'fa-young', teamId: OPP, overall: 68, age: 21 });
    const young2 = makePlayer({ label: 'fa-young-2', teamId: OPP, overall: 67, age: 22 });
    const young3 = makePlayer({ label: 'fa-young-3', teamId: OPP, overall: 66, age: 20 });
    const vet = makePlayer({ label: 'fa-vet', teamId: OPP, overall: 75, age: 33 });
    addToPool(state, young);
    addToPool(state, young2);
    addToPool(state, young3);
    addToPool(state, vet);

    expect(() =>
      signFreeAgentToTeam({ state, teamId: USER, playerId: vet.playerId, contractKind: 'two-way' }),
    ).toThrow('aged 27 or younger');

    signFreeAgentToTeam({ state, teamId: USER, playerId: young.playerId, contractKind: 'two-way' });
    signFreeAgentToTeam({
      state,
      teamId: USER,
      playerId: young2.playerId,
      contractKind: 'two-way',
    });
    expect(rosterCountsForTeam(state, USER).twoWay).toBe(2);
    expect(rosterCountsForTeam(state, USER).standardSlotsUsed).toBe(12);
    expect(() =>
      signFreeAgentToTeam({
        state,
        teamId: USER,
        playerId: young3.playerId,
        contractKind: 'two-way',
      }),
    ).toThrow('both two-way slots are taken');
  });

  test('two-way conversion frees a standard slot; converting back needs an open slot', () => {
    const state = buildState(15, 14);
    const target = must(
      state.players.find((p) => p.playerId === 'player-user-13'),
      'player-user-13',
    );
    target.age = 22;
    const converted = convertRosterSlot({
      state,
      teamId: USER,
      playerId: target.playerId,
      toSlot: 'two-way',
    });
    expect(converted.toSlot).toBe('two-way');
    expect(rosterCountsForTeam(state, USER).standardSlotsUsed).toBe(14);
    expect(rosterCountsForTeam(state, USER).twoWay).toBe(1);

    const fa = makePlayer({ label: 'fa-backfill', teamId: OPP, overall: 70 });
    addToPool(state, fa);
    signFreeAgentToTeam({
      state,
      teamId: USER,
      playerId: fa.playerId,
      contractKind: 'standard-minimum',
    });
    expect(rosterCountsForTeam(state, USER).standardSlotsUsed).toBe(15);
    expect(() =>
      convertRosterSlot({ state, teamId: USER, playerId: target.playerId, toSlot: 'standard' }),
    ).toThrow('standard slots are full');
  });

  test('10-day deals expire into the pool and cap consecutive stints per team', () => {
    const state = buildState(12, 12);
    state.season.completedRegularSlots = 20;
    const fa = makePlayer({ label: 'fa-ten', teamId: OPP, overall: 70, age: 26 });
    addToPool(state, fa);

    const signed = signFreeAgentToTeam({
      state,
      teamId: USER,
      playerId: fa.playerId,
      contractKind: 'ten-day',
    });
    expect(signed.expiresAtSlot).toBe(30);
    expect(signed.salaryDollars).toBeGreaterThan(0);
    expect(signed.salaryDollars).toBeLessThan(OFFSEASON_VETERAN_MINIMUM_DOLLARS);
    expect(rosterCountsForTeam(state, USER).standardSlotsUsed).toBe(13);

    state.season.completedRegularSlots = 29;
    expect(processRosterExpirations(state)).toHaveLength(0);
    state.season.completedRegularSlots = 30;
    const expired = processRosterExpirations(state);
    expect(expired.map((entry) => entry.playerId)).toEqual([fa.playerId]);
    expect(state.freeAgentPlayers.some((p) => p.playerId === fa.playerId)).toBe(true);
    expect(rosterCountsForTeam(state, USER).standardSlotsUsed).toBe(12);

    // Second consecutive stint with the same team is allowed; a third is not.
    signFreeAgentToTeam({ state, teamId: USER, playerId: fa.playerId, contractKind: 'ten-day' });
    state.season.completedRegularSlots = 40;
    processRosterExpirations(state);
    expect(() =>
      signFreeAgentToTeam({ state, teamId: USER, playerId: fa.playerId, contractKind: 'ten-day' }),
    ).toThrow('both consecutive 10-day deals');

    // A different team resets the consecutive-stint count.
    const other = signFreeAgentToTeam({
      state,
      teamId: OPP,
      playerId: fa.playerId,
      contractKind: 'ten-day',
    });
    expect(other.expiresAtSlot).toBe(50);
  });

  test('buyout accounting records dead money and counts it in payroll', () => {
    const state = buildState(13, 12);
    state.season.completedRegularSlots = 41;
    const target = must(
      state.players.find((p) => p.playerId === 'player-user-0'),
      'player-user-0',
    );
    const salary = target.contract.salaryDollars;
    const years = target.contract.yearsRemaining;
    const payrollBefore = buildHotSeatCapSummary(state).payrollDollars;

    const outcome = apply(state, {
      type: 'waive-hot-seat-player',
      playerId: target.playerId,
      negotiated: true,
    });
    expect(outcome.result.status).toBe('accepted');
    const next = outcome.state;
    expect(next.players.some((p) => p.playerId === target.playerId)).toBe(false);
    expect(next.freeAgentPlayers.some((p) => p.playerId === target.playerId)).toBe(true);
    expect(next.buyouts).toHaveLength(1);
    const buyout = must(next.buyouts[0], 'recorded buyout');
    expect(buyout.remainingGuaranteedDollars).toBe(salary * years);
    expect(buyout.buyoutDollars).toBe(Math.round(salary * years * 0.85));
    // Half the regular season remains at slot 41 of 82.
    expect(buyout.dueThisSeasonDollars).toBe(Math.round(buyout.buyoutDollars * 0.5));

    const summary = buildHotSeatCapSummary(next);
    expect(summary.deadMoneyDollars).toBe(buyout.dueThisSeasonDollars);
    expect(summary.payrollDollars).toBe(payrollBefore - salary + buyout.dueThisSeasonDollars);
  });

  test('straight waive records full remaining guaranteed money', () => {
    const state = buildState(13, 12);
    const target = must(
      state.players.find((p) => p.playerId === 'player-user-1'),
      'player-user-1',
    );
    const outcome = apply(state, {
      type: 'waive-hot-seat-player',
      playerId: target.playerId,
      negotiated: false,
    });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.buyouts[0]?.buyoutDollars).toBe(
      target.contract.salaryDollars * target.contract.yearsRemaining,
    );
  });

  test('two-way players lock out at 50 regular-season appearances but stay eligible in the playoffs', () => {
    const state = buildState(13, 12);
    const twoWay = must(
      state.players.find((p) => p.playerId === 'player-user-12'),
      'player-user-12',
    );
    twoWay.rosterSlot = 'two-way';
    const roster = state.players.filter((p) => p.teamId === USER);
    const games = new Map<string, number>([[twoWay.playerId, 50]]);

    expect(
      hotSeatTwoWayLockedIds(roster, { phase: 'regular-season', twoWayGamesPlayed: games }).has(
        twoWay.playerId,
      ),
    ).toBe(true);
    expect(
      hotSeatTwoWayLockedIds(roster, { phase: 'playoffs', twoWayGamesPlayed: games }).has(
        twoWay.playerId,
      ),
    ).toBe(false);

    const regular = resolveHotSeatRotation(roster, {}, null, {
      phase: 'regular-season',
      twoWayGamesPlayed: games,
    });
    expect(regular.minuteTargets[twoWay.playerId]).toBe(0);
    expect(regular.selected.some((p) => p.playerId === twoWay.playerId)).toBe(false);
  });

  test('AI maintenance signs the best unsigned players up to the 12-player minimum deterministically', () => {
    const state = buildState(12, 10);
    addToPool(state, makePlayer({ label: 'ai-fa-1', teamId: USER, overall: 66 }));
    addToPool(state, makePlayer({ label: 'ai-fa-2', teamId: USER, overall: 71 }));
    addToPool(state, makePlayer({ label: 'ai-fa-3', teamId: USER, overall: 63 }));

    const signings = maintainAiRosters(state);
    expect(signings).toHaveLength(2);
    expect(rosterCountsForTeam(state, OPP).standardSlotsUsed).toBe(12);
    // Best available first.
    expect(signings[0]?.playerName).toContain('ai-fa-2');

    const clone = structuredClone(buildState(12, 10));
    addToPool(clone, makePlayer({ label: 'ai-fa-1', teamId: USER, overall: 66 }));
    addToPool(clone, makePlayer({ label: 'ai-fa-2', teamId: USER, overall: 71 }));
    addToPool(clone, makePlayer({ label: 'ai-fa-3', teamId: USER, overall: 63 }));
    const repeat = maintainAiRosters(clone);
    expect(repeat.map((s) => s.playerName)).toEqual(signings.map((s) => s.playerName));
  });

  test('next-season setup refills standard slots to twelve and pools expired 10-day players', () => {
    const state = buildState(10, 10);
    const tenDay = makePlayer({ label: 'roll-ten', teamId: USER, overall: 70, yearsRemaining: 1 });
    tenDay.rosterSlot = 'ten-day';
    tenDay.tenDayExpiresAtSlot = 82;
    state.players.push(tenDay);
    state.players.sort((a, b) => a.playerId.localeCompare(b.playerId));

    const result = advanceHotSeatNextSeason(state);
    expect(result.completed).toBe(false);
    const next = state;
    const counts = rosterCountsForTeam(next, USER);
    expect(counts.standardSlotsUsed).toBeGreaterThanOrEqual(12);
    const refills = next.players.filter((p) => p.playerId.startsWith('hs-rep-'));
    expect(refills.length).toBeGreaterThan(0);
    for (const refill of refills) {
      expect(refill.displayName).not.toMatch(/^Replacement\b/);
      // Priced at the signed (2027) season's dynamic minimum.
      expect(refill.contract.salaryDollars).toBe(
        offseasonCapRulesFor(2027, 2026).veteranMinimumDollars,
      );
    }
    const leagueNames = [...next.players, ...next.freeAgentPlayers].map((p) => p.displayName);
    expect(new Set(leagueNames).size).toBe(leagueNames.length);
    expect(next.players.some((p) => p.playerId === tenDay.playerId)).toBe(false);
    expect(next.freeAgentPlayers.some((p) => p.playerId === tenDay.playerId)).toBe(true);
  });

  test('pre-roster-rules saves parse with empty buyouts and pool', () => {
    const state = buildState(12, 12);
    const raw = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
    delete raw['buyouts'];
    delete raw['freeAgentPlayers'];
    const players = raw['players'] as Array<Record<string, unknown>>;
    for (const player of players) delete player['rosterSlot'];
    const parsed = hotSeatStateSchema.parse(raw);
    expect(parsed.buyouts).toEqual([]);
    expect(parsed.freeAgentPlayers).toEqual([]);
    expect(rosterSlotOf(must(parsed.players[0], 'first player'))).toBe('standard');
  });
});
