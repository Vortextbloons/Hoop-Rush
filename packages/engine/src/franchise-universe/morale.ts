import type {
  UniversePlayer,
  UniversePlayerSeasonStats,
  UniverseRoleExpectation,
  UniverseRolePromise,
  UniverseState,
} from '@hoop-rush/data-contracts';
import { minutesBaselineOf } from '../league/rotation.ts';
import { resolveUniverseRotation } from './rotation.ts';
import { clamp, compareIds, round1 } from './util.ts';

/**
 * Hot Seat morale, role expectations, chemistry and public demands.
 *
 * Everything here is derived deterministically from the saved state
 * (season minutes/usage, team wins, promises, coaching plan, fatigue), so
 * old saves gain morale without a schema migration and replays agree.
 * Morale itself is not persisted: its consequences are written into the
 * persisted surfaces the sim already owns — star patience (offseason) and
 * progression growth — while health/fatigue stays owned by game-sim.
 */

export const ROLE_EXPECTED_MINUTES: Readonly<Record<UniverseRoleExpectation, number>> = {
  star: 34,
  starter: 29,
  'sixth-man': 24,
  rotation: 16,
  development: 14,
};

export const ROLE_EXPECTED_USAGE: Readonly<Record<UniverseRoleExpectation, number>> = {
  star: 0.28,
  starter: 0.2,
  'sixth-man': 0.18,
  rotation: 0.12,
  development: 0.1,
};

const ROLE_RANK: Readonly<Record<UniverseRoleExpectation, number>> = {
  star: 4,
  starter: 3,
  'sixth-man': 2,
  rotation: 1,
  development: 0,
};

export function roleExpectationLabel(role: UniverseRoleExpectation): string {
  switch (role) {
    case 'star':
      return 'Star';
    case 'starter':
      return 'Starter';
    case 'sixth-man':
      return 'Sixth man';
    case 'rotation':
      return 'Rotation';
    case 'development':
      return 'Development';
  }
}

export interface RoleExpectation {
  readonly role: UniverseRoleExpectation;
  readonly expectedMinutes: number;
  readonly expectedUsage: number;
  /** 1-based overall rank on the roster (ties by playerId). */
  readonly overallRank: number;
}

function expectedRoleForRankedPlayer(player: UniversePlayer, overallRank: number): RoleExpectation {
  const overall = Math.round(player.summaryRatings.overallRating);
  const headroom = Math.round(player.potentialOverall) - overall;
  let role: UniverseRoleExpectation;
  if (overall >= 86) role = 'star';
  else if (overall >= 78) role = 'starter';
  else if (overall >= 72) role = 'sixth-man';
  else if (overall >= 66) role = 'rotation';
  else role = 'rotation';
  // Young players with real ceiling expect development minutes, not a
  // rotation scrap — unless they are already good enough for more.
  if (role === 'rotation' && player.age <= 22 && headroom >= 5) role = 'development';
  if (role === 'sixth-man' && player.age <= 21 && headroom >= 8 && overall < 74) {
    role = 'development';
  }
  return {
    role,
    expectedMinutes: ROLE_EXPECTED_MINUTES[role],
    expectedUsage: ROLE_EXPECTED_USAGE[role],
    overallRank: Math.max(1, overallRank),
  };
}

/** What a player of this talent/age/potential should expect to play. */
export function expectedRoleForUniversePlayer(
  player: UniversePlayer,
  roster: readonly UniversePlayer[],
): RoleExpectation {
  const byOverall = [...roster].sort(
    (left, right) =>
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
  const overallRank = byOverall.findIndex((entry) => entry.playerId === player.playerId) + 1;
  return expectedRoleForRankedPlayer(player, overallRank);
}

export type PromiseStatus = 'none' | 'pending' | 'kept' | 'broken' | 'void';

/**
 * Team games a promised player must actually be available for before the
 * promise can be judged kept or broken. Projected minutes and pre-signing
 * stats never count toward this, so a fresh signing cannot be "broken"
 * (or publicly demand out) before the coach has had a real chance to play
 * him — and genuine benching still counts once the sample is real.
 */
export const PROMISE_OPPORTUNITY_GAMES = 10;

export type MinutesSource = 'actual' | 'projected';

export interface PlayerMoraleAssessment {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly overall: number;
  readonly age: number;
  readonly expectedRole: UniverseRoleExpectation;
  readonly expectedMinutes: number;
  readonly expectedUsage: number;
  readonly overallRank: number;
  readonly promise: UniverseRolePromise | null;
  readonly promiseStatus: PromiseStatus;
  readonly promisedMinutes: number | null;
  /** Minutes this player is actually averaging (or, pre-season, projected to average). */
  readonly actualMinutes: number;
  /** Whether `actualMinutes` comes from played games or from the rotation plan. */
  readonly minutesSource: MinutesSource;
  /**
   * Games the player was available to earn minutes under this promise:
   * team games in the promising season, minus games missed to injury.
   * Zero before the season tips off and for next-season signings evaluated
   * against the season that was just played.
   */
  readonly opportunityGames: number;
  readonly injured: boolean;
  readonly actualUsage: number | null;
  readonly minutesRatio: number;
  /** Role tier actually being played, by minutes and starter status. */
  readonly actualRole: UniverseRoleExpectation;
  readonly morale: number;
  readonly teammateChemistry: number;
  readonly coachChemistry: number;
  readonly winPct: number;
  readonly fatigue: number;
  readonly developmentFocus: boolean;
  readonly developmentTension: boolean;
  readonly brokenPromise: boolean;
  readonly publicDemand: boolean;
  readonly demandDestinationTeamId: string | null;
  readonly demandDestinationTeamName: string | null;
  readonly preferredRole: UniverseRoleExpectation;
  readonly reasons: readonly string[];
}

export interface TeamMoraleBoard {
  readonly teamId: string;
  readonly players: readonly PlayerMoraleAssessment[];
  readonly teamMorale: number;
  readonly teammateChemistry: number;
  readonly coachChemistry: number;
  readonly brokenPromises: readonly PlayerMoraleAssessment[];
  readonly publicDemands: readonly PlayerMoraleAssessment[];
}

function actualRoleFor(
  minutes: number,
  starter: boolean,
  minutesRank: number,
  age: number,
  headroom: number,
): UniverseRoleExpectation {
  if (minutes >= 30) return 'star';
  if (minutes >= 24 || starter)
    return minutes >= 24 ? (starter ? 'starter' : 'sixth-man') : 'starter';
  if (minutes >= 18) return minutesRank <= 6 ? 'sixth-man' : 'rotation';
  if (minutes >= 11 && age <= 23 && headroom >= 5) return 'development';
  if (minutes >= 11) return 'rotation';
  return age <= 23 && headroom >= 5 ? 'development' : 'rotation';
}

/**
 * True between an offseason signing and the rollover to the signed season:
 * everything in `state.season` still belongs to the pre-signing season, so
 * none of it can judge a promise made for next year.
 */
function signedForFutureSeason(state: UniverseState, player: UniversePlayer): boolean {
  const signedSeasonKey = player.contract.signedSeasonKey;
  return signedSeasonKey !== undefined && signedSeasonKey > state.seasonKey;
}

export interface UniverseMoraleContext {
  readonly state: UniverseState;
  readonly rosters: Map<string, UniversePlayer[]>;
  readonly statsByPlayer: Map<string, UniversePlayerSeasonStats>;
  readonly teamUsagePerGame: Map<string, number>;
  readonly winPctByTeam: Map<string, number>;
  readonly teamGamesPlayed: Map<string, number>;
}

export function buildUniverseMoraleContext(state: UniverseState): UniverseMoraleContext {
  const rosters = new Map<string, UniversePlayer[]>();
  for (const player of state.players) {
    let roster = rosters.get(player.teamId);
    if (roster === undefined) {
      roster = [];
      rosters.set(player.teamId, roster);
    }
    roster.push(player);
  }
  for (const roster of rosters.values()) {
    roster.sort((left, right) => compareIds(left.playerId, right.playerId));
  }
  const statsByPlayer = new Map<string, UniversePlayerSeasonStats>();
  const teamUsagePerGame = new Map<string, number>();
  for (const row of state.season.playerStats) {
    statsByPlayer.set(row.playerId, row);
    teamUsagePerGame.set(
      row.teamId,
      (teamUsagePerGame.get(row.teamId) ?? 0) +
        (row.fga + row.fta * 0.44 + row.turnovers) / Math.max(1, row.gamesPlayed),
    );
  }
  const winsByTeam = new Map<string, number>();
  const lossesByTeam = new Map<string, number>();
  const teamGamesPlayed = new Map<string, number>();
  for (const game of state.season.games) {
    teamGamesPlayed.set(game.homeTeamId, (teamGamesPlayed.get(game.homeTeamId) ?? 0) + 1);
    teamGamesPlayed.set(game.awayTeamId, (teamGamesPlayed.get(game.awayTeamId) ?? 0) + 1);
    if (game.phase !== 'regular') continue;
    const homeWon = game.homePoints > game.awayPoints;
    if (homeWon) {
      winsByTeam.set(game.homeTeamId, (winsByTeam.get(game.homeTeamId) ?? 0) + 1);
      lossesByTeam.set(game.awayTeamId, (lossesByTeam.get(game.awayTeamId) ?? 0) + 1);
    } else {
      winsByTeam.set(game.awayTeamId, (winsByTeam.get(game.awayTeamId) ?? 0) + 1);
      lossesByTeam.set(game.homeTeamId, (lossesByTeam.get(game.homeTeamId) ?? 0) + 1);
    }
  }
  const winPctByTeam = new Map<string, number>();
  for (const team of state.teams) {
    const wins = winsByTeam.get(team.teamId) ?? 0;
    const losses = lossesByTeam.get(team.teamId) ?? 0;
    const total = wins + losses;
    winPctByTeam.set(team.teamId, total === 0 ? 0.5 : wins / total);
  }
  return { state, rosters, statsByPlayer, teamUsagePerGame, winPctByTeam, teamGamesPlayed };
}

function teamStrength(context: UniverseMoraleContext, teamId: string): number {
  const top = (context.rosters.get(teamId) ?? [])
    .map((player) => player.summaryRatings.overallRating)
    .sort((left, right) => right - left)
    .slice(0, 5);
  return top.length === 0 ? 0 : top.reduce((sum, value) => sum + value, 0) / top.length;
}

/** Best plausible destination for a public demand: winningest strong team that is not home. */
export function demandDestinationFor(
  state: UniverseState,
  fromTeamId: string,
): { teamId: string; teamName: string } | null {
  return demandDestinationWithContext(buildUniverseMoraleContext(state), fromTeamId);
}

function demandDestinationWithContext(
  context: UniverseMoraleContext,
  fromTeamId: string,
): { teamId: string; teamName: string } | null {
  const { state } = context;
  const candidates = state.teams
    .filter((team) => team.teamId !== fromTeamId)
    .map((team) => ({
      teamId: team.teamId,
      teamName: team.displayName,
      winPct: context.winPctByTeam.get(team.teamId) ?? 0.5,
      strength: teamStrength(context, team.teamId),
    }))
    .sort(
      (left, right) =>
        right.winPct - left.winPct ||
        right.strength - left.strength ||
        compareIds(left.teamId, right.teamId),
    );
  const best = candidates[0];
  return best === undefined ? null : { teamId: best.teamId, teamName: best.teamName };
}

function minutesSatisfaction(ratio: number): number {
  if (ratio >= 1) return 12;
  if (ratio >= 0.85) return 6;
  if (ratio >= 0.7) return 0;
  if (ratio >= 0.5) return -9;
  if (ratio >= 0.3) return -15;
  return -20;
}

/** Patience consequence driven only by promises/demands, so promise-free saves are unchanged. */
export function moralePatienceAdjustment(assessment: PlayerMoraleAssessment): number {
  let adjustment = 0;
  if (assessment.promiseStatus === 'broken') {
    adjustment -=
      assessment.promise?.role === 'star' || assessment.promise?.role === 'starter' ? 14 : 9;
  }
  if (assessment.promiseStatus === 'kept') adjustment += 5;
  if (assessment.publicDemand && assessment.brokenPromise) adjustment -= 5;
  return Math.max(-16, Math.min(6, adjustment));
}

export function evaluateUniverseMorale(state: UniverseState, teamId: string): TeamMoraleBoard {
  return evaluateUniverseMoraleWithContext(buildUniverseMoraleContext(state), teamId);
}

export function evaluateUniverseMoraleWithContext(
  context: UniverseMoraleContext,
  teamId: string,
): TeamMoraleBoard {
  const { state } = context;
  const roster = context.rosters.get(teamId) ?? [];
  const isUser = teamId === state.userTeamId;
  const health = state.season.health[teamId];
  const winPct = context.winPctByTeam.get(teamId) ?? 0.5;

  // Minutes: played mpg when this team/season has data, else the rotation
  // the sim will run (user coaching plan / CPU baseline). Stats earned for
  // another team, or in the season before a next-season signing, never
  // count as minutes under the current promise — they are projected away.
  const statsByPlayer = context.statsByPlayer;
  const resolution = isUser
    ? resolveUniverseRotation(roster, state.coaching, health ?? null)
    : null;
  const projected = new Map<string, number>(Object.entries(resolution?.minuteTargets ?? {}));
  const starterIds = new Set<string>(resolution?.starters ?? []);
  const teamGamesPlayed = context.teamGamesPlayed.get(teamId) ?? 0;
  const currentRowOf = (player: UniversePlayer) => {
    if (signedForFutureSeason(state, player)) return null;
    const row = statsByPlayer.get(player.playerId);
    return row !== undefined && row.teamId === teamId ? row : null;
  };
  const minutesOf = (
    player: UniversePlayer,
  ): { readonly minutes: number; readonly source: MinutesSource } => {
    const row = currentRowOf(player);
    if (row !== null && row.gamesPlayed > 0) {
      return { minutes: row.seconds / 60 / row.gamesPlayed, source: 'actual' };
    }
    // No appearance this season, but the team has played: a healthy scratch
    // is really getting zero, not his baseline.
    if (!signedForFutureSeason(state, player) && teamGamesPlayed > 0) {
      return { minutes: 0, source: 'actual' };
    }
    return {
      minutes: projected.get(player.playerId) ?? minutesBaselineOf(player),
      source: 'projected',
    };
  };
  const actualMinutesOf = (player: UniversePlayer): number => minutesOf(player).minutes;
  const opportunityGamesOf = (player: UniversePlayer): number => {
    if (signedForFutureSeason(state, player)) return 0;
    const gamesMissed = health?.players[player.playerId]?.gamesMissed ?? 0;
    if (teamGamesPlayed > 0) return Math.max(0, teamGamesPlayed - gamesMissed);
    // Season stats without a game log (legacy/fixture saves): only actual
    // known appearances are opportunity evidence — games missed to injury
    // were never chances to earn minutes, so they must not inflate the sample.
    return currentRowOf(player)?.gamesPlayed ?? 0;
  };
  const usageOf = (player: UniversePlayer): number | null => {
    const row = currentRowOf(player);
    if (row === null || row.gamesPlayed === 0) return null;
    // Per-game usage share (opponent possessions cancel out at team level).
    const ownPerGame = (row.fga + row.fta * 0.44 + row.turnovers) / row.gamesPlayed;
    const teamPerGame = context.teamUsagePerGame.get(teamId) || 1;
    return clamp(ownPerGame / teamPerGame, 0, 0.45);
  };
  const minutesRank = new Map<string, number>();
  [...roster]
    .sort(
      (left, right) =>
        actualMinutesOf(right) - actualMinutesOf(left) || compareIds(left.playerId, right.playerId),
    )
    .forEach((player, index) => minutesRank.set(player.playerId, index + 1));

  // Teammate chemistry inputs (shared by the roster).
  const hasVeteranMentor = roster.some(
    (entry) => entry.age >= 30 && entry.summaryRatings.overallRating >= 80,
  );
  const sortedByOverall = [...roster].sort(
    (left, right) =>
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
  const overallRankByPlayer = new Map<string, number>();
  sortedByOverall.forEach((entry, index) => overallRankByPlayer.set(entry.playerId, index + 1));
  const topEight = sortedByOverall.slice(0, 8);
  const distinctPrimary = new Set(topEight.map((entry) => entry.positions.primary)).size;
  const groupOf = (entry: UniversePlayer): string =>
    entry.positions.playable.includes('C')
      ? 'C'
      : entry.positions.playable.some((pos) => pos === 'PG' || pos === 'SG')
        ? 'G'
        : 'F';
  const starGroupCounts = new Map<string, number>();
  for (const entry of roster) {
    if (entry.summaryRatings.overallRating < 84) continue;
    const group = groupOf(entry);
    starGroupCounts.set(group, (starGroupCounts.get(group) ?? 0) + 1);
  }
  const starCongestion = (player: UniversePlayer): boolean =>
    (starGroupCounts.get(groupOf(player)) ?? 0) >= 3;
  const intensity = isUser ? (state.coaching.trainingIntensity ?? 'standard') : 'standard';
  const devPlayerId = isUser ? (state.coaching.developmentPlayerId ?? null) : null;

  let cachedDemandDestination: ReturnType<typeof demandDestinationFor> | undefined;
  const demandDestination = () => {
    if (cachedDemandDestination === undefined) {
      cachedDemandDestination = demandDestinationWithContext(context, teamId);
    }
    return cachedDemandDestination;
  };

  const players: PlayerMoraleAssessment[] = roster.map((player) => {
    const expectation = expectedRoleForRankedPlayer(
      player,
      overallRankByPlayer.get(player.playerId) ?? 0,
    );
    const overall = Math.round(player.summaryRatings.overallRating);
    const headroom = Math.round(player.potentialOverall) - overall;
    const minutes = minutesOf(player);
    const actualMinutes = round1(minutes.minutes);
    const minutesSource = minutes.source;
    const opportunityGames = opportunityGamesOf(player);
    const injured = (health?.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0;
    const actualUsage = usageOf(player);
    const fatigue = Math.max(0, Math.min(100, health?.players[player.playerId]?.fatigue ?? 0));
    const developmentFocus = devPlayerId === player.playerId;

    const rawPromise = state.rolePromises?.[player.playerId] ?? null;
    const promise: UniverseRolePromise | null =
      rawPromise !== null && rawPromise.teamId === teamId ? rawPromise : null;
    const promiseStatusBase: PromiseStatus =
      rawPromise === null ? 'none' : rawPromise.teamId !== teamId ? 'void' : 'none'; // resolved below when a live promise exists
    const promisedMinutes =
      promise === null ? null : (promise.minutes ?? ROLE_EXPECTED_MINUTES[promise.role]);
    const rank = minutesRank.get(player.playerId) ?? 99;
    const actualRole = actualRoleFor(
      actualMinutes,
      starterIds.has(player.playerId),
      rank,
      player.age,
      headroom,
    );
    let promiseStatus: PromiseStatus = promiseStatusBase;
    if (promise !== null && promisedMinutes !== null) {
      // No verdict until the player has had a real opportunity: enough
      // available games in the promising season, from actual minutes.
      // Injured absences don't count against him — they shrink the sample.
      const judged = minutesSource === 'actual' && opportunityGames >= PROMISE_OPPORTUNITY_GAMES;
      if (!judged) {
        promiseStatus = 'pending';
      } else {
        // Judge the promise on minutes per opportunity game, not per
        // appearance: a few cameos amid mostly healthy scratches average
        // well per appearance but never deliver the promised workload.
        // Healthy scratches sit inside opportunityGames while adding no
        // minutes; injury absences are already excluded from it.
        const statsRow = currentRowOf(player);
        const opportunityMinutes =
          statsRow !== null && statsRow.gamesPlayed > 0
            ? statsRow.seconds / 60 / Math.max(opportunityGames, statsRow.gamesPlayed)
            : actualMinutes;
        const minutesKept = opportunityMinutes >= promisedMinutes - 2;
        const roleKept =
          ROLE_RANK[actualRole] >= ROLE_RANK[promise.role] ||
          (promise.role === 'development' && opportunityMinutes >= 10) ||
          (promise.role === 'sixth-man' && opportunityMinutes >= 18);
        promiseStatus = minutesKept && roleKept ? 'kept' : 'broken';
      }
    }
    const brokenPromise = promiseStatus === 'broken';

    const effectiveExpectedMinutes =
      promiseStatus === 'kept' || promiseStatus === 'broken'
        ? Math.max(expectation.expectedMinutes, promisedMinutes ?? 0)
        : expectation.expectedMinutes;
    const minutesRatio =
      effectiveExpectedMinutes <= 0
        ? 1
        : round1((actualMinutes / effectiveExpectedMinutes) * 100) / 100;

    // Chemistry: teammates.
    let teammate = 62;
    if (hasVeteranMentor) teammate += player.age <= 26 ? 10 : 5;
    if (winPct >= 0.55) teammate += 8;
    else if (winPct < 0.4) teammate -= 8;
    if (distinctPrimary >= 4) teammate += 5;
    if (overall >= 84 && starCongestion(player)) teammate -= 8;
    if (player.age <= 23 && actualMinutes >= 10 && hasVeteranMentor) teammate += 4;
    teammate = Math.round(clamp(teammate, 5, 97));

    // Chemistry: coach (role clarity, promises, development plan, load fit).
    let coach = isUser ? 60 : 66;
    if (promiseStatus === 'kept') coach += 12;
    if (brokenPromise) coach -= 18;
    if (minutesRatio >= 0.85) coach += 8;
    else if (minutesRatio < 0.5) coach -= 10;
    if (developmentFocus) coach += actualMinutes >= 12 ? 8 : -12;
    if (player.age >= 33 && intensity === 'heavy') coach -= 8;
    if (player.age >= 33 && intensity === 'light') coach += 5;
    if (player.age <= 23 && intensity === 'heavy') coach += 4;
    if (winPct >= 0.55) coach += 6;
    else if (winPct < 0.4) coach -= 6;
    coach = Math.round(clamp(coach, 5, 97));

    // Morale.
    const reasons: string[] = [];
    let morale = 68;
    let minuteComponent = minutesSatisfaction(minutesRatio);
    if (minuteComponent < 0 && winPct >= 0.55) {
      minuteComponent = Math.round(minuteComponent * 0.5);
      reasons.push('Winning softens the short minutes.');
    }
    morale += minuteComponent;
    if (actualUsage !== null) {
      const usageRatio = actualUsage / Math.max(0.05, expectation.expectedUsage);
      if (usageRatio >= 1) morale += 5;
      else if (usageRatio < 0.6) morale -= 6;
    }
    morale += Math.round(clamp((winPct - 0.5) * 24, -12, 12));
    morale += Math.round((teammate - 60) * 0.3);
    morale += Math.round((coach - 60) * 0.3);
    if (promiseStatus === 'pending') {
      reasons.push(
        `Promise pending: ${String(opportunityGames)}/${String(PROMISE_OPPORTUNITY_GAMES)} opportunity games${injured ? ' (injured — absences do not count)' : ''}.`,
      );
    }
    if (promiseStatus === 'kept') {
      morale += 8;
      reasons.push(`Promise kept: ${roleExpectationLabel(promise?.role ?? expectation.role)}.`);
    }
    if (brokenPromise) {
      morale -= promise?.role === 'star' || promise?.role === 'starter' ? 16 : 11;
      reasons.push(
        `Broken promise: expected ${roleExpectationLabel(promise?.role ?? expectation.role)} · ${String(promisedMinutes ?? 0)} min, getting ${String(Math.round(actualMinutes))}.`,
      );
    }
    if (fatigue >= 70) {
      morale -= 8;
      reasons.push('Heavy legs — fatigue is dragging morale.');
    }
    const developmentTension = developmentFocus && actualMinutes < 12;
    if (developmentTension) {
      reasons.push('Development focus is not getting development minutes.');
    }
    if (minutesRatio < 0.7) {
      reasons.push(
        `Minutes short: ${String(Math.round(actualMinutes))} vs ${String(Math.round(effectiveExpectedMinutes))} expected (${expectation.role}).`,
      );
    } else if (minutesRatio >= 0.85) {
      reasons.push('Role and minutes match expectations.');
    }
    morale = Math.round(clamp(morale, 0, 100));

    // A public demand also needs real opportunity behind it: projected
    // preseason minutes alone never put a player on blast.
    const demandReady = minutesSource === 'actual' && opportunityGames >= PROMISE_OPPORTUNITY_GAMES;
    const publicDemand =
      demandReady &&
      (morale <= 32 ||
        (brokenPromise && (promise?.role === 'star' || promise?.role === 'starter')) ||
        (morale <= 40 && player.starPatience < 35 && overall >= 78));
    const destination = publicDemand ? demandDestination() : null;
    if (publicDemand) {
      reasons.push(
        destination === null
          ? 'Publicly demanding a bigger role / fresh start.'
          : `Public demand — wants out; ${destination.teamName} is the rumored fit.`,
      );
    }

    return {
      playerId: player.playerId,
      displayName: player.displayName,
      teamId,
      overall,
      age: player.age,
      expectedRole: expectation.role,
      expectedMinutes: expectation.expectedMinutes,
      expectedUsage: expectation.expectedUsage,
      overallRank: expectation.overallRank,
      promise,
      promiseStatus,
      promisedMinutes,
      actualMinutes,
      minutesSource,
      opportunityGames,
      injured,
      actualUsage,
      minutesRatio,
      actualRole,
      morale,
      teammateChemistry: teammate,
      coachChemistry: coach,
      winPct: round1(winPct * 100) / 100,
      fatigue: round1(fatigue),
      developmentFocus,
      developmentTension,
      brokenPromise,
      publicDemand,
      demandDestinationTeamId: destination?.teamId ?? null,
      demandDestinationTeamName: destination?.teamName ?? null,
      preferredRole: promise?.role ?? expectation.role,
      reasons,
    };
  });

  const sorted = [...players].sort(
    (left, right) => left.morale - right.morale || compareIds(left.playerId, right.playerId),
  );
  const average = (values: number[]): number =>
    values.length === 0
      ? 0
      : Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  return {
    teamId,
    players: sorted,
    teamMorale: average(players.map((player) => player.morale)),
    teammateChemistry: average(players.map((player) => player.teammateChemistry)),
    coachChemistry: average(players.map((player) => player.coachChemistry)),
    brokenPromises: players.filter((player) => player.brokenPromise),
    publicDemands: players.filter((player) => player.publicDemand),
  };
}

export function evaluateUserMoraleBoard(state: UniverseState): TeamMoraleBoard {
  return evaluateUniverseMorale(state, state.userTeamId);
}
