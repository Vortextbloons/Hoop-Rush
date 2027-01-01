import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  universeStateSchema,
  type Position,
  type UniversePlayer,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { createSyntheticUniversePlayer } from './player-factory.ts';
import { createUniverseBaseState, type UniverseInitialTeam } from './state.ts';
import {
  UNIVERSE_FREE_AGENT_HEALTH_KEY,
  buyoutTermsFor,
  convertRosterSlot,
  deadMoneyDueThisSeason,
  signFreeAgentToTeam,
  waivePlayerFromTeam,
} from './roster.ts';
import { startUniverseOffseason, advanceUniverseFreeAgencyDay, decideUniverseOption } from './offseason-session.ts';
import { _payscaleForTeam } from './offseason-session-support.ts';
import { ensureHealthForRoster } from './phases/game-sim.ts';
import { advanceUniverseOffseason } from './phases/offseason.ts';
import { advanceUniverseProgression } from './phases/progression.ts';
import { advanceUniverseNextSeason } from './phases/next-season.ts';
import { universeTeamPayrollDollars } from './hard-cap.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED = seedSchema.parse(seedFromString('franchise-universe-audit-fixes'));
const NOW = '2026-01-01T00:00:00.000Z';
const POSITIONS: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function makePlayer(input: {
  id: string;
  teamId: UniversePlayer['teamId'];
  seasonYear: number;
  position: Position;
  age: number;
  overall: number;
  yearsRemaining?: number;
  salaryDollars?: number;
}): UniversePlayer {
  const playerSeed = seedSchema.parse(seedFromString(`audit-fixes:${input.id}`));
  const pid = playerIdSchema.parse(input.id);
  return createSyntheticUniversePlayer({
    playerId: pid,
    playerVersionId: playerVersionId(pid, input.teamId, 'audit', seasonKeyForYear(input.seasonYear)),
    displayName: `Player ${input.id}`,
    teamId: input.teamId,
    age: input.age,
    primaryPosition: input.position,
    playablePositions: [input.position],
    overall: input.overall,
    seed: playerSeed,
    trajectorySeed: playerSeed,
    contract: {
      salaryDollars: input.salaryDollars ?? 10_000_000,
      yearsRemaining: input.yearsRemaining ?? 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      signedSeasonKey: seasonKeyForYear(input.seasonYear),
    },
    isRookie: false,
    draftYear: input.seasonYear - Math.max(0, input.age - 19),
  });
}

function buildMinimalLeague(seasonYear = 2026): UniverseState {
  const teamA = franchiseIdSchema.parse('team-a');
  const teamB = franchiseIdSchema.parse('team-b');
  const teams: UniverseInitialTeam[] = [
    { teamId: teamA, displayName: 'Team A', abbreviation: 'TMA', conference: 'east' },
    { teamId: teamB, displayName: 'Team B', abbreviation: 'TMB', conference: 'west' },
  ];
  const players: UniversePlayer[] = [];
  for (const [ti, teamId] of [teamA, teamB].entries()) {
    for (let i = 0; i < 12; i += 1) {
      players.push(
        makePlayer({
          id: `p-${String(ti)}-${String(i)}`,
          teamId,
          seasonYear,
          position: POSITIONS[i % POSITIONS.length]!,
          age: i === 0 ? 26 : 24 + (i % 6),
          overall: 70 + (i % 10),
        }),
      );
    }
  }
  const state = createUniverseBaseState({
    runId: 'audit-fixes-run',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teamA,
    teams,
    players,
  });
  ensureHealthForRoster(state);
  return state;
}

describe('franchise universe audit fixes', () => {
  test('multi-year options resolve one summer early and do not add an extra year', () => {
    const state = buildMinimalLeague(2026);
    const optionPlayer = state.players.find((player) => player.teamId === state.userTeamId)!;
    optionPlayer.contract = {
      ...optionPlayer.contract,
      salaryDollars: 12_000_000,
      yearsRemaining: 2,
      optionType: 'team',
      signedSeasonKey: seasonKeyForYear(2026),
    };
    state.phase = 'options-extensions-fa';
    const started = startUniverseOffseason(state);
    const prompt = started.pendingOptions.find((entry) => entry.playerId === optionPlayer.playerId);
    expect(prompt).toBeDefined();
    decideUniverseOption(state, optionPlayer.playerId, true);
    const afterOption = state.players.find((player) => player.playerId === optionPlayer.playerId)!;
    expect(afterOption.contract.yearsRemaining).toBe(1);
    expect(afterOption.contract.optionType).toBe('none');
    expect(afterOption.contract.signedSeasonKey).toBe(seasonKeyForYear(2027));

    advanceUniverseNextSeason(state);
    const afterRoll = state.players.find((player) => player.playerId === optionPlayer.playerId)!;
    expect(afterRoll.contract.yearsRemaining).toBe(1);
    expect(afterRoll.contract.signedSeasonKey).toBe(seasonKeyForYear(2027));

    state.phase = 'options-extensions-fa';
    const nextOffseason = startUniverseOffseason(state);
    expect(nextOffseason.freeAgents.some((entry) => entry.player.playerId === optionPlayer.playerId)).toBe(true);
  });

  test('standard contracts cannot be converted downward to two-way', () => {
    const state = buildMinimalLeague();
    const star = state.players.find((player) => player.teamId === state.userTeamId)!;
    star.age = 26;
    star.rosterSlot = 'standard';
    star.contract = {
      ...star.contract,
      salaryDollars: 30_000_000,
      yearsRemaining: 4,
      salaryScheduleDollars: [30_000_000, 31_000_000, 32_000_000, 33_000_000],
    };
    expect(() => convertRosterSlot({ state, teamId: state.userTeamId, playerId: star.playerId, toSlot: 'two-way' })).toThrow(
      /standard contracts cannot be converted/i,
    );
    expect(star.contract.salaryDollars).toBe(30_000_000);
    expect(star.rosterSlot).toBe('standard');
  });

  test('late-season buyout prorates only current season and preserves future dead money', () => {
    const state = buildMinimalLeague(2026);
    state.phase = 'regular-season';
    state.season.completedRegularSlots = 81;
    const star = state.players.find((player) => player.teamId === state.userTeamId)!;
    star.contract = {
      ...star.contract,
      salaryDollars: 30_000_000,
      yearsRemaining: 4,
      salaryScheduleDollars: [30_000_000, 31_000_000, 32_000_000, 33_000_000],
    };
    const terms = buyoutTermsFor(star, true, state);
    expect(terms.remainingGuaranteedDollars).toBe(126_000_000);
    expect(terms.futureYears).toHaveLength(3);
    expect(terms.dueThisSeasonDollars).toBe(Math.round(30_000_000 * 0.85 * 0.05));
    expect(terms.futureYears[0]?.seasonKey).toBe(seasonKeyForYear(2027));
    expect(terms.futureYears[0]?.dueDollars).toBe(Math.round(31_000_000 * 0.85));

    waivePlayerFromTeam({ state, teamId: state.userTeamId, playerId: star.playerId, negotiated: true });
    expect(deadMoneyDueThisSeason(state, state.userTeamId)).toBe(terms.dueThisSeasonDollars);
    const future2027 = state.buyouts.find((entry) => entry.seasonKey === seasonKeyForYear(2027));
    expect(future2027?.dueThisSeasonDollars).toBe(Math.round(31_000_000 * 0.85));
    expect(universeStateSchema.safeParse(state).success).toBe(true);
  });

  test('waiving and re-signing preserves injuries, fatigue, and appearance history', () => {
    const state = buildMinimalLeague();
    const star = state.players.find((player) => player.teamId === state.userTeamId)!;
    const teamHealth = state.season.health[state.userTeamId]!;
    teamHealth.players[star.playerId] = {
      playerId: star.playerId,
      fatigue: 42,
      injuryGamesRemaining: 35,
      injuryLabel: 'Knee sprain',
      gamesMissed: 10,
      totalMinutes: 480,
      gamesPlayed: 15,
    };

    waivePlayerFromTeam({ state, teamId: state.userTeamId, playerId: star.playerId, negotiated: true });
    expect(state.season.health[UNIVERSE_FREE_AGENT_HEALTH_KEY]?.players[star.playerId]?.injuryGamesRemaining).toBe(35);

    signFreeAgentToTeam({ state, teamId: state.userTeamId, playerId: star.playerId, contractKind: 'standard-minimum', years: 1 });
    const restored = state.season.health[state.userTeamId]?.players[star.playerId];
    expect(restored?.injuryGamesRemaining).toBe(35);
    expect(restored?.injuryLabel).toBe('Knee sprain');
    expect(restored?.fatigue).toBe(42);
    expect(restored?.gamesPlayed).toBe(15);
    expect(state.season.health[UNIVERSE_FREE_AGENT_HEALTH_KEY]?.players[star.playerId]).toBeUndefined();
  });

  test('career-ending injuries stay out of free agency and retire in progression', () => {
    const state = buildMinimalLeague();
    const star = state.players.find((player) => player.teamId === state.userTeamId)!;
    star.contract = { ...star.contract, yearsRemaining: 1, optionType: 'none' };
    state.season.health[state.userTeamId]!.players[star.playerId] = {
      playerId: star.playerId,
      fatigue: 15,
      injuryGamesRemaining: 82,
      injuryLabel: 'Achilles rupture',
      gamesMissed: 40,
      totalMinutes: 600,
      gamesPlayed: 20,
      injurySeverity: 'season-ending',
      careerEnding: true,
    };

    const session = startUniverseOffseason(state);
    expect(session.freeAgents.some((entry) => entry.player.playerId === star.playerId)).toBe(false);
    expect(state.players.some((entry) => entry.playerId === star.playerId)).toBe(true);

    const outcome = advanceUniverseProgression(state);
    expect(outcome.retirements.some((entry) => entry.playerId === star.playerId)).toBe(true);
    expect(state.players.some((entry) => entry.playerId === star.playerId)).toBe(false);
  });

  test('unsigned free agents age and retire during progression', () => {
    const state = buildMinimalLeague();
    const vet = state.players.find((player) => player.teamId === state.userTeamId)!;
    vet.age = 42;
    vet.summaryRatings.overallRating = 65;
    waivePlayerFromTeam({ state, teamId: state.userTeamId, playerId: vet.playerId, negotiated: false });

    const youngFa = state.players.find((player) => player.teamId === state.userTeamId && player.playerId !== vet.playerId)!;
    youngFa.age = 24;
    waivePlayerFromTeam({ state, teamId: state.userTeamId, playerId: youngFa.playerId, negotiated: false });

    const outcome = advanceUniverseProgression(state);
    expect(outcome.retirements.some((entry) => entry.playerId === vet.playerId)).toBe(true);
    expect(state.freeAgentPlayers.some((entry) => entry.playerId === vet.playerId)).toBe(false);
    const agedYoung = state.freeAgentPlayers.find((entry) => entry.playerId === youngFa.playerId);
    expect(agedYoung?.age).toBe(25);
  });

  test('rollover cuts prefer young upside players over similarly rated aging vets', () => {
    const state = buildMinimalLeague(2026);
    const base = state.players.filter((player) => player.teamId === state.userTeamId);
    for (const p of base) {
      p.contract = { ...p.contract, yearsRemaining: 2, signedSeasonKey: seasonKeyForYear(2027) };
      p.summaryRatings.overallRating = 75;
    }
    const extras: UniversePlayer[] = [];
    for (let i = 0; i < 4; i += 1) {
      const p = makePlayer({
        id: `extra-${String(i)}`,
        teamId: state.userTeamId,
        seasonYear: 2026,
        position: 'SF',
        age: i === 0 ? 20 : i === 1 ? 35 : 28,
        overall: 60,
        yearsRemaining: 2,
      });
      p.summaryRatings.overallRating = 60;
      p.potentialOverall = i === 0 ? 82 : 60;
      p.contract = { ...p.contract, yearsRemaining: 2, signedSeasonKey: seasonKeyForYear(2027) };
      extras.push(p);
    }
    state.players.push(...extras);
    const rolled = advanceUniverseNextSeason(state);
    expect(rolled.roll?.cutCount).toBe(1);
    expect(state.players.some((player) => player.playerId === 'extra-0')).toBe(true);
    expect(state.freeAgentPlayers.some((player) => player.playerId === 'extra-1')).toBe(true);
  });

  test('offseason cap sheet and payroll use upcoming-season dead money after late-season buyout', () => {
    const state = buildMinimalLeague(2026);
    state.phase = 'regular-season';
    state.season.completedRegularSlots = 81;
    const star = state.players.find((player) => player.teamId === state.userTeamId)!;
    star.contract = {
      ...star.contract,
      salaryDollars: 30_000_000,
      yearsRemaining: 4,
      salaryScheduleDollars: [30_000_000, 31_000_000, 32_000_000, 33_000_000],
    };
    waivePlayerFromTeam({ state, teamId: state.userTeamId, playerId: star.playerId, negotiated: true });
    expect(deadMoneyDueThisSeason(state, state.userTeamId)).toBe(Math.round(30_000_000 * 0.85 * 0.05));

    // Enter offseason for 2027-28 contracts
    state.phase = 'options-extensions-fa';
    const session = startUniverseOffseason(state);
    const expected2027DeadMoney = Math.round(31_000_000 * 0.85);
    expect(deadMoneyDueThisSeason(state, state.userTeamId)).toBe(expected2027DeadMoney);
    const payscale = _payscaleForTeam(state, session, state.userTeamId);
    expect(payscale.capSheet.deadMoneyDollars).toBe(expected2027DeadMoney);
    const rosterSalaries = state.players.filter((p) => p.teamId === state.userTeamId).reduce((sum, p) => sum + p.contract.salaryDollars, 0);
    expect(universeTeamPayrollDollars(state, state.userTeamId)).toBe(rosterSalaries + expected2027DeadMoney);
  });

  test('interactive and delegated offseasons preserve and age unsigned players through rollover', () => {
    // Interactive path
    const interactive = buildMinimalLeague(2026);
    for (let i = 0; i < 10; i += 1) {
      interactive.players.push(
        makePlayer({
          id: `int-exp-${String(i)}`,
          teamId: interactive.userTeamId,
          seasonYear: 2026,
          position: POSITIONS[i % POSITIONS.length]!,
          age: 23,
          overall: 62,
          yearsRemaining: 1,
          salaryDollars: 2_000_000,
        }),
      );
    }
    const priorInteractiveCount = interactive.players.length;
    interactive.phase = 'options-extensions-fa';
    startUniverseOffseason(interactive);
    interactive.offseason!.stage = 'free-agency';
    for (let guard = 0; guard < 20 && !interactive.offseason!.completed; guard += 1) {
      advanceUniverseFreeAgencyDay(interactive);
    }
    expect(interactive.offseason!.completed).toBe(true);
    const intUnsigned = interactive.offseason!.unsignedPlayerIds;
    expect(intUnsigned.length).toBeGreaterThan(0);
    for (const id of intUnsigned) {
      expect(interactive.freeAgentPlayers.some((p) => p.playerId === id)).toBe(true);
    }
    const intProg = advanceUniverseProgression(interactive);
    const intRetiredIds = new Set(intProg.retirements.map((r) => r.playerId as string));
    for (const id of intUnsigned) {
      if (intRetiredIds.has(id)) continue;
      const fa = interactive.freeAgentPlayers.find((p) => p.playerId === id);
      expect(fa?.age).toBe(24);
    }
    advanceUniverseNextSeason(interactive);
    for (const id of intUnsigned) {
      if (intRetiredIds.has(id)) {
        expect(interactive.players.some((p) => p.playerId === id)).toBe(false);
        expect(interactive.freeAgentPlayers.some((p) => p.playerId === id)).toBe(false);
      } else {
        const postRoll = interactive.players.find((p) => p.playerId === id) ?? interactive.freeAgentPlayers.find((p) => p.playerId === id);
        expect(postRoll?.age).toBe(24);
      }
    }
    expect(interactive.players.length + interactive.freeAgentPlayers.length + intRetiredIds.size).toBeGreaterThanOrEqual(
      priorInteractiveCount,
    );

    // Direct/delegated path
    const delegated = buildMinimalLeague(2026);
    for (let i = 0; i < 10; i += 1) {
      delegated.players.push(
        makePlayer({
          id: `del-exp-${String(i)}`,
          teamId: delegated.userTeamId,
          seasonYear: 2026,
          position: POSITIONS[i % POSITIONS.length]!,
          age: 23,
          overall: 62,
          yearsRemaining: 1,
          salaryDollars: 2_000_000,
        }),
      );
    }
    const priorDelegatedIds = new Set(delegated.players.map((p) => p.playerId as string));
    delegated.phase = 'options-extensions-fa';
    advanceUniverseOffseason(delegated);
    const delUnsigned = delegated.offseason!.unsignedPlayerIds;
    expect(delUnsigned.length).toBeGreaterThan(0);
    for (const id of delUnsigned) {
      expect(delegated.freeAgentPlayers.some((p) => p.playerId === id)).toBe(true);
    }
    const delProg = advanceUniverseProgression(delegated);
    const delRetiredIds = new Set(delProg.retirements.map((r) => r.playerId as string));
    for (const id of delUnsigned) {
      if (delRetiredIds.has(id)) continue;
      const fa = delegated.freeAgentPlayers.find((p) => p.playerId === id);
      expect(fa?.age).toBe(24);
    }
    advanceUniverseNextSeason(delegated);
    const accountedIds = new Set([
      ...delegated.players.map((p) => p.playerId as string),
      ...delegated.freeAgentPlayers.map((p) => p.playerId as string),
      ...delRetiredIds,
    ]);
    for (const id of priorDelegatedIds) {
      expect(accountedIds.has(id)).toBe(true);
    }
  });

  test('career-ending waived player cannot be re-signed from unsigned pool', () => {
    const state = buildMinimalLeague();
    const star = state.players.find((player) => player.teamId === state.userTeamId)!;
    state.season.health[state.userTeamId]!.players[star.playerId] = {
      playerId: star.playerId,
      fatigue: 10,
      injuryGamesRemaining: 82,
      injuryLabel: 'Achilles rupture',
      injurySeverity: 'season-ending',
      careerEnding: true,
      gamesMissed: 30,
      totalMinutes: 400,
      gamesPlayed: 15,
    };
    waivePlayerFromTeam({ state, teamId: state.userTeamId, playerId: star.playerId, negotiated: false });
    expect(() =>
      signFreeAgentToTeam({ state, teamId: state.userTeamId, playerId: star.playerId, contractKind: 'standard-minimum', years: 1 }),
    ).toThrow(/career-ending injury/i);
  });

  test('buyout ledger collapses past 200 entries without losing active or future dollar obligations', () => {
    const state = buildMinimalLeague(2026);
    const historicalTeam = state.teams[1]!.teamId;
    state.buyouts = Array.from({ length: 199 }, (_, index) => ({
      buyoutId: `old-${String(index)}`,
      teamId: historicalTeam,
      playerId: playerIdSchema.parse(`old-p-${String(index)}`),
      displayName: `Old ${String(index)}`,
      seasonKey: seasonKeyForYear(2026),
      slot: 1,
      negotiated: false,
      remainingGuaranteedDollars: 100_000,
      buyoutDollars: 100_000,
      dueThisSeasonDollars: 100_000,
    }));
    const star = state.players.find((player) => player.teamId === state.userTeamId)!;
    star.contract = { ...star.contract, salaryDollars: 20_000_000, yearsRemaining: 2, salaryScheduleDollars: [20_000_000, 22_000_000] };
    const terms = buyoutTermsFor(star, true, state);
    waivePlayerFromTeam({ state, teamId: state.userTeamId, playerId: star.playerId, negotiated: true });
    expect(state.buyouts.length).toBeLessThanOrEqual(200);
    expect(deadMoneyDueThisSeason(state, state.userTeamId)).toBe(terms.dueThisSeasonDollars);
    expect(deadMoneyDueThisSeason(state, historicalTeam)).toBe(19_900_000);
    const future2027Total = state.buyouts
      .filter((b) => b.teamId === state.userTeamId && b.seasonKey === seasonKeyForYear(2027))
      .reduce((sum, b) => sum + b.dueThisSeasonDollars, 0);
    expect(future2027Total).toBe(terms.futureYears[0]!.dueDollars);
    expect(universeStateSchema.safeParse(state).success).toBe(true);
  });

  test('healthy reserve with 30 DNPs takes no injury durability loss in progression', () => {
    const state = buildMinimalLeague(2026);
    const reserve = state.players.find((player) => player.teamId === state.userTeamId)!;
    reserve.age = 24;
    const startingDurability = reserve.durability.rating;
    state.season.health[state.userTeamId]!.players[reserve.playerId] = {
      playerId: reserve.playerId,
      fatigue: 5,
      injuryGamesRemaining: 0,
      injuryLabel: null,
      gamesMissed: 0,
      totalMinutes: 500,
      gamesPlayed: 52,
    };
    state.season.regularPlayerStats = [
      {
        playerId: reserve.playerId,
        teamId: state.userTeamId,
        gamesPlayed: 52,
        starts: 0,
        seconds: 30_000,
        points: 200,
        rebounds: 80,
        offRebounds: 20,
        assists: 40,
        steals: 10,
        blocks: 5,
        turnovers: 20,
        fouls: 40,
        fgm: 80,
        fga: 180,
        tpm: 20,
        tpa: 60,
        ftm: 20,
        fta: 25,
      },
    ];
    advanceUniverseProgression(state);
    const after = state.players.find((player) => player.playerId === reserve.playerId)!;
    expect(after.durability.rating).toBe(startingDurability);
  });

  test('timeline-aware rollover cuts keep vets on contenders and prospects on rebuilders', () => {
    const makeScenario = (timeline: 'all-in-contender' | 'full-tank') => {
      const state = buildMinimalLeague(2026);
      state.livingAi = {
        seasonYear: 2026,
        plans: [
          {
            teamId: state.userTeamId,
            timeline,
            baseTimeline: timeline,
            gmPersonality: 'analytics-lab',
            targetWindow: timeline === 'full-tank' ? 'sell' : 'buy',
            need: 'best-available',
            replacementPlayerIds: [],
            shutdownPlayerIds: [],
            developmentPlayerId: null,
            rotationSize: 9,
            pivoted: false,
            pivotNote: null,
            tradeCount: 0,
            winPct: timeline === 'full-tank' ? 0.25 : 0.72,
            last10Pct: timeline === 'full-tank' ? 0.2 : 0.8,
          },
        ],
        recentTransactions: [],
      } as unknown as NonNullable<UniverseState['livingAi']>;
      const base = state.players.filter((p) => p.teamId === state.userTeamId);
      for (const p of base) {
        p.summaryRatings.overallRating = 80;
        p.contract = { ...p.contract, yearsRemaining: 2, signedSeasonKey: seasonKeyForYear(2027) };
      }
      const prospect = makePlayer({
        id: 'prospect',
        teamId: state.userTeamId,
        seasonYear: 2026,
        position: 'SF',
        age: 20,
        overall: 60,
        yearsRemaining: 3,
        salaryDollars: 3_000_000,
      });
      prospect.summaryRatings.overallRating = 60;
      prospect.potentialOverall = 85;
      prospect.isRookie = true;
      prospect.contract = { ...prospect.contract, rookieScale: true, signedSeasonKey: seasonKeyForYear(2027) };
      const vet = makePlayer({
        id: 'vet-rot',
        teamId: state.userTeamId,
        seasonYear: 2026,
        position: 'SF',
        age: 34,
        overall: 74,
        yearsRemaining: 1,
        salaryDollars: 10_000_000,
      });
      vet.summaryRatings.overallRating = 74;
      vet.potentialOverall = 74;
      vet.contract = { ...vet.contract, yearsRemaining: 2, signedSeasonKey: seasonKeyForYear(2027) };
      const fill1 = makePlayer({
        id: 'fill-1',
        teamId: state.userTeamId,
        seasonYear: 2026,
        position: 'PG',
        age: 26,
        overall: 80,
        yearsRemaining: 2,
      });
      fill1.summaryRatings.overallRating = 80;
      fill1.contract = { ...fill1.contract, signedSeasonKey: seasonKeyForYear(2027) };
      const fill2 = makePlayer({
        id: 'fill-2',
        teamId: state.userTeamId,
        seasonYear: 2026,
        position: 'SG',
        age: 26,
        overall: 80,
        yearsRemaining: 2,
      });
      fill2.summaryRatings.overallRating = 80;
      fill2.contract = { ...fill2.contract, signedSeasonKey: seasonKeyForYear(2027) };
      state.players.push(prospect, vet, fill1, fill2);
      advanceUniverseNextSeason(state);
      return state;
    };

    const contender = makeScenario('all-in-contender');
    expect(contender.players.some((p) => p.playerId === 'vet-rot')).toBe(true);
    expect(contender.freeAgentPlayers.some((p) => p.playerId === 'prospect')).toBe(true);

    const rebuilder = makeScenario('full-tank');
    expect(rebuilder.players.some((p) => p.playerId === 'prospect')).toBe(true);
    expect(rebuilder.freeAgentPlayers.some((p) => p.playerId === 'vet-rot')).toBe(true);
    // Automatic rollover cut carries full guaranteed obligation (no negotiated discount)
    const cutDeadMoney = rebuilder.buyouts.filter((b) => b.playerId === 'vet-rot');
    expect(cutDeadMoney.length).toBeGreaterThan(0);
    expect(cutDeadMoney.every((b) => !b.negotiated)).toBe(true);
  });

  test('interactive rollover never resurrects retired veterans or reverts aged free agents', () => {
    const state = buildMinimalLeague(2026);
    const vet = makePlayer({
      id: 'ret-vet',
      teamId: state.userTeamId,
      seasonYear: 2026,
      position: 'SF',
      age: 43,
      overall: 62,
      yearsRemaining: 1,
      salaryDollars: 2_000_000,
    });
    const young = makePlayer({
      id: 'age-young',
      teamId: state.userTeamId,
      seasonYear: 2026,
      position: 'PG',
      age: 23,
      overall: 55,
      yearsRemaining: 1,
      salaryDollars: 2_000_000,
    });
    state.players.push(vet, young);
    state.phase = 'options-extensions-fa';
    startUniverseOffseason(state);
    state.offseason!.stage = 'free-agency';
    for (let guard = 0; guard < 20 && !state.offseason!.completed; guard += 1) {
      advanceUniverseFreeAgencyDay(state);
    }
    const prog = advanceUniverseProgression(state);
    const vetRetired = prog.retirements.some((r) => r.playerId === 'ret-vet');
    expect(vetRetired).toBe(true);
    advanceUniverseNextSeason(state);
    expect(state.players.some((p) => p.playerId === 'ret-vet')).toBe(false);
    expect(state.freeAgentPlayers.some((p) => p.playerId === 'ret-vet')).toBe(false);
    const youngAfterRoll =
      state.players.find((p) => p.playerId === 'age-young') ?? state.freeAgentPlayers.find((p) => p.playerId === 'age-young');
    expect(youngAfterRoll?.age).toBe(24);
  });

  test('waiving a newly signed upcoming-season contract records dead money in upcoming season', () => {
    const state = buildMinimalLeague(2026);
    state.phase = 'options-extensions-fa';
    const newlySigned = state.players.find((player) => player.teamId === state.userTeamId)!;
    newlySigned.contract = {
      ...newlySigned.contract,
      salaryDollars: 20_000_000,
      yearsRemaining: 2,
      signedSeasonKey: seasonKeyForYear(2027),
      salaryScheduleDollars: [20_000_000, 22_000_000],
    };
    const terms = buyoutTermsFor(newlySigned, false, state);
    expect(terms.firstSeasonKey).toBe(seasonKeyForYear(2027));
    expect(terms.dueThisSeasonDollars).toBe(20_000_000);
    expect(terms.futureYears[0]?.seasonKey).toBe(seasonKeyForYear(2028));
    expect(terms.futureYears[0]?.dueDollars).toBe(22_000_000);

    waivePlayerFromTeam({ state, teamId: state.userTeamId, playerId: newlySigned.playerId, negotiated: false });
    expect(deadMoneyDueThisSeason(state, state.userTeamId)).toBe(20_000_000);
    expect(state.buyouts.some((b) => b.seasonKey === seasonKeyForYear(2026) && b.playerId === newlySigned.playerId)).toBe(false);
  });

  test('offseason payroll projects scheduled multi-year raises for upcoming season', () => {
    const state = buildMinimalLeague(2026);
    state.phase = 'options-extensions-fa';
    const star = state.players.find((player) => player.teamId === state.userTeamId)!;
    star.contract = {
      ...star.contract,
      salaryDollars: 45_000_000,
      yearsRemaining: 3,
      signedSeasonKey: seasonKeyForYear(2026),
      salaryScheduleDollars: [45_000_000, 48_600_000, 52_488_000],
    };
    const otherSalaries = state.players
      .filter((p) => p.teamId === state.userTeamId && p.playerId !== star.playerId)
      .reduce((sum, p) => sum + p.contract.salaryDollars, 0);
    expect(universeTeamPayrollDollars(state, state.userTeamId)).toBe(otherSalaries + 48_600_000);
  });
});
