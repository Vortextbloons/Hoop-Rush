import type { FullCourtSeasonScore } from '@hoop-rush/data-contracts';
import type { FullCourtPlayerSeasonRow } from './awards.ts';
import {
  addLineupTotals,
  emptyLineupTotals,
  lineupPossessions,
  type FullCourtLineupTotals,
} from './lineup-facts.ts';
import {
  fullCourtUserGameView,
  type FullCourtReportSide,
  type FullCourtReportedPlayer,
} from './report.ts';

export const FULL_COURT_IMPACT_MIN_POSSESSIONS = 300;

export interface FullCourtImpactSample {
  readonly minutes: number;
  readonly possessions: number;
  readonly plusMinus: number;
  readonly offense: number | null;
  readonly defense: number | null;
  readonly net: number | null;
  readonly sampleMet: boolean;
}

export interface FullCourtImpactRow {
  readonly player: FullCourtReportedPlayer;
  readonly games: number;
  readonly on: FullCourtImpactSample;
  readonly off: FullCourtImpactSample;
  readonly onOff: number | null;
}

export interface FullCourtImpactSummary {
  readonly sampleThreshold: number;
  readonly gamesExpected: number;
  readonly gamesRecorded: number;
  readonly rows: readonly FullCourtImpactRow[];
}

export interface FullCourtImpactInput {
  readonly userTeamId: string;
  readonly regularScores: readonly FullCourtSeasonScore[];
  /** Retained for caller compatibility; basic impact reads recorded lineup facts only. */
  readonly playerRows?: readonly FullCourtPlayerSeasonRow[];
}

export interface FullCourtLineupImpactGame {
  readonly gameId: string;
  readonly side: FullCourtReportSide;
  readonly outcome: FullCourtSeasonScore['outcome'];
}

export interface FullCourtLineupImpactSummary {
  readonly gamesExpected: number;
  readonly gamesRecorded: number;
  readonly rows: readonly FullCourtImpactRow[];
}

function impactSample(
  totals: FullCourtLineupTotals,
  sampleThreshold: number,
): FullCourtImpactSample {
  const offense =
    totals.offensivePossessions > 0 ? (totals.pointsFor * 100) / totals.offensivePossessions : null;
  const defense =
    totals.defensivePossessions > 0
      ? (totals.pointsAgainst * 100) / totals.defensivePossessions
      : null;
  const possessions = lineupPossessions(totals);
  return {
    minutes: totals.seconds / 60,
    possessions,
    plusMinus: totals.pointsFor - totals.pointsAgainst,
    offense,
    defense,
    net: offense === null || defense === null ? null : offense - defense,
    sampleMet: possessions >= sampleThreshold && offense !== null && defense !== null,
  };
}

/**
 * Aggregates observed on/off minutes, possessions, plus-minus, and net rating
 * from complete per-game lineup facts. Games with omitted lineups are skipped
 * so off-court totals never silently drop floor time.
 */
export function summarizeFullCourtLineupImpact(
  games: readonly FullCourtLineupImpactGame[],
  sampleThreshold: number,
): FullCourtLineupImpactSummary {
  let gamesExpected = 0;
  let gamesRecorded = 0;
  const byPlayer = new Map<
    string,
    {
      readonly player: FullCourtReportedPlayer;
      games: number;
      readonly on: FullCourtLineupTotals;
      readonly off: FullCourtLineupTotals;
    }
  >();

  for (const game of games) {
    if (game.outcome.kind !== 'played') continue;
    gamesExpected += 1;
    const lineups = game.outcome.lineups;
    if (lineups === undefined) continue;
    if (lineups.side !== game.side) {
      throw new Error(`Full Court stats: ${game.gameId} lineups are recorded for the wrong side`);
    }
    if (lineups.omitted.lineups !== 0 || lineups.lineups.length === 0) continue;
    gamesRecorded += 1;

    const participants = new Map<string, FullCourtReportedPlayer>();
    for (const fact of lineups.lineups) {
      for (const player of fact.players) {
        participants.set(player.playerId, {
          playerId: player.playerId,
          displayName: player.displayName,
        });
      }
    }
    for (const player of participants.values()) {
      let entry = byPlayer.get(player.playerId);
      if (entry === undefined) {
        entry = {
          player,
          games: 0,
          on: emptyLineupTotals(),
          off: emptyLineupTotals(),
        };
        byPlayer.set(player.playerId, entry);
      }
      entry.games += 1;
      for (const fact of lineups.lineups) {
        addLineupTotals(fact.playerIds.includes(player.playerId) ? entry.on : entry.off, fact);
      }
    }
  }

  const rows = [...byPlayer.values()]
    .sort(
      (left, right) =>
        right.on.seconds - left.on.seconds ||
        left.player.playerId.localeCompare(right.player.playerId),
    )
    .map(({ player, games: playerGames, on: onTotals, off: offTotals }) => {
      const on = impactSample(onTotals, sampleThreshold);
      const off = impactSample(offTotals, sampleThreshold);
      return {
        player,
        games: playerGames,
        on,
        off,
        onOff: on.net === null || off.net === null ? null : on.net - off.net,
      };
    });

  return { gamesExpected, gamesRecorded, rows };
}

/**
 * Summarizes basic player on/off impact from the recorded five-man lineups in
 * the user's regular-season games. No box-score adjustment or projection is
 * applied; games without complete lineup facts stay excluded from coverage.
 */
export function buildFullCourtImpact(input: FullCourtImpactInput): FullCourtImpactSummary {
  const games: FullCourtLineupImpactGame[] = [];
  for (const score of input.regularScores) {
    if (score.homeTeamId !== input.userTeamId && score.awayTeamId !== input.userTeamId) continue;
    const view = fullCourtUserGameView(score, input.userTeamId);
    games.push({ gameId: score.gameId, side: view.userSide, outcome: score.outcome });
  }
  const summary = summarizeFullCourtLineupImpact(games, FULL_COURT_IMPACT_MIN_POSSESSIONS);
  return {
    sampleThreshold: FULL_COURT_IMPACT_MIN_POSSESSIONS,
    gamesExpected: summary.gamesExpected,
    gamesRecorded: summary.gamesRecorded,
    rows: summary.rows,
  };
}
