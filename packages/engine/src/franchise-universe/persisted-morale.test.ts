import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  universePersistedMoraleSchema,
  type UniversePlayer,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { createSyntheticUniversePlayer } from './player-factory.ts';
import { createUniverseBaseState, type UniverseInitialTeam } from './state.ts';
import { ensureHealthForRoster } from './phases/game-sim.ts';
import { advancePersistedMorale, saturatingBlockCounter } from './persisted-morale.ts';
import { applyUniverseStarPatience } from './patience.ts';
import { demandStageFor, nextPersistedMoodInt } from './systems/mood.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED = seedSchema.parse(seedFromString('persisted-morale-lifecycle'));
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

function makePlayer(input: {
  id: string;
  teamId: string;
  seasonYear: number;
  position: (typeof POSITIONS)[number];
  overall: number;
}): UniversePlayer {
  const playerSeed = seedSchema.parse(seedFromString(`persisted-morale:${input.id}`));
  const pid = playerIdSchema.parse(input.id);
  return createSyntheticUniversePlayer({
    playerId: pid,
    playerVersionId: playerVersionId(pid, input.teamId as never, 'audit', seasonKeyForYear(input.seasonYear)),
    displayName: `Player ${input.id}`,
    teamId: input.teamId as never,
    age: 26,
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
    draftYear: input.seasonYear - 7,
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
          // p-*-0 is a genuine star (88); everyone else sits below the
          // 78-overall core line (70-77).
          overall: i === 0 ? 88 : 70 + (i % 8),
        }),
      );
    }
  }
  const state = createUniverseBaseState({
    runId: 'persisted-morale-run',
    runSeed: RUN_SEED,
    nowIso: '2026-01-01T00:00:00.000Z',
    seasonYear,
    userTeamId: teamA,
    teams,
    players,
    persistedMorale: true,
  });
  ensureHealthForRoster(state);
  return state;
}

describe('integer mood convergence', () => {
  const settle = (start: number, target: number, steps = 82): number => {
    let mood = start;
    for (let i = 0; i < steps; i += 1) {
      mood = nextPersistedMoodInt(mood, { derivedMorale: target, blockWinPct: 0.5, losingBlocks: 0 });
      expect(Number.isInteger(mood)).toBe(true);
    }
    return mood;
  };

  test('small gaps close instead of stalling one threshold short', () => {
    expect(settle(54, 57)).toBe(57);
    expect(settle(37, 40)).toBe(40);
    expect(settle(57, 54)).toBe(54);
  });

  test('large gaps reach the target, not an asymptote below it', () => {
    expect(settle(60, 90)).toBe(90);
    expect(settle(90, 60)).toBe(60);
  });
});

describe('demand derivation gates star patience to core players', () => {
  test('a happy sub-core player with stale low patience is content', () => {
    expect(demandStageFor({ mood: 87, patience: 20, shortMinutesBlocks: 0, pressLeakBlocks: 0, starEligible: false })).toBe('content');
    // The same facts still escalate a genuine star.
    expect(demandStageFor({ mood: 87, patience: 20, shortMinutesBlocks: 0, pressLeakBlocks: 0 })).toBe('press-leak');
    expect(demandStageFor({ mood: 87, patience: 20, shortMinutesBlocks: 0, pressLeakBlocks: 0, starEligible: true })).toBe('press-leak');
  });

  test('sub-core players can still formally demand on deep misery alone', () => {
    expect(demandStageFor({ mood: 28, patience: 80, shortMinutesBlocks: 0, pressLeakBlocks: 0, starEligible: false })).toBe(
      'formal-demand',
    );
    expect(demandStageFor({ mood: 28, patience: 80, shortMinutesBlocks: 0, pressLeakBlocks: 0 })).toBe('press-leak');
  });
});

describe('persisted morale lifecycle', () => {
  test('happy sub-core player escapes a stale low-patience press leak; a star does not', () => {
    const state = buildLeague();
    const bench = state.players.find((p) => p.playerId === 'p-0-1')!;
    const star = state.players.find((p) => p.playerId === 'p-0-0')!;
    expect(bench.summaryRatings.overallRating).toBeLessThan(78);
    expect(star.summaryRatings.overallRating).toBeGreaterThanOrEqual(78);
    for (const player of [bench, star]) {
      player.persistedMood = 87;
      player.starPatience = 20;
      player.demandStage = 'press-leak';
      player.moodSeasonYear = state.seasonYear;
    }
    advancePersistedMorale(state);
    expect(bench.demandStage).toBe('content');
    expect(star.demandStage).toBe('press-leak');
  });

  test('seasonal evaluation drifts sub-core patience back toward the initial value', () => {
    const state = buildLeague();
    const bench = state.players.find((p) => p.playerId === 'p-0-1')!;
    bench.starPatience = 20;
    applyUniverseStarPatience(state);
    // 20 + (70 - 20) * 0.25 = 32.5 -> 33: recovering, not frozen at 20.
    expect(bench.starPatience).toBe(33);
  });

  test('block counters saturate at the schema maximum instead of invalidating the save', () => {
    let counter = 0;
    for (let i = 0; i < 1005; i += 1) counter = saturatingBlockCounter(counter);
    expect(counter).toBe(999);

    const state = buildLeague();
    const store = state.persistedMorale!;
    const star = state.players.find((p) => p.playerId === 'p-0-0')!;
    store.pressLeakBlocks[star.playerId] = 999;
    store.shortMinutesBlocks[star.playerId] = 999;
    store.losingSlots[star.teamId] = 999;
    star.persistedMood = 40;
    star.starPatience = 28;
    star.moodSeasonYear = state.seasonYear;
    advancePersistedMorale(state);
    for (const value of [store.pressLeakBlocks[star.playerId], store.shortMinutesBlocks[star.playerId], store.losingSlots[star.teamId]]) {
      expect(value).toBeLessThanOrEqual(999);
    }
    expect(() => universePersistedMoraleSchema.parse(store)).not.toThrow();
  });

  test('multi-season morale + patience loops keep the persisted store schema-valid', () => {
    const state = buildLeague();
    const star = state.players.find((p) => p.playerId === 'p-0-0')!;
    star.persistedMood = 30;
    star.starPatience = 15;
    star.moodSeasonYear = state.seasonYear;
    for (let season = 0; season < 5; season += 1) {
      for (let slot = 0; slot < 30; slot += 1) advancePersistedMorale(state);
      applyUniverseStarPatience(state);
      const store = state.persistedMorale!;
      expect(() => universePersistedMoraleSchema.parse(store)).not.toThrow();
      for (const player of state.players) {
        if (player.persistedMood !== undefined) {
          expect(Number.isInteger(player.persistedMood)).toBe(true);
          expect(player.persistedMood).toBeGreaterThanOrEqual(0);
          expect(player.persistedMood).toBeLessThanOrEqual(100);
        }
        expect(player.starPatience).toBeGreaterThanOrEqual(0);
        expect(player.starPatience).toBeLessThanOrEqual(100);
      }
    }
  });
});
