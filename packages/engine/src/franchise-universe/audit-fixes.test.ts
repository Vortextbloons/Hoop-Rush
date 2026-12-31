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
import { startUniverseOffseason } from './offseason-session.ts';
import { ensureHealthForRoster } from './phases/game-sim.ts';
import { advanceUniverseProgression } from './phases/progression.ts';
import { advanceUniverseNextSeason } from './phases/next-season.ts';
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
});
