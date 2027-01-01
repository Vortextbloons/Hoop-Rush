import type {
  UniversePatienceAlert,
  UniversePatienceBoard,
  UniversePatiencePlayer,
  UniverseState,
  StarPatienceBand,
  StarPatienceEvent,
  StarPatienceEventKind,
  StarPlayoffResult,
} from '@hoop-rush/data-contracts';
import {
  OFFSEASON_CORE_MIN_OVERALL,
  STAR_PATIENCE_BAND_LABELS,
  evaluateStarPatienceSeason,
  patienceBandFor,
  projectRoleForPlayer,
  type ProjectedRole,
} from '../offseason/index.ts';
import { OFFSEASON_MAX_SALARY_DOLLARS, STAR_PATIENCE_INITIAL } from '@hoop-rush/data-contracts';
import { fairSalaryDollarsFor } from '../trade/valuation.ts';
import { buildUniverseMoraleContext, evaluateUniverseMoraleWithContext, moralePatienceAdjustment } from './morale.ts';
import { resolveUniverseRotation } from './rotation.ts';
import { computeUniverseStandings } from './projections.ts';
import { mergeUniverseStatsRows } from './stats-rows.ts';
import { finishForLostRoundForTotal } from './phases/playoffs.ts';
import { compareIds, round1 } from './util.ts';

const USER_USAGE_BY_RANK = [0.3, 0.24, 0.19, 0.14, 0.08] as const;

function userCoachingRoles(state: UniverseState): Map<string, ProjectedRole> {
  const roster = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
  if (roster.length === 0) return new Map();
  const resolution = resolveUniverseRotation(roster, state.coaching, state.season.health[state.userTeamId]);
  const ordered = [...roster].sort(
    (left, right) =>
      (resolution.minuteTargets[right.playerId] ?? 0) - (resolution.minuteTargets[left.playerId] ?? 0) ||
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId),
  );
  const roles = new Map<string, ProjectedRole>();
  ordered.forEach((player, index) => {
    const rotationRank = Math.min(5, index + 1);
    const projectedMinutes = round1(resolution.minuteTargets[player.playerId] ?? 0);
    const usageRate = USER_USAGE_BY_RANK[rotationRank - 1] ?? 0.08;
    roles.set(player.playerId, { rotationRank, projectedMinutes, usageRate });
  });
  return roles;
}

function starPlayoffResultForTeam(state: UniverseState, teamId: string): StarPlayoffResult {
  const playoffs = state.playoffs;
  if (playoffs === null) return 'missed-playoffs';
  if (playoffs.championTeamId === teamId) return 'champion';
  const series = playoffs.series.find((entry) => entry.highTeamId === teamId || entry.lowTeamId === teamId);
  if (series === undefined) return 'missed-playoffs';
  const losses = series.games.filter((game) => game.winnerTeamId !== teamId).length;
  const wins = series.games.filter((game) => game.winnerTeamId === teamId).length;
  if (wins > losses) {
    const later = playoffs.series.find(
      (entry) => entry.round > series.round && (entry.highTeamId === teamId || entry.lowTeamId === teamId),
    );
    if (later === undefined) return 'finals';
    const laterWins = later.games.filter((game) => game.winnerTeamId === teamId).length;
    const laterLosses = later.games.filter((game) => game.winnerTeamId !== teamId).length;
    if (laterWins > laterLosses) {
      return later.round === playoffs.totalRounds ? 'champion' : starPlayoffResultForRound(later.round, playoffs.totalRounds);
    }
    return starPlayoffResultForRound(later.round, playoffs.totalRounds);
  }
  return starPlayoffResultForRound(series.round, playoffs.totalRounds);
}

function starPlayoffResultForRound(round: number, totalRounds: number): StarPlayoffResult {
  const finish = finishForLostRoundForTotal(round, totalRounds);
  if (finish === 'champion') return 'champion';
  if (finish === 'finals') return 'finals';
  if (finish === 'conference-finals') return 'conference-finals';
  if (finish === 'semifinals') return 'second-round';
  if (finish === 'first-round') return 'first-round';
  return 'missed-playoffs';
}

export function universePlayoffResultsByTeam(state: UniverseState): Record<string, StarPlayoffResult> {
  const map: Record<string, StarPlayoffResult> = {};
  for (const team of state.teams) {
    map[team.teamId] = starPlayoffResultForTeam(state, team.teamId);
  }
  return map;
}

interface UniversePatienceUpdate {
  readonly playerId: string;
  readonly previousPatience: number;
  readonly patience: number;
  readonly band: StarPatienceBand;
  readonly previousBand: StarPatienceBand;
  readonly delta: number;
  readonly events: readonly StarPatienceEvent[];
}

export interface StarPatienceModerationInput {
  readonly previousPatience: number;
  readonly winDelta: number;
  readonly playoffDelta: number;
  readonly roleDelta: number;
  readonly contractDelta: number;
  readonly totalDelta: number;
  readonly winPct: number;
  readonly playoffResult: StarPlayoffResult;
  readonly contractYearsRemaining: number;
  readonly salaryRatio: number;
  readonly actualMinutesPerGame: number | null;
}

const PLAYOFF_BEYOND_FIRST_ROUND: ReadonlySet<StarPlayoffResult> = new Set(['second-round', 'conference-finals', 'finals', 'champion']);

/**
 * Hot Seat moderation of the shared star-patience delta. The shared formula
 * charges the same static facts (stacked-roster role, rookie-scale pay,
 * expiring deal) and the same mediocre-team losing drag every season, which
 * compounds ordinary stars into the trade-demand band within a few seasons.
 * This keeps the shared calibration intact for other modes/timelines while
 * the Hot Seat wrapper: dampens near-.500 losing drag (full pressure is kept
 * for treadmill teams under .400), halves a negative role charge when the
 * team is winning or the star actually played starter minutes, halves the
 * structural underpaid charge on multi-year deals, caps one-season declines
 * by context, dampens further declines once a demand is already registered
 * on a mediocre team, and boosts recovery when a disgruntled star's team
 * starts winning. Genuine declines on prolonged losing teams stay steep.
 */
export function moderatedStarPatienceDelta(input: StarPatienceModerationInput): number {
  let result = input.totalDelta;
  const losingDrag = input.winDelta + input.playoffDelta;
  if (losingDrag < 0) {
    const scale = input.winPct < 0.4 ? 0.8 : 0.55;
    result += losingDrag * (scale - 1);
  }
  if (input.roleDelta < 0) {
    const winningContext = input.winPct >= 0.5 || PLAYOFF_BEYOND_FIRST_ROUND.has(input.playoffResult);
    const playedStarterMinutes = input.actualMinutesPerGame !== null && input.actualMinutesPerGame >= 30;
    if (winningContext || playedStarterMinutes) {
      result += input.roleDelta * -0.5;
    }
  }
  if (input.contractDelta < 0 && input.salaryRatio < 0.8 && input.contractYearsRemaining >= 2) {
    result += input.contractDelta * -0.5;
  }
  if (result < 0) {
    const declineCap = input.winPct < 0.4 ? -20 : input.winPct < 0.5 ? -13 : -10;
    result = Math.max(result, declineCap);
    if (input.previousPatience <= 25 && input.winPct >= 0.4) {
      result *= 0.5;
    }
  }
  if (result > 32) result = 32;
  const improvedContext = input.winPct >= 0.5 || PLAYOFF_BEYOND_FIRST_ROUND.has(input.playoffResult);
  if (improvedContext && input.previousPatience < 45) {
    const strongContext =
      input.winPct >= 0.55 ||
      input.playoffResult === 'conference-finals' ||
      input.playoffResult === 'finals' ||
      input.playoffResult === 'champion';
    result += input.previousPatience < 25 && strongContext ? 8 : 5;
  }
  return round1(result);
}

export function universePatienceAfterTeamMove(patience: number): number {
  const previous = Math.max(0, Math.min(100, Math.round(patience)));
  const recovered = previous + (STAR_PATIENCE_INITIAL - previous) * 0.5;
  return Math.max(0, Math.min(100, Math.round(recovered)));
}

function bandSeverityFor(band: StarPatienceBand): number {
  if (band === 'trade-demand') return 3;
  if (band === 'extension-refusal') return 2;
  if (band === 'restless') return 1;
  return 0;
}

function actualMinutesByPlayer(state: UniverseState): Map<string, number> {
  const minutes = new Map<string, number>();
  for (const row of mergeUniverseStatsRows(state.season.playerStats)) {
    if (row.gamesPlayed <= 0) continue;
    minutes.set(row.playerId, row.seconds / 60 / row.gamesPlayed);
  }
  return minutes;
}

function evaluateUniverseStarPatience(state: UniverseState): { updates: UniversePatienceUpdate[]; events: StarPatienceEvent[] } {
  const standings = computeUniverseStandings(state);
  const rows = [...standings.east, ...standings.west];
  const rowByTeam = new Map(rows.map((row) => [row.teamId, row]));
  const playoffResults = universePlayoffResultsByTeam(state);
  const updates: UniversePatienceUpdate[] = [];
  const allEvents: StarPatienceEvent[] = [];
  const userRoles = userCoachingRoles(state);
  const minutesByPlayer = actualMinutesByPlayer(state);
  for (const team of state.teams) {
    const roster = state.players
      .filter((player) => player.teamId === team.teamId)
      .map((player) => ({ overall: player.summaryRatings.overallRating, positions: player.positions.playable }));
    const row = rowByTeam.get(team.teamId);
    const wins = row?.wins ?? 0;
    const losses = row?.losses ?? 0;
    const playoffResult = playoffResults[team.teamId] ?? 'missed-playoffs';
    for (const player of state.players
      .filter((entry) => entry.teamId === team.teamId)
      .sort((left, right) => compareIds(left.playerId, right.playerId))) {
      if (player.summaryRatings.overallRating < OFFSEASON_CORE_MIN_OVERALL) {
        // Sub-core players get no seasonal patience evaluation, so drift
        // any stale star patience back toward the initial value instead
        // of freezing it: a former star who falls below the line (or a
        // bench player stamped with low patience) recovers naturally,
        // and re-entering core eligibility later starts from a sane
        // value. Demand derivation ignores sub-core patience outright;
        // this keeps the stored number honest for trade/free-agency
        // reads and any future eligibility.
        const previousPatience = player.starPatience;
        const recovered = Math.max(0, Math.min(100, Math.round(previousPatience + (STAR_PATIENCE_INITIAL - previousPatience) * 0.25)));
        updates.push({
          playerId: player.playerId,
          previousPatience,
          patience: recovered,
          band: patienceBandFor(recovered),
          previousBand: patienceBandFor(previousPatience),
          delta: recovered - previousPatience,
          events: [],
        });
        continue;
      }
      const coachedRole = team.teamId === state.userTeamId ? userRoles.get(player.playerId) : undefined;
      const role =
        coachedRole ?? projectRoleForPlayer({ overall: player.summaryRatings.overallRating, positions: player.positions.playable }, roster);
      const evaluation = evaluateStarPatienceSeason({
        seasonYear: state.seasonYear,
        player: {
          playerId: player.playerId,
          displayName: player.displayName,
          overall: player.summaryRatings.overallRating,
          age: player.age,
          salaryDollars: player.contract.salaryDollars,
          contractYearsRemaining: player.contract.yearsRemaining,
        },
        team: { teamId: team.teamId, teamName: team.displayName, wins, losses, playoffResult },
        role,
        previousPatience: player.starPatience,
      });
      const games = Math.max(1, wins + losses);
      const fairSalary = Math.max(
        1,
        Math.min(fairSalaryDollarsFor(Math.round(player.summaryRatings.overallRating), state.seasonYear), OFFSEASON_MAX_SALARY_DOLLARS),
      );
      const moderatedDelta = moderatedStarPatienceDelta({
        previousPatience: evaluation.previousPatience,
        winDelta: evaluation.breakdown.winDelta,
        playoffDelta: evaluation.breakdown.playoffDelta,
        roleDelta: evaluation.breakdown.roleDelta,
        contractDelta: evaluation.breakdown.contractDelta,
        totalDelta: evaluation.breakdown.totalDelta,
        winPct: wins / games,
        playoffResult,
        contractYearsRemaining: player.contract.yearsRemaining,
        salaryRatio: player.contract.salaryDollars / fairSalary,
        actualMinutesPerGame: minutesByPlayer.get(player.playerId) ?? null,
      });
      const moderatedPatience = Math.max(0, Math.min(100, Math.round(evaluation.previousPatience + moderatedDelta)));
      const moderatedBand = patienceBandFor(moderatedPatience);
      const moderatedDeltaActual = moderatedPatience - evaluation.previousPatience;
      const previousSeverity = bandSeverityFor(evaluation.previousBand);
      const moderatedSeverity = bandSeverityFor(moderatedBand);
      const events: StarPatienceEvent[] = [];
      if (moderatedSeverity > previousSeverity) {
        for (const event of evaluation.events) {
          const kindSeverity = event.kind === 'trade-demand' ? 3 : event.kind === 'extension-refusal' ? 2 : 1;
          if (kindSeverity > moderatedSeverity) continue;
          if (kindSeverity <= previousSeverity) continue;
          const kindLabel =
            event.kind === 'trade-demand'
              ? 'Formal trade demand'
              : event.kind === 'extension-refusal'
                ? 'Extension talks collapse'
                : 'Leaks and rumors surface';
          events.push({
            ...event,
            patience: moderatedPatience,
            band: moderatedBand,
            previousBand: evaluation.previousBand,
            summary: `${kindLabel} — ${String(wins)}-${String(losses)}, ${playoffResult.replaceAll('-', ' ')}: patience ${String(evaluation.previousPatience)} -> ${String(moderatedPatience)} (${STAR_PATIENCE_BAND_LABELS[moderatedBand]}).`,
            facts: {
              ...event.facts,
              patience: moderatedPatience,
              delta: moderatedDeltaActual,
              previousPatience: evaluation.previousPatience,
            },
          });
        }
      }
      for (const event of events) {
        const existing = state.patienceEvents.find((entry) => entry.eventId === event.eventId);
        if (existing === undefined) allEvents.push(event);
      }
      updates.push({
        playerId: player.playerId,
        previousPatience: evaluation.previousPatience,
        patience: moderatedPatience,
        band: moderatedBand,
        previousBand: evaluation.previousBand,
        delta: moderatedDeltaActual,
        events,
      });
    }
  }
  return { updates, events: allEvents };
}

export function applyUniverseStarPatience(state: UniverseState): { updates: UniversePatienceUpdate[]; events: StarPatienceEvent[] } {
  const result = evaluateUniverseStarPatience(state);
  const updateById = new Map(result.updates.map((entry) => [entry.playerId, entry]));
  // Promise consequences only: saves without role promises keep the
  // historically calibrated patience numbers above untouched.
  const moraleByPlayer = new Map<string, number>();
  if (state.rolePromises !== undefined && Object.keys(state.rolePromises).length > 0) {
    const moraleContext = buildUniverseMoraleContext(state);
    for (const team of state.teams) {
      for (const assessment of evaluateUniverseMoraleWithContext(moraleContext, team.teamId).players) {
        moraleByPlayer.set(assessment.playerId, moralePatienceAdjustment(assessment));
      }
    }
  }
  for (const player of state.players) {
    const update = updateById.get(player.playerId);
    if (update === undefined) continue;
    const adjustment = moraleByPlayer.get(player.playerId) ?? 0;
    player.starPatience = Math.max(0, Math.min(100, update.patience + adjustment));
  }
  if (result.events.length > 0) {
    const eventIds = new Set(state.patienceEvents.map((event) => event.eventId));
    const next = [...state.patienceEvents];
    for (const event of result.events) {
      if (eventIds.has(event.eventId)) continue;
      eventIds.add(event.eventId);
      next.push(event);
    }
    state.patienceEvents = next.slice(-100);
  }
  return result;
}

function eventKindForBand(band: StarPatienceBand): StarPatienceEventKind | null {
  if (band === 'restless') return 'leak-rumor';
  if (band === 'extension-refusal') return 'extension-refusal';
  if (band === 'trade-demand') return 'trade-demand';
  return null;
}

export function buildUniversePatienceBoard(state: UniverseState): UniversePatienceBoard {
  const teamById = new Map(state.teams.map((team) => [team.teamId, team]));
  const players: UniversePatiencePlayer[] = [];
  const alerts: UniversePatienceAlert[] = [];
  const corePlayers = state.players
    .filter((player) => player.summaryRatings.overallRating >= OFFSEASON_CORE_MIN_OVERALL)
    .sort(
      (left, right) =>
        Number(right.teamId === state.userTeamId) - Number(left.teamId === state.userTeamId) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
  for (const player of corePlayers) {
    const team = teamById.get(player.teamId);
    const teamName = team?.displayName ?? player.teamId;
    const band = patienceBandFor(player.starPatience);
    const tradeDemanded = band === 'trade-demand';
    const extensionRefused = band === 'extension-refusal' || tradeDemanded;
    const summary =
      band === 'content'
        ? `Content (${String(player.starPatience)}) and committed to ${teamName}.`
        : `${STAR_PATIENCE_BAND_LABELS[band]} (${String(player.starPatience)}) with ${teamName}.`;
    players.push({
      playerId: player.playerId,
      displayName: player.displayName,
      teamId: player.teamId,
      teamName,
      overall: Math.max(40, Math.min(100, Math.round(player.summaryRatings.overallRating))),
      age: player.age,
      patience: player.starPatience,
      band,
      tradeDemanded,
      extensionRefused,
      summary,
    });
    const kind: StarPatienceEventKind | null = eventKindForBand(band);
    if (kind !== null) {
      alerts.push({
        playerId: player.playerId,
        playerName: player.displayName,
        teamId: player.teamId,
        teamName,
        kind,
        summary:
          band === 'restless'
            ? `Leaks and rumors swirl around ${player.displayName} (${String(player.starPatience)} patience).`
            : band === 'extension-refusal'
              ? `${player.displayName} would refuse an early extension right now (${String(player.starPatience)} patience).`
              : `${player.displayName} has formally requested a trade (${String(player.starPatience)} patience).`,
        patience: player.starPatience,
        band,
      });
    }
  }
  return { players, alerts };
}
