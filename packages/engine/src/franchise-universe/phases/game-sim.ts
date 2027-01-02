import type {
  EraSimulationProfile,
  FranchiseId,
  UniverseGameBoxScoreLine,
  UniverseGameLineups,
  UniverseGameSummary,
  UniversePlayer,
  UniversePlayerHealth,
  UniversePlayerSeasonStats,
  UniverseState,
  UniverseTeamHealth,
  Seed,
  PlayerId,
  SimulationPlayer,
  SimulationRatings,
} from '@hoop-rush/data-contracts';
import {
  FULL_COURT_MAX_ROTATION_PLAYERS,
  UNIVERSE_TWO_WAY_GAME_LIMIT,
  universeGamePlaybackSchema,
  type UniverseGamePlayback,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../sim/kernel.ts';
import { createRng } from '../../sim/rng.ts';
import { leagueGameStrain, recoverLeagueFatigueWithProfile } from '../../league/health.ts';
import { cpuRotationFor, ensurePositiveMinutes, pickStarters } from '../../league/rotation.ts';
import { simulateLeagueGame, toSimulationPlayer, type LeagueGameDescriptor, type LeagueGameResult } from '../../league/season.ts';
import type {
  FullCourtGameLineupFacts,
  FullCourtGameResult,
  FullCourtInGameInjury,
  FullCourtTeamGameInput,
} from '../../league-game/game.ts';
import { buildFullCourtGameLineupPairSummary } from '../../league-game/report.ts';
import {
  UNIVERSE_POST_GAME_INJURY_SHARE,
  advanceUniverseInjuryAfterMissedGame,
  advanceUniverseReturnAfterGame,
  applyUniverseInjuryToHealth,
  applyPermanentInjuryWear,
  createUniverseInjuryEvent,
  emptyUniversePlayerHealth,
  expireUniverseRestAfterGame,
  universeHealthSettingsOf,
  universeInGameInjuryHazardFor,
  universeInjuryProbabilityFor,
  universeRecoveryScaleOf,
  universeRestingForDay,
  universeTrainingIntensityOf,
  universeTrainingProfileOf,
  normalizeUniversePlayerHealth,
  recordUniverseInjuryEvent,
  recordUniverseRecentLoad,
  sampleUniverseInjury,
  universeFatigueStrainScale,
  updateUniverseTrainingLoadAfterGame,
} from '../health.ts';
import { resolveUniverseSettings } from '../universe-settings.ts';
import { universeGameInjurySeed, universeGameSeed } from '../seeds.ts';

import { clamp, compareIds, round1, round2 } from '../util.ts';
import { applyUniverseReturnMinuteLimits, concentrateAutoMinutes, resolveUniverseRotation } from '../rotation.ts';
import { moodAdjustedRatings } from '../persisted-morale.ts';
import { createCoachingRuntimeStats } from '../systems/coaching.ts';
import { rotationOptionsForState } from '../roster.ts';
import { createUniverseCoachingExperiment, universeCoachingExperimentApplies } from '../game-plan.ts';
import type { UniverseRuntimeHooks, UniverseRuntimeGameExperiment, UniverseRuntimeRotationPlan } from '../runtime-hooks.ts';
import type { FranchiseEventDraft } from '../systems/events.ts';

import { scheduleForState } from '../systems/util.ts';
export { scheduleForState };

export function teamRosterOf(state: UniverseState, teamId: string): UniversePlayer[] {
  return state.players.filter((player) => player.teamId === teamId).sort((left, right) => compareIds(left.playerId, right.playerId));
}

function rostersByTeamOf(state: UniverseState): Map<string, UniversePlayer[]> {
  const grouped = new Map<string, UniversePlayer[]>();
  const players = state.players;
  let sortedGlobally = true;
  for (let index = 0; index < players.length; index += 1) {
    const player = players[index]!;
    if (index > 0 && compareIds(players[index - 1]!.playerId, player.playerId) > 0) sortedGlobally = false;
    let roster = grouped.get(player.teamId);
    if (roster === undefined) {
      roster = [];
      grouped.set(player.teamId, roster);
    }
    roster.push(player);
  }
  if (!sortedGlobally) {
    for (const roster of grouped.values()) {
      roster.sort((left, right) => compareIds(left.playerId, right.playerId));
    }
  }
  return grouped;
}

function ensureTeamHealthRecord(state: UniverseState, teamId: string, roster: readonly UniversePlayer[]): UniverseTeamHealth {
  const existing = state.season.health[teamId];
  if (existing !== undefined && existing.teamId === teamId) {
    let needsRebuild = false;
    for (const player of roster) {
      const previous = existing.players[player.playerId];
      if (previous === undefined) {
        needsRebuild = true;
      } else {
        normalizeUniversePlayerHealth(previous);
      }
    }
    if (!needsRebuild) {
      const keys = Object.keys(existing.players);
      if (keys.length !== roster.length) {
        needsRebuild = true;
      } else {
        for (let index = 0; index < keys.length; index += 1) {
          if (keys[index] !== roster[index]?.playerId) {
            needsRebuild = true;
            break;
          }
        }
      }
    }
    if (!needsRebuild && Number.isFinite(existing.trainingLoad)) return existing;
  }
  const players: Record<string, UniversePlayerHealth> = {};
  for (const player of roster) {
    const previous = existing?.players[player.playerId];
    players[player.playerId] =
      previous === undefined ? emptyUniversePlayerHealth(player.playerId) : normalizeUniversePlayerHealth(previous);
  }
  const next: UniverseTeamHealth = { teamId: teamId as UniverseTeamHealth['teamId'], players, trainingLoad: existing?.trainingLoad ?? 20 };
  state.season.health[teamId] = next;
  return next;
}

export function ensureHealthForRoster(state: UniverseState): void {
  ensureHealthForRosters(state, rostersByTeamOf(state));
}

function ensureHealthForRosters(state: UniverseState, rosters: ReadonlyMap<string, UniversePlayer[]>): void {
  for (const team of state.teams) {
    ensureTeamHealthRecord(state, team.teamId, rosters.get(team.teamId) ?? []);
  }
}

function ensureTeamHealthEntry(
  state: UniverseState,
  teamId: string,
  rosters?: ReadonlyMap<string, UniversePlayer[]>,
): UniverseTeamHealth | undefined {
  if (!state.teams.some((team) => team.teamId === teamId)) {
    return state.season.health[teamId];
  }
  return ensureTeamHealthRecord(state, teamId, rosters?.get(teamId) ?? teamRosterOf(state, teamId));
}

interface SelectedSide {
  readonly teamId: FranchiseId;
  readonly teamName: string;
  readonly selected: UniversePlayer[];
  readonly starters: string[];
  readonly minuteTargets: Record<string, number>;
  readonly injuredAtStart: Set<string>;
  readonly restingAtStart: Set<string>;
}

function ensureTeamHealth(state: UniverseState, teamId: string, rosters?: ReadonlyMap<string, UniversePlayer[]>): UniverseTeamHealth {
  const health = ensureTeamHealthEntry(state, teamId, rosters);
  if (health === undefined) throw new Error(`hot seat: missing team health ${teamId}`);
  return health;
}

const LEGAL_MINUTE_CAP = 48;
const REGULATION_TEAM_MINUTES = 240;

/**
 * Clamp minute targets into the legal 0..48 band and, when at least five
 * players are available, rebalance them to exactly 240 team minutes.
 * Already-legal distributions pass through untouched, so ordinary seeded
 * rotations are preserved; only defective targets are repaired.
 */
function legalizeMinuteTargets(selected: readonly UniversePlayer[], targets: Readonly<Record<string, number>>): Record<string, number> {
  const legal: Record<string, number> = {};
  for (const player of selected) {
    const raw = targets[player.playerId] ?? 0;
    legal[player.playerId] = Number.isFinite(raw) ? Math.max(0, Math.min(LEGAL_MINUTE_CAP, Math.round(raw))) : 0;
  }
  if (selected.length < 5) return legal;
  const byMinutesDesc = (left: UniversePlayer, right: UniversePlayer): number =>
    (legal[right.playerId] ?? 0) - (legal[left.playerId] ?? 0) ||
    right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
    compareIds(left.playerId, right.playerId);
  let sum = selected.reduce((total, player) => total + (legal[player.playerId] ?? 0), 0);
  while (sum > REGULATION_TEAM_MINUTES) {
    const donor = [...selected].sort(byMinutesDesc).find((player) => (legal[player.playerId] ?? 0) > 0);
    if (donor === undefined) break;
    legal[donor.playerId] = (legal[donor.playerId] ?? 0) - 1;
    sum -= 1;
  }
  while (sum < REGULATION_TEAM_MINUTES) {
    const receiver = [...selected].sort(byMinutesDesc).find((player) => (legal[player.playerId] ?? 0) < LEGAL_MINUTE_CAP);
    if (receiver === undefined) break;
    legal[receiver.playerId] = (legal[receiver.playerId] ?? 0) + 1;
    sum += 1;
  }
  return legal;
}

function selectSide(
  state: UniverseState,
  teamId: FranchiseId,
  isUser: boolean,
  dayOffset: number,
  descriptor: LeagueGameDescriptor,
  profile: EraSimulationProfile,
  labGame: UniverseRuntimeGameExperiment | null,
  rosters: ReadonlyMap<string, UniversePlayer[]>,
): SelectedSide {
  const team = state.teams.find((entry) => entry.teamId === teamId);
  if (team === undefined) throw new Error(`hot seat: unknown team ${teamId}`);
  const teamHealth = ensureTeamHealth(state, teamId, rosters);
  const roster = rosters.get(teamId) ?? teamRosterOf(state, teamId);
  const clearUnavailableForForced = (health: UniversePlayerHealth | undefined): void => {
    if (health === undefined) return;
    normalizeUniversePlayerHealth(health);
    health.injuryGamesRemaining = 0;
    health.injuryLabel = null;
    health.injurySeverity = null;
    health.returnGamesRemaining = 0;
    health.returnRust = 0;
    health.minutesLimit = null;
    health.restUntilDay = null;
  };
  if (isUser && labGame?.applyToUser !== true) {
    const resolution = resolveUniverseRotation(roster, state.coaching, teamHealth, {
      phase: state.phase,
      dayOffset,
      twoWayGamesPlayed: rotationOptionsForState(state, teamId).twoWayGamesPlayed,
      concentrate: state.challenge === undefined,
    });
    for (const playerId of resolution.forcedIds) {
      clearUnavailableForForced(teamHealth.players[playerId]);
    }
    const injuredAtStart = new Set(
      roster
        .filter((player) => (teamHealth.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0)
        .map((player) => player.playerId as string),
    );
    const restingAtStart = new Set(
      roster
        .filter((player) => universeRestingForDay(teamHealth.players[player.playerId], dayOffset))
        .map((player) => player.playerId as string),
    );
    return {
      teamId,
      teamName: team.displayName,
      selected: [...resolution.selected],
      starters: [...resolution.starters],
      minuteTargets: Object.fromEntries(
        resolution.selected.map((player) => [player.playerId, resolution.minuteTargets[player.playerId] ?? 0]),
      ),
      injuredAtStart,
      restingAtStart,
    };
  }
  const injuredAtStart = new Set(
    roster
      .filter((player) => (teamHealth.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0)
      .map((player) => player.playerId as string),
  );
  const twoWayLocked =
    state.phase === 'regular-season'
      ? new Set(
          roster
            .filter(
              (player) =>
                player.rosterSlot === 'two-way' && (teamHealth.players[player.playerId]?.gamesPlayed ?? 0) >= UNIVERSE_TWO_WAY_GAME_LIMIT,
            )
            .map((player) => player.playerId as string),
        )
      : new Set<string>();
  let eligible = roster.filter(
    (player) =>
      (teamHealth.players[player.playerId]?.injuryGamesRemaining ?? 0) === 0 &&
      !universeRestingForDay(teamHealth.players[player.playerId], dayOffset) &&
      !twoWayLocked.has(player.playerId),
  );
  if (eligible.length < 5) {
    const injured = roster
      .filter((player) => !eligible.includes(player))
      .sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
      );
    const extra = [...eligible];
    for (const player of injured) {
      if (extra.length >= 5) break;
      clearUnavailableForForced(teamHealth.players[player.playerId]);
      extra.push(player);
    }
    eligible = extra;
  }
  const restingAtStart = new Set(
    roster
      .filter((player) => universeRestingForDay(teamHealth.players[player.playerId], dayOffset))
      .map((player) => player.playerId as string),
  );
  const labPlan: UniverseRuntimeRotationPlan | null =
    labGame?.rotationFor?.({
      state,
      teamId,
      isUser,
      roster,
      eligible,
      teamHealth,
      dayOffset,
      phase: descriptor.phase,
      descriptor,
      profile,
    }) ?? null;
  if (labPlan !== null) {
    const customSelected = eligible
      .filter((player) => (labPlan.minuteTargets[player.playerId] ?? 0) > 0)
      .sort(
        (left, right) =>
          (labPlan.minuteTargets[right.playerId] ?? 0) - (labPlan.minuteTargets[left.playerId] ?? 0) ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      );
    if (customSelected.length >= 5) {
      const cappedSelected =
        customSelected.length > FULL_COURT_MAX_ROTATION_PLAYERS ? customSelected.slice(0, FULL_COURT_MAX_ROTATION_PLAYERS) : customSelected;
      const rawTargets: Record<string, number> = {};
      for (const player of cappedSelected) {
        rawTargets[player.playerId] = labPlan.minuteTargets[player.playerId] ?? 0;
      }
      const legal = legalizeMinuteTargets(cappedSelected, rawTargets);
      const map = new Map(cappedSelected.map((player) => [player.playerId, legal[player.playerId] ?? 0]));
      const requestedStarters = (labPlan.starters ?? []).filter((playerId) =>
        cappedSelected.some((player) => player.playerId === playerId),
      );
      const starterSet = new Set(requestedStarters.slice(0, 5));
      if (starterSet.size < 5) {
        const rankedForStarters = [...cappedSelected].sort(
          (left, right) =>
            (map.get(right.playerId) ?? 0) - (map.get(left.playerId) ?? 0) ||
            right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
            compareIds(left.playerId, right.playerId),
        );
        for (const playerId of pickStarters(rankedForStarters)) {
          if (starterSet.size >= 5) break;
          if (cappedSelected.some((player) => player.playerId === playerId)) {
            starterSet.add(playerId);
          }
        }
      }
      applyUniverseReturnMinuteLimits(cappedSelected, map, teamHealth, starterSet);
      const minuteTargets: Record<string, number> = Object.fromEntries(map);
      return {
        teamId,
        teamName: team.displayName,
        selected: cappedSelected,
        starters: [...starterSet].slice(0, 5),
        minuteTargets,
        injuredAtStart,
        restingAtStart,
      };
    }
  }
  const { selected, allocation: cpuAllocation } = cpuRotationFor(eligible);
  // Universe CPU rotations get the same concentration curve as auto plans
  // (the shared allocator stays untouched for other modes). Rebuild Rush
  // challenge states opt out to preserve authored scenario balance.
  const allocation =
    state.challenge === undefined
      ? concentrateAutoMinutes(cpuAllocation, selected, descriptor.phase === 'playoff' ? 'playoffs' : 'regular-season')
      : cpuAllocation;
  ensurePositiveMinutes(allocation);
  const rawMinuteTargets: Record<string, number> = {};
  selected.forEach((player, index) => {
    rawMinuteTargets[player.playerId] = allocation[index] ?? 0;
  });
  const legalTargets = legalizeMinuteTargets(selected, rawMinuteTargets);
  const cappedMap = new Map(selected.map((player) => [player.playerId, legalTargets[player.playerId] ?? 0]));
  applyUniverseReturnMinuteLimits(selected, cappedMap, teamHealth, new Set());
  const minuteTargets: Record<string, number> = Object.fromEntries(cappedMap);
  const rankedByMinutes = [...selected].sort(
    (left, right) =>
      (minuteTargets[right.playerId] ?? 0) - (minuteTargets[left.playerId] ?? 0) ||
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
  return {
    teamId,
    teamName: team.displayName,
    selected,
    starters: pickStarters(rankedByMinutes),
    minuteTargets,
    injuredAtStart,
    restingAtStart,
  };
}

/**
 * Physical-tools adjustment applied only inside Universe games: wingspan
 * relative to height finally touches rim protection/rebounding (previously
 * height entered rebound weights only, wingspan nothing at all), and
 * playoff-riser identities actually rise in the playoffs.
 */
export function physicalAdjustmentFor(
  player: UniversePlayer,
  phase: UniverseState['phase'] | undefined,
): Partial<Record<keyof SimulationRatings, number>> {
  const adjustments: Partial<Record<keyof SimulationRatings, number>> = {};
  const wingspan = player.identity?.wingspanInches ?? player.identity?.combine.wingspanInches ?? null;
  if (wingspan !== null && player.heightInches !== null && player.heightInches !== undefined) {
    const diff = wingspan - player.heightInches;
    if (diff >= 6) {
      adjustments.block = 3;
      adjustments.perimeterDefense = 2;
      adjustments.defensiveRebound = 2;
      adjustments.steal = 1;
    } else if (diff >= 3) {
      adjustments.block = 2;
      adjustments.defensiveRebound = 1;
    } else if (diff <= -3) {
      adjustments.block = -2;
      adjustments.defensiveRebound = -2;
    }
  }
  if (phase === 'playoffs' && player.identity?.traits.includes('playoff-riser') === true) {
    adjustments.offensiveIq = (adjustments.offensiveIq ?? 0) + 2;
    adjustments.ballHandling = (adjustments.ballHandling ?? 0) + 1;
    adjustments.defensiveIq = (adjustments.defensiveIq ?? 0) + 1;
  }
  return adjustments;
}

interface PhysicalAdjustmentCacheEntry {
  readonly phase: UniverseState['phase'] | undefined;
  readonly identity: UniversePlayer['identity'];
  readonly detailedRatings: UniversePlayer['detailedRatings'];
  readonly key: string;
  readonly adjustments: Partial<Record<keyof SimulationRatings, number>>;
}

const physicalAdjustmentCache = new WeakMap<UniversePlayer, PhysicalAdjustmentCacheEntry>();

function physicalAdjustmentsFor(player: UniversePlayer, phase: UniverseState['phase'] | undefined): PhysicalAdjustmentCacheEntry {
  const cached = physicalAdjustmentCache.get(player);
  if (
    cached !== undefined &&
    cached.phase === phase &&
    cached.identity === player.identity &&
    cached.detailedRatings === player.detailedRatings
  ) {
    return cached;
  }
  const adjustments = physicalAdjustmentFor(player, phase);
  const entry: PhysicalAdjustmentCacheEntry = {
    phase,
    identity: player.identity,
    detailedRatings: player.detailedRatings,
    key: Object.keys(adjustments).length === 0 ? '' : JSON.stringify(adjustments),
    adjustments,
  };
  physicalAdjustmentCache.set(player, entry);
  return entry;
}

function applyPhysicalAdjustments(
  ratings: SimulationRatings,
  adjustments: Partial<Record<keyof SimulationRatings, number>>,
  adjustmentKey: string,
): SimulationRatings {
  if (adjustmentKey === '') return ratings;
  const next: Record<string, number> = { ...(ratings as unknown as Record<string, number>) };
  for (const [key, delta] of Object.entries(adjustments)) {
    next[key] = clamp(Math.round((next[key] ?? 0) + (delta ?? 0)), 5, 99);
  }
  return next as unknown as SimulationRatings;
}

interface SimulationPlayerCacheEntry {
  readonly player: SimulationPlayer;
  readonly base: SimulationPlayer;
  readonly adjustedRatings: SimulationPlayer['ratings'] | undefined;
  readonly adjustedTendencies: SimulationPlayer['tendencies'] | undefined;
  readonly phase: UniverseState['phase'] | undefined;
  readonly adjustmentKey: string;
  readonly detailedRatings: UniversePlayer['detailedRatings'];
  readonly tendencies: UniversePlayer['tendencies'];
  readonly summaryRatings: UniversePlayer['summaryRatings'];
  readonly positions: UniversePlayer['positions']['playable'];
  readonly anchors: UniversePlayer['anchors'];
  readonly reconstructedThreePoint: UniversePlayer['reconstructedThreePoint'];
  readonly playerVersionId: UniversePlayer['playerVersionId'];
  readonly displayName: UniversePlayer['displayName'];
  readonly heightInches: UniversePlayer['heightInches'];
  readonly weightLbs: UniversePlayer['weightLbs'];
}

const universeSimulationPlayerCache = new WeakMap<UniversePlayer, SimulationPlayerCacheEntry>();

/**
 * Ultra-usage drag: tendencies authored at extreme volume (usageRate above
 * ~33%) are pulled back toward the threshold so a single heliocentric
 * profile cannot monopolize possessions into 43-PPG seasons — real
 * defenses load up and force the ball out once usage climbs past the
 * mid-30s. The excess is cut by ~60% (tighter than the original 0.55
 * factor that still allowed 13 seasons over 40 PPG), and pass rate tapers
 * alongside so extreme assist-share seasons cool toward Stockton's line.
 */
const ULTRA_USAGE_THRESHOLD = 32;
function dragUltraUsage(candidate: SimulationPlayer): SimulationPlayer {
  const usage = candidate.tendencies?.usageRate;
  if (usage === undefined || !(usage > ULTRA_USAGE_THRESHOLD)) return candidate;
  return {
    ...candidate,
    tendencies: {
      ...candidate.tendencies,
      usageRate: ULTRA_USAGE_THRESHOLD + (usage - ULTRA_USAGE_THRESHOLD) * 0.32,
      passRate: candidate.tendencies.passRate * 0.88,
    },
  };
}

function simulationPlayerFor(state: UniverseState, player: UniversePlayer): SimulationPlayer {
  const physical = physicalAdjustmentsFor(player, state.phase);
  const cached = universeSimulationPlayerCache.get(player);
  const fieldsMatch =
    cached !== undefined &&
    cached.phase === state.phase &&
    cached.adjustmentKey === physical.key &&
    cached.detailedRatings === player.detailedRatings &&
    cached.tendencies === player.tendencies &&
    cached.summaryRatings === player.summaryRatings &&
    cached.positions === player.positions.playable &&
    cached.anchors === player.anchors &&
    cached.reconstructedThreePoint === player.reconstructedThreePoint &&
    cached.playerVersionId === player.playerVersionId &&
    cached.displayName === player.displayName &&
    cached.heightInches === player.heightInches &&
    cached.weightLbs === player.weightLbs;
  const adjusted = moodAdjustedRatings(state, player);
  if (
    fieldsMatch &&
    cached !== undefined &&
    cached.adjustedRatings === adjusted?.ratings &&
    cached.adjustedTendencies === adjusted?.tendencies
  ) {
    return cached.player;
  }
  let base: SimulationPlayer;
  if (fieldsMatch && cached !== undefined) {
    base = cached.base;
  } else {
    const simPlayer = toSimulationPlayer(player);
    base =
      physical.key === ''
        ? simPlayer
        : { ...simPlayer, ratings: applyPhysicalAdjustments(simPlayer.ratings, physical.adjustments, physical.key) };
  }
  let candidate: SimulationPlayer;
  if (adjusted === undefined) {
    candidate = base;
  } else {
    const ratings = applyPhysicalAdjustments(adjusted.ratings, physical.adjustments, physical.key);
    candidate = { ...base, ratings, tendencies: adjusted.tendencies };
  }
  // Rebuild Rush challenge states opt out (authored scenario balance).
  candidate = state.challenge === undefined ? dragUltraUsage(candidate) : candidate;
  universeSimulationPlayerCache.set(player, {
    player: candidate,
    base,
    adjustedRatings: adjusted?.ratings,
    adjustedTendencies: adjusted?.tendencies,
    phase: state.phase,
    adjustmentKey: physical.key,
    detailedRatings: player.detailedRatings,
    tendencies: player.tendencies,
    summaryRatings: player.summaryRatings,
    positions: player.positions.playable,
    anchors: player.anchors,
    reconstructedThreePoint: player.reconstructedThreePoint,
    playerVersionId: player.playerVersionId,
    displayName: player.displayName,
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
  });
  return candidate;
}

function teamInput(state: UniverseState, side: SelectedSide): FullCourtTeamGameInput {
  const teamHealth = state.season.health[side.teamId];
  const minuteLimits: Record<string, number> = {};
  for (const player of side.selected) {
    const entry = teamHealth?.players[player.playerId];
    if (entry !== undefined && (entry.returnGamesRemaining ?? 0) > 0 && entry.minutesLimit !== null && entry.minutesLimit !== undefined) {
      minuteLimits[player.playerId] = entry.minutesLimit;
    }
  }
  return {
    teamId: side.teamId,
    displayName: side.teamName,
    roster: side.selected.map((player) => simulationPlayerFor(state, player)),
    rotation: {
      startingFive: side.starters,
      minuteTargets: side.minuteTargets,
      substitutionPriority: side.minuteTargets,
      ...(Object.keys(minuteLimits).length > 0 ? { minuteLimits } : {}),
    },
    availability: side.selected.map((player) => {
      const entry = teamHealth?.players[player.playerId];
      const baseEnergy = clamp(1 - (entry?.fatigue ?? 0) / 100, 0.05, 1);
      const rustPenalty = clamp(((entry?.returnRust ?? 0) / 100) * 0.45, 0, 0.45);
      return {
        playerId: player.playerId,
        available: true,
        energy: clamp(baseEnergy * (1 - rustPenalty), 0.05, 1),
        staminaRating: player.stamina.rating,
      };
    }),
  };
}

function recoverBeforeTipoff(
  state: UniverseState,
  teamId: string,
  dayOffset: number,
  rosters: ReadonlyMap<string, UniversePlayer[]>,
  experiment?: UniverseRuntimeHooks,
): number {
  const previous = state.season.games.findLast((game) => game.homeTeamId === teamId || game.awayTeamId === teamId);
  const gapDays = previous === undefined ? 0 : Math.max(0, dayOffset - previous.dayOffset);
  const teamHealth = state.season.health[teamId];
  const teamControlled = experiment?.allTeamsAi === true ? false : teamId === state.userTeamId;
  const trainingIntensity = experiment?.trainingIntensityFor?.(teamId) ?? undefined;
  const recoveryScale = universeRecoveryScaleOf(state, teamControlled, trainingIntensity);
  for (const health of Object.values(teamHealth?.players ?? {})) {
    normalizeUniversePlayerHealth(health);
    health.fatigue = recoverLeagueFatigueWithProfile(health.fatigue, gapDays, false, recoveryScale);
  }
  // Two-way-motor players bounce back faster between games.
  const motorIds = new Set(
    (rosters.get(teamId) ?? []).filter((p) => p.identity?.traits.includes('two-way-motor') === true).map((p) => p.playerId as string),
  );
  if (motorIds.size > 0 && teamHealth !== undefined) {
    for (const [playerId, health] of Object.entries(teamHealth.players)) {
      if (motorIds.has(playerId)) health.fatigue = round2(clamp(health.fatigue * 0.88 - 1, 0, 100));
    }
  }
  return gapDays;
}

function blankPlayerStats(playerId: PlayerId, teamId: FranchiseId): UniversePlayerSeasonStats {
  return {
    playerId,
    teamId,
    gamesPlayed: 0,
    starts: 0,
    seconds: 0,
    points: 0,
    rebounds: 0,
    offRebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
  };
}

const playerStatsIndexCache = new WeakMap<UniversePlayerSeasonStats[], Map<string, UniversePlayerSeasonStats>>();

function playerStatsIndexFor(rows: UniversePlayerSeasonStats[]): Map<string, UniversePlayerSeasonStats> {
  let map = playerStatsIndexCache.get(rows);
  if (map === undefined) {
    // One row per player-team stint: a traded player's new team starts a
    // fresh row so team-level accounting never imports another club's totals.
    map = new Map(rows.map((row) => [`${row.playerId as string}|${row.teamId as string}`, row]));
    playerStatsIndexCache.set(rows, map);
  }
  return map;
}

function accumulateBoxStats(rows: UniversePlayerSeasonStats[], result: LeagueGameResult): void {
  const byStint = playerStatsIndexFor(rows);
  for (const box of [result.home, result.away]) {
    const teamId = box.teamId as FranchiseId;
    for (const line of box.players) {
      if (line.seconds <= 0) continue;
      const playerId = line.playerId as PlayerId;
      const stintKey = `${playerId as string}|${teamId as string}`;
      let stats = byStint.get(stintKey);
      if (stats === undefined) {
        stats = blankPlayerStats(playerId, teamId);
        byStint.set(stintKey, stats);
        rows.push(stats);
      }
      stats.gamesPlayed += 1;
      if (line.started) stats.starts += 1;
      stats.seconds += line.seconds;
      stats.points += line.points;
      stats.rebounds += line.rebounds;
      stats.offRebounds += line.offRebounds;
      stats.assists += line.assists;
      stats.steals += line.steals;
      stats.blocks += line.blocks;
      stats.turnovers += line.turnovers;
      stats.fouls += line.fouls;
      stats.fgm += line.fgm;
      stats.fga += line.fga;
      stats.tpm += line.tpm;
      stats.tpa += line.tpa;
      stats.ftm += line.ftm;
      stats.fta += line.fta;
    }
  }
}

function applyFinalsStats(state: UniverseState, descriptor: LeagueGameDescriptor, result: LeagueGameResult): void {
  if (descriptor.phase !== 'playoff' || state.playoffs === null || descriptor.round !== state.playoffs.totalRounds) return;
  state.season.finalsPlayerStats ??= [];
  accumulateBoxStats(state.season.finalsPlayerStats, result);
}

function inGameHazardsFor(
  state: UniverseState,
  side: SelectedSide,
  descriptor: LeagueGameDescriptor,
  gapDays: number,
  experiment: UniverseRuntimeHooks | undefined,
  rosters: ReadonlyMap<string, UniversePlayer[]>,
): Record<string, number> {
  const teamHealth = ensureTeamHealth(state, side.teamId, rosters);
  const teamControlled = experiment?.allTeamsAi === true ? false : side.teamId === state.userTeamId;
  const trainingIntensity = experiment?.trainingIntensityFor?.(side.teamId) ?? undefined;
  const injuryRiskScale = experiment?.injuryRiskScaleFor?.(side.teamId) ?? undefined;
  const hazards: Record<string, number> = {};
  for (const player of side.selected) {
    const health = teamHealth.players[player.playerId];
    if (health === undefined) continue;
    normalizeUniversePlayerHealth(health);
    const minutes = side.minuteTargets[player.playerId] ?? 30;
    const hazard = universeInGameInjuryHazardFor({
      state,
      player,
      health,
      minutes,
      gapDays,
      trainingLoadHigh: teamHealth.trainingLoad >= 65,
      dayOffset: descriptor.dayOffset,
      teamControlled,
      ...(trainingIntensity === undefined ? {} : { trainingIntensity }),
      ...(injuryRiskScale === undefined ? {} : { injuryRiskScale }),
    });
    if (hazard > 0) hazards[player.playerId] = hazard;
  }
  return hazards;
}

function applyInGameInjuries(
  state: UniverseState,
  descriptor: LeagueGameDescriptor,
  inGameInjuries: readonly FullCourtInGameInjury[],
  sidesByTeam: ReadonlyMap<string, SelectedSide>,
  injuryRng: ReturnType<typeof createRng>,
  experiment: UniverseRuntimeHooks | undefined,
  rosters: ReadonlyMap<string, UniversePlayer[]>,
): Map<string, Set<string>> {
  const injuredByTeam = new Map<string, Set<string>>();
  for (const injury of inGameInjuries) {
    const side = sidesByTeam.get(injury.teamId);
    if (side === undefined) continue;
    const teamHealth = ensureTeamHealth(state, injury.teamId, rosters);
    const health = teamHealth.players[injury.playerId];
    if (health === undefined) continue;
    normalizeUniversePlayerHealth(health);
    if (health.injuryGamesRemaining > 0) continue;
    const player =
      side.selected.find((candidate) => candidate.playerId === injury.playerId) ??
      state.players.find((candidate) => candidate.playerId === injury.playerId);
    if (player === undefined) continue;
    const teamControlled = experiment?.allTeamsAi === true ? false : injury.teamId === state.userTeamId;
    const trainingIntensity = experiment?.trainingIntensityFor?.(injury.teamId) ?? undefined;
    const outcome = sampleUniverseInjury(injuryRng, {
      state,
      player,
      phase: descriptor.phase,
      teamControlled,
      ...(trainingIntensity === undefined ? {} : { trainingIntensity }),
    });
    applyUniverseInjuryToHealth(health, outcome);
    applyPermanentInjuryWear(player, outcome, injuryRng);
    recordUniverseInjuryEvent(
      state,
      createUniverseInjuryEvent({
        eventId: `${descriptor.gameId}:${injury.playerId}`,
        state,
        teamId: side.teamId,
        player,
        outcome,
        descriptor: {
          dayOffset: descriptor.dayOffset,
          slot: descriptor.phase === 'regular' ? descriptor.slot : null,
          phase: descriptor.phase,
        },
        inGame: { period: injury.period, clockSeconds: injury.clockSeconds },
      }),
    );
    let injured = injuredByTeam.get(injury.teamId);
    if (injured === undefined) {
      injured = new Set<string>();
      injuredByTeam.set(injury.teamId, injured);
    }
    injured.add(injury.playerId);
  }
  return injuredByTeam;
}

function applyPostGameHealth(
  state: UniverseState,
  descriptor: LeagueGameDescriptor,
  result: LeagueGameResult,
  sides: ReadonlyArray<{ side: SelectedSide; gapDays: number }>,
  inGameInjuredByTeam: ReadonlyMap<string, ReadonlySet<string>>,
  injuryRng: ReturnType<typeof createRng>,
  experiment: UniverseRuntimeHooks | undefined,
  rosters: ReadonlyMap<string, UniversePlayer[]>,
): void {
  const minutesByTeamPlayer = new Map<string, Map<string, number>>();
  for (const box of [result.home, result.away]) {
    const map = new Map<string, number>();
    for (const line of box.players) map.set(line.playerId, line.seconds / 60);
    minutesByTeamPlayer.set(box.teamId, map);
  }
  for (const { side, gapDays } of sides) {
    const teamHealth = ensureTeamHealth(state, side.teamId, rosters);
    const teamHealthPlayers = teamHealth.players;
    const minutesByPlayer = minutesByTeamPlayer.get(side.teamId) ?? new Map<string, number>();
    const roster = rosters.get(side.teamId) ?? teamRosterOf(state, side.teamId);
    const teamControlled = experiment?.allTeamsAi === true ? false : side.teamId === state.userTeamId;
    const trainingIntensity = experiment?.trainingIntensityFor?.(side.teamId) ?? undefined;
    const injuryRiskScale = experiment?.injuryRiskScaleFor?.(side.teamId) ?? undefined;
    const training = universeTrainingProfileOf(state, teamControlled, trainingIntensity);
    const fatigueScale = universeFatigueStrainScale(resolveUniverseSettings(state).values.fatigueAccumulation);
    for (const player of roster) {
      const health = teamHealthPlayers[player.playerId];
      if (health === undefined) continue;
      normalizeUniversePlayerHealth(health);
      const minutes = minutesByPlayer.get(player.playerId) ?? 0;
      const wasInjured = side.injuredAtStart.has(player.playerId);
      const wasResting = side.restingAtStart.has(player.playerId);
      if (minutes > 0) {
        // Universe fatigue rule scales game strain after training, before
        // clamping; rest recovery and existing fatigue are untouched.
        const gain = leagueGameStrain(player, minutes) * training.strainScale * fatigueScale;
        health.fatigue = round2(clamp(health.fatigue + gain, 0, 100));
        health.gamesPlayed += 1;
        health.totalMinutes = round2(health.totalMinutes + minutes);
        recordUniverseRecentLoad(health, descriptor.dayOffset, minutes);
        advanceUniverseReturnAfterGame(health, minutes);
      } else if (wasResting) {
        health.fatigue = round2(clamp(health.fatigue - 8 * training.recoveryScale, 0, 100));
      }
      if (wasInjured) {
        health.gamesMissed += 1;
        advanceUniverseInjuryAfterMissedGame(state, player, health, teamControlled, trainingIntensity);
      }
      expireUniverseRestAfterGame(health, descriptor.dayOffset);
    }
    const box = side.teamId === result.homeTeamId ? result.home : result.away;
    const inGameIds = inGameInjuredByTeam.get(side.teamId) ?? new Set<string>();
    for (const line of box.players) {
      if (line.seconds <= 0) continue;
      if (inGameIds.has(line.playerId)) continue;
      const health = teamHealthPlayers[line.playerId];
      const player = roster.find((candidate) => candidate.playerId === line.playerId);
      if (health === undefined || player === undefined) continue;
      normalizeUniversePlayerHealth(health);
      if (health.injuryGamesRemaining > 0) continue;
      const minutes = line.seconds / 60;
      const probability = Math.min(
        0.15,
        universeInjuryProbabilityFor({
          state,
          player,
          health,
          minutes,
          gapDays,
          trainingLoadHigh: teamHealth.trainingLoad >= 65,
          dayOffset: descriptor.dayOffset,
          teamControlled,
          ...(trainingIntensity === undefined ? {} : { trainingIntensity }),
          ...(injuryRiskScale === undefined ? {} : { injuryRiskScale }),
        }) * UNIVERSE_POST_GAME_INJURY_SHARE,
      );
      if (!injuryRng.chance(probability)) continue;
      const healthyCount = roster.filter((candidate) => (teamHealthPlayers[candidate.playerId]?.injuryGamesRemaining ?? 0) === 0).length;
      if (healthyCount <= 6) continue;
      const outcome = sampleUniverseInjury(injuryRng, {
        state,
        player,
        phase: descriptor.phase,
        teamControlled,
        ...(trainingIntensity === undefined ? {} : { trainingIntensity }),
      });
      applyUniverseInjuryToHealth(health, outcome);
      applyPermanentInjuryWear(player, outcome, injuryRng);
      recordUniverseInjuryEvent(
        state,
        createUniverseInjuryEvent({
          eventId: `${descriptor.gameId}:${line.playerId}`,
          state,
          teamId: side.teamId,
          player,
          outcome,
          descriptor: {
            dayOffset: descriptor.dayOffset,
            slot: descriptor.phase === 'regular' ? descriptor.slot : null,
            phase: descriptor.phase,
          },
        }),
      );
    }
    const settings = universeHealthSettingsOf(state);
    const trainingControlled =
      experiment === undefined
        ? teamControlled
        : experiment.allTeamsAi === true
          ? trainingIntensity !== undefined
          : teamControlled || trainingIntensity !== undefined;
    const trainingIntensityForLoad = trainingIntensity ?? (teamControlled ? universeTrainingIntensityOf(state) : 'standard');
    teamHealth.trainingLoad = updateUniverseTrainingLoadAfterGame({
      current: teamHealth.trainingLoad,
      isUser: trainingControlled,
      intensity: trainingIntensityForLoad,
      staffQuality: teamControlled ? settings.trainingStaffQuality : 'standard',
      gapDays,
    });
  }
}

/**
 * Compact per-player lines for the calendar, copied verbatim from the played
 * engine result. User games only (regular or playoff); AI-only games omit the
 * field entirely so league-wide schedules stay small. Names and team ids are
 * snapshotted from the selected sides at tip-off, so later trades or renames
 * do not rewrite a finished game's box score. Pure projection: no RNG draws.
 */
function compactBoxScoreForUserGame(
  state: UniverseState,
  result: LeagueGameResult,
  sides: ReadonlyArray<SelectedSide>,
): UniverseGameBoxScoreLine[] | undefined {
  const isUserGame = result.homeTeamId === state.userTeamId || result.awayTeamId === state.userTeamId;
  if (!isUserGame) return undefined;
  const displayNameByPlayerId = new Map<string, string>();
  for (const side of sides) {
    for (const player of side.selected) {
      displayNameByPlayerId.set(player.playerId, player.displayName);
    }
  }
  const lines: UniverseGameBoxScoreLine[] = [];
  for (const box of [result.home, result.away]) {
    const teamId = box.teamId as FranchiseId;
    for (const line of box.players) {
      if (line.seconds <= 0) continue;
      lines.push({
        playerId: line.playerId as PlayerId,
        teamId,
        displayName: displayNameByPlayerId.get(line.playerId) ?? line.playerId,
        seconds: line.seconds,
        points: line.points,
        rebounds: line.rebounds,
        assists: line.assists,
        steals: line.steals,
        blocks: line.blocks,
        turnovers: line.turnovers,
        fgm: line.fgm,
        fga: line.fga,
        tpm: line.tpm,
        tpa: line.tpa,
        ftm: line.ftm,
        fta: line.fta,
        ...(line.injuredInGame === true ? { injuredInGame: true } : {}),
      });
    }
  }
  return lines;
}

/**
 * League-wide single-game highs, captured at the one point every game
 * result (user and CPU-vs-CPU alike) is fully processed, before detailed
 * box scores are discarded for non-user games. Keeps the top entries per
 * category and phase so a CPU-only eruption can break a league record and
 * the second-best game of a season is not erased by the best one. Pure
 * projection: no RNG draws, seeded results unchanged.
 */
function updateLeagueGameHighs(state: UniverseState, result: LeagueGameResult, sides: ReadonlyArray<SelectedSide>): void {
  const displayNameByPlayerId = new Map<string, string>();
  for (const side of sides) {
    for (const player of side.selected) {
      displayNameByPlayerId.set(player.playerId, player.displayName);
    }
  }
  const teamById = new Map(state.teams.map((team) => [team.teamId, team]));
  const phase: 'regular' | 'playoff' = result.phase === 'playoff' ? 'playoff' : 'regular';
  const highs = state.leagueGameHighs ?? [];
  const categoryValues = (line: LeagueGameResult['home']['players'][number]) =>
    [
      ['points', line.points],
      ['rebounds', line.rebounds],
      ['assists', line.assists],
      ['steals', line.steals],
      ['blocks', line.blocks],
      ['threes', line.tpm],
    ] as const;
  let next = highs;
  for (const box of [result.home, result.away]) {
    const teamId = box.teamId as FranchiseId;
    const opponentTeamId = (teamId === result.homeTeamId ? result.awayTeamId : result.homeTeamId) as FranchiseId;
    const opponentAbbreviation = teamById.get(opponentTeamId)?.abbreviation ?? opponentTeamId.slice(0, 3).toUpperCase();
    for (const line of box.players) {
      if (line.seconds <= 0) continue;
      for (const [category, value] of categoryValues(line)) {
        const peerEntries = next.filter((entry) => entry.category === category && entry.phase === phase);
        const lowest = peerEntries.length >= 10 ? Math.min(...peerEntries.map((entry) => entry.value)) : -1;
        if (value <= lowest) continue;
        next = [
          ...next.filter(
            (entry) =>
              !(
                entry.category === category &&
                entry.phase === phase &&
                entry.playerId === (line.playerId as PlayerId) &&
                entry.gameId === result.gameId
              ),
          ),
          {
            category,
            value,
            gameId: fitLeagueGameId(result.gameId),
            playerId: line.playerId as PlayerId,
            displayName: (displayNameByPlayerId.get(line.playerId) ?? line.playerId).slice(0, 96),
            teamId,
            opponentTeamId,
            opponentAbbreviation: opponentAbbreviation.slice(0, 8),
            phase,
            dayOffset: result.dayOffset,
            slot: Math.max(0, Math.min(82, result.slot)),
          },
        ];
        const bucket = next
          .filter((entry) => entry.category === category && entry.phase === phase)
          .sort((a, b) => b.value - a.value || a.gameId.localeCompare(b.gameId))
          .slice(0, 10);
        next = [...next.filter((entry) => !(entry.category === category && entry.phase === phase)), ...bucket];
      }
    }
  }
  state.leagueGameHighs = next.slice(0, 120);
}

function fitLeagueGameId(gameId: string): string {
  return gameId.slice(0, 80);
}

/**
 * Compact lineup observations for Impact analysis. Only the pair summary is
 * kept (no per-lineup rows or play-by-play), capped by the full-court pair
 * cap with the remainder folded into `omittedPairs` so pair points still
 * reconcile with the final score. `side` is the user's side on user games
 * and is omitted for CPU-vs-CPU games, which have no user side.
 */
function compactGameLineups(
  result: FullCourtGameResult,
  facts: FullCourtGameLineupFacts,
  userSide: 'home' | 'away' | null,
): UniverseGameLineups {
  // Pairs-only summary: the full builder's per-lineup rows are discarded
  // here, and simulateLeagueGame already validated the result accounting.
  const summary = buildFullCourtGameLineupPairSummary(facts, result);
  return { ...(userSide === null ? {} : { side: userSide }), pairs: summary.pairs, omittedPairs: summary.omittedPairs };
}

export interface UniverseGameSimulation {
  readonly summary: UniverseGameSummary;
  readonly result: LeagueGameResult;
  // Recorded user game for read-only GameCast replay, or null when this sim
  // was not recorded (AI-only games never record, mirroring boxScore).
  readonly playback: UniverseGamePlayback | null;
}

function fallbackCoachingExperiment(
  state: UniverseState,
  descriptor: LeagueGameDescriptor,
  seed: Seed,
  gameNumber: number,
): UniverseRuntimeGameExperiment | null {
  if (!universeCoachingExperimentApplies(state, descriptor.homeTeamId, descriptor.awayTeamId)) return null;
  const collected: FranchiseEventDraft[] = [];
  const base = createUniverseCoachingExperiment({
    state,
    descriptor,
    seed,
    gameNumber,
    emit: (draft) => {
      if (collected.length < 24) collected.push(draft);
    },
    stats: createCoachingRuntimeStats(),
  });
  return { ...base, collectedEvents: () => collected };
}

/**
 * Sideline decisions worth showing after a user game: the prep picks
 * (one per side — the scouting story) plus the highest-importance
 * in-game calls, deduped by headline, capped at six.
 */
function coachingNotesFor(labGame: UniverseRuntimeGameExperiment | null, homeTeamId: string, awayTeamId: string) {
  const events = labGame?.collectedEvents?.() ?? [];
  const seen = new Set<string>();
  const notes: Array<{ teamId: string; headline: string; detail: string; importance: number; order: number; prep: boolean }> = [];
  events.forEach((draft, order) => {
    if (draft.teamId !== homeTeamId && draft.teamId !== awayTeamId) return;
    if (seen.has(draft.headline)) return;
    seen.add(draft.headline);
    notes.push({
      teamId: draft.teamId as string,
      headline: draft.headline.slice(0, 160),
      detail: draft.detail.slice(0, 320),
      importance: draft.importance,
      order,
      prep: draft.kind === 'coaching-prep',
    });
  });
  const byImportance = [...notes].sort((a, b) => b.importance - a.importance || a.order - b.order);
  const prepNotes = notes.filter((note) => note.prep).slice(0, 2);
  const chosen: typeof notes = [];
  for (const note of prepNotes) chosen.push(note);
  for (const note of byImportance) {
    if (chosen.length >= 6) break;
    if (chosen.includes(note)) continue;
    chosen.push(note);
  }
  return chosen
    .sort((a, b) => a.order - b.order)
    .map(({ teamId, headline, detail }) => ({ teamId: teamId as FranchiseId, headline, detail }));
}

export function simulateUniverseGame(
  state: UniverseState,
  descriptor: LeagueGameDescriptor,
  profile: EraSimulationProfile,
  context: EngineContext,
  options?: { readonly record?: boolean; readonly experiment?: UniverseRuntimeHooks },
): UniverseGameSimulation {
  const rosters = rostersByTeamOf(state);
  ensureHealthForRosters(state, rosters);
  const experiment = options?.experiment;
  const seed = universeGameSeed(state.runSeed, state.seasonYear, descriptor.gameId);
  const gameNumber = descriptor.phase === 'regular' ? descriptor.slot : 100 + (descriptor.round ?? 1) * 10 + (descriptor.gameOrdinal ?? 1);
  const externalLabGame = options?.experiment?.gameExperimentFor?.({ state, descriptor, profile, gameNumber }) ?? null;
  const labGame = externalLabGame ?? fallbackCoachingExperiment(state, descriptor, seed, gameNumber);
  const homeSide = selectSide(
    state,
    descriptor.homeTeamId as FranchiseId,
    descriptor.homeTeamId === state.userTeamId,
    descriptor.dayOffset,
    descriptor,
    profile,
    labGame,
    rosters,
  );
  const awaySide = selectSide(
    state,
    descriptor.awayTeamId as FranchiseId,
    descriptor.awayTeamId === state.userTeamId,
    descriptor.dayOffset,
    descriptor,
    profile,
    labGame,
    rosters,
  );
  const homeGap = recoverBeforeTipoff(state, descriptor.homeTeamId, descriptor.dayOffset, rosters, experiment);
  const awayGap = recoverBeforeTipoff(state, descriptor.awayTeamId, descriptor.dayOffset, rosters, experiment);
  const applyTeamPlan = (input: FullCourtTeamGameInput, side: 'home' | 'away', selectedSide: SelectedSide): FullCourtTeamGameInput => {
    const plan =
      labGame?.teamPlan?.({
        state,
        descriptor,
        teamId: selectedSide.teamId,
        isUser: selectedSide.teamId === state.userTeamId,
        side,
        selected: selectedSide.selected,
        starters: selectedSide.starters,
        minuteTargets: selectedSide.minuteTargets,
        profile,
        seed,
        gameNumber,
      }) ?? null;
    if (plan === null) return input;
    const selectedIds = new Set(selectedSide.selected.map((player) => player.playerId as string));
    const closingFive = plan.closingFive === undefined ? undefined : plan.closingFive.filter((playerId) => selectedIds.has(playerId));
    const rotation =
      closingFive !== undefined && new Set(closingFive).size === 5 ? { ...(input.rotation ?? {}), closingFive } : input.rotation;
    return {
      ...input,
      ...(plan.tactics === undefined ? {} : { tactics: plan.tactics }),
      ...(plan.hierarchy === undefined ? {} : { hierarchy: plan.hierarchy }),
      ...(rotation === undefined ? {} : { rotation }),
    };
  };
  const homeInput = applyTeamPlan(teamInput(state, homeSide), 'home', homeSide);
  const awayInput = applyTeamPlan(teamInput(state, awaySide), 'away', awaySide);
  const homeHazards = inGameHazardsFor(state, homeSide, descriptor, homeGap, experiment, rosters);
  const awayHazards = inGameHazardsFor(state, awaySide, descriptor, awayGap, experiment, rosters);
  const userSide = descriptor.homeTeamId === state.userTeamId ? 'home' : descriptor.awayTeamId === state.userTeamId ? 'away' : null;
  const isUserGame = userSide !== null;
  const record = options?.record === true && isUserGame;
  // League-wide Impact needs lineup observations from every regular-season
  // game, CPU-vs-CPU included; user playoff games keep their observations as
  // before. Tracking is read-only and never changes the seeded result.
  const collectLineups = isUserGame || descriptor.phase === 'regular';
  const { result, raw, tape, lineupFacts, inGameInjuries } = simulateLeagueGame({
    descriptor,
    seed,
    gameNumber,
    profile,
    home: homeInput,
    away: awayInput,
    context,
    label: 'hot seat',
    // Playoff crowds amplify home court beyond the regular-season edge
    // (real NBA: ~63% playoff vs ~55% regular-season home win rates).
    ...(descriptor.phase === 'playoff' ? { homeCourtBonusScale: 1.4 } : {}),
    // Playoff stars play through foul trouble (no fatigue/pace pulls at 4+
    // fouls); everyone is hard-capped near 42 MPG runtime load so emergency
    // extensions cannot produce 48-MPG ironman seasons. Rebuild Rush
    // challenge states opt out (authored scenario balance).
    ...(state.challenge === undefined && descriptor.phase === 'playoff' ? { playoffFoulTolerance: true } : {}),
    ...(state.challenge === undefined ? { maxPlayerSeconds: 42 * 60 } : {}),
    // Defensive adaptation (shooter heat + team rhythm) and its mean
    // make offset opt out in challenge states (authored scenario balance).
    ...(state.challenge === undefined ? {} : { adaptationScale: 0 }),
    ...(record ? { record: true } : {}),
    ...(collectLineups ? { lineupFacts: true } : {}),
    ...(labGame?.effects === undefined ? {} : { effects: labGame.effects }),
    ...(labGame?.coach === undefined ? {} : { coach: labGame.coach }),
    inGameInjuryHazards: { home: homeHazards, away: awayHazards },
  });
  const injuryRng = createRng(universeGameInjurySeed(state.runSeed, state.seasonYear, descriptor.gameId));
  const sidesByTeam = new Map<string, SelectedSide>([
    [homeSide.teamId, homeSide],
    [awaySide.teamId, awaySide],
  ]);
  const inGameInjuredByTeam = applyInGameInjuries(state, descriptor, inGameInjuries, sidesByTeam, injuryRng, experiment, rosters);
  applyPostGameHealth(
    state,
    descriptor,
    result,
    [
      { side: homeSide, gapDays: homeGap },
      { side: awaySide, gapDays: awayGap },
    ],
    inGameInjuredByTeam,
    injuryRng,
    experiment,
    rosters,
  );
  if (descriptor.phase === 'playoff' && state.season.regularPlayerStats === undefined && state.season.completedRegularSlots >= 82) {
    state.season.regularPlayerStats = state.season.playerStats.map((row) => ({ ...row }));
  }
  accumulateBoxStats(state.season.playerStats, result);
  updateLeagueGameHighs(state, result, [homeSide, awaySide]);
  applyFinalsStats(state, descriptor, result);
  const boxScore = compactBoxScoreForUserGame(state, result, [homeSide, awaySide]);
  const coachingNotes = isUserGame ? coachingNotesFor(labGame, descriptor.homeTeamId, descriptor.awayTeamId) : [];
  const lineups = collectLineups && lineupFacts !== null ? compactGameLineups(raw, lineupFacts, userSide) : undefined;
  const summary: UniverseGameSummary = {
    gameId: result.gameId,
    phase: result.phase,
    slot: result.slot,
    round: result.round,
    seriesId: result.seriesId,
    gameOrdinal: result.gameOrdinal,
    dayOffset: result.dayOffset,
    homeTeamId: result.homeTeamId as FranchiseId,
    awayTeamId: result.awayTeamId as FranchiseId,
    homePoints: result.homePoints,
    awayPoints: result.awayPoints,
    overtimePeriods: result.overtimePeriods,
    largestDeficit: { home: result.largestDeficit.home, away: result.largestDeficit.away },
    ...(boxScore === undefined ? {} : { boxScore }),
    ...(coachingNotes.length > 0 ? { coachingNotes } : {}),
    ...(lineups === undefined ? {} : { lineups }),
  };
  state.season.games.push(summary);
  const playback = record && tape !== null && tape.length > 0 ? universeGamePlaybackSchema.parse({ result: raw, tape }) : null;
  return { summary, result, playback };
}

export function formatStatLine(stats: UniversePlayerSeasonStats): string {
  const games = stats.gamesPlayed;
  const perGame = (value: number): string => (games === 0 ? '0.0' : round1(value / games).toFixed(1));
  return `${perGame(stats.points)} PPG · ${perGame(stats.rebounds)} RPG · ${perGame(stats.assists)} APG`;
}
