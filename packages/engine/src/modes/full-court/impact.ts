import type { FullCourtSeasonScore } from '@hoop-rush/data-contracts';
import type { FullCourtPlayerSeasonRow } from './awards.ts';
import type { FullCourtReportedPlayer } from './report.ts';
import { fitRidge } from './impact-regression.ts';

/**
 * Full Court impact index: a read-only composite of lineup-adjusted offense
 * and defense, box-score rates, and a shrunk on/off swing. All inputs come
 * from persisted season scores, so a reloaded save produces the same index.
 */

export const FULL_COURT_IMPACT_RIDGE_LAMBDA = 300;
export const FULL_COURT_IMPACT_MIN_POSSESSIONS = 100;
/**
 * Raw on/off is confounded by substitution context — low-minute players look
 * better when they sit beside starters — so it is reported but carries no
 * weight in the index.
 */
export const FULL_COURT_IMPACT_WEIGHTS = {
  offense: 0.65,
  defense: 0.35,
  context: 0,
} as const;
const RAPM_TO_INDEX = 8;
const ON_OFF_TO_INDEX = 5;
const SHRINK_POSSESSIONS = 300;

export interface FullCourtImpactFactor {
  readonly key: string;
  readonly label: string;
  /** 0..100 league percentile (50 is an average player). */
  readonly percentile: number;
  /** Signed rate difference from the league average, in friendly units. */
  readonly delta: number;
}

export interface FullCourtImpactRow {
  readonly player: FullCourtReportedPlayer;
  readonly games: number;
  readonly possessions: number;
  /** Possessions without the player, counted only in games he appeared in. */
  readonly offPossessions: number;
  readonly sampleMet: boolean;
  readonly index: number;
  readonly offense: number;
  readonly defense: number;
  readonly twoWay: number;
  readonly context: number;
  readonly offensiveRapm: number;
  readonly defensiveRapm: number;
  readonly factors: readonly FullCourtImpactFactor[];
  readonly form: readonly number[];
  readonly summary: string;
}

export interface FullCourtImpactSummary {
  readonly gamesRecorded: number;
  readonly pairsRecorded: number;
  readonly rows: readonly FullCourtImpactRow[];
}

export interface FullCourtImpactInput {
  readonly userTeamId: string;
  readonly regularScores: readonly FullCourtSeasonScore[];
  /** Every league player row supplies box rates and the player-to-team map. */
  readonly playerRows: readonly FullCourtPlayerSeasonRow[];
  /** Blend weights for the index; defaults to the shipped calibration. */
  readonly weights?: Readonly<{ offense: number; defense: number; context: number }>;
}

interface PairFact {
  readonly homePlayerIds: readonly string[];
  readonly awayPlayerIds: readonly string[];
  readonly homePossessions: number;
  readonly awayPossessions: number;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly homeFga: number;
  readonly awayFga: number;
  readonly homeFta: number;
  readonly awayFta: number;
  readonly homeTurnovers: number;
  readonly awayTurnovers: number;
  readonly homeAssists: number;
  readonly awayAssists: number;
  readonly userSide: 'home' | 'away';
  readonly gameId: string;
}

interface PlayerTotals {
  readonly player: FullCourtReportedPlayer;
  readonly row: FullCourtPlayerSeasonRow | undefined;
  possessions: number;
  onFor: number;
  onAgainst: number;
  onPossessions: number;
  offFor: number;
  offAgainst: number;
  offPossessions: number;
  onFga: number;
  onFta: number;
  onTurnovers: number;
  offFga: number;
  offFta: number;
  offTurnovers: number;
  allowed: number;
  allowedPossessions: number;
  form: number[];
  games: Set<string>;
}

function clampIndex(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function percentileOf(sorted: readonly number[], value: number): number {
  if (sorted.length === 0) return 50;
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((sorted[middle] ?? 0) < value) low = middle + 1;
    else high = middle;
  }
  let equal = 0;
  while (sorted[low + equal] === value) equal += 1;
  return Math.round(((low + equal / 2) / sorted.length) * 1000) / 10;
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function possessionEstimate(row: FullCourtPlayerSeasonRow): number {
  return Math.max(1, row.fga - row.offRebounds + row.turnovers + 0.44 * row.fta);
}

function rate(value: number, possessions: number): number {
  return (value / Math.max(1, possessions)) * 100;
}

/** Team true shooting from the possessions a unit actually took. */
function teamTs(points: number, fga: number, fta: number): number | null {
  const attempts = 2 * (fga + 0.44 * fta);
  return attempts > 0 ? (points * 100) / attempts : null;
}

/** Turnovers per 100 estimated possessions for a unit. */
function teamTovRate(fga: number, fta: number, turnovers: number): number | null {
  const possessions = fga + 0.44 * fta + turnovers;
  return possessions > 0 ? (turnovers * 100) / possessions : null;
}

function weightedMean(
  rows: readonly { readonly value: number; readonly weight: number }[],
): number {
  let total = 0;
  let weight = 0;
  for (const row of rows) {
    total += row.value * row.weight;
    weight += row.weight;
  }
  return weight > 0 ? total / weight : 0;
}

function grade(value: number): string {
  if (value >= 82) return 'elite';
  if (value >= 66) return 'strong';
  if (value >= 50) return 'solid';
  if (value >= 34) return 'below average';
  return 'limited';
}

function collectedPairs(
  scores: readonly FullCourtSeasonScore[],
  userTeamId: string,
): { pairs: PairFact[]; games: number } {
  const pairs: PairFact[] = [];
  let games = 0;
  for (const score of scores) {
    const outcome = score.outcome;
    if (outcome.kind !== 'played' || outcome.lineups === undefined) continue;
    games += 1;
    const side = outcome.lineups.side;
    for (const pair of outcome.lineups.pairs) {
      pairs.push({
        ...pair,
        userSide: side,
        gameId: score.gameId,
      });
    }
  }
  void userTeamId;
  return { pairs, games };
}

export function buildFullCourtImpact(input: FullCourtImpactInput): FullCourtImpactSummary {
  const { pairs, games } = collectedPairs(input.regularScores, input.userTeamId);
  if (pairs.length === 0) return { gamesRecorded: games, pairsRecorded: 0, rows: [] };

  const playerRows = input.playerRows;
  const teamByPlayer = new Map<string, string>();
  for (const row of playerRows) teamByPlayer.set(row.playerId, row.teamId);

  const userIds = new Set(
    playerRows.filter((row) => row.teamId === input.userTeamId).map((row) => row.playerId),
  );
  if (userIds.size === 0) return { gamesRecorded: games, pairsRecorded: pairs.length, rows: [] };

  const totals = new Map<string, PlayerTotals>();
  const ensure = (playerId: string): PlayerTotals => {
    const existing = totals.get(playerId);
    if (existing !== undefined) return existing;
    const row = playerRows.find((candidate) => candidate.playerId === playerId);
    const created: PlayerTotals = {
      player: { playerId, displayName: row?.displayName ?? playerId },
      row,
      possessions: 0,
      onFor: 0,
      onAgainst: 0,
      onPossessions: 0,
      offFor: 0,
      offAgainst: 0,
      offPossessions: 0,
      onFga: 0,
      onFta: 0,
      onTurnovers: 0,
      offFga: 0,
      offFta: 0,
      offTurnovers: 0,
      allowed: 0,
      allowedPossessions: 0,
      form: [],
      games: new Set(),
    };
    totals.set(playerId, created);
    return created;
  };

  const teamIds = new Set<string>();
  for (const pair of pairs) {
    for (const id of [...pair.homePlayerIds, ...pair.awayPlayerIds]) {
      ensure(id);
      const team = teamByPlayer.get(id);
      if (team !== undefined) teamIds.add(team);
    }
  }

  const userColumns = new Map<string, { offense: number; defense: number }>();
  let columnCount = 0;
  for (const playerId of [...userIds].sort()) {
    userColumns.set(playerId, { offense: columnCount, defense: columnCount + 1 });
    columnCount += 2;
  }
  const teamColumns = new Map<string, { offense: number; defense: number }>();
  for (const teamId of [...teamIds].sort()) {
    if (teamId === input.userTeamId) continue;
    teamColumns.set(teamId, { offense: columnCount, defense: columnCount + 1 });
    columnCount += 2;
  }

  const columnOf = (playerId: string, side: 'offense' | 'defense'): number | null => {
    const user = userColumns.get(playerId);
    if (user !== undefined) return user[side];
    const team = teamByPlayer.get(playerId);
    if (team === undefined) return null;
    return teamColumns.get(team)?.[side] ?? null;
  };

  const offenseRows: { columns: Map<number, number>; value: number; weight: number }[] = [];
  const defenseRows: { columns: Map<number, number>; value: number; weight: number }[] = [];
  const formByGame = new Map<string, number[]>();
  // Off-court samples only come from games the player actually appeared in;
  // missed games (injury, rest, DNP) must not be scored against him.
  const appearedIn = new Map<string, Set<string>>();
  for (const pair of pairs) {
    for (const id of [...pair.homePlayerIds, ...pair.awayPlayerIds]) {
      const games = appearedIn.get(id) ?? new Set<string>();
      games.add(pair.gameId);
      appearedIn.set(id, games);
    }
  }

  for (const pair of pairs) {
    // The two design rows per side are built separately below so offensive
    // and defensive coefficients stay independent.
    for (const side of ['offense', 'defense'] as const) {
      const home = new Map<number, number>();
      const away = new Map<number, number>();
      for (const id of pair.homePlayerIds) {
        const column = columnOf(id, side);
        if (column !== null) home.set(column, 1);
      }
      for (const id of pair.awayPlayerIds) {
        const column = columnOf(id, side);
        if (column !== null) away.set(column, 1);
      }
      if (side === 'offense') {
        if (pair.homePossessions > 0) {
          offenseRows.push({
            columns: home,
            value: (pair.homePoints * 100) / pair.homePossessions,
            weight: pair.homePossessions,
          });
        }
        if (pair.awayPossessions > 0) {
          offenseRows.push({
            columns: away,
            value: (pair.awayPoints * 100) / pair.awayPossessions,
            weight: pair.awayPossessions,
          });
        }
      } else {
        if (pair.homePossessions > 0) {
          defenseRows.push({
            columns: home,
            value: (pair.awayPoints * 100) / pair.homePossessions,
            weight: pair.homePossessions,
          });
        }
        if (pair.awayPossessions > 0) {
          defenseRows.push({
            columns: away,
            value: (pair.homePoints * 100) / pair.awayPossessions,
            weight: pair.awayPossessions,
          });
        }
      }
    }

    const homeTotal = pair.homePossessions + pair.awayPossessions;
    if (homeTotal > 0) {
      const net = ((pair.homePoints - pair.awayPoints) * 100) / homeTotal;
      const list = formByGame.get(pair.gameId) ?? [];
      list.push(net);
      formByGame.set(pair.gameId, list);
    }

    for (const id of pair.homePlayerIds) {
      const player = ensure(id);
      const isUser = pair.userSide === 'home';
      player.possessions += pair.homePossessions;
      player.allowed += pair.awayPoints;
      player.allowedPossessions += pair.homePossessions;
      if (isUser) {
        player.onFor += pair.homePoints;
        player.onAgainst += pair.awayPoints;
        player.onPossessions += pair.homePossessions;
        player.onFga += pair.homeFga;
        player.onFta += pair.homeFta;
        player.onTurnovers += pair.homeTurnovers;
      } else if (appearedIn.get(id)?.has(pair.gameId) === true) {
        player.offFor += pair.homePoints;
        player.offAgainst += pair.awayPoints;
        player.offPossessions += pair.homePossessions;
        player.offFga += pair.homeFga;
        player.offFta += pair.homeFta;
        player.offTurnovers += pair.homeTurnovers;
      }
    }
    for (const id of pair.awayPlayerIds) {
      const player = ensure(id);
      const isUser = pair.userSide === 'away';
      player.possessions += pair.awayPossessions;
      player.allowed += pair.homePoints;
      player.allowedPossessions += pair.awayPossessions;
      if (isUser) {
        player.onFor += pair.awayPoints;
        player.onAgainst += pair.homePoints;
        player.onPossessions += pair.awayPossessions;
        player.onFga += pair.awayFga;
        player.onFta += pair.awayFta;
        player.onTurnovers += pair.awayTurnovers;
      } else if (appearedIn.get(id)?.has(pair.gameId) === true) {
        player.offFor += pair.awayPoints;
        player.offAgainst += pair.homePoints;
        player.offPossessions += pair.awayPossessions;
        player.offFga += pair.awayFga;
        player.offFta += pair.awayFta;
        player.offTurnovers += pair.awayTurnovers;
      }
    }
  }

  // Center the response so coefficients measure impact relative to the average
  // possession instead of absorbing the league scoring baseline.
  const offenseBaseline = weightedMean(offenseRows);
  const defenseBaseline = weightedMean(defenseRows);
  const offensiveCoefficients = fitRidge(
    offenseRows.map((row) => ({ ...row, value: row.value - offenseBaseline })),
    columnCount,
    FULL_COURT_IMPACT_RIDGE_LAMBDA,
  ).coefficients;
  const defensiveCoefficients = fitRidge(
    defenseRows.map((row) => ({ ...row, value: row.value - defenseBaseline })),
    columnCount,
    FULL_COURT_IMPACT_RIDGE_LAMBDA,
  ).coefficients;

  const qualifiedRows = playerRows.filter((row) => row.games >= 1 && possessionEstimate(row) > 0);
  const leagueTs = qualifiedRows
    .filter((row) => row.tsPct !== null)
    .map((row) => row.tsPct as number)
    .sort((left, right) => left - right);
  const leagueOreb = qualifiedRows
    .map((row) => rate(row.offRebounds, possessionEstimate(row)))
    .sort((a, b) => a - b);
  const leagueUsage = qualifiedRows.map(possessionEstimate).sort((a, b) => a - b);
  const leaguePpg = qualifiedRows
    .map((row) => row.points / Math.max(1, row.games))
    .sort((a, b) => a - b);
  const leagueAssists = qualifiedRows
    .map((row) => rate(row.assists, possessionEstimate(row)))
    .sort((a, b) => a - b);
  const leagueTov = qualifiedRows
    .map((row) => row.turnovers / possessionEstimate(row))
    .sort((a, b) => a - b);
  const leagueFouls = qualifiedRows
    .map((row) => rate(row.fouls, possessionEstimate(row)))
    .sort((a, b) => a - b);
  const leagueDisruption = qualifiedRows
    .map((row) => rate(row.steals + row.blocks, possessionEstimate(row)))
    .sort((a, b) => a - b);
  const leagueDreb = qualifiedRows
    .map((row) => rate(row.defRebounds, possessionEstimate(row)))
    .sort((a, b) => a - b);
  const leagueAllowed = [...totals.values()]
    .filter((entry) => entry.allowedPossessions >= FULL_COURT_IMPACT_MIN_POSSESSIONS)
    .map((entry) => (entry.allowed * 100) / Math.max(1, entry.allowedPossessions))
    .sort((a, b) => a - b);
  const liftOf = (entry: PlayerTotals): number => {
    const on = teamTs(entry.onFor, entry.onFga, entry.onFta);
    const off = teamTs(entry.offFor, entry.offFga, entry.offFta);
    return on === null || off === null ? 0 : (on - off) * 100;
  };
  const securityOf = (entry: PlayerTotals): number => {
    const on = teamTovRate(entry.onFga, entry.onFta, entry.onTurnovers);
    const off = teamTovRate(entry.offFga, entry.offFta, entry.offTurnovers);
    return on === null || off === null ? 0 : off - on;
  };
  const leagueLift = [...totals.values()].map(liftOf).sort((a, b) => a - b);
  const leagueSecurity = [...totals.values()].map(securityOf).sort((a, b) => a - b);

  const rows: FullCourtImpactRow[] = [];
  for (const playerId of [...userIds].sort()) {
    const player = totals.get(playerId);
    if (player === undefined) continue;
    const row = player.row;
    const column = userColumns.get(playerId);
    if (column === undefined) continue;
    const offensiveRapm = offensiveCoefficients[column.offense] ?? 0;
    const defensiveRapm = -(defensiveCoefficients[column.defense] ?? 0);

    const poss = row === undefined ? 1 : possessionEstimate(row);
    const ts = row?.tsPct ?? null;
    const assistRate = row === undefined ? 0 : rate(row.assists, poss);
    const tovRate = row === undefined ? 0 : row.turnovers / poss;
    const foulRate = row === undefined ? 0 : rate(row.fouls, poss);
    const usagePercentile = percentileOf(leagueUsage, poss);
    // Efficiency without volume is not playmaking: discount a low-usage player's
    // shooting percentile so a reserve with a high TS% cannot outrank a creator.
    const weightedTs =
      ts === null ? 50 : percentileOf(leagueTs, ts) * (0.5 + 0.5 * (usagePercentile / 100));
    // A creator's value also shows up in how much better his unit shoots and
    // how few possessions it gives away, not just in his own box line.
    const reliability = player.possessions / (player.possessions + 1200);
    const shrinkBox = (value: number): number => 50 + (value - 50) * reliability;
    const liftPercentile = percentileOf(leagueLift, liftOf(player));
    const securityPercentile = percentileOf(leagueSecurity, securityOf(player));
    const boxOffense =
      0.17 * weightedTs +
      0.18 * percentileOf(leagueAssists, assistRate) +
      0.3 * percentileOf(leaguePpg, (row?.points ?? 0) / Math.max(1, row?.games ?? 1)) +
      0.12 * (100 - percentileOf(leagueTov, tovRate)) +
      0.13 * liftPercentile +
      0.1 * securityPercentile;
    const boxDefense =
      0.4 *
        percentileOf(
          leagueDisruption,
          rate(row?.steals ?? 0, poss) + rate(row?.blocks ?? 0, poss),
        ) +
      0.3 * percentileOf(leagueDreb, rate(row?.defRebounds ?? 0, poss)) +
      0.3 * (100 - percentileOf(leagueFouls, foulRate));
    const adjustmentWeight = Math.min(0.2, reliability * 0.25);
    const offense = clampIndex(
      adjustmentWeight * (50 + offensiveRapm * RAPM_TO_INDEX) +
        (1 - adjustmentWeight) * shrinkBox(boxOffense),
    );
    const defense = clampIndex(
      adjustmentWeight * (50 + defensiveRapm * RAPM_TO_INDEX) +
        (1 - adjustmentWeight) * shrinkBox(boxDefense),
    );
    const onNet =
      player.onPossessions > 0
        ? ((player.onFor - player.onAgainst) * 100) / player.onPossessions
        : 0;
    const offNet =
      player.offPossessions > 0
        ? ((player.offFor - player.offAgainst) * 100) / player.offPossessions
        : onNet;
    const swing = onNet - offNet;
    const shrunkSwing = swing * (player.possessions / (player.possessions + SHRINK_POSSESSIONS));
    const context = clampIndex(50 + shrunkSwing * ON_OFF_TO_INDEX);
    const twoWay = clampIndex(Math.sqrt(offense * defense));
    const weights = input.weights ?? FULL_COURT_IMPACT_WEIGHTS;
    const index = clampIndex(
      weights.offense * offense + weights.defense * defense + weights.context * context,
    );

    const oreb = row === undefined ? 0 : rate(row.offRebounds, poss);
    const disruption = row === undefined ? 0 : rate(row.steals + row.blocks, poss);
    const dreb = row === undefined ? 0 : rate(row.defRebounds, poss);
    const allowed =
      player.allowedPossessions > 0
        ? (player.allowed * 100) / player.allowedPossessions
        : mean(leagueAllowed);

    const factors: FullCourtImpactFactor[] = [
      {
        key: 'oshooting',
        label: 'Shooting',
        percentile: ts === null ? 50 : percentileOf(leagueTs, ts),
        delta: ts === null ? 0 : Math.round((ts - mean(leagueTs)) * 1000) / 10,
      },
      {
        key: 'olift',
        label: 'Shooting lift',
        percentile: percentileOf(leagueLift, liftOf(player)),
        delta: Math.round((liftOf(player) - mean(leagueLift)) * 10) / 10,
      },
      {
        key: 'osecurity',
        label: 'Possession security',
        percentile: percentileOf(leagueSecurity, securityOf(player)),
        delta: Math.round((securityOf(player) - mean(leagueSecurity)) * 10) / 10,
      },
      {
        key: 'orebound',
        label: 'Second chances',
        percentile: percentileOf(leagueOreb, oreb),
        delta: Math.round((oreb - mean(leagueOreb)) * 10) / 10,
      },
      {
        key: 'dshooting',
        label: 'Points allowed',
        percentile: 100 - percentileOf(leagueAllowed, allowed),
        delta: Math.round((mean(leagueAllowed) - allowed) * 10) / 10,
      },
      {
        key: 'dturnover',
        label: 'Disruption',
        percentile: percentileOf(leagueDisruption, disruption),
        delta: Math.round((disruption - mean(leagueDisruption)) * 10) / 10,
      },
      {
        key: 'drebound',
        label: 'Defensive glass',
        percentile: percentileOf(leagueDreb, dreb),
        delta: Math.round((dreb - mean(leagueDreb)) * 10) / 10,
      },
    ];

    const summary =
      `Lineup-adjusted offense grades ${grade(offense)} and defense ${grade(defense)}. ` +
      (twoWay >= 72
        ? 'Both ends travel together, so this is a real two-way profile.'
        : offense > defense
          ? 'The value leans toward creation and scoring.'
          : 'The value leans toward stopping opponents.');

    rows.push({
      player: player.player,
      games: row?.games ?? player.games.size,
      possessions: Math.round(player.possessions),
      offPossessions: Math.round(player.offPossessions),
      sampleMet: player.possessions >= FULL_COURT_IMPACT_MIN_POSSESSIONS,
      index,
      offense,
      defense,
      twoWay,
      context,
      offensiveRapm: Math.round(offensiveRapm * 10) / 10,
      defensiveRapm: Math.round(defensiveRapm * 10) / 10,
      factors,
      form: [...formByGame.values()].map((values) => Math.round(mean(values) * 10) / 10),
      summary,
    });
  }

  rows.sort(
    (left, right) =>
      right.index - left.index || left.player.playerId.localeCompare(right.player.playerId),
  );
  return { gamesRecorded: games, pairsRecorded: pairs.length, rows };
}
