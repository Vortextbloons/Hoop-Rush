import type {
  UniversePersistedMorale,
  UniversePlayer,
  UniverseState,
  SimulationRatings,
  SimulationTendencies,
} from '@hoop-rush/data-contracts';
import {
  DEMAND_STAGE_ORDER,
  moodIdentityProxies,
  moodNudgeFor,
  nextDemandStage,
  nextPersistedMood,
  nextTeamChemistryResolved,
  type MoodIdentityProxies,
} from './systems/mood.ts';
import { buildUniverseMoraleContext, evaluateUniverseMoraleWithContext } from './morale.ts';
import { clamp, round1 } from './util.ts';
export function emptyPersistedMoraleStore(teamIds: readonly string[]): UniversePersistedMorale {
  return {
    teamChemistry: Object.fromEntries(teamIds.map((teamId) => [teamId, 62])),
    losingSlots: {},
    shortMinutesBlocks: {},
    pressLeakBlocks: {},
  };
}

function proxiesFor(player: UniversePlayer): MoodIdentityProxies {
  const identity = player.identity;
  return moodIdentityProxies({
    age: player.age,
    usageRate: player.tendencies.usageRate,
    offensiveIq: player.detailedRatings.offensiveIq,
    freeThrow: player.detailedRatings.freeThrow,
    defensiveIq: player.detailedRatings.defensiveIq,
    ...(identity === undefined
      ? {}
      : {
          workEthicScore: identity.workEthicScore,
          competitivenessScore: identity.competitivenessScore,
          characterScore: identity.characterScore,
          traits: identity.traits,
        }),
  });
}

/**
 * Ratings/tendencies for the game sim with this player's persisted-mood
 * nudge applied. Returns undefined when persistence is off or the player
 * has no persisted mood yet, so legacy behavior is untouched.
 */
interface MoodAdjustedCacheEntry {
  readonly key: string;
  readonly chemistry: number;
  readonly mood: number | undefined;
  readonly age: number;
  readonly detailedRatings: UniversePlayer['detailedRatings'];
  readonly tendencies: UniversePlayer['tendencies'];
  readonly identity: UniversePlayer['identity'];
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
    cached.tendencies === player.tendencies &&
    cached.identity === player.identity
  ) {
    return cached.result;
  }
  const nudge = moodNudgeFor({ mood: player.persistedMood, chemistry, profile: proxiesFor(player) });
  const ratingEntries = Object.entries(nudge.ratings);
  const tendencyEntries = Object.entries(nudge.tendencies);
  if (ratingEntries.length === 0 && tendencyEntries.length === 0) {
    moodAdjustedCache.set(player, {
      key: '',
      chemistry,
      mood: player.persistedMood,
      age: player.age,
      detailedRatings: player.detailedRatings,
      tendencies: player.tendencies,
      identity: player.identity,
      result: undefined,
    });
    return undefined;
  }
  let key = String(player.age);
  for (const [name, shift] of ratingEntries) key += `|r:${name}=${String(shift)}`;
  for (const [name, shift] of tendencyEntries) key += `|t:${name}=${String(shift)}`;
  if (cached !== undefined && cached.key === key && cached.result !== undefined) return cached.result;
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
    key,
    chemistry,
    mood: player.persistedMood,
    age: player.age,
    detailedRatings: player.detailedRatings,
    tendencies: player.tendencies,
    identity: player.identity,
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
 * regular-season loop after each slot's games (before the AI market, so
 * synced patience is visible to it). No-op on legacy saves.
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

    const losingSlots = windowWinPct < 0.4 ? (store.losingSlots[teamId] ?? 0) + 1 : 0;
    store.losingSlots[teamId] = losingSlots;

    const proxiesById = new Map(roster.map((p) => [p.playerId, proxiesFor(p)]));
    let mentorAura = 0;
    let hasMentor = false;
    let hasGrenade = false;
    for (const player of roster) {
      const proxies = proxiesById.get(player.playerId);
      if (proxies === undefined) continue;
      if (player.age >= 29) {
        mentorAura = Math.max(mentorAura, proxies.mentorAuraScore);
        if (proxies.mentorAuraScore >= 55) hasMentor = true;
      }
      if (proxies.volatilityScore >= 70 && proxies.egoScore >= 60) hasGrenade = true;
    }
    const spotlightPeers = roster.filter((peer) => {
      const proxies = proxiesById.get(peer.playerId);
      const spotlight = (proxies?.egoScore ?? 0) >= 65 || peer.tendencies.usageRate >= 27;
      return spotlight && (derivedById.get(peer.playerId)?.actualMinutes ?? 0) >= 22;
    }).length;

    store.teamChemistry[teamId] = nextTeamChemistryResolved({
      current: store.teamChemistry[teamId] ?? 62,
      derivedTeammateChemistry: board.teammateChemistry,
      mentorAura,
      spotlightFriction: spotlightPeers >= 2 && windowWinPct < 0.5,
      blockWinPct: windowWinPct,
    });

    for (const player of roster) {
      const derived = derivedById.get(player.playerId);
      if (derived === undefined) continue;
      const proxies = proxiesById.get(player.playerId);

      let mood = player.persistedMood ?? derived.morale;
      if (player.persistedMood !== undefined && player.moodSeasonYear !== state.seasonYear) {
        // New season: last year's grudges mostly fade.
        mood = round1(mood + (62 - mood) * 0.4);
      }

      const shortBlocks = derived.minutesRatio < 0.65 ? (store.shortMinutesBlocks[player.playerId] ?? 0) + 1 : 0;
      store.shortMinutesBlocks[player.playerId] = shortBlocks;

      const isSpotlight = (proxies?.egoScore ?? 0) >= 65 || player.tendencies.usageRate >= 27;
      mood = nextPersistedMood(
        mood,
        {
          derivedMorale: derived.morale,
          blockWinPct: windowWinPct,
          ...(proxies === undefined ? {} : { profile: proxies }),
          hasMentor,
          mentorAura,
          hasGrenade,
          spotlightFriction: isSpotlight && spotlightPeers >= 2,
          losingBlocks: losingSlots / 10,
        },
        0.18,
      );

      // Structure-dependent players sour without a veteran mentor on the roster.
      if (player.identity?.traits.includes('needs-structure') === true && !hasMentor) {
        mood = round1(clamp(mood - 2, 0, 100));
      }
      const pressBlocks = store.pressLeakBlocks[player.playerId] ?? 0;
      const stage = nextDemandStage({
        previous: player.demandStage ?? 'content',
        mood,
        patience: player.starPatience,
        shortMinutesBlocks: shortBlocks,
        pressLeakBlocks: pressBlocks,
      });
      if (stage === 'press-leak') {
        store.pressLeakBlocks[player.playerId] = pressBlocks + 1;
      } else if (DEMAND_STAGE_ORDER.indexOf(stage) < 3) {
        store.pressLeakBlocks[player.playerId] = 0;
      }

      player.persistedMood = Math.round(mood);
      player.demandStage = stage;
      player.moodSeasonYear = state.seasonYear;

      if (player.summaryRatings.overallRating >= 74) {
        const syncedTarget = clamp(Math.round(8 + mood * 0.78 + (derived.winPct - 0.5) * 10), 0, 100);
        const patienceTarget = stage === 'formal-demand' ? Math.min(syncedTarget, 22) : syncedTarget;
        player.starPatience = Math.round(player.starPatience + (patienceTarget - player.starPatience) * 0.08);
      }
    }
  }
}
