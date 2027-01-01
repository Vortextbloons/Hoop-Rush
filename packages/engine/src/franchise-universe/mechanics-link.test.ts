import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type UniversePlayer,
  type UniversePlayerSeasonStats,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { createSyntheticUniversePlayer } from './player-factory.ts';
import { createUniverseBaseState, type UniverseInitialTeam } from './state.ts';
import { ensureHealthForRoster } from './phases/game-sim.ts';
import { advanceUniverseProgression } from './phases/progression.ts';
import { advanceUniverseNextSeason } from './phases/next-season.ts';
import { universeTeamCoachingFor } from './game-plan.ts';
import { resolveUniverseRotation } from './rotation.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { playerTradeValue } from '../trade/valuation.ts';
import { expectedMarketSalaryDollars } from '../offseason/contracts.ts';
import { createStaffMarketState, staffDevelopmentMultiplier } from './systems/staff-market.ts';
import { demandStageFor, nextPersistedMood } from './systems/mood.ts';
import { physicalAdjustmentFor } from './phases/game-sim.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED = seedSchema.parse(seedFromString('mechanics-link-audit'));
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

function makePlayer(input: {
  id: string;
  teamId: string;
  seasonYear: number;
  position: (typeof POSITIONS)[number];
  age: number;
  overall: number;
}): UniversePlayer {
  const playerSeed = seedSchema.parse(seedFromString(`mechanics-link:${input.id}`));
  const pid = playerIdSchema.parse(input.id);
  return createSyntheticUniversePlayer({
    playerId: pid,
    playerVersionId: playerVersionId(pid, input.teamId as never, 'audit', seasonKeyForYear(input.seasonYear)),
    displayName: `Player ${input.id}`,
    teamId: input.teamId as never,
    age: input.age,
    primaryPosition: input.position,
    playablePositions: [input.position],
    overall: input.overall,
    seed: playerSeed,
    trajectorySeed: playerSeed,
    contract: {
      salaryDollars: 8_000_000,
      yearsRemaining: 3,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      signedSeasonKey: seasonKeyForYear(input.seasonYear),
    },
    isRookie: false,
    draftYear: input.seasonYear - Math.max(0, input.age - 19),
  });
}

function buildLeague(seasonYear = 2026): UniverseState {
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
          age: i === 0 ? 21 : 24 + (i % 6),
          overall: i === 0 ? 74 : 70 + (i % 10),
        }),
      );
    }
  }
  const state = createUniverseBaseState({
    runId: 'mechanics-link-run',
    runSeed: RUN_SEED,
    nowIso: '2026-01-01T00:00:00.000Z',
    seasonYear,
    userTeamId: teamA,
    teams,
    players,
  });
  ensureHealthForRoster(state);
  return state;
}

function normalizeMarketPair(state: UniverseState): { prospect: UniversePlayer; finished: UniversePlayer } {
  const prospect = state.players.find((p) => p.playerId === 'p-0-0')!;
  const finished = state.players.find((p) => p.playerId === 'p-1-0')!;
  for (const player of [prospect, finished]) {
    player.age = 21;
    player.summaryRatings = { ...player.summaryRatings, overallRating: 74 };
    player.contract = { ...player.contract, salaryDollars: 8_000_000, yearsRemaining: 3 };
  }
  prospect.potentialOverall = 95;
  finished.potentialOverall = 76;
  prospect.durability = { ...prospect.durability, rating: 75 };
  finished.durability = { ...finished.durability, rating: 75 };
  return { prospect, finished };
}

describe('market pricing sees ceiling and durability', () => {
  test('same age/OVR/contract: high-potential prospect is worth more than a finished player', () => {
    const state = buildLeague();
    const { prospect, finished } = normalizeMarketPair(state);
    const index = toTradeLeagueIndex(state);
    expect(playerTradeValue(index, prospect.playerId, 'team-b')).toBeGreaterThan(playerTradeValue(index, finished.playerId, 'team-b') + 5);
  });

  test('fragile players are discounted versus equally rated durable peers', () => {
    const state = buildLeague();
    const { prospect, finished } = normalizeMarketPair(state);
    prospect.potentialOverall = 80;
    finished.potentialOverall = 80;
    prospect.durability = { ...prospect.durability, rating: 92 };
    finished.durability = { ...finished.durability, rating: 48 };
    const index = toTradeLeagueIndex(state);
    expect(playerTradeValue(index, prospect.playerId, 'team-b')).toBeGreaterThan(playerTradeValue(index, finished.playerId, 'team-b') + 3);
  });

  test('young free-agent salary expectations price in potential; absent potential is neutral', () => {
    const withUpside = expectedMarketSalaryDollars({ age: 21, overall: 74, potentialOverall: 95 }, 2026, 2026);
    const plain = expectedMarketSalaryDollars({ age: 21, overall: 74 }, 2026, 2026);
    const noGap = expectedMarketSalaryDollars({ age: 21, overall: 74, potentialOverall: 74 }, 2026, 2026);
    expect(withUpside).toBeGreaterThan(plain);
    expect(noGap).toBe(plain);
  });
});

describe('scheme fit actually grows', () => {
  test('fit persists and increases after a season of real reps', () => {
    const state = buildLeague();
    const young = state.players.find((p) => p.playerId === 'p-0-0')!;
    state.coaching = { ...state.coaching, schemeId: 'pace-and-space' };
    const before = universeTeamCoachingFor(state, 'team-a').fit.fitByPlayer[young.playerId]!;
    const row: UniversePlayerSeasonStats = {
      playerId: young.playerId,
      teamId: young.teamId,
      gamesPlayed: 70,
      starts: 60,
      seconds: 70 * 30 * 60,
      points: 1000,
      rebounds: 300,
      offRebounds: 60,
      assists: 200,
      steals: 60,
      blocks: 30,
      turnovers: 130,
      fouls: 140,
      fgm: 400,
      fga: 850,
      tpm: 120,
      tpa: 340,
      ftm: 180,
      fta: 230,
    };
    state.season.regularPlayerStats = [row];
    advanceUniverseNextSeason(state);
    const persisted = state.coaching.schemeFitByTeam?.['team-a'];
    expect(persisted).toBeDefined();
    expect(persisted!.seasonsInScheme).toBeGreaterThanOrEqual(1);
    expect(persisted!.fitByPlayer[young.playerId]).toBeGreaterThan(before);
    const after = universeTeamCoachingFor(state, 'team-a').fit.fitByPlayer[young.playerId]!;
    expect(after).toBeGreaterThan(before);
  });
});

describe('playoff rotation tightening', () => {
  test('stars gain minutes and bench loses them in the playoffs', () => {
    const state = buildLeague();
    const roster = state.players.filter((p) => p.teamId === state.userTeamId);
    const ranked = [...roster].sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating);
    const regular = resolveUniverseRotation(roster, {}, null).minuteTargets;
    const playoffs = resolveUniverseRotation(roster, {}, null, { phase: 'playoffs' }).minuteTargets;
    const sumOf = (targets: Record<string, number>, group: typeof ranked) => group.reduce((sum, p) => sum + (targets[p.playerId] ?? 0), 0);
    // Playoff tightening concentrates minutes in the top 6 and takes them
    // from the 7th/8th men (the rotation shrinks from ~9 to ~7; deep-bench
    // share can wobble with cap redistribution, so assert on those groups).
    expect(sumOf(playoffs, ranked.slice(0, 6))).toBeGreaterThan(sumOf(regular, ranked.slice(0, 6)));
    expect(sumOf(playoffs, ranked.slice(6, 8))).toBeLessThan(sumOf(regular, ranked.slice(6, 8)));
  });
});

describe('identity traits and physical tools have teeth', () => {
  test('demand stage derives purely from mood and patience thresholds', () => {
    expect(demandStageFor({ mood: 80, patience: 80, shortMinutesBlocks: 0, pressLeakBlocks: 0 })).toBe('content');
    expect(demandStageFor({ mood: 50, patience: 50, shortMinutesBlocks: 0, pressLeakBlocks: 0 })).toBe('grumbling');
    // Formal demand needs the deep-unhappy + low-patience gate.
    expect(demandStageFor({ mood: 28, patience: 30, shortMinutesBlocks: 0, pressLeakBlocks: 0 })).toBe('formal-demand');
    expect(demandStageFor({ mood: 28, patience: 80, shortMinutesBlocks: 0, pressLeakBlocks: 0 })).toBe('press-leak');
    // Sustained short minutes on an unhappy player force role pushback.
    expect(demandStageFor({ mood: 49, patience: 80, shortMinutesBlocks: 2, pressLeakBlocks: 0 })).toBe('role-pushback');
    // No hysteresis: a content player stops demanding immediately.
    expect(demandStageFor({ mood: 70, patience: 70, shortMinutesBlocks: 3, pressLeakBlocks: 0 })).toBe('content');
  });

  test('persisted mood moves toward the derived anchor; losing slides drag it down', () => {
    const recovering = nextPersistedMood(50, { derivedMorale: 80, blockWinPct: 0.5, losingBlocks: 0 });
    expect(recovering).toBeGreaterThan(50);
    expect(recovering).toBeLessThan(80);
    const sliding = nextPersistedMood(50, { derivedMorale: 80, blockWinPct: 0.3, losingBlocks: 4 });
    expect(sliding).toBeLessThan(recovering);
  });

  test('long wingspan adds rim protection; playoff-risers only rise in the playoffs', () => {
    const state = buildLeague();
    const player = state.players.find((p) => p.playerId === 'p-0-2')!;
    expect(player.identity).toBeDefined();
    player.heightInches = 79;
    player.identity = { ...player.identity!, wingspanInches: 86, traits: ['playoff-riser'] };
    const regular = physicalAdjustmentFor(player, 'regular-season');
    expect(regular.block).toBe(3);
    expect(regular.defensiveRebound).toBe(2);
    expect(regular.offensiveIq).toBeUndefined();
    const playoffs = physicalAdjustmentFor(player, 'playoffs');
    expect(playoffs.offensiveIq).toBe(2);
    expect(playoffs.ballHandling).toBe(1);
  });

  test('young strong wings grow into frontcourt eligibility', () => {
    const state = buildLeague();
    const wing = state.players.find((p) => p.playerId === 'p-0-2')!;
    expect(wing.positions.primary).toBe('SF');
    wing.age = 20;
    wing.heightInches = 81;
    wing.detailedRatings = { ...wing.detailedRatings, strength: 78 };
    advanceUniverseProgression(state);
    const after = state.players.find((p) => p.playerId === 'p-0-2')!;
    expect(after).toBeDefined();
    expect(after!.positions.playable).toContain('PF');
    expect(after!.positions.playable).toContain('C');
  });
});

describe('staff development spread', () => {
  test('elite development staffs now matter materially more than poor ones', () => {
    const state = buildLeague();
    const staffState = createStaffMarketState({ state, runSeed: state.runSeed, emit: () => {} });
    const team = staffState.teams.get('team-a')!;
    const setDev = (value: number) => {
      for (const role of ['head-coach', 'development-coach'] as const) {
        const member = team.staff[role];
        if (member) team.staff[role] = { ...member, attributes: { ...member.attributes, development: value } };
      }
    };
    setDev(0);
    const lo = staffDevelopmentMultiplier(staffState, 'team-a');
    setDev(50);
    const mid = staffDevelopmentMultiplier(staffState, 'team-a');
    setDev(100);
    const hi = staffDevelopmentMultiplier(staffState, 'team-a');
    expect(lo).toBeLessThan(1);
    expect(mid).toBeGreaterThan(1.05);
    expect(hi).toBeGreaterThan(1.2);
    expect(hi - lo).toBeGreaterThan(0.25);
  });
});
