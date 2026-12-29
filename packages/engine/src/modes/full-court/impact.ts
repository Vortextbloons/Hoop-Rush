import type { FullCourtSeasonScore } from '@hoop-rush/data-contracts';
import type { FullCourtPlayerSeasonRow } from './awards.ts';
import type { FullCourtReportedPlayer } from './report.ts';
import { fitRidge, type RidgeRow } from './impact-regression.ts';

export const FULL_COURT_IMPACT_MIN_POSSESSIONS = 300;
const PLAYER_PENALTY = 2600;
const OPPONENT_PENALTY = 12000;
const DEFENSE_PENALTY_SCALE = 1.5;
const OFFENSE_BOX_PRIOR_SCALE = 0.7;
const DEFENSE_BOX_PRIOR_SCALE = 1.3;
const IMPACT_CALIBRATION_SCALE = 0.9;
const ESTIMATED_POSSESSIONS_PER_MINUTE = 2;

export interface FullCourtImpactFactor {
  readonly key: string;
  readonly label: string;
  readonly percentile: number;
}

export interface FullCourtImpactRow {
  readonly player: FullCourtReportedPlayer;
  readonly games: number;
  readonly possessions: number;
  readonly offPossessions: number;
  /** Possessions on or off the floor that separate a player from every teammate. */
  readonly independentPossessions: number;
  readonly sampleMet: boolean;
  /** True when floor time is large but a teammate overlaps nearly all of it. */
  readonly inseparable: boolean;
  /** Estimated points of net impact per 100 possessions. */
  readonly index: number;
  readonly offense: number;
  readonly defense: number;
  /**
   * Cumulative estimate: impact rate applied to recorded on-court possessions.
   * Player values overlap on the floor and are not a team point decomposition.
   */
  readonly seasonValue: number;
  readonly onOff: number | null;
  readonly factors: readonly FullCourtImpactFactor[];
  readonly form: readonly number[];
}

export interface FullCourtImpactSummary {
  readonly gamesRecorded: number;
  readonly pairsRecorded: number;
  readonly rows: readonly FullCourtImpactRow[];
}

export interface FullCourtImpactInput {
  readonly userTeamId: string;
  readonly regularScores: readonly FullCourtSeasonScore[];
  readonly playerRows: readonly FullCourtPlayerSeasonRow[];
}

interface PlayerTotals {
  readonly column: number;
  readonly sharedPossessions: Map<string, number>;
  readonly on: Margin;
  readonly off: Margin;
  games: number;
  readonly form: number[];
}

interface Margin {
  pointsFor: number;
  pointsAgainst: number;
  offensivePossessions: number;
  defensivePossessions: number;
}

const emptyMargin = (): Margin => ({
  pointsFor: 0,
  pointsAgainst: 0,
  offensivePossessions: 0,
  defensivePossessions: 0,
});

function addMargin(total: Margin, game: Margin): void {
  total.pointsFor += game.pointsFor;
  total.pointsAgainst += game.pointsAgainst;
  total.offensivePossessions += game.offensivePossessions;
  total.defensivePossessions += game.defensivePossessions;
}

function possessions(margin: Margin): number {
  return (margin.offensivePossessions + margin.defensivePossessions) / 2;
}

function netRating(margin: Margin): number | null {
  if (margin.offensivePossessions === 0 || margin.defensivePossessions === 0) return null;
  return (
    100 *
    (margin.pointsFor / margin.offensivePossessions -
      margin.pointsAgainst / margin.defensivePossessions)
  );
}

function tenth(value: number): number {
  return Math.round(value * 10) / 10 || 0;
}

function offensiveInvolvement(row: FullCourtPlayerSeasonRow): number {
  return row.fga + 0.44 * row.fta + row.assists + row.turnovers;
}

const boxFactors = [
  {
    key: 'shooting',
    label: 'Scoring efficiency',
    rate: (r: FullCourtPlayerSeasonRow, ppp: number) => r.points - ppp * (r.fga + 0.44 * r.fta),
    offense: 1,
    defense: 0,
  },
  {
    key: 'creation',
    label: 'Assists',
    rate: (r: FullCourtPlayerSeasonRow) => r.assists,
    offense: 0.3,
    defense: 0,
  },
  {
    key: 'security',
    label: 'Ball security',
    rate: (r: FullCourtPlayerSeasonRow, _ppp: number, turnoverRate: number) =>
      turnoverRate * offensiveInvolvement(r) - r.turnovers,
    offense: 0.85,
    defense: 0,
  },
  {
    key: 'second-chances',
    label: 'Offensive glass',
    rate: (r: FullCourtPlayerSeasonRow) => r.offRebounds,
    offense: 0.75,
    defense: 0,
  },
  {
    key: 'steals',
    label: 'Steals',
    rate: (r: FullCourtPlayerSeasonRow) => r.steals,
    offense: 0,
    defense: 2,
  },
  {
    key: 'blocks',
    label: 'Blocks',
    rate: (r: FullCourtPlayerSeasonRow) => r.blocks,
    offense: 0,
    defense: 1.8,
  },
  {
    key: 'defensive-glass',
    label: 'Defensive glass',
    rate: (r: FullCourtPlayerSeasonRow) => r.defRebounds,
    offense: 0,
    defense: 0.45,
  },
  {
    key: 'fouls',
    label: 'Foul avoidance',
    rate: (r: FullCourtPlayerSeasonRow) => -r.fouls,
    offense: 0,
    defense: 0.15,
  },
] as const;

function buildBoxProfile(rows: readonly FullCourtPlayerSeasonRow[], pointsPerPossession: number) {
  const eligible = rows.filter((row) => row.minutes > 0);
  const rotation = eligible.filter((row) => row.mpg >= 12);
  const baseline = rotation.length > 0 ? rotation : eligible;
  const turnoverRate =
    baseline.reduce((sum, row) => sum + row.turnovers, 0) /
    Math.max(
      1,
      baseline.reduce((sum, row) => sum + offensiveInvolvement(row), 0),
    );
  const floorPossessions = (row: FullCourtPlayerSeasonRow) =>
    row.minutes * ESTIMATED_POSSESSIONS_PER_MINUTE;
  const totalPossessions = baseline.reduce((sum, row) => sum + floorPossessions(row), 0);
  const distributions = boxFactors.map((factor) => {
    const rate = (row: FullCourtPlayerSeasonRow) =>
      factor.rate(row, pointsPerPossession, turnoverRate);
    return {
      ...factor,
      rate,
      average:
        (baseline.reduce((sum, row) => sum + rate(row), 0) * 100) / Math.max(1, totalPossessions),
      rates: baseline.map((row) => (rate(row) * 100) / floorPossessions(row)),
    };
  });

  return new Map(
    eligible.map((row) => {
      const exposure = floorPossessions(row);
      const reliability = exposure / (exposure + 500);
      let offense = 0;
      let defense = 0;
      const factors = distributions.map((factor) => {
        const rate = (factor.rate(row) * 100) / exposure;
        const delta = (rate - factor.average) * reliability;
        offense += factor.offense * delta;
        defense += factor.defense * delta;
        const rank = factor.rates.reduce(
          (sum, value) => sum + (value < rate ? 1 : value === rate ? 0.5 : 0),
          0,
        );
        return {
          key: factor.key,
          label: factor.label,
          percentile: tenth((rank * 100) / factor.rates.length),
        };
      });
      return [
        row.playerId,
        {
          offense: offense * OFFENSE_BOX_PRIOR_SCALE,
          defense: defense * DEFENSE_BOX_PRIOR_SCALE,
          factors,
        },
      ];
    }),
  );
}

/**
 * Estimates player impact from recorded box-score priors and a regularized
 * lineup-pair regression. Player values are not constrained to reconcile with
 * the team's net scoring margin; opponent and lineup context remain outside
 * individual values, and low-separation rotations lean on the box prior.
 */
export function buildFullCourtImpact(input: FullCourtImpactInput): FullCourtImpactSummary {
  const games = input.regularScores.flatMap((score) => {
    const { outcome } = score;
    const side = score.homeTeamId === input.userTeamId ? 'home' : 'away';
    if (
      (score.homeTeamId !== input.userTeamId && score.awayTeamId !== input.userTeamId) ||
      outcome.kind !== 'played' ||
      outcome.lineups?.side !== side ||
      outcome.lineups.pairs.length === 0
    )
      return [];
    const opponent = side === 'home' ? score.awayTeamId : score.homeTeamId;
    return [
      {
        opponent,
        pairs: outcome.lineups.pairs.map((pair) =>
          side === 'home'
            ? {
                players: pair.homePlayerIds,
                defenders: pair.awayPlayerIds,
                pointsFor: pair.homePoints,
                pointsAgainst: pair.awayPoints,
                offensivePossessions: pair.homePossessions,
                defensivePossessions: pair.awayPossessions,
              }
            : {
                players: pair.awayPlayerIds,
                defenders: pair.homePlayerIds,
                pointsFor: pair.awayPoints,
                pointsAgainst: pair.homePoints,
                offensivePossessions: pair.awayPossessions,
                defensivePossessions: pair.homePossessions,
              },
        ),
      },
    ];
  });
  if (games.length === 0) return { gamesRecorded: 0, pairsRecorded: 0, rows: [] };

  const pairs = games.flatMap((game) => game.pairs);
  const league = emptyMargin();
  for (const pair of pairs) addMargin(league, pair);
  const recordedPace = emptyMargin();
  for (const { outcome } of input.regularScores) {
    if (outcome.kind !== 'played' || outcome.achievementFacts === undefined) continue;
    addMargin(recordedPace, {
      pointsFor: outcome.homePoints,
      pointsAgainst: outcome.awayPoints,
      offensivePossessions: outcome.achievementFacts.possessions.home,
      defensivePossessions: outcome.achievementFacts.possessions.away,
    });
  }
  const baseline = possessions(recordedPace) > 0 ? recordedPace : league;
  const pointsPerPossession =
    (baseline.pointsFor + baseline.pointsAgainst) / Math.max(1, 2 * possessions(baseline));
  const box = buildBoxProfile(input.playerRows, pointsPerPossession);
  const playerRows = new Map(input.playerRows.map((row) => [row.playerId, row]));
  const playerIds = [...new Set(pairs.flatMap((pair) => pair.players))].sort();
  const opponents = [...new Set(games.map((game) => game.opponent))].sort();
  const offenseRows: RidgeRow[] = [];
  const defenseRows: RidgeRow[] = [];
  const totals = new Map<string, PlayerTotals>(
    playerIds.map((id, column) => [
      id,
      {
        column,
        sharedPossessions: new Map(),
        on: emptyMargin(),
        off: emptyMargin(),
        games: 0,
        form: [],
      },
    ]),
  );

  for (const game of games) {
    const gameTotal = emptyMargin();
    const onByPlayer = new Map<PlayerTotals, Margin>();
    const opponentColumn = playerIds.length + opponents.indexOf(game.opponent);
    for (const pair of game.pairs) {
      addMargin(gameTotal, pair);
      // Fit deviations from the box-score priors for both fives on each scoring side.
      const design = new Map<number, number>([
        [opponentColumn, -1],
        [playerIds.length + opponents.length, 1],
      ]);
      let offensePrior = 0;
      let defensePrior = 0;
      for (const id of pair.players) {
        const total = totals.get(id);
        if (total === undefined) continue;
        design.set(total.column, 1);
        for (const teammateId of pair.players) {
          if (teammateId === id) continue;
          total.sharedPossessions.set(
            teammateId,
            (total.sharedPossessions.get(teammateId) ?? 0) + possessions(pair),
          );
        }
        const profile = box.get(id);
        offensePrior += profile?.offense ?? 0;
        defensePrior += profile?.defense ?? 0;
        const on = onByPlayer.get(total) ?? emptyMargin();
        addMargin(on, pair);
        onByPlayer.set(total, on);
      }
      for (const id of pair.defenders) {
        const profile = box.get(id);
        offensePrior -= profile?.defense ?? 0;
        defensePrior -= profile?.offense ?? 0;
      }
      if (pair.offensivePossessions > 0) {
        offenseRows.push({
          columns: design,
          weight: pair.offensivePossessions,
          value:
            100 * (pair.pointsFor / pair.offensivePossessions - pointsPerPossession) - offensePrior,
        });
      }
      if (pair.defensivePossessions > 0) {
        defenseRows.push({
          columns: design,
          weight: pair.defensivePossessions,
          value:
            100 * (pointsPerPossession - pair.pointsAgainst / pair.defensivePossessions) -
            defensePrior,
        });
      }
    }
    for (const [total, on] of onByPlayer) {
      total.games += 1;
      addMargin(total.on, on);
      addMargin(total.off, {
        pointsFor: gameTotal.pointsFor - on.pointsFor,
        pointsAgainst: gameTotal.pointsAgainst - on.pointsAgainst,
        offensivePossessions: gameTotal.offensivePossessions - on.offensivePossessions,
        defensivePossessions: gameTotal.defensivePossessions - on.defensivePossessions,
      });
      const net = netRating(on);
      if (net !== null) total.form.push(tenth(net));
    }
  }

  const penalties = [
    ...playerIds.map(() => PLAYER_PENALTY),
    ...opponents.map(() => OPPONENT_PENALTY),
    0,
  ];
  const offenseFit = fitRidge(offenseRows, penalties).coefficients;
  const teammateSeparation = Array.from(totals.values(), (total) => {
    const exposure = possessions(total.on);
    let separation = exposure;
    for (const [teammateId, shared] of total.sharedPossessions) {
      const teammate = totals.get(teammateId);
      if (teammate !== undefined) {
        separation = Math.min(
          separation,
          Math.max(0, exposure + possessions(teammate.on) - 2 * shared),
        );
      }
    }
    return separation;
  });
  const independentPossessions = Array.from(totals.values(), (total, column) => {
    const exposure = possessions(total.on);
    return Math.min(exposure, possessions(total.off), teammateSeparation[column] ?? exposure);
  });
  const defensePenalties = penalties.map((penalty, column) => {
    const support = independentPossessions[column];
    return support === undefined
      ? penalty
      : DEFENSE_PENALTY_SCALE *
          penalty *
          Math.max(1, penalty / Math.max(FULL_COURT_IMPACT_MIN_POSSESSIONS, support));
  });
  const defenseFit = fitRidge(defenseRows, defensePenalties).coefficients;
  const rows = Array.from(totals, ([id, total]): FullCourtImpactRow => {
    const profile = box.get(id);
    const { column } = total;
    const rawOffense =
      IMPACT_CALIBRATION_SCALE * ((profile?.offense ?? 0) + (offenseFit[column] ?? 0));
    const rawDefense =
      IMPACT_CALIBRATION_SCALE * ((profile?.defense ?? 0) + (defenseFit[column] ?? 0));
    const offense = tenth(rawOffense);
    const defense = tenth(rawDefense);
    const onNet = netRating(total.on);
    const offNet = netRating(total.off);
    const exposure = possessions(total.on);
    const offExposure = possessions(total.off);
    const support = Math.max(0, independentPossessions[column] ?? 0);
    const sampleMet = support >= FULL_COURT_IMPACT_MIN_POSSESSIONS;
    const inseparable =
      exposure >= FULL_COURT_IMPACT_MIN_POSSESSIONS &&
      (teammateSeparation[column] ?? exposure) < FULL_COURT_IMPACT_MIN_POSSESSIONS;
    const rawIndex = rawOffense + rawDefense;
    return {
      player: { playerId: id, displayName: playerRows.get(id)?.displayName ?? id },
      games: total.games,
      possessions: Math.round(exposure),
      offPossessions: Math.round(offExposure),
      independentPossessions: Math.round(support),
      sampleMet,
      inseparable,
      index: tenth(rawIndex),
      offense,
      defense,
      seasonValue: Math.round((rawIndex * exposure) / 100) || 0,
      onOff: onNet === null || offNet === null ? null : tenth(onNet - offNet),
      factors: profile?.factors ?? [],
      form: total.form,
    };
  });
  rows.sort(
    (left, right) =>
      right.index - left.index ||
      right.seasonValue - left.seasonValue ||
      left.player.playerId.localeCompare(right.player.playerId),
  );
  return { gamesRecorded: games.length, pairsRecorded: pairs.length, rows };
}
