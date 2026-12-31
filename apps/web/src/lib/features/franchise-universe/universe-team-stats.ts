import type {
  UniversePlayer,
  UniversePlayerSeasonStats,
  UniverseState,
} from '@hoop-rush/data-contracts';
import { universeRegularStatsRows } from '@hoop-rush/engine';
import { formatAverage, formatSigned, trueShootingRate } from '#lib/format.js';
import type { PlayerStatsSort } from '#lib/components/player-stats-table.js';
import { perGameOf, seasonLineOf, type PlayerPerGame } from './universe-league.ts';

export interface TeamStatLine {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly note: string | null;
}

export interface UniverseTeamStatsSummary {
  readonly gamesPlayed: number;
  readonly wins: number;
  readonly losses: number;
  readonly traditional: readonly TeamStatLine[];
  readonly advanced: readonly TeamStatLine[];
}

export interface UniversePlayerProductionRow {
  readonly player: UniversePlayer;
  readonly line: PlayerPerGame | null;
  /** True shooting % from season totals, or null with no recorded attempts. */
  readonly tsPct: number | null;
}

/**
 * Roster ordered for the player production board: scoring leaders first
 * (points per game, then minutes as the tiebreak), players who have not
 * appeared yet last in overall-rating order.
 */
export function buildUniversePlayerProduction(
  players: readonly UniversePlayer[],
  lines: readonly UniversePlayerSeasonStats[],
): readonly UniversePlayerProductionRow[] {
  const rows = players.map((player) => {
    const seasonLine = seasonLineOf(lines, player.playerId);
    return {
      player,
      line: perGameOf(seasonLine),
      tsPct:
        seasonLine === null
          ? null
          : trueShootingRate(seasonLine.points, seasonLine.fga, seasonLine.fta),
    };
  });
  return rows.sort((left, right) => {
    if (left.line !== null && right.line !== null) {
      return (
        right.line.pointsPerGame - left.line.pointsPerGame ||
        right.line.minutesPerGame - left.line.minutesPerGame ||
        right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
        left.player.playerId.localeCompare(right.player.playerId)
      );
    }
    if (left.line !== null) return -1;
    if (right.line !== null) return 1;
    return (
      right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
      left.player.playerId.localeCompare(right.player.playerId)
    );
  });
}

export interface UniverseProductionSortPreset {
  readonly mode: string;
  readonly label: string;
  /** Production-table column key this preset sorts by, most-first. */
  readonly key: string;
}

/**
 * Sort presets for the production board, scoring-first to match
 * `buildUniversePlayerProduction`'s order. Every column header also sorts
 * directly; a header sort outside these presets (or ascending) leaves the
 * preset control unpressed.
 */
export const universeProductionSortPresets: readonly UniverseProductionSortPreset[] = [
  { mode: 'scoring', label: 'Scoring', key: 'pts' },
  { mode: 'minutes', label: 'Minutes', key: 'min' },
  { mode: 'rating', label: 'Rating', key: 'ovr' },
  { mode: 'salary', label: 'Salary', key: 'salary' },
];

export const universeProductionDefaultSort: PlayerStatsSort = { key: 'pts', dir: 'desc' };

export function universeProductionSortModeOf(sort: PlayerStatsSort): string {
  if (sort.dir !== 'desc') return '';
  return universeProductionSortPresets.find((preset) => preset.key === sort.key)?.mode ?? '';
}

interface TeamTotals {
  seconds: number;
  points: number;
  rebounds: number;
  offRebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
}

function emptyTotals(): TeamTotals {
  return {
    seconds: 0,
    points: 0,
    rebounds: 0,
    offRebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
  };
}

function formatPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(1)}%`;
}

function formatInteger(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function buildUniverseTeamStats(state: UniverseState): UniverseTeamStatsSummary {
  const totals = emptyTotals();
  for (const row of universeRegularStatsRows(state)) {
    if (row.teamId !== state.userTeamId) continue;
    totals.seconds += row.seconds;
    totals.points += row.points;
    totals.rebounds += row.rebounds;
    totals.offRebounds += row.offRebounds;
    totals.assists += row.assists;
    totals.steals += row.steals;
    totals.blocks += row.blocks;
    totals.turnovers += row.turnovers;
    totals.fgm += row.fgm;
    totals.fga += row.fga;
    totals.tpm += row.tpm;
    totals.tpa += row.tpa;
    totals.ftm += row.ftm;
    totals.fta += row.fta;
  }

  const games = state.season.games.filter(
    (game) =>
      game.phase === 'regular' &&
      (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId),
  );
  let wins = 0;
  let pointsFor = 0;
  let pointsAgainst = 0;
  let oppFga = 0;
  let oppFta = 0;
  let oppTurnovers = 0;
  let oppRebounds = 0;
  let opponentBoxGames = 0;
  for (const game of games) {
    const isHome = game.homeTeamId === state.userTeamId;
    const teamScore = isHome ? game.homePoints : game.awayPoints;
    const opponentScore = isHome ? game.awayPoints : game.homePoints;
    pointsFor += teamScore;
    pointsAgainst += opponentScore;
    if (teamScore > opponentScore) wins += 1;
    if (game.boxScore !== undefined && game.boxScore.length > 0) {
      let foundOpponent = false;
      for (const line of game.boxScore) {
        if (line.teamId === state.userTeamId) continue;
        foundOpponent = true;
        oppFga += line.fga;
        oppFta += line.fta;
        oppTurnovers += line.turnovers;
        oppRebounds += line.rebounds;
      }
      if (foundOpponent) opponentBoxGames += 1;
    }
  }
  const gamesPlayed = games.length;
  const losses = gamesPlayed - wins;

  const teamPossessions = totals.fga + 0.44 * totals.fta + totals.turnovers;
  const oppPossessions = oppFga + 0.44 * oppFta + oppTurnovers;
  const teamGameMinutes = totals.seconds > 0 ? totals.seconds / 60 / 5 : gamesPlayed * 48;
  const offensiveRating = teamPossessions > 0 ? (100 * pointsFor) / teamPossessions : null;
  const defensiveRating =
    opponentBoxGames > 0 && oppPossessions > 0 ? (100 * pointsAgainst) / oppPossessions : null;
  const netRating =
    offensiveRating !== null && defensiveRating !== null ? offensiveRating - defensiveRating : null;
  const pace =
    teamPossessions > 0 && oppPossessions > 0 && teamGameMinutes > 0
      ? (48 * (teamPossessions + oppPossessions)) / (2 * teamGameMinutes)
      : null;
  const trueShooting =
    totals.fga + 0.44 * totals.fta > 0
      ? totals.points / (2 * (totals.fga + 0.44 * totals.fta))
      : null;
  const effectiveFieldGoal = totals.fga > 0 ? (totals.fgm + 0.5 * totals.tpm) / totals.fga : null;
  const assistToTurnover = totals.turnovers > 0 ? totals.assists / totals.turnovers : null;
  const turnoverRate = teamPossessions > 0 ? totals.turnovers / teamPossessions : null;
  const reboundShare =
    opponentBoxGames > 0 && totals.rebounds + oppRebounds > 0
      ? totals.rebounds / (totals.rebounds + oppRebounds)
      : null;
  const threePointRate = totals.fga > 0 ? totals.tpa / totals.fga : null;
  const freeThrowRate = totals.fga > 0 ? totals.fta / totals.fga : null;

  const traditional: TeamStatLine[] = [
    {
      key: 'points',
      label: 'Points / game',
      value: formatAverage(pointsFor, gamesPlayed),
      note: gamesPlayed > 0 ? `${formatInteger(pointsFor)} total` : null,
    },
    {
      key: 'points-allowed',
      label: 'Points allowed',
      value: formatAverage(pointsAgainst, gamesPlayed),
      note: gamesPlayed > 0 ? `${formatInteger(pointsAgainst)} total` : null,
    },
    {
      key: 'point-differential',
      label: 'Point differential',
      value: gamesPlayed > 0 ? formatSigned((pointsFor - pointsAgainst) / gamesPlayed) : '—',
      note: gamesPlayed > 0 ? `${formatSigned(pointsFor - pointsAgainst, 0)} total` : null,
    },
    {
      key: 'rebounds',
      label: 'Rebounds / game',
      value: formatAverage(totals.rebounds, gamesPlayed),
      note: gamesPlayed > 0 ? `${formatInteger(totals.rebounds)} total` : null,
    },
    {
      key: 'assists',
      label: 'Assists / game',
      value: formatAverage(totals.assists, gamesPlayed),
      note: gamesPlayed > 0 ? `${formatInteger(totals.assists)} total` : null,
    },
    {
      key: 'steals',
      label: 'Steals / game',
      value: formatAverage(totals.steals, gamesPlayed),
      note: gamesPlayed > 0 ? `${formatInteger(totals.steals)} total` : null,
    },
    {
      key: 'blocks',
      label: 'Blocks / game',
      value: formatAverage(totals.blocks, gamesPlayed),
      note: gamesPlayed > 0 ? `${formatInteger(totals.blocks)} total` : null,
    },
    {
      key: 'turnovers',
      label: 'Turnovers / game',
      value: formatAverage(totals.turnovers, gamesPlayed),
      note: gamesPlayed > 0 ? `${formatInteger(totals.turnovers)} total` : null,
    },
    {
      key: 'threes',
      label: '3-Pointers / game',
      value: formatAverage(totals.tpm, gamesPlayed),
      note: gamesPlayed > 0 ? `${formatInteger(totals.tpm)} total` : null,
    },
    {
      key: 'field-goal-pct',
      label: 'Field goal %',
      value: formatPct(totals.fga > 0 ? totals.fgm / totals.fga : null),
      note: totals.fga > 0 ? `${String(totals.fgm)}–${String(totals.fga)}` : null,
    },
    {
      key: 'three-point-pct',
      label: '3-Point %',
      value: formatPct(totals.tpa > 0 ? totals.tpm / totals.tpa : null),
      note: totals.tpa > 0 ? `${String(totals.tpm)}–${String(totals.tpa)}` : null,
    },
    {
      key: 'free-throw-pct',
      label: 'Free throw %',
      value: formatPct(totals.fta > 0 ? totals.ftm / totals.fta : null),
      note: totals.fta > 0 ? `${String(totals.ftm)}–${String(totals.fta)}` : null,
    },
  ];

  const advanced: TeamStatLine[] = [
    {
      key: 'offensive-rating',
      label: 'Offensive rating',
      value: offensiveRating === null ? '—' : offensiveRating.toFixed(1),
      note: 'Points per 100 estimated possessions',
    },
    {
      key: 'defensive-rating',
      label: 'Defensive rating',
      value: defensiveRating === null ? '—' : defensiveRating.toFixed(1),
      note: 'Points allowed per 100 estimated possessions',
    },
    {
      key: 'net-rating',
      label: 'Net rating',
      value: netRating === null ? '—' : formatSigned(netRating),
      note: 'Offensive rating minus defensive rating',
    },
    {
      key: 'pace',
      label: 'Pace',
      value: pace === null ? '—' : pace.toFixed(1),
      note: 'Estimated possessions per 48 minutes',
    },
    {
      key: 'true-shooting',
      label: 'True shooting',
      value: formatPct(trueShooting),
      note: 'PTS ÷ (2 × (FGA + 0.44 × FTA))',
    },
    {
      key: 'effective-field-goal',
      label: 'Effective field goal',
      value: formatPct(effectiveFieldGoal),
      note: '(FGM + 0.5 × 3PM) ÷ FGA',
    },
    {
      key: 'assist-turnover',
      label: 'Assist / turnover',
      value: assistToTurnover === null ? '—' : assistToTurnover.toFixed(2),
      note: 'Assists divided by turnovers',
    },
    {
      key: 'turnover-rate',
      label: 'Turnover rate',
      value: formatPct(turnoverRate),
      note: 'Turnovers per estimated possession',
    },
    {
      key: 'rebound-share',
      label: 'Rebound share',
      value: formatPct(reboundShare),
      note: 'Team rebounds ÷ total rebounds in your games',
    },
    {
      key: 'three-point-rate',
      label: '3-point attempt rate',
      value: formatPct(threePointRate),
      note: '3PA ÷ FGA',
    },
    {
      key: 'free-throw-rate',
      label: 'Free-throw rate',
      value: formatPct(freeThrowRate),
      note: 'FTA ÷ FGA',
    },
    {
      key: 'offensive-rebounds',
      label: 'Offensive rebounds / game',
      value: formatAverage(totals.offRebounds, gamesPlayed),
      note: gamesPlayed > 0 ? `${formatInteger(totals.offRebounds)} total` : null,
    },
  ];

  return { gamesPlayed, wins, losses, traditional, advanced };
}
