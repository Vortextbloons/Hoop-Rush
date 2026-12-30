import type { FullCourtSeasonScore } from '@hoop-rush/data-contracts';
import {
  PLAYER_IMPACT_MIN_POSSESSIONS,
  buildPlayerImpact,
  emptyLineupTotals,
  addLineupTotals,
  type PlayerImpactBoxGame,
  type PlayerImpactBoxLine,
  type PlayerImpactBoxRow,
  type PlayerImpactComponent,
  type PlayerImpactFactor,
  type PlayerImpactGameObservation,
  type PlayerImpactModelKey,
  type PlayerImpactRow,
  type PlayerImpactSummary,
} from '../../impact/index.ts';
import type { FullCourtPlayerSeasonRow } from './awards.ts';
import { forEachFullCourtPlayerStatLine, fullCourtUserGameView } from './report.ts';

export const FULL_COURT_IMPACT_MIN_POSSESSIONS = PLAYER_IMPACT_MIN_POSSESSIONS;

export type FullCourtImpactModelKey = PlayerImpactModelKey;
export type FullCourtImpactComponent = PlayerImpactComponent;
export type FullCourtImpactFactor = PlayerImpactFactor;
export type FullCourtImpactRow = PlayerImpactRow;
export type FullCourtImpactSummary = PlayerImpactSummary;

export interface FullCourtImpactInput {
  readonly userTeamId: string;
  readonly regularScores: readonly FullCourtSeasonScore[];
  readonly playerRows: readonly FullCourtPlayerSeasonRow[];
}

export function buildFullCourtImpact(input: FullCourtImpactInput): FullCourtImpactSummary {
  const games: PlayerImpactGameObservation[] = input.regularScores.flatMap((score) => {
    const { outcome } = score;
    if (
      (score.homeTeamId !== input.userTeamId && score.awayTeamId !== input.userTeamId) ||
      outcome.kind !== 'played'
    )
      return [];
    const { userSide: side, opponentTeamId: opponent } = fullCourtUserGameView(
      score,
      input.userTeamId,
    );
    if (outcome.lineups?.side !== side || outcome.lineups.pairs.length === 0) return [];
    return [
      {
        slot: score.slot,
        opponent,
        pairs: outcome.lineups.pairs.map((pair) =>
          side === 'home'
            ? {
                seconds: 0,
                players: pair.homePlayerIds,
                defenders: pair.awayPlayerIds,
                pointsFor: pair.homePoints,
                pointsAgainst: pair.awayPoints,
                offensivePossessions: pair.homePossessions,
                defensivePossessions: pair.awayPossessions,
                fgaFor: pair.homeFga,
                ftaFor: pair.homeFta,
                fgaAgainst: pair.awayFga,
                ftaAgainst: pair.awayFta,
              }
            : {
                seconds: 0,
                players: pair.awayPlayerIds,
                defenders: pair.homePlayerIds,
                pointsFor: pair.awayPoints,
                pointsAgainst: pair.homePoints,
                offensivePossessions: pair.awayPossessions,
                defensivePossessions: pair.homePossessions,
                fgaFor: pair.awayFga,
                ftaFor: pair.awayFta,
                fgaAgainst: pair.homeFga,
                ftaAgainst: pair.homeFta,
              },
        ),
      },
    ];
  });

  const boxGames: PlayerImpactBoxGame[] = [];
  for (const score of input.regularScores) {
    if (score.outcome.kind !== 'played' || score.outcome.playerStats === undefined) continue;
    const lines: PlayerImpactBoxLine[] = [];
    forEachFullCourtPlayerStatLine(score, (_teamId, line) => {
      lines.push({
        playerId: line.playerId,
        seconds: line.seconds,
        points: line.points,
        fga: line.fga,
        fta: line.fta,
        tpm: line.tpm,
        tpa: line.tpa,
        assists: line.assists,
        turnovers: line.turnovers,
        offRebounds: line.offRebounds,
        defRebounds: line.defRebounds,
        steals: line.steals,
        blocks: line.blocks,
        fouls: line.fouls,
      });
    });
    boxGames.push({ slot: score.slot, lines });
  }

  const recordedPace = emptyLineupTotals();
  for (const { outcome } of input.regularScores) {
    if (outcome.kind !== 'played' || outcome.achievementFacts === undefined) continue;
    addLineupTotals(recordedPace, {
      seconds: 0,
      pointsFor: outcome.homePoints,
      pointsAgainst: outcome.awayPoints,
      offensivePossessions: outcome.achievementFacts.possessions.home,
      defensivePossessions: outcome.achievementFacts.possessions.away,
    });
  }

  const playerRows: PlayerImpactBoxRow[] = input.playerRows.map((row) => ({
    playerId: row.playerId,
    displayName: row.displayName,
    positions: row.positions,
    minutes: row.minutes,
    mpg: row.mpg,
    points: row.points,
    fga: row.fga,
    fta: row.fta,
    tpm: row.tpm,
    tpa: row.tpa,
    assists: row.assists,
    turnovers: row.turnovers,
    offRebounds: row.offRebounds,
    defRebounds: row.defRebounds,
    steals: row.steals,
    blocks: row.blocks,
    fouls: row.fouls,
  }));

  return buildPlayerImpact({
    games,
    playerRows,
    boxGames,
    paceBaseline: recordedPace,
  });
}
