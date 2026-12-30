import type {
  EraSimulationProfile,
  FranchiseId,
  HotSeatGameBoxScoreLine,
  HotSeatGameLineups,
  HotSeatGameSummary,
  HotSeatPlayer,
  HotSeatPlayerHealth,
  HotSeatPlayerSeasonStats,
  HotSeatState,
  HotSeatTeamHealth,
  PlayerId,
} from '@hoop-rush/data-contracts';
import { hotSeatGamePlaybackSchema, type HotSeatGamePlayback } from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../../sim/kernel.ts';
import { createRng } from '../../../sim/rng.ts';
import {
  recoverLeagueFatigue,
  leagueGameStrain,
  leagueInjuryProbability,
} from '../../../league/health.ts';
import { cpuRotationFor, ensurePositiveMinutes, pickStarters } from '../../../league/rotation.ts';
import {
  buildRoundRobinSeasonSchedule,
  type SeasonScheduleGame,
} from '../../../league/schedule.ts';
import {
  simulateLeagueGame,
  toSimulationPlayer,
  type LeagueGameDescriptor,
  type LeagueGameResult,
} from '../../../league/season.ts';
import type {
  FullCourtGameLineupFacts,
  FullCourtGameResult,
  FullCourtTeamGameInput,
} from '../../full-court/game.ts';
import { buildFullCourtGameLineupsFromFacts } from '../../full-court/report.ts';
import { hotSeatGameInjurySeed, hotSeatGameSeed, hotSeatScheduleSeed } from '../seeds.ts';
import { clamp, compareIds, round1, round2 } from '../util.ts';
import { resolveHotSeatRotation } from '../rotation.ts';

const INJURY_LABELS = [
  'left ankle sprain',
  'right knee soreness',
  'hamstring strain',
  'shoulder contusion',
  'lower back tightness',
  'calf strain',
] as const;

export function scheduleForState(state: HotSeatState): SeasonScheduleGame[] {
  return buildRoundRobinSeasonSchedule({
    teams: state.teams,
    runSeed: hotSeatScheduleSeed(state.runSeed, state.seasonYear),
    slots: 82,
    gameIdPrefix: 'hs',
  }).games;
}

export function teamRosterOf(state: HotSeatState, teamId: string): HotSeatPlayer[] {
  return state.players
    .filter((player) => player.teamId === teamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
}

function emptyHealthEntry(playerId: PlayerId): HotSeatPlayerHealth {
  return {
    playerId,
    fatigue: 0,
    injuryGamesRemaining: 0,
    injuryLabel: null,
    gamesMissed: 0,
    totalMinutes: 0,
    gamesPlayed: 0,
  };
}

export function ensureHealthForRoster(state: HotSeatState): void {
  for (const team of state.teams) {
    const roster = teamRosterOf(state, team.teamId);
    const rosterIds = new Set(roster.map((player) => player.playerId as string));
    const existing = state.season.health[team.teamId];
    const players: Record<string, HotSeatPlayerHealth> = {};
    for (const player of roster) {
      const previous = existing?.players[player.playerId];
      players[player.playerId] = previous ?? emptyHealthEntry(player.playerId);
    }
    void rosterIds;
    const next: HotSeatTeamHealth = {
      teamId: team.teamId,
      players,
      trainingLoad: existing?.trainingLoad ?? 20,
    };
    state.season.health[team.teamId] = next;
  }
}

export function ensureHealthForTeam(state: HotSeatState, teamId: string): HotSeatTeamHealth {
  ensureHealthForRoster(state);
  const health = state.season.health[teamId];
  if (health === undefined) throw new Error(`hot seat: missing health for ${teamId}`);
  return health;
}

interface SelectedSide {
  readonly teamId: FranchiseId;
  readonly teamName: string;
  readonly selected: HotSeatPlayer[];
  readonly starters: string[];
  readonly minuteTargets: Record<string, number>;
  readonly injuredAtStart: Set<string>;
}

function ensureTeamHealth(state: HotSeatState, teamId: string): HotSeatTeamHealth {
  ensureHealthForRoster(state);
  const health = state.season.health[teamId];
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
  selected: readonly HotSeatPlayer[],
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
  const byMinutesDesc = (left: HotSeatPlayer, right: HotSeatPlayer): number =>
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

function selectSide(state: HotSeatState, teamId: FranchiseId, isUser: boolean): SelectedSide {
  const team = state.teams.find((entry) => entry.teamId === teamId);
  if (team === undefined) throw new Error(`hot seat: unknown team ${teamId}`);
  const teamHealth = ensureTeamHealth(state, teamId);
  const roster = teamRosterOf(state, teamId);
  if (isUser) {
    const resolution = resolveHotSeatRotation(roster, state.coaching, teamHealth);
    for (const playerId of resolution.forcedIds) {
      const health = teamHealth.players[playerId];
      if (health !== undefined) {
        health.injuryGamesRemaining = 0;
        health.injuryLabel = null;
      }
    }
    const injuredAtStart = new Set(
      roster
        .filter((player) => (teamHealth.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0)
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
    };
  }
  const injuredAtStart = new Set(
    roster
      .filter((player) => (teamHealth.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0)
      .map((player) => player.playerId as string),
  );
  let eligible = roster.filter(
    (player) => (teamHealth.players[player.playerId]?.injuryGamesRemaining ?? 0) === 0,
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
      const health = teamHealth.players[player.playerId];
      if (health !== undefined) {
        health.injuryGamesRemaining = 0;
        health.injuryLabel = null;
      }
      extra.push(player);
    }
    eligible = extra;
  }
  const { selected, allocation } = cpuRotationFor(eligible);
  ensurePositiveMinutes(allocation);
  const rawMinuteTargets: Record<string, number> = {};
  selected.forEach((player, index) => {
    rawMinuteTargets[player.playerId] = allocation[index] ?? 0;
  });
  const minuteTargets = legalizeMinuteTargets(selected, rawMinuteTargets);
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
  };
}

function teamInput(state: HotSeatState, side: SelectedSide): FullCourtTeamGameInput {
  const teamHealth = state.season.health[side.teamId];
  return {
    teamId: side.teamId,
    displayName: side.teamName,
    roster: side.selected.map((player) => toSimulationPlayer(player)),
    rotation: {
      startingFive: side.starters,
      minuteTargets: side.minuteTargets,
      substitutionPriority: Object.fromEntries(
        Object.entries(side.minuteTargets).map(([playerId, minutes]) => [playerId, minutes]),
      ),
    },
    availability: side.selected.map((player) => ({
      playerId: player.playerId,
      available: true,
      energy: clamp(1 - (teamHealth?.players[player.playerId]?.fatigue ?? 0) / 100, 0.05, 1),
      staminaRating: player.stamina.rating,
    })),
  };
}

function recoverBeforeTipoff(state: HotSeatState, teamId: string, dayOffset: number): number {
  const previous = state.season.games.findLast(
    (game) => game.homeTeamId === teamId || game.awayTeamId === teamId,
  );
  const gapDays = previous === undefined ? 0 : Math.max(0, dayOffset - previous.dayOffset);
  const teamHealth = state.season.health[teamId];
  for (const health of Object.values(teamHealth?.players ?? {})) {
    health.fatigue = recoverLeagueFatigue(health.fatigue, gapDays, false);
  }
  return gapDays;
}

function ensurePlayerStats(
  rows: HotSeatPlayerSeasonStats[],
  playerId: PlayerId,
  teamId: FranchiseId,
): HotSeatPlayerSeasonStats {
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

function accumulateBoxStats(rows: HotSeatPlayerSeasonStats[], result: LeagueGameResult): void {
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

function applyBoxStats(state: HotSeatState, result: LeagueGameResult): void {
  accumulateBoxStats(state.season.playerStats, result);
}

function isFinalsGame(state: HotSeatState, descriptor: LeagueGameDescriptor): boolean {
  if (descriptor.phase !== 'playoff' || state.playoffs === null) return false;
  return descriptor.round === state.playoffs.totalRounds;
}

function applyFinalsStats(
  state: HotSeatState,
  descriptor: LeagueGameDescriptor,
  result: LeagueGameResult,
): void {
  if (!isFinalsGame(state, descriptor)) return;
  state.season.finalsPlayerStats ??= [];
  accumulateBoxStats(state.season.finalsPlayerStats, result);
}

function applyPostGameHealth(
  state: HotSeatState,
  descriptor: LeagueGameDescriptor,
  result: LeagueGameResult,
  sides: ReadonlyArray<{ side: SelectedSide; gapDays: number }>,
): void {
  const injuryRng = createRng(
    hotSeatGameInjurySeed(state.runSeed, state.seasonYear, descriptor.gameId),
  );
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
    for (const player of roster) {
      const health = teamHealthPlayers[player.playerId];
      if (health === undefined) continue;
      const minutes = minutesByPlayer.get(player.playerId) ?? 0;
      const wasInjured = side.injuredAtStart.has(player.playerId);
      const gain = leagueGameStrain(player, minutes);
      health.fatigue = round2(clamp(health.fatigue + gain, 0, 100));
      if (minutes > 0) {
        health.gamesPlayed += 1;
        health.totalMinutes = round2(health.totalMinutes + minutes);
      }
      if (wasInjured) {
        health.gamesMissed += 1;
        health.injuryGamesRemaining = Math.max(0, health.injuryGamesRemaining - 1);
        if (health.injuryGamesRemaining === 0) health.injuryLabel = null;
      }
    }
    const box = side.teamId === result.homeTeamId ? result.home : result.away;
    for (const line of box.players) {
      if (line.seconds <= 0) continue;
      const health = teamHealthPlayers[line.playerId];
      const player = roster.find((candidate) => candidate.playerId === line.playerId);
      if (health === undefined || player === undefined) continue;
      const minutes = line.seconds / 60;
      const probability = leagueInjuryProbability(
        player,
        minutes,
        health.fatigue,
        gapDays,
        teamHealth.trainingLoad >= 65,
      );
      if (!injuryRng.chance(probability)) continue;
      const healthyCount = roster.filter(
        (candidate) => (teamHealthPlayers[candidate.playerId]?.injuryGamesRemaining ?? 0) === 0,
      ).length;
      if (healthyCount <= 6) continue;
      const roll = injuryRng.next();
      const duration =
        roll < 0.55
          ? injuryRng.nextInt(1, 3)
          : roll < 0.85
            ? injuryRng.nextInt(4, 7)
            : injuryRng.nextInt(8, 16);
      health.injuryGamesRemaining = duration;
      health.injuryLabel =
        INJURY_LABELS[injuryRng.nextInt(0, INJURY_LABELS.length - 1)] ?? 'injury';
      health.fatigue = round2(clamp(health.fatigue + 8, 0, 100));
      const eventId = `${descriptor.gameId}:${line.playerId}`;
      if (!state.injuryEvents.some((event) => event.eventId === eventId)) {
        state.injuryEvents.push({
          eventId,
          seasonKey: state.seasonKey,
          seasonYear: state.seasonYear,
          dayOffset: descriptor.dayOffset,
          slot: descriptor.phase === 'regular' ? descriptor.slot : null,
          phase: descriptor.phase,
          teamId: side.teamId,
          playerId: player.playerId,
          displayName: player.displayName,
          injuryLabel: health.injuryLabel,
          gamesOut: duration,
        });
        if (state.injuryEvents.length > 300) state.injuryEvents = state.injuryEvents.slice(-300);
      }
    }
    const load = teamHealth.trainingLoad;
    const isUser = side.teamId === state.userTeamId;
    if (isUser) {
      const intensity = state.coaching.trainingIntensity ?? 'standard';
      teamHealth.trainingLoad =
        intensity === 'light'
          ? clamp(load - 3, 0, 100)
          : intensity === 'heavy'
            ? clamp(load + 4, 0, 100)
            : clamp(load < 30 ? load + 1 : load > 70 ? load - 1 : load, 0, 100);
    } else {
      teamHealth.trainingLoad = clamp(load < 30 ? load + 2 : load - 2, 0, 100);
    }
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
  state: HotSeatState,
  result: LeagueGameResult,
  sides: ReadonlyArray<SelectedSide>,
): HotSeatGameBoxScoreLine[] | undefined {
  const isUserGame =
    result.homeTeamId === state.userTeamId || result.awayTeamId === state.userTeamId;
  if (!isUserGame) return undefined;
  const displayNameByPlayerId = new Map<string, string>();
  for (const side of sides) {
    for (const player of side.selected) {
      displayNameByPlayerId.set(player.playerId, player.displayName);
    }
  }
  const lines: HotSeatGameBoxScoreLine[] = [];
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
): HotSeatGameLineups {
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

export interface HotSeatGameSimulation {
  readonly summary: HotSeatGameSummary;
  readonly result: LeagueGameResult;
  // Recorded user game for read-only GameCast replay, or null when this sim
  // was not recorded (AI-only games never record, mirroring boxScore).
  readonly playback: HotSeatGamePlayback | null;
}

export function simulateHotSeatGame(
  state: HotSeatState,
  descriptor: LeagueGameDescriptor,
  profile: EraSimulationProfile,
  context: EngineContext,
  options?: { readonly record?: boolean },
): HotSeatGameSimulation {
  ensureHealthForRoster(state);
  const homeSide = selectSide(
    state,
    descriptor.homeTeamId as FranchiseId,
    descriptor.homeTeamId === state.userTeamId,
  );
  const awaySide = selectSide(
    state,
    descriptor.awayTeamId as FranchiseId,
    descriptor.awayTeamId === state.userTeamId,
  );
  const homeGap = recoverBeforeTipoff(state, descriptor.homeTeamId, descriptor.dayOffset);
  const awayGap = recoverBeforeTipoff(state, descriptor.awayTeamId, descriptor.dayOffset);
  const homeInput = teamInput(state, homeSide);
  const awayInput = teamInput(state, awaySide);
  const seed = hotSeatGameSeed(state.runSeed, state.seasonYear, descriptor.gameId);
  const gameNumber =
    descriptor.phase === 'regular'
      ? descriptor.slot
      : 100 + (descriptor.round ?? 1) * 10 + (descriptor.gameOrdinal ?? 1);
  const userSide =
    descriptor.homeTeamId === state.userTeamId
      ? 'home'
      : descriptor.awayTeamId === state.userTeamId
        ? 'away'
        : null;
  const isUserGame = userSide !== null;
  const record = options?.record === true && isUserGame;
  const { result, raw, tape, lineupFacts } = simulateLeagueGame({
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
  });
  applyPostGameHealth(state, descriptor, result, [
    { side: homeSide, gapDays: homeGap },
    { side: awaySide, gapDays: awayGap },
  ]);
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
  const summary: HotSeatGameSummary = {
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
      ? hotSeatGamePlaybackSchema.parse({ result: raw, tape })
      : null;
  return { summary, result, playback };
}

export function hotSeatPlayerStatsMap(state: HotSeatState): Map<string, HotSeatPlayerSeasonStats> {
  return new Map(state.season.playerStats.map((row) => [row.playerId, row]));
}

export function formatStatLine(stats: HotSeatPlayerSeasonStats): string {
  const games = stats.gamesPlayed;
  const perGame = (value: number): string =>
    games === 0 ? '0.0' : round1(value / games).toFixed(1);
  return `${perGame(stats.points)} PPG · ${perGame(stats.rebounds)} RPG · ${perGame(stats.assists)} APG`;
}
