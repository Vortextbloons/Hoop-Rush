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
  PlayerId,
  SimulationPlayer,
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
import { buildRoundRobinSeasonSchedule, type SeasonScheduleGame } from '../../league/schedule.ts';
import {
  simulateLeagueGame,
  toSimulationPlayer,
  type LeagueGameDescriptor,
  type LeagueGameResult,
} from '../../league/season.ts';
import type {
  FullCourtGameLineupFacts,
  FullCourtGameResult,
  FullCourtInGameInjury,
  FullCourtTeamGameInput,
} from '../../league-game/game.ts';
import { buildFullCourtGameLineupsFromFacts } from '../../league-game/report.ts';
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
  updateUniverseTrainingLoadAfterGame,
} from '../health.ts';
import { universeGameInjurySeed, universeGameSeed, universeScheduleSeed } from '../seeds.ts';

import { clamp, compareIds, round1, round2 } from '../util.ts';
import { applyUniverseReturnMinuteLimits, resolveUniverseRotation } from '../rotation.ts';
import { moodAdjustedRatings } from '../persisted-morale.ts';
import { createCoachingRuntimeStats } from '../systems/coaching.ts';
import { rotationOptionsForState } from '../roster.ts';
import {
  createUniverseCoachingExperiment,
  universeCoachingExperimentApplies,
} from '../game-plan.ts';
import type {
  UniverseRuntimeHooks,
  UniverseRuntimeGameExperiment,
  UniverseRuntimeRotationPlan,
} from '../runtime-hooks.ts';

export function scheduleForState(state: UniverseState): SeasonScheduleGame[] {
  return buildRoundRobinSeasonSchedule({
    teams: state.teams,
    runSeed: universeScheduleSeed(state.runSeed, state.seasonYear),
    slots: 82,
    gameIdPrefix: 'hs',
  }).games;
}

export function teamRosterOf(state: UniverseState, teamId: string): UniversePlayer[] {
  return state.players
    .filter((player) => player.teamId === teamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
}

function rostersByTeamOf(state: UniverseState): Map<string, UniversePlayer[]> {
  const grouped = new Map<string, UniversePlayer[]>();
  for (const player of state.players) {
    let roster = grouped.get(player.teamId);
    if (roster === undefined) {
      roster = [];
      grouped.set(player.teamId, roster);
    }
    roster.push(player);
  }
  for (const roster of grouped.values()) {
    roster.sort((left, right) => compareIds(left.playerId, right.playerId));
  }
  return grouped;
}

function ensureTeamHealthRecord(
  state: UniverseState,
  teamId: string,
  roster: readonly UniversePlayer[],
): UniverseTeamHealth {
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
      previous === undefined
        ? emptyUniversePlayerHealth(player.playerId)
        : normalizeUniversePlayerHealth(previous);
  }
  const next: UniverseTeamHealth = {
    teamId: teamId as UniverseTeamHealth['teamId'],
    players,
    trainingLoad: existing?.trainingLoad ?? 20,
  };
  state.season.health[teamId] = next;
  return next;
}

export function ensureHealthForRoster(state: UniverseState): void {
  const rosters = rostersByTeamOf(state);
  for (const team of state.teams) {
    ensureTeamHealthRecord(state, team.teamId, rosters.get(team.teamId) ?? []);
  }
}

function ensureTeamHealthEntry(
  state: UniverseState,
  teamId: string,
): UniverseTeamHealth | undefined {
  if (!state.teams.some((team) => team.teamId === teamId)) {
    return state.season.health[teamId];
  }
  const roster = state.players
    .filter((player) => player.teamId === teamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
  return ensureTeamHealthRecord(state, teamId, roster);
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

function ensureTeamHealth(state: UniverseState, teamId: string): UniverseTeamHealth {
  const health = ensureTeamHealthEntry(state, teamId);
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
function legalizeMinuteTargets(
  selected: readonly UniversePlayer[],
  targets: Readonly<Record<string, number>>,
): Record<string, number> {
  const legal: Record<string, number> = {};
  for (const player of selected) {
    const raw = targets[player.playerId] ?? 0;
    legal[player.playerId] = Number.isFinite(raw)
      ? Math.max(0, Math.min(LEGAL_MINUTE_CAP, Math.round(raw)))
      : 0;
  }
  if (selected.length < 5) return legal;
  const byMinutesDesc = (left: UniversePlayer, right: UniversePlayer): number =>
    (legal[right.playerId] ?? 0) - (legal[left.playerId] ?? 0) ||
    right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
    compareIds(left.playerId, right.playerId);
  let sum = selected.reduce((total, player) => total + (legal[player.playerId] ?? 0), 0);
  while (sum > REGULATION_TEAM_MINUTES) {
    const donor = [...selected]
      .sort(byMinutesDesc)
      .find((player) => (legal[player.playerId] ?? 0) > 0);
    if (donor === undefined) break;
    legal[donor.playerId] = (legal[donor.playerId] ?? 0) - 1;
    sum -= 1;
  }
  while (sum < REGULATION_TEAM_MINUTES) {
    const receiver = [...selected]
      .sort(byMinutesDesc)
      .find((player) => (legal[player.playerId] ?? 0) < LEGAL_MINUTE_CAP);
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
): SelectedSide {
  const team = state.teams.find((entry) => entry.teamId === teamId);
  if (team === undefined) throw new Error(`hot seat: unknown team ${teamId}`);
  const teamHealth = ensureTeamHealth(state, teamId);
  const roster = teamRosterOf(state, teamId);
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
        resolution.selected.map((player) => [
          player.playerId,
          resolution.minuteTargets[player.playerId] ?? 0,
        ]),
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
                player.rosterSlot === 'two-way' &&
                (teamHealth.players[player.playerId]?.gamesPlayed ?? 0) >=
                  UNIVERSE_TWO_WAY_GAME_LIMIT,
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
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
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
          (labPlan.minuteTargets[right.playerId] ?? 0) -
            (labPlan.minuteTargets[left.playerId] ?? 0) ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      );
    if (customSelected.length >= 5) {
      const cappedSelected =
        customSelected.length > FULL_COURT_MAX_ROTATION_PLAYERS
          ? customSelected.slice(0, FULL_COURT_MAX_ROTATION_PLAYERS)
          : customSelected;
      const rawTargets: Record<string, number> = {};
      for (const player of cappedSelected) {
        rawTargets[player.playerId] = labPlan.minuteTargets[player.playerId] ?? 0;
      }
      const legal = legalizeMinuteTargets(cappedSelected, rawTargets);
      const map = new Map(
        cappedSelected.map((player) => [player.playerId, legal[player.playerId] ?? 0]),
      );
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
  const { selected, allocation } = cpuRotationFor(eligible);
  ensurePositiveMinutes(allocation);
  const rawMinuteTargets: Record<string, number> = {};
  selected.forEach((player, index) => {
    rawMinuteTargets[player.playerId] = allocation[index] ?? 0;
  });
  const legalTargets = legalizeMinuteTargets(selected, rawMinuteTargets);
  const cappedMap = new Map(
    selected.map((player) => [player.playerId, legalTargets[player.playerId] ?? 0]),
  );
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

interface SimulationPlayerCacheEntry {
  readonly player: SimulationPlayer;
  readonly chemistry: number | undefined;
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
  readonly persistedMood: UniversePlayer['persistedMood'];
}

const universeSimulationPlayerCache = new WeakMap<UniversePlayer, SimulationPlayerCacheEntry>();

function simulationPlayerFor(state: UniverseState, player: UniversePlayer): SimulationPlayer {
  const chemistry = state.persistedMorale?.teamChemistry[player.teamId];
  const cached = universeSimulationPlayerCache.get(player);
  if (
    cached !== undefined &&
    cached.chemistry === chemistry &&
    cached.detailedRatings === player.detailedRatings &&
    cached.tendencies === player.tendencies &&
    cached.summaryRatings === player.summaryRatings &&
    cached.positions === player.positions.playable &&
    cached.anchors === player.anchors &&
    cached.reconstructedThreePoint === player.reconstructedThreePoint &&
    cached.playerVersionId === player.playerVersionId &&
    cached.displayName === player.displayName &&
    cached.heightInches === player.heightInches &&
    cached.weightLbs === player.weightLbs &&
    cached.persistedMood === player.persistedMood
  ) {
    return cached.player;
  }
  const simPlayer = toSimulationPlayer(player);
  const adjusted = moodAdjustedRatings(state, player);
  const candidate: SimulationPlayer =
    adjusted === undefined
      ? simPlayer
      : { ...simPlayer, ratings: adjusted.ratings, tendencies: adjusted.tendencies };
  universeSimulationPlayerCache.set(player, {
    player: candidate,
    chemistry,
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
    persistedMood: player.persistedMood,
  });
  return candidate;
}

function teamInput(state: UniverseState, side: SelectedSide): FullCourtTeamGameInput {
  const teamHealth = state.season.health[side.teamId];
  const minuteLimits: Record<string, number> = {};
  for (const player of side.selected) {
    const entry = teamHealth?.players[player.playerId];
    if (
      entry !== undefined &&
      (entry.returnGamesRemaining ?? 0) > 0 &&
      entry.minutesLimit !== null &&
      entry.minutesLimit !== undefined
    ) {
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
  experiment?: UniverseRuntimeHooks,
): number {
  const previous = state.season.games.findLast(
    (game) => game.homeTeamId === teamId || game.awayTeamId === teamId,
  );
  const gapDays = previous === undefined ? 0 : Math.max(0, dayOffset - previous.dayOffset);
  const teamHealth = state.season.health[teamId];
  const teamControlled = experiment?.allTeamsAi === true ? false : teamId === state.userTeamId;
  const trainingIntensity = experiment?.trainingIntensityFor?.(teamId) ?? undefined;
  const recoveryScale = universeRecoveryScaleOf(state, teamControlled, trainingIntensity);
  for (const health of Object.values(teamHealth?.players ?? {})) {
    normalizeUniversePlayerHealth(health);
    health.fatigue = recoverLeagueFatigueWithProfile(health.fatigue, gapDays, false, recoveryScale);
  }
  return gapDays;
}

function ensurePlayerStats(
  rows: UniversePlayerSeasonStats[],
  playerId: PlayerId,
  teamId: FranchiseId,
): UniversePlayerSeasonStats {
  let entry = rows.find((row) => row.playerId === playerId);
  if (entry === undefined) {
    entry = {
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
    rows.push(entry);
  }
  return entry;
}

function accumulateBoxStats(rows: UniversePlayerSeasonStats[], result: LeagueGameResult): void {
  for (const box of [result.home, result.away]) {
    const teamId = box.teamId as FranchiseId;
    for (const line of box.players) {
      if (line.seconds <= 0) continue;
      const stats = ensurePlayerStats(rows, line.playerId as PlayerId, teamId);
      stats.teamId = teamId;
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

function applyBoxStats(state: UniverseState, result: LeagueGameResult): void {
  accumulateBoxStats(state.season.playerStats, result);
}

function isFinalsGame(state: UniverseState, descriptor: LeagueGameDescriptor): boolean {
  if (descriptor.phase !== 'playoff' || state.playoffs === null) return false;
  return descriptor.round === state.playoffs.totalRounds;
}

function applyFinalsStats(
  state: UniverseState,
  descriptor: LeagueGameDescriptor,
  result: LeagueGameResult,
): void {
  if (!isFinalsGame(state, descriptor)) return;
  state.season.finalsPlayerStats ??= [];
  accumulateBoxStats(state.season.finalsPlayerStats, result);
}

function inGameHazardsFor(
  state: UniverseState,
  side: SelectedSide,
  descriptor: LeagueGameDescriptor,
  gapDays: number,
  experiment?: UniverseRuntimeHooks,
): Record<string, number> {
  const teamHealth = ensureTeamHealth(state, side.teamId);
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
  experiment?: UniverseRuntimeHooks,
): Map<string, Set<string>> {
  const injuredByTeam = new Map<string, Set<string>>();
  for (const injury of inGameInjuries) {
    const side = sidesByTeam.get(injury.teamId);
    if (side === undefined) continue;
    const teamHealth = ensureTeamHealth(state, injury.teamId);
    const health = teamHealth.players[injury.playerId];
    if (health === undefined) continue;
    normalizeUniversePlayerHealth(health);
    if (health.injuryGamesRemaining > 0) continue;
    const player =
      side.selected.find((candidate) => candidate.playerId === injury.playerId) ??
      state.players.find((candidate) => candidate.playerId === injury.playerId);
    if (player === undefined) continue;
    const teamControlled =
      experiment?.allTeamsAi === true ? false : injury.teamId === state.userTeamId;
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
  experiment?: UniverseRuntimeHooks,
): void {
  const minutesByTeamPlayer = new Map<string, Map<string, number>>();
  for (const box of [result.home, result.away]) {
    const map = new Map<string, number>();
    for (const line of box.players) map.set(line.playerId, line.seconds / 60);
    minutesByTeamPlayer.set(box.teamId, map);
  }
  for (const { side, gapDays } of sides) {
    const teamHealth = ensureTeamHealth(state, side.teamId);
    const teamHealthPlayers = teamHealth.players;
    const minutesByPlayer = minutesByTeamPlayer.get(side.teamId) ?? new Map<string, number>();
    const roster = teamRosterOf(state, side.teamId);
    const teamControlled =
      experiment?.allTeamsAi === true ? false : side.teamId === state.userTeamId;
    const trainingIntensity = experiment?.trainingIntensityFor?.(side.teamId) ?? undefined;
    const injuryRiskScale = experiment?.injuryRiskScaleFor?.(side.teamId) ?? undefined;
    const training = universeTrainingProfileOf(state, teamControlled, trainingIntensity);
    for (const player of roster) {
      const health = teamHealthPlayers[player.playerId];
      if (health === undefined) continue;
      normalizeUniversePlayerHealth(health);
      const minutes = minutesByPlayer.get(player.playerId) ?? 0;
      const wasInjured = side.injuredAtStart.has(player.playerId);
      const wasResting = side.restingAtStart.has(player.playerId);
      if (minutes > 0) {
        const gain = leagueGameStrain(player, minutes) * training.strainScale;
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
        advanceUniverseInjuryAfterMissedGame(
          state,
          player,
          health,
          teamControlled,
          trainingIntensity,
        );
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
      const healthyCount = roster.filter(
        (candidate) => (teamHealthPlayers[candidate.playerId]?.injuryGamesRemaining ?? 0) === 0,
      ).length;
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
    const trainingIntensityForLoad =
      trainingIntensity ?? (teamControlled ? universeTrainingIntensityOf(state) : 'standard');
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
  const isUserGame =
    result.homeTeamId === state.userTeamId || result.awayTeamId === state.userTeamId;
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

function compactUserGameLineups(
  result: FullCourtGameResult,
  facts: FullCourtGameLineupFacts,
  gameId: string,
  userSide: 'home' | 'away',
): UniverseGameLineups {
  const summary = buildFullCourtGameLineupsFromFacts({
    kind: 'played',
    gameId,
    userSide,
    result,
    facts,
  });
  return {
    side: summary.side,
    pairs: summary.pairs,
    omittedPairs: summary.omittedPairs,
  };
}

export interface UniverseGameSimulation {
  readonly summary: UniverseGameSummary;
  readonly result: LeagueGameResult;
  // Recorded user game for read-only GameCast replay, or null when this sim
  // was not recorded (AI-only games never record, mirroring boxScore).
  readonly playback: UniverseGamePlayback | null;
}

export function simulateUniverseGame(
  state: UniverseState,
  descriptor: LeagueGameDescriptor,
  profile: EraSimulationProfile,
  context: EngineContext,
  options?: { readonly record?: boolean; readonly experiment?: UniverseRuntimeHooks },
): UniverseGameSimulation {
  ensureHealthForRoster(state);
  const experiment = options?.experiment;
  const seed = universeGameSeed(state.runSeed, state.seasonYear, descriptor.gameId);
  const gameNumber =
    descriptor.phase === 'regular'
      ? descriptor.slot
      : 100 + (descriptor.round ?? 1) * 10 + (descriptor.gameOrdinal ?? 1);
  const externalLabGame =
    options?.experiment?.gameExperimentFor?.({
      state,
      descriptor,
      profile,
      gameNumber,
    }) ?? null;
  const labGame =
    externalLabGame ??
    (universeCoachingExperimentApplies(state, descriptor.homeTeamId, descriptor.awayTeamId)
      ? createUniverseCoachingExperiment({
          state,
          descriptor,
          seed,
          gameNumber,
          emit: () => {},
          stats: createCoachingRuntimeStats(),
        })
      : null);
  const homeSide = selectSide(
    state,
    descriptor.homeTeamId as FranchiseId,
    descriptor.homeTeamId === state.userTeamId,
    descriptor.dayOffset,
    descriptor,
    profile,
    labGame,
  );
  const awaySide = selectSide(
    state,
    descriptor.awayTeamId as FranchiseId,
    descriptor.awayTeamId === state.userTeamId,
    descriptor.dayOffset,
    descriptor,
    profile,
    labGame,
  );
  const homeGap = recoverBeforeTipoff(
    state,
    descriptor.homeTeamId,
    descriptor.dayOffset,
    experiment,
  );
  const awayGap = recoverBeforeTipoff(
    state,
    descriptor.awayTeamId,
    descriptor.dayOffset,
    experiment,
  );
  const applyTeamPlan = (
    input: FullCourtTeamGameInput,
    side: 'home' | 'away',
    selectedSide: SelectedSide,
  ): FullCourtTeamGameInput => {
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
    const closingFive =
      plan.closingFive === undefined
        ? undefined
        : plan.closingFive.filter((playerId) => selectedIds.has(playerId));
    const rotation =
      closingFive !== undefined && new Set(closingFive).size === 5
        ? { ...(input.rotation ?? {}), closingFive }
        : input.rotation;
    return {
      ...input,
      ...(plan.tactics === undefined ? {} : { tactics: plan.tactics }),
      ...(plan.hierarchy === undefined ? {} : { hierarchy: plan.hierarchy }),
      ...(rotation === undefined ? {} : { rotation }),
    };
  };
  const homeInput = applyTeamPlan(teamInput(state, homeSide), 'home', homeSide);
  const awayInput = applyTeamPlan(teamInput(state, awaySide), 'away', awaySide);
  const homeHazards = inGameHazardsFor(state, homeSide, descriptor, homeGap, experiment);
  const awayHazards = inGameHazardsFor(state, awaySide, descriptor, awayGap, experiment);
  const userSide =
    descriptor.homeTeamId === state.userTeamId
      ? 'home'
      : descriptor.awayTeamId === state.userTeamId
        ? 'away'
        : null;
  const isUserGame = userSide !== null;
  const record = options?.record === true && isUserGame;
  const { result, raw, tape, lineupFacts, inGameInjuries } = simulateLeagueGame({
    descriptor,
    seed,
    gameNumber,
    profile,
    home: homeInput,
    away: awayInput,
    context,
    label: 'hot seat',
    ...(record ? { record: true } : {}),
    ...(userSide === null ? {} : { lineupFacts: true }),
    ...(labGame?.effects === undefined ? {} : { effects: labGame.effects }),
    ...(labGame?.coach === undefined ? {} : { coach: labGame.coach }),
    inGameInjuryHazards: { home: homeHazards, away: awayHazards },
  });
  const injuryRng = createRng(
    universeGameInjurySeed(state.runSeed, state.seasonYear, descriptor.gameId),
  );
  const sidesByTeam = new Map<string, SelectedSide>([
    [homeSide.teamId, homeSide],
    [awaySide.teamId, awaySide],
  ]);
  const inGameInjuredByTeam = applyInGameInjuries(
    state,
    descriptor,
    inGameInjuries,
    sidesByTeam,
    injuryRng,
    experiment,
  );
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
  );
  if (
    descriptor.phase === 'playoff' &&
    state.season.regularPlayerStats === undefined &&
    state.season.completedRegularSlots >= 82
  ) {
    state.season.regularPlayerStats = state.season.playerStats.map((row) => ({ ...row }));
  }
  applyBoxStats(state, result);
  applyFinalsStats(state, descriptor, result);
  const boxScore = compactBoxScoreForUserGame(state, result, [homeSide, awaySide]);
  const lineups =
    userSide !== null && lineupFacts !== null
      ? compactUserGameLineups(raw, lineupFacts, descriptor.gameId, userSide)
      : undefined;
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
    largestDeficit: {
      home: result.largestDeficit.home,
      away: result.largestDeficit.away,
    },
    ...(boxScore === undefined ? {} : { boxScore }),
    ...(lineups === undefined ? {} : { lineups }),
  };
  state.season.games.push(summary);
  const playback =
    record && tape !== null && tape.length > 0
      ? universeGamePlaybackSchema.parse({ result: raw, tape })
      : null;
  return { summary, result, playback };
}

export function universePlayerStatsMap(
  state: UniverseState,
): Map<string, UniversePlayerSeasonStats> {
  return new Map(state.season.playerStats.map((row) => [row.playerId, row]));
}

export function formatStatLine(stats: UniversePlayerSeasonStats): string {
  const games = stats.gamesPlayed;
  const perGame = (value: number): string =>
    games === 0 ? '0.0' : round1(value / games).toFixed(1);
  return `${perGame(stats.points)} PPG · ${perGame(stats.rebounds)} RPG · ${perGame(stats.assists)} APG`;
}
