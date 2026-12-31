import type {
  FranchiseCrisisLevel,
  FranchiseId,
  HotSeatCrisisSnapshot,
  HotSeatPlayer,
  HotSeatState,
  PlayerId,
  Seed,
} from '@hoop-rush/data-contracts';
import { offseasonCapRulesFor } from '../../offseason/index.ts';
import { createHotSeatReplacementPlayer } from '../modes/hot-seat/replacement-player.ts';
import {
  hotSeatVeteranMinimumDollarsForState,
  rosterCountsForTeam,
  signFreeAgentToTeam,
} from '../modes/hot-seat/roster.ts';
import {
  emptyHotSeatPlayerHealth,
  normalizeHotSeatPlayerHealth,
} from '../modes/hot-seat/health.ts';
import { minutesBaselineOf } from '../../league/rotation.ts';
import type { FranchiseEventSink } from './events.ts';
import { compareIds, round1, teamRoster } from './util.ts';

export type CrisisRoleNeed =
  | 'rim-protector'
  | 'guard-creator'
  | 'wing-shooter'
  | 'wing-defender'
  | 'rebounder'
  | 'best-available';

export function crisisRoleNeedLabel(need: CrisisRoleNeed): string {
  switch (need) {
    case 'rim-protector':
      return 'rim protector';
    case 'guard-creator':
      return 'guard creator';
    case 'wing-shooter':
      return 'wing shooter';
    case 'wing-defender':
      return 'wing defender';
    case 'rebounder':
      return 'glass cleaner';
    case 'best-available':
      return 'best available';
  }
}

export function crisisRoleScore(player: HotSeatPlayer, need: CrisisRoleNeed): number {
  const r = player.detailedRatings;
  const primary = player.positions.primary;
  const big = primary === 'C' || primary === 'PF';
  const guard = primary === 'PG' || primary === 'SG';
  const wing = primary === 'SF' || primary === 'SG';
  switch (need) {
    case 'rim-protector':
      return (
        (big ? 18 : -15) +
        r.block * 0.35 +
        r.interiorDefense * 0.25 +
        r.defensiveRebound * 0.2 +
        r.strength * 0.1 +
        player.summaryRatings.overallRating * 0.1
      );
    case 'guard-creator':
      return (
        (guard ? 16 : -12) +
        r.passing * 0.3 +
        r.ballHandling * 0.25 +
        r.offensiveIq * 0.2 +
        r.threePoint * 0.15 +
        player.summaryRatings.overallRating * 0.1
      );
    case 'wing-shooter':
      return (
        (wing ? 12 : -10) +
        r.threePoint * 0.4 +
        player.tendencies.spotUpRate * 0.15 +
        r.perimeterDefense * 0.15 +
        player.summaryRatings.overallRating * 0.1
      );
    case 'wing-defender':
      return (
        (wing || big ? 8 : -8) +
        r.perimeterDefense * 0.3 +
        r.defensiveIq * 0.25 +
        r.steal * 0.2 +
        r.speed * 0.15 +
        player.summaryRatings.overallRating * 0.1
      );
    case 'rebounder':
      return (
        (big ? 12 : -8) +
        r.defensiveRebound * 0.35 +
        r.offensiveRebound * 0.25 +
        r.strength * 0.2 +
        r.interiorDefense * 0.1
      );
    case 'best-available':
      return player.summaryRatings.overallRating;
  }
}

export function crisisNeedForInjuredPlayer(player: HotSeatPlayer): CrisisRoleNeed {
  const r = player.detailedRatings;
  const primary = player.positions.primary;
  const big = primary === 'C' || primary === 'PF';
  const guard = primary === 'PG' || primary === 'SG';
  if (big) return r.block >= 66 || r.interiorDefense >= 68 ? 'rim-protector' : 'rebounder';
  if (guard) return r.passing >= 68 || r.ballHandling >= 68 ? 'guard-creator' : 'wing-shooter';
  return r.threePoint >= 68 ? 'wing-shooter' : 'wing-defender';
}

export interface TeamCrisisEvaluation {
  readonly teamId: string;
  readonly level: FranchiseCrisisLevel;
  readonly injuredCount: number;
  readonly rotationInjured: number;
  readonly availableHealthy: number;
  readonly rosterSize: number;
  readonly starInjured: HotSeatPlayer | null;
  readonly disabledPlayer: {
    readonly player: HotSeatPlayer;
    readonly injuryLabel: string;
    readonly gamesOut: number;
  } | null;
  readonly injuredPlayers: readonly HotSeatPlayer[];
}

export interface TeamCrisisState {
  readonly teamId: string;
  level: FranchiseCrisisLevel;
  sinceSlot: number | null;
  crisisGames: number;
  hardshipSignings: number;
  disabledExceptionPlayerId: string | null;
  disabledExceptionAllowanceDollars: number;
  disabledExceptionSeasonYear: number | null;
  disabledExceptionUsed: boolean;
  loadManagedGames: number;
  crisisEpisodes: number;
  coveredKeys: Set<string>;
  lastSeasonYear: number;
}

export interface CrisisRosterState {
  readonly runSeed: Seed;
  readonly teams: Map<string, TeamCrisisState>;
  readonly takenNames: Set<string>;
  /** Team that owned each currently injured player when the injury occurred. */
  readonly injuryOwnerByPlayer: Map<string, string>;
  /** `${seasonYear}:${playerId}` -> team granted the season's DPE for that injury. */
  readonly disabledExceptionByPlayer: Map<string, string>;
  candidatesGenerated: number;
  totalHardshipSignings: number;
  totalDisabledExceptions: number;
  totalLoadManagedGames: number;
  totalCrisisEpisodes: number;
}

const LEVEL_SEVERITY: Readonly<Record<FranchiseCrisisLevel, number>> = {
  stable: 0,
  'short-handed': 1,
  crisis: 2,
  hardship: 3,
};

export function crisisLevelLabel(level: FranchiseCrisisLevel): string {
  switch (level) {
    case 'stable':
      return 'Stable';
    case 'short-handed':
      return 'Short-handed';
    case 'crisis':
      return 'Injury crisis';
    case 'hardship':
      return 'Hardship';
  }
}

export function evaluateTeamCrisis(state: HotSeatState, teamId: string): TeamCrisisEvaluation {
  const roster = teamRoster(state, teamId);
  const health = state.season.health[teamId]?.players ?? {};
  const rotation = [...roster]
    .sort(
      (left, right) =>
        minutesBaselineOf(right) - minutesBaselineOf(left) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )
    .slice(0, 8);
  const rotationIds = new Set(rotation.map((player) => player.playerId));
  const injured = roster.filter(
    (player) => (health[player.playerId]?.injuryGamesRemaining ?? 0) > 0,
  );
  const rotationInjured = injured.filter((player) => rotationIds.has(player.playerId)).length;
  const availableHealthy = roster.filter(
    (player) =>
      (health[player.playerId]?.injuryGamesRemaining ?? 0) === 0 &&
      health[player.playerId]?.restUntilDay == null,
  ).length;
  const stars = [...roster].sort(
    (left, right) =>
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
  const starInjured =
    stars.slice(0, 2).find((player) => (health[player.playerId]?.injuryGamesRemaining ?? 0) > 0) ??
    null;
  const disabledPlayerEntry = injured
    .map((player) => ({
      player,
      label: health[player.playerId]?.injuryLabel ?? 'injury',
      games: health[player.playerId]?.injuryGamesRemaining ?? 0,
      severity: health[player.playerId]?.injurySeverity ?? null,
    }))
    .filter((entry) => entry.severity === 'season-ending' || entry.games >= 35)
    .sort(
      (left, right) =>
        right.games - left.games || compareIds(left.player.playerId, right.player.playerId),
    )[0];
  const injuredCount = injured.length;
  const starOutLong = (health[starInjured?.playerId ?? '']?.injuryGamesRemaining ?? 0) >= 15;
  let level: FranchiseCrisisLevel = 'stable';
  if (injuredCount >= 4 || (roster.length >= 12 && availableHealthy <= 7) || availableHealthy < 5) {
    level = 'hardship';
  } else if (
    injuredCount >= 3 ||
    rotationInjured >= 2 ||
    starOutLong ||
    (starInjured !== null && (health[starInjured.playerId]?.injuryGamesRemaining ?? 0) >= 8)
  ) {
    level = 'crisis';
  } else if (injuredCount >= 2 || rotationInjured >= 1) {
    level = 'short-handed';
  }
  return {
    teamId,
    level,
    injuredCount,
    rotationInjured,
    availableHealthy,
    rosterSize: roster.length,
    starInjured,
    disabledPlayer:
      disabledPlayerEntry === undefined
        ? null
        : {
            player: disabledPlayerEntry.player,
            injuryLabel: disabledPlayerEntry.label,
            gamesOut: disabledPlayerEntry.games,
          },
    injuredPlayers: injured.sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    ),
  };
}

export function createCrisisRosterState(input: {
  readonly state: HotSeatState;
  readonly runSeed: Seed;
}): CrisisRosterState {
  const teams = new Map<string, TeamCrisisState>();
  const takenNames = new Set<string>([
    ...input.state.players.map((player) => player.displayName),
    ...input.state.freeAgentPlayers.map((player) => player.displayName),
  ]);
  for (const team of input.state.teams) {
    teams.set(team.teamId, {
      teamId: team.teamId,
      level: 'stable',
      sinceSlot: null,
      crisisGames: 0,
      hardshipSignings: 0,
      disabledExceptionPlayerId: null,
      disabledExceptionAllowanceDollars: 0,
      disabledExceptionSeasonYear: null,
      disabledExceptionUsed: false,
      loadManagedGames: 0,
      crisisEpisodes: 0,
      coveredKeys: new Set(),
      lastSeasonYear: input.state.seasonYear,
    });
  }
  return {
    runSeed: input.runSeed,
    teams,
    takenNames,
    injuryOwnerByPlayer: new Map(),
    disabledExceptionByPlayer: new Map(),
    candidatesGenerated: 0,
    totalHardshipSignings: 0,
    totalDisabledExceptions: 0,
    totalLoadManagedGames: 0,
    totalCrisisEpisodes: 0,
  };
}

function generatedCandidate(input: {
  readonly state: HotSeatState;
  readonly crisisState: CrisisRosterState;
  readonly teamId: string;
}): HotSeatPlayer {
  const existingIds = new Set([
    ...input.state.players.map((player) => player.playerId as string),
    ...input.state.freeAgentPlayers.map((player) => player.playerId as string),
  ]);
  let index = input.crisisState.candidatesGenerated;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    index += 1;
    input.crisisState.candidatesGenerated = index;
    const playerId =
      `hs-crisis-${String(input.state.seasonYear)}-${input.teamId}-${String(index)}` as PlayerId;
    if (existingIds.has(playerId)) continue;
    const generated = createHotSeatReplacementPlayer({
      runSeed: input.state.runSeed,
      seasonYear: input.state.seasonYear,
      seasonKey: input.state.seasonKey,
      teamId: input.teamId as FranchiseId,
      index,
      playerId,
      takenNames: input.crisisState.takenNames,
      baseSeasonYear: input.state.header.startedSeasonYear,
      capSeasonYear: input.state.seasonYear,
    });
    input.crisisState.takenNames.add(generated.displayName);
    return generated;
  }
  throw new Error(`hot seat crisis: could not generate emergency player for ${input.teamId}`);
}

function ensureInPool(state: HotSeatState, player: HotSeatPlayer): void {
  if (state.freeAgentPlayers.some((entry) => entry.playerId === player.playerId)) return;
  state.freeAgentPlayers.push(player);
  state.freeAgentPlayers.sort(
    (left, right) =>
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
  if (state.freeAgentPlayers.length > 400)
    state.freeAgentPlayers = state.freeAgentPlayers.slice(0, 400);
}

function chooseEmergencyCandidate(input: {
  readonly state: HotSeatState;
  readonly crisisState: CrisisRosterState;
  readonly teamId: string;
  readonly need: CrisisRoleNeed;
}): HotSeatPlayer {
  const pool = [...input.state.freeAgentPlayers].sort(
    (left, right) =>
      crisisRoleScore(right, input.need) - crisisRoleScore(left, input.need) ||
      compareIds(left.playerId, right.playerId),
  );
  const bestPool = pool[0];
  let best: HotSeatPlayer | null = bestPool ?? null;
  let bestScore = bestPool === undefined ? -Infinity : crisisRoleScore(bestPool, input.need);
  if (best !== null && bestScore >= 52) return best;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = generatedCandidate(input);
    const score = crisisRoleScore(candidate, input.need);
    if (score > bestScore) {
      const previousBest = best;
      if (
        previousBest !== null &&
        !input.state.freeAgentPlayers.some((player) => player.playerId === previousBest.playerId)
      ) {
        ensureInPool(input.state, previousBest);
      }
      best = candidate;
      bestScore = score;
    } else {
      ensureInPool(input.state, candidate);
    }
  }
  if (best === null) throw new Error('hot seat crisis: no emergency candidate');
  return best;
}

function directHardshipSigning(input: {
  readonly state: HotSeatState;
  readonly teamId: string;
  readonly candidate: HotSeatPlayer;
}): void {
  const { state, teamId } = input;
  const player = input.candidate;
  state.freeAgentPlayers = state.freeAgentPlayers.filter(
    (entry) => entry.playerId !== player.playerId,
  );
  const signed: HotSeatPlayer = {
    ...player,
    teamId: teamId as HotSeatPlayer['teamId'],
    rosterSlot: 'standard',
    tenDayExpiresAtSlot: null,
    consecutiveTenDayStints: 0,
    tenDayTeamId: null,
    contract: {
      salaryDollars: hotSeatVeteranMinimumDollarsForState(state),
      yearsRemaining: 1,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      contractType: 'veteran-minimum',
      signedSeasonKey: state.seasonKey,
    },
  };
  state.players.push(signed);
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  let teamHealth = state.season.health[teamId];
  if (teamHealth === undefined) {
    teamHealth = { teamId: teamId as FranchiseId, players: {}, trainingLoad: 20 };
    state.season.health[teamId] = teamHealth;
  }
  if (teamHealth.players[player.playerId] === undefined) {
    teamHealth.players[player.playerId] = normalizeHotSeatPlayerHealth(
      emptyHotSeatPlayerHealth(player.playerId as HotSeatPlayer['playerId']),
    );
  }
}

function resetSeasonIfNeeded(teamState: TeamCrisisState, seasonYear: number): void {
  if (teamState.lastSeasonYear === seasonYear) return;
  teamState.lastSeasonYear = seasonYear;
  teamState.hardshipSignings = 0;
  teamState.disabledExceptionPlayerId = null;
  teamState.disabledExceptionAllowanceDollars = 0;
  teamState.disabledExceptionSeasonYear = null;
  teamState.disabledExceptionUsed = false;
  teamState.coveredKeys.clear();
}

export function runCrisisManagement(input: {
  readonly state: HotSeatState;
  readonly crisisState: CrisisRosterState;
  readonly slot: number;
  readonly phase: 'regular' | 'playoff';
  readonly emit: FranchiseEventSink;
}): void {
  const { state, crisisState, slot, phase, emit } = input;
  if (phase !== 'regular' || state.phase !== 'regular-season') return;
  const capRules = offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear);
  const injuredPlayerIds = new Set(
    state.players
      .filter((player) => {
        const health = state.season.health[player.teamId]?.players[player.playerId];
        return (health?.injuryGamesRemaining ?? 0) > 0;
      })
      .map((player) => player.playerId as string),
  );
  for (const playerId of [...crisisState.injuryOwnerByPlayer.keys()]) {
    if (!injuredPlayerIds.has(playerId)) crisisState.injuryOwnerByPlayer.delete(playerId);
  }
  for (const team of [...state.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    let teamState = crisisState.teams.get(team.teamId);
    if (teamState === undefined) {
      teamState = {
        teamId: team.teamId,
        level: 'stable',
        sinceSlot: null,
        crisisGames: 0,
        hardshipSignings: 0,
        disabledExceptionPlayerId: null,
        disabledExceptionAllowanceDollars: 0,
        disabledExceptionSeasonYear: null,
        disabledExceptionUsed: false,
        loadManagedGames: 0,
        crisisEpisodes: 0,
        coveredKeys: new Set(),
        lastSeasonYear: state.seasonYear,
      };
      crisisState.teams.set(team.teamId, teamState);
    }
    resetSeasonIfNeeded(teamState, state.seasonYear);
    const evaluation = evaluateTeamCrisis(state, team.teamId);
    for (const injured of evaluation.injuredPlayers) {
      const latestInjuryEvent = state.injuryEvents.findLast(
        (event) => event.playerId === injured.playerId && event.seasonYear === state.seasonYear,
      );
      if (latestInjuryEvent !== undefined) {
        crisisState.injuryOwnerByPlayer.set(injured.playerId, latestInjuryEvent.teamId);
      } else if (!crisisState.injuryOwnerByPlayer.has(injured.playerId)) {
        crisisState.injuryOwnerByPlayer.set(injured.playerId, team.teamId);
      }
    }
    const previousLevel = teamState.level;
    if (LEVEL_SEVERITY[evaluation.level] > LEVEL_SEVERITY[previousLevel]) {
      if (
        previousLevel === 'stable' ||
        (previousLevel === 'short-handed' && LEVEL_SEVERITY[evaluation.level] >= 2)
      ) {
        teamState.crisisEpisodes += 1;
        crisisState.totalCrisisEpisodes += 1;
      }
      if (teamState.sinceSlot === null) teamState.sinceSlot = slot;
      if (LEVEL_SEVERITY[evaluation.level] >= 2) {
        const names = evaluation.injuredPlayers.slice(0, 3).map((player) => player.displayName);
        emit({
          kind: 'crisis-level',
          teamId: team.teamId,
          headline: `${team.displayName} enter ${crisisLevelLabel(evaluation.level).toLowerCase()}`,
          detail: `${String(evaluation.injuredCount)} injured (${String(evaluation.rotationInjured)} rotation) · ${String(evaluation.availableHealthy)} healthy bodies${evaluation.starInjured === null ? '' : ` · star ${evaluation.starInjured.displayName} out`}${names.length === 0 ? '' : ` · ${names.join(', ')}`}.`,
          importance: evaluation.level === 'hardship' ? 3 : 2,
        });
      }
    } else if (evaluation.level !== previousLevel) {
      if (previousLevel !== 'stable' && LEVEL_SEVERITY[previousLevel] >= 2) {
        emit({
          kind: 'crisis-level',
          teamId: team.teamId,
          headline: `${team.displayName} crisis easing to ${crisisLevelLabel(evaluation.level).toLowerCase()}`,
          detail: `${String(evaluation.injuredCount)} injured · ${String(evaluation.availableHealthy)} healthy; ${String(teamState.crisisGames)} games in crisis this season.`,
          importance: 2,
        });
        teamState.sinceSlot = null;
      }
    }
    teamState.level = evaluation.level;
    if (LEVEL_SEVERITY[evaluation.level] >= 2) teamState.crisisGames += 1;

    // Disabled Player Exception for a season-ending / long-term absence.
    // Only the team that owned the player when injured can file, and the
    // exception covers one contract before expiring.
    if (evaluation.disabledPlayer !== null) {
      const disabled = evaluation.disabledPlayer.player;
      const ownerTeamId = crisisState.injuryOwnerByPlayer.get(disabled.playerId) ?? team.teamId;
      const dpeKey = `${String(state.seasonYear)}:${disabled.playerId}`;
      const alreadyGranted = crisisState.disabledExceptionByPlayer.has(dpeKey);
      if (
        ownerTeamId === team.teamId &&
        !alreadyGranted &&
        teamState.disabledExceptionPlayerId !== disabled.playerId &&
        teamState.disabledExceptionSeasonYear !== state.seasonYear
      ) {
        const allowance = Math.round(
          Math.min(disabled.contract.salaryDollars * 0.5, capRules.fullMleDollars),
        );
        teamState.disabledExceptionPlayerId = disabled.playerId;
        teamState.disabledExceptionAllowanceDollars = allowance;
        teamState.disabledExceptionSeasonYear = state.seasonYear;
        teamState.disabledExceptionUsed = false;
        crisisState.disabledExceptionByPlayer.set(dpeKey, team.teamId);
        crisisState.totalDisabledExceptions += 1;
        emit({
          kind: 'crisis-disabled-exception',
          teamId: team.teamId,
          playerId: disabled.playerId,
          headline: `${team.displayName} granted Disabled Player Exception for ${disabled.displayName}`,
          detail: `${disabled.displayName} out with ${evaluation.disabledPlayer.injuryLabel} (${String(evaluation.disabledPlayer.gamesOut)} games); exception allowance $${(allowance / 1_000_000).toFixed(1)}M (lesser of 50% of salary and the non-taxpayer MLE; one contract only).`,
          importance: 3,
        });
      }
    }

    const dpeActive =
      teamState.disabledExceptionSeasonYear === state.seasonYear &&
      teamState.disabledExceptionPlayerId !== null &&
      !teamState.disabledExceptionUsed;
    const needsEmergency = evaluation.level === 'hardship' || dpeActive;
    if (needsEmergency && teamState.hardshipSignings < 2) {
      const key = `${String(state.seasonYear)}:${evaluation.level}:${evaluation.injuredPlayers.map((player) => player.playerId).join(',')}`;
      if (!teamState.coveredKeys.has(key)) {
        const focusInjured =
          evaluation.starInjured ??
          evaluation.injuredPlayers.find(
            (player) =>
              evaluation.rotationInjured > 0 &&
              [...state.players].some((entry) => entry.playerId === player.playerId),
          ) ??
          evaluation.injuredPlayers[0] ??
          null;
        const need: CrisisRoleNeed =
          focusInjured === null ? 'rim-protector' : crisisNeedForInjuredPlayer(focusInjured);
        const counts = rosterCountsForTeam(state, team.teamId);
        const canSignNormally = counts.standardSlotsUsed < 15;
        const exceptionSlot = evaluation.level === 'hardship';
        if (canSignNormally || (exceptionSlot && counts.standardSlotsUsed < 16)) {
          const candidate = chooseEmergencyCandidate({
            state,
            crisisState,
            teamId: team.teamId,
            need,
          });
          ensureInPool(state, candidate);
          let signedName = candidate.displayName;
          let usedExceptionSlot = false;
          if (canSignNormally) {
            try {
              const outcome = signFreeAgentToTeam({
                state,
                teamId: team.teamId,
                playerId: candidate.playerId,
                contractKind: 'standard-minimum',
                years: 1,
              });
              signedName = outcome.playerName;
            } catch {
              // Fall through to the lab hardship slot below.
              directHardshipSigning({ state, teamId: team.teamId, candidate });
              usedExceptionSlot = true;
            }
          } else {
            directHardshipSigning({ state, teamId: team.teamId, candidate });
            usedExceptionSlot = true;
          }
          const usedDpe = dpeActive;
          if (usedDpe) teamState.disabledExceptionUsed = true;
          teamState.hardshipSignings += 1;
          teamState.coveredKeys.add(key);
          crisisState.totalHardshipSignings += 1;
          emit({
            kind: 'crisis-hardship-signing',
            teamId: team.teamId,
            playerId: candidate.playerId,
            headline: `${team.displayName} use ${usedDpe ? 'DPE' : evaluation.level === 'hardship' ? 'hardship' : 'emergency'} exception to sign ${crisisRoleNeedLabel(need)} ${signedName}`,
            detail: `${focusInjured === null ? 'Multi-injury roster crunch' : `${focusInjured.displayName} out (${evaluation.injuredPlayers.length > 0 ? 'injury list' : 'unavailable'})`}; role fit ${String(Math.round(crisisRoleScore(candidate, need)))} · ${String(counts.standardSlotsUsed)} standard slots before signing${usedExceptionSlot && !usedDpe ? ' · hardship roster slot used beyond 15' : ''}.`,
            importance: 3,
          });
        }
      }
    }

    // Load management: reserve minute caps for genuine crisis windows or
    // extreme heavy legs so contenders are not quietly taxed every week.
    const health = state.season.health[team.teamId]?.players;
    if (health !== undefined) {
      const inCrisis = LEVEL_SEVERITY[evaluation.level] >= 2;
      const healthyPlayers = teamRoster(state, team.teamId).filter(
        (player) => (health[player.playerId]?.injuryGamesRemaining ?? 0) === 0,
      );
      for (const player of healthyPlayers) {
        const entry = health[player.playerId];
        if (entry === undefined) continue;
        normalizeHotSeatPlayerHealth(entry);
        if ((entry.returnGamesRemaining ?? 0) > 0) continue;
        const recentLoadSeconds = (entry.recentLoads ?? [])
          .slice(-4)
          .reduce((sum, load) => sum + load.minutes, 0);
        const extremeLoad =
          entry.fatigue >= 80 ||
          (recentLoadSeconds >= 165 && entry.fatigue >= 70) ||
          (player.age >= 35 && entry.fatigue >= 68);
        if (!inCrisis && !extremeLoad) continue;
        const heavyLoad = inCrisis
          ? entry.fatigue >= 62 ||
            (recentLoadSeconds >= 145 && entry.fatigue >= 50) ||
            (player.age >= 33 && entry.fatigue >= 52)
          : extremeLoad;
        if (!heavyLoad) continue;
        if (player.age < 28 && minutesBaselineOf(player) < 30) continue;
        if (healthyPlayers.length < 9) continue;
        const cooldownKey = `${String(state.seasonYear)}:load:${player.playerId}:${String(Math.floor(slot / 10))}`;
        if (teamState.coveredKeys.has(cooldownKey)) continue;
        teamState.coveredKeys.add(cooldownKey);
        const limit = inCrisis
          ? player.age >= 33
            ? 26
            : player.age >= 30
              ? 29
              : 32
          : player.age >= 33
            ? 30
            : 33;
        entry.returnGamesRemaining = 1;
        entry.minutesLimit = limit;
        entry.returnRust = Math.min(entry.returnRust ?? 0, 15);
        teamState.loadManagedGames += 1;
        crisisState.totalLoadManagedGames += 1;
        emit({
          kind: 'crisis-load-management',
          teamId: team.teamId,
          playerId: player.playerId,
          headline: `${team.displayName} cap ${player.displayName} at ${String(limit)} minutes for load management`,
          detail: `${player.age}-year-old · fatigue ${String(round1(entry.fatigue))} · recent load ${String(Math.round(recentLoadSeconds))} min across last 4 games${inCrisis ? ` · crisis level ${crisisLevelLabel(evaluation.level)}` : ' · extreme heavy legs'}.`,
          importance: inCrisis ? 1 : 2,
        });
      }
    }
  }
}

export function crisisSummary(input: {
  readonly state: HotSeatState;
  readonly crisisState: CrisisRosterState;
}): {
  teams: number;
  totalHardshipSignings: number;
  totalDisabledExceptions: number;
  totalLoadManagedGames: number;
  totalCrisisEpisodes: number;
  activeCrises: number;
  rows: Array<{
    teamId: string;
    teamName: string;
    level: FranchiseCrisisLevel;
    injuredCount: number;
    rotationInjured: number;
    availableHealthy: number;
    hardshipSignings: number;
    disabledException: boolean;
    loadManagedGames: number;
    crisisGames: number;
  }>;
} {
  const rows = [...input.state.teams]
    .sort((left, right) => compareIds(left.teamId, right.teamId))
    .map((team) => {
      const evaluation = evaluateTeamCrisis(input.state, team.teamId);
      const teamState = input.crisisState.teams.get(team.teamId);
      return {
        teamId: team.teamId,
        teamName: team.displayName,
        level: evaluation.level,
        injuredCount: evaluation.injuredCount,
        rotationInjured: evaluation.rotationInjured,
        availableHealthy: evaluation.availableHealthy,
        hardshipSignings: teamState?.hardshipSignings ?? 0,
        disabledException:
          teamState?.disabledExceptionSeasonYear != null &&
          teamState.disabledExceptionSeasonYear === teamState.lastSeasonYear,
        loadManagedGames: teamState?.loadManagedGames ?? 0,
        crisisGames: teamState?.crisisGames ?? 0,
      };
    });
  return {
    teams: rows.length,
    totalHardshipSignings: input.crisisState.totalHardshipSignings,
    totalDisabledExceptions: input.crisisState.totalDisabledExceptions,
    totalLoadManagedGames: input.crisisState.totalLoadManagedGames,
    totalCrisisEpisodes: input.crisisState.totalCrisisEpisodes,
    activeCrises: rows.filter((row) => LEVEL_SEVERITY[row.level] >= 2).length,
    rows,
  };
}

export function serializeCrisisRosterState(state: CrisisRosterState): HotSeatCrisisSnapshot {
  return {
    version: 1,
    teams: [...state.teams.values()]
      .sort((left, right) => compareIds(left.teamId, right.teamId))
      .map((team) => ({
        teamId: team.teamId as HotSeatCrisisSnapshot['teams'][number]['teamId'],
        level: team.level,
        sinceSlot: team.sinceSlot,
        crisisGames: team.crisisGames,
        hardshipSignings: team.hardshipSignings,
        disabledExceptionPlayerId:
          team.disabledExceptionPlayerId as HotSeatCrisisSnapshot['teams'][number]['disabledExceptionPlayerId'],
        disabledExceptionAllowanceDollars: team.disabledExceptionAllowanceDollars,
        disabledExceptionSeasonYear: team.disabledExceptionSeasonYear,
        disabledExceptionUsed: team.disabledExceptionUsed,
        loadManagedGames: team.loadManagedGames,
        crisisEpisodes: team.crisisEpisodes,
        coveredKeys: [...team.coveredKeys].sort(),
        lastSeasonYear: team.lastSeasonYear,
      })),
    takenNames: [...state.takenNames].sort().slice(-4500),
    injuryOwnerByPlayer: [...state.injuryOwnerByPlayer.entries()]
      .sort(([left], [right]) => compareIds(left, right))
      .map(([playerId, teamId]) => [
        playerId as HotSeatCrisisSnapshot['injuryOwnerByPlayer'][number][0],
        teamId as HotSeatCrisisSnapshot['injuryOwnerByPlayer'][number][1],
      ]),
    disabledExceptionByPlayer: [...state.disabledExceptionByPlayer.entries()]
      .sort(([left], [right]) => compareIds(left, right))
      .slice(-250)
      .map(([key, teamId]) => [
        key,
        teamId as HotSeatCrisisSnapshot['disabledExceptionByPlayer'][number][1],
      ]),
    candidatesGenerated: state.candidatesGenerated,
    totalHardshipSignings: state.totalHardshipSignings,
    totalDisabledExceptions: state.totalDisabledExceptions,
    totalLoadManagedGames: state.totalLoadManagedGames,
    totalCrisisEpisodes: state.totalCrisisEpisodes,
  };
}

export function hydrateCrisisRosterState(
  snapshot: HotSeatCrisisSnapshot,
  runSeed: Seed,
): CrisisRosterState {
  const teams = new Map<string, TeamCrisisState>();
  for (const team of snapshot.teams) {
    teams.set(team.teamId, {
      teamId: team.teamId,
      level: team.level,
      sinceSlot: team.sinceSlot,
      crisisGames: team.crisisGames,
      hardshipSignings: team.hardshipSignings,
      disabledExceptionPlayerId: team.disabledExceptionPlayerId,
      disabledExceptionAllowanceDollars: team.disabledExceptionAllowanceDollars,
      disabledExceptionSeasonYear: team.disabledExceptionSeasonYear,
      disabledExceptionUsed: team.disabledExceptionUsed,
      loadManagedGames: team.loadManagedGames,
      crisisEpisodes: team.crisisEpisodes,
      coveredKeys: new Set(team.coveredKeys),
      lastSeasonYear: team.lastSeasonYear,
    });
  }
  return {
    runSeed,
    teams,
    takenNames: new Set(snapshot.takenNames),
    injuryOwnerByPlayer: new Map(snapshot.injuryOwnerByPlayer),
    disabledExceptionByPlayer: new Map(snapshot.disabledExceptionByPlayer),
    candidatesGenerated: snapshot.candidatesGenerated,
    totalHardshipSignings: snapshot.totalHardshipSignings,
    totalDisabledExceptions: snapshot.totalDisabledExceptions,
    totalLoadManagedGames: snapshot.totalLoadManagedGames,
    totalCrisisEpisodes: snapshot.totalCrisisEpisodes,
  };
}
