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
import { createUniverseRuntimeDriver } from './universe-runtime.ts';
import {
  buildLeagueTradeAvailability,
  buildOrCarryOverOrganizationalPlans,
  buildPreseasonExpectations,
  classifyPlayerTradeAvailability,
  deriveChampionshipWindow,
} from './organizational-plans.ts';
import { ensureHealthForRoster } from './phases/game-sim.ts';
import { signFreeAgentToTeam, waivePlayerFromTeam } from './roster.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED = seedSchema.parse(seedFromString('franchise-universe-phase2'));
const NOW = '2026-01-01T00:00:00.000Z';
const POSITIONS: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function makePlayer(input: {
  id: string;
  teamId: UniversePlayer['teamId'];
  seasonYear: number;
  position: Position;
  age: number;
  overall: number;
  potentialOverall?: number;
  salaryDollars?: number;
  yearsRemaining?: number;
}): UniversePlayer {
  const pid = playerIdSchema.parse(input.id);
  const playerSeed = seedSchema.parse(seedFromString(`phase2:${input.id}`));
  const player = createSyntheticUniversePlayer({
    playerId: pid,
    playerVersionId: playerVersionId(pid, input.teamId, 'phase2', seasonKeyForYear(input.seasonYear)),
    displayName: `Player ${input.id}`,
    teamId: input.teamId,
    age: input.age,
    primaryPosition: input.position,
    playablePositions: [input.position],
    overall: input.overall,
    seed: playerSeed,
    trajectorySeed: playerSeed,
    contract: {
      salaryDollars: input.salaryDollars ?? 12_000_000,
      yearsRemaining: input.yearsRemaining ?? 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      signedSeasonKey: seasonKeyForYear(input.seasonYear),
    },
    isRookie: false,
    draftYear: input.seasonYear - Math.max(0, input.age - 19),
  });
  player.summaryRatings.overallRating = input.overall;
  if (input.potentialOverall !== undefined) {
    player.potentialOverall = input.potentialOverall;
  }
  return player;
}

function buildLeague(seasonYear = 2026): UniverseState {
  const teamA = franchiseIdSchema.parse('team-a');
  const teamB = franchiseIdSchema.parse('team-b');
  const teams: UniverseInitialTeam[] = [
    { teamId: teamA, displayName: 'Contenders', abbreviation: 'CNT', conference: 'east' },
    { teamId: teamB, displayName: 'Rebuilders', abbreviation: 'RBL', conference: 'west' },
  ];
  const players: UniversePlayer[] = [];
  for (let i = 0; i < 12; i += 1) {
    players.push(
      makePlayer({
        id: `a-${String(i)}`,
        teamId: teamA,
        seasonYear,
        position: POSITIONS[i % 5]!,
        age: i < 2 ? 32 : 27,
        overall: 85 - i,
        potentialOverall: 86 - i,
      }),
    );
    players.push(
      makePlayer({
        id: `b-${String(i)}`,
        teamId: teamB,
        seasonYear,
        position: POSITIONS[i % 5]!,
        age: 21 + (i % 3),
        overall: 68 - (i % 4),
        potentialOverall: 82 - (i % 4),
      }),
    );
  }
  const state = createUniverseBaseState({
    runId: 'phase2-run',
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

describe('phase 2 living league systems', () => {
  test('derives championship windows from roster age and timeline', () => {
    const state = buildLeague();
    const teamA = state.players.filter((p) => p.teamId === 'team-a');
    const teamB = state.players.filter((p) => p.teamId === 'team-b');
    expect(deriveChampionshipWindow(teamA, 'all-in-contender')).toBe('closing');
    expect(deriveChampionshipWindow(teamB, 'full-tank')).toBe('rebuilding');
    expect(deriveChampionshipWindow(teamB, 'playoff-hopeful')).toBe('emerging');
  });

  test('builds preseason expectations and carries multi-year organizational plans across seasons', () => {
    const state = buildLeague(2026);
    const timelines = new Map([
      ['team-a', 'all-in-contender' as const],
      ['team-b', 'full-tank' as const],
    ]);
    const expectations = buildPreseasonExpectations(state, timelines);
    expect(expectations).toHaveLength(2);
    expect(expectations[0]!.teamId).toBe('team-a');
    expect(expectations[0]!.expectedWins).toBeGreaterThan(expectations[1]!.expectedWins);

    const year1Plans = buildOrCarryOverOrganizationalPlans({ state, priorPlans: [], timelines, expectations });
    const rebuilderY1 = year1Plans.find((p) => p.teamId === 'team-b')!;
    expect(rebuilderY1.direction).toBe('build-around-youth');
    expect(rebuilderY1.patienceRemaining).toBe(3);

    // Advance one season with a small timeline shift — team-b stays committed to youth build!
    state.seasonYear = 2027;
    state.seasonKey = seasonKeyForYear(2027);
    const shiftedTimelines = new Map([
      ['team-a', 'all-in-contender' as const],
      ['team-b', 'playoff-hopeful' as const],
    ]);
    const year2Plans = buildOrCarryOverOrganizationalPlans({ state, priorPlans: year1Plans, timelines: shiftedTimelines, expectations });
    const rebuilderY2 = year2Plans.find((p) => p.teamId === 'team-b')!;
    expect(rebuilderY2.direction).toBe('build-around-youth');
    expect(rebuilderY2.startedSeasonYear).toBe(2026);
    expect(rebuilderY2.patienceRemaining).toBe(2);
    expect(rebuilderY2.directionSummary).toContain('Year 2');
  });

  test('classifies player trade availability tiers accurately', () => {
    const state = buildLeague(2026);
    const timelines = new Map([
      ['team-a', 'all-in-contender' as const],
      ['team-b', 'full-tank' as const],
    ]);
    const expectations = buildPreseasonExpectations(state, timelines);
    const orgPlans = buildOrCarryOverOrganizationalPlans({ state, priorPlans: [], timelines, expectations });
    const planA = orgPlans.find((p) => p.teamId === 'team-a')!;
    const starA = state.players.find((p) => p.playerId === 'a-0')!;
    expect(classifyPlayerTradeAvailability(starA, planA, false).tier).toBe('cornerstone');

    const badContract = makePlayer({
      id: 'heavy-vet',
      teamId: state.userTeamId,
      seasonYear: 2026,
      position: 'PF',
      age: 31,
      overall: 73,
      salaryDollars: 28_000_000,
    });
    expect(classifyPlayerTradeAvailability(badContract, planA, false).tier).toBe('salary-dump');

    const avail = buildLeagueTradeAvailability(state, orgPlans, new Set(['team-b']));
    expect(avail.length).toBeGreaterThan(0);
  });

  test('living AI driver persists and validates organizational plans, expectations, and trade availability', () => {
    const state = buildLeague(2026);
    const driver = createUniverseRuntimeDriver(state);
    driver.prepare?.(state);
    expect(state.livingAi?.organizationalPlans?.length).toBe(2);
    expect(state.livingAi?.preseasonExpectations?.length).toBe(2);
    expect(state.livingAi?.tradeAvailability?.length).toBeGreaterThan(0);
    expect(universeStateSchema.safeParse(state).success).toBe(true);

    // Roll to 2027 — driver carries over organizationalPlans from 2026 snapshot!
    const prevStarted = state.livingAi!.organizationalPlans![0]!.startedSeasonYear;
    state.seasonYear = 2027;
    state.seasonKey = seasonKeyForYear(2027);
    const driverY2 = createUniverseRuntimeDriver(state);
    driverY2.prepare?.(state);
    expect(state.livingAi?.organizationalPlans?.[0]?.startedSeasonYear).toBe(prevStarted);
  });

  test('unsigned-player market blocks early-season minimum poaching by weak teams and softens late', () => {
    const state = buildLeague(2026);
    const star = state.players.find((p) => p.playerId === 'a-0')!;
    star.summaryRatings.overallRating = 84;
    waivePlayerFromTeam({ state, teamId: 'team-a', playerId: star.playerId, negotiated: false });
    // Give team-b a 2-10 start (sub-.450 win pct) early in the season
    state.phase = 'regular-season';
    state.season.completedRegularSlots = 12;
    state.season.games = Array.from({ length: 12 }, (_, idx) => ({
      gameId: `g-${String(idx)}`,
      phase: 'regular' as const,
      slot: idx + 1,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: idx,
      homeTeamId: franchiseIdSchema.parse('team-b'),
      awayTeamId: franchiseIdSchema.parse('team-a'),
      homePoints: idx < 2 ? 110 : 95,
      awayPoints: idx < 2 ? 100 : 112,
      overtimePeriods: 0,
      possessions: 98,
    }));
    expect(() =>
      signFreeAgentToTeam({ state, teamId: 'team-b', playerId: star.playerId, contractKind: 'standard-minimum', years: 1 }),
    ).toThrow(/holding out/i);

    // Late-season softening (slot 60): player accepts the minimum deal
    state.season.completedRegularSlots = 60;
    const outcome = signFreeAgentToTeam({ state, teamId: 'team-b', playerId: star.playerId, contractKind: 'standard-minimum', years: 1 });
    expect(outcome.playerName).toBe(star.displayName);
  });
});
