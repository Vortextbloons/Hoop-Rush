import type {
  UniversePersistedMorale,
  UniversePlayer,
  UniverseState,
  SimulationRatings,
  SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { DEMAND_STAGE_ORDER, demandStageFor, moodNudgeFor, nextPersistedMoodInt } from './systems/mood.ts';
import { buildUniverseMoraleContext, evaluateUniverseMoraleWithContext } from './morale.ts';
import { OFFSEASON_CORE_MIN_OVERALL } from '../offseason/index.ts';
import { clamp, round1 } from './util.ts';

/**
 * Block counters saturate at the save schema's maximum (999) instead of
 * growing without bound: gameplay only reads small thresholds (>= 2, or
 * the capped losing-slide drag), so saturation changes no behavior —
 * but an unbounded counter makes long-running saves fail validation.
 */
export const MAX_PERSISTED_BLOCK_COUNTER = 999;

export function saturatingBlockCounter(current: number): number {
  return Math.min(MAX_PERSISTED_BLOCK_COUNTER, Math.max(0, Math.floor(current)) + 1);
}

export function emptyPersistedMoraleStore(teamIds: readonly string[]): UniversePersistedMorale {
  return {
    teamChemistry: Object.fromEntries(teamIds.map((teamId) => [teamId, 62])),
    losingSlots: {},
    shortMinutesBlocks: {},
    pressLeakBlocks: {},
  };
}

/** A veteran mentor is a 29+ teammate whose identity carries glue/character. */
function hasVeteranMentor(roster: readonly UniversePlayer[]): boolean {
  return roster.some(
    (player) =>
      player.age >= 29 && (player.identity?.traits.includes('locker-room-glue') === true || (player.identity?.characterScore ?? 0) >= 70),
  );
}

/**
 * Ratings/tendencies for the game sim with this player's persisted-mood
 * nudge applied. Returns undefined when persistence is off or the player
 * has no persisted mood yet, so legacy behavior is untouched.
 */
interface MoodAdjustedCacheEntry {
  readonly chemistry: number;
  readonly mood: number | undefined;
  readonly age: number;
  readonly detailedRatings: UniversePlayer['detailedRatings'];
  readonly tendencies: UniversePlayer['tendencies'];
  readonly result: { readonly ratings: SimulationRatings; readonly tendencies: SimulationTendencies } | undefined;
}

const moodAdjustedCache = new WeakMap<UniversePlayer, MoodAdjustedCacheEntry>();

export function moodAdjustedRatings(
  state: UniverseState,
  player: UniversePlayer,
): { readonly ratings: SimulationRatings; readonly tendencies: SimulationTendencies } | undefined {
  const store = state.persistedMorale;
  if (store === undefined || player.persistedMood === undefined) return undefined;
  const chemistry = store.teamChemistry[player.teamId] ?? 62;
  const cached = moodAdjustedCache.get(player);
  if (
    cached !== undefined &&
    cached.chemistry === chemistry &&
    cached.mood === player.persistedMood &&
    cached.age === player.age &&
    cached.detailedRatings === player.detailedRatings &&
    cached.tendencies === player.tendencies
  ) {
    return cached.result;
  }
  const nudge = moodNudgeFor({ mood: player.persistedMood, chemistry });
  const ratingEntries = Object.entries(nudge.ratings);
  const tendencyEntries = Object.entries(nudge.tendencies);
  if (ratingEntries.length === 0 && tendencyEntries.length === 0) {
    moodAdjustedCache.set(player, {
      chemistry,
      mood: player.persistedMood,
      age: player.age,
      detailedRatings: player.detailedRatings,
      tendencies: player.tendencies,
      result: undefined,
    });
    return undefined;
  }
  const ratings: Record<string, number> = { ...player.detailedRatings };
  for (const [ratingKey, shift] of ratingEntries) {
    ratings[ratingKey] = clamp(Math.round((ratings[ratingKey] ?? 0) + (shift ?? 0)), 5, 99);
  }
  const tendencies: Record<string, number> = { ...player.tendencies };
  for (const [tendencyKey, shift] of tendencyEntries) {
    tendencies[tendencyKey] = clamp(round1((tendencies[tendencyKey] ?? 0) + (shift ?? 0)), 0, 100);
  }
  const result = { ratings: ratings as SimulationRatings, tendencies: tendencies as SimulationTendencies };
  moodAdjustedCache.set(player, {
    chemistry,
    mood: player.persistedMood,
    age: player.age,
    detailedRatings: player.detailedRatings,
    tendencies: player.tendencies,
    result,
  });
  return result;
}

function recentWindowWinPctByTeam(state: UniverseState): Map<string, number> {
  const resultsByTeam = new Map<string, boolean[]>();
  for (const game of state.season.games) {
    if (game.phase !== 'regular') continue;
    const homeWon = game.homePoints > game.awayPoints;
    let homeResults = resultsByTeam.get(game.homeTeamId);
    if (homeResults === undefined) {
      homeResults = [];
      resultsByTeam.set(game.homeTeamId, homeResults);
    }
    homeResults.push(homeWon);
    let awayResults = resultsByTeam.get(game.awayTeamId);
    if (awayResults === undefined) {
      awayResults = [];
      resultsByTeam.set(game.awayTeamId, awayResults);
    }
    awayResults.push(!homeWon);
  }
  const winPctByTeam = new Map<string, number>();
  for (const team of state.teams) {
    const window = (resultsByTeam.get(team.teamId) ?? []).slice(-10);
    if (window.length === 0) {
      winPctByTeam.set(team.teamId, 0.5);
      continue;
    }
    const wins = window.filter((won) => won).length;
    winPctByTeam.set(team.teamId, wins / window.length);
  }
  return winPctByTeam;
}

/**
 * Advance persisted mood/chemistry one simulated slot. Called by the
 * regular-season loop after each slot's games. No-op on legacy saves.
 * Star patience is NOT synced here: the seasonal patience evaluation
 * (offseason) is its single writer besides team-move recovery. That
 * evaluator also drifts sub-core players' stale patience back toward
 * the initial value each season, and demand derivation ignores
 * patience below the core line entirely — so losing star eligibility
 * can never strand a player in permanent dissatisfaction.
 */
export function advancePersistedMorale(state: UniverseState): void {
  const store = state.persistedMorale;
  if (store === undefined) return;

  const moraleContext = buildUniverseMoraleContext(state);
  const windowWinPctByTeam = recentWindowWinPctByTeam(state);
  for (const team of state.teams) {
    const teamId = team.teamId;
    const roster = moraleContext.rosters.get(teamId) ?? [];
    if (roster.length === 0) continue;
    const board = evaluateUniverseMoraleWithContext(moraleContext, teamId);
    const derivedById = new Map(board.players.map((p) => [p.playerId, p]));
    const windowWinPct = windowWinPctByTeam.get(teamId) ?? 0.5;

    const losingSlots = windowWinPct < 0.4 ? saturatingBlockCounter(store.losingSlots[teamId] ?? 0) : 0;
    store.losingSlots[teamId] = losingSlots;

    const hasMentor = hasVeteranMentor(roster);
    store.teamChemistry[teamId] = clamp(round1(board.teammateChemistry + (hasMentor ? 2 : 0)), 5, 97);

    for (const player of roster) {
      const derived = derivedById.get(player.playerId);
      if (derived === undefined) continue;

      let mood = player.persistedMood ?? derived.morale;
      if (player.persistedMood !== undefined && player.moodSeasonYear !== state.seasonYear) {
        // New season: last year's grudges mostly fade.
        mood = round1(mood + (62 - mood) * 0.4);
      }

      const shortBlocks = derived.minutesRatio < 0.65 ? saturatingBlockCounter(store.shortMinutesBlocks[player.playerId] ?? 0) : 0;
      store.shortMinutesBlocks[player.playerId] = shortBlocks;

      mood = nextPersistedMoodInt(mood, { derivedMorale: derived.morale, blockWinPct: windowWinPct, losingBlocks: losingSlots / 10 });

      // Structure-dependent players sour without a veteran mentor on the roster.
      if (player.identity?.traits.includes('needs-structure') === true && !hasMentor) {
        mood = round1(clamp(mood - 2, 0, 100));
      }
      const pressBlocks = store.pressLeakBlocks[player.playerId] ?? 0;
      const stage = demandStageFor({
        mood,
        patience: player.starPatience,
        shortMinutesBlocks: shortBlocks,
        pressLeakBlocks: pressBlocks,
        // Star patience is seasonal and core-only; below the core line a
        // player's demand comes from mood (minutes/role/winning) alone.
        starEligible: player.summaryRatings.overallRating >= OFFSEASON_CORE_MIN_OVERALL,
      });
      if (stage === 'press-leak') {
        store.pressLeakBlocks[player.playerId] = saturatingBlockCounter(pressBlocks);
      } else if (DEMAND_STAGE_ORDER.indexOf(stage) < 3) {
        store.pressLeakBlocks[player.playerId] = 0;
      }

      player.persistedMood = Math.round(mood);
      player.demandStage = stage;
      player.moodSeasonYear = state.seasonYear;
    }
  }
}
