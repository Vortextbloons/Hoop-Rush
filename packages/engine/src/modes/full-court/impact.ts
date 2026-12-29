import type { FullCourtSeasonScore } from '@hoop-rush/data-contracts';
import type { FullCourtPlayerSeasonRow } from './awards.ts';
import type { FullCourtReportedPlayer } from './report.ts';
import { fitRidge, type RidgeRow } from './impact-regression.ts';

export const FULL_COURT_IMPACT_MIN_POSSESSIONS = 300;
const IMPACT_CALIBRATION_SCALE = 0.9;
const ESTIMATED_POSSESSIONS_PER_MINUTE = 2;
const EXPECTED_EFFICIENCY_PRIOR_TSA = 300;

export type FullCourtImpactModelKey = 'epm' | 'lebron' | 'darko';

export interface FullCourtImpactComponent {
  readonly key: FullCourtImpactModelKey;
  readonly label: 'EPM' | 'LEBRON' | 'DARKO';
  readonly description: string;
  /** Estimated points of net impact per 100 possessions. */
  readonly index: number;
  readonly offense: number;
  readonly defense: number;
}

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
  /** Estimated points of net impact per 100 possessions (average of EPM, LEBRON, and DARKO). */
  readonly index: number;
  readonly offense: number;
  readonly defense: number;
  readonly components: readonly FullCourtImpactComponent[];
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

interface BoxStatsLike {
  readonly playerId: string;
  readonly positions: readonly string[];
  readonly minutes: number;
  readonly mpg: number;
  readonly points: number;
  readonly fga: number;
  readonly fta: number;
  readonly tpm: number;
  readonly tpa: number;
  readonly assists: number;
  readonly turnovers: number;
  readonly offRebounds: number;
  readonly defRebounds: number;
  readonly steals: number;
  readonly blocks: number;
  readonly fouls: number;
}

interface ImpactPillarConfig {
  readonly key: FullCourtImpactModelKey;
  readonly label: 'EPM' | 'LEBRON' | 'DARKO';
  readonly description: string;
  readonly playerPenalty: number;
  readonly opponentPenalty: number;
  readonly defensePenaltyScale: number;
  readonly priorPossessions: number;
  readonly offensePriorScale: number;
  readonly defensePriorScale: number;
  readonly spacingWeight: number;
  readonly offenseDecayTau?: number;
  readonly defenseDecayTau?: number;
  readonly boxDecayTau?: number;
  readonly offenseLuckBlend?: number;
  readonly defenseLuckBlend?: number;
  readonly roleAdjusted?: boolean;
  readonly bayesianOffenseShrink?: boolean;
}

const IMPACT_PILLARS: readonly ImpactPillarConfig[] = [
  {
    key: 'epm',
    label: 'EPM',
    description: 'Box & spacing-stabilized RAPM',
    playerPenalty: 2600,
    opponentPenalty: 12000,
    defensePenaltyScale: 1.5,
    priorPossessions: 500,
    offensePriorScale: 0.72,
    defensePriorScale: 1.28,
    spacingWeight: 0.35,
  },
  {
    key: 'lebron',
    label: 'LEBRON',
    description: 'Luck-adjusted RAPM, role priors',
    playerPenalty: 2500,
    opponentPenalty: 12000,
    defensePenaltyScale: 1.6,
    priorPossessions: 450,
    offensePriorScale: 0.7,
    defensePriorScale: 1.32,
    spacingWeight: 0.2,
    offenseLuckBlend: 0.15,
    defenseLuckBlend: 0.25,
    roleAdjusted: true,
  },
  {
    key: 'darko',
    label: 'DARKO',
    description: 'Recency-weighted projection',
    playerPenalty: 2700,
    opponentPenalty: 12500,
    defensePenaltyScale: 1.6,
    priorPossessions: 520,
    offensePriorScale: 0.7,
    defensePriorScale: 1.3,
    spacingWeight: 0.15,
    offenseDecayTau: 70,
    defenseDecayTau: 110,
    boxDecayTau: 60,
    bayesianOffenseShrink: true,
  },
] as const;

interface PairObservation {
  readonly players: readonly string[];
  readonly defenders: readonly string[];
  readonly pointsFor: number;
  readonly pointsAgainst: number;
  readonly offensivePossessions: number;
  readonly defensivePossessions: number;
  readonly fgaFor: number;
  readonly ftaFor: number;
  readonly fgaAgainst: number;
  readonly ftaAgainst: number;
}

interface GameObservation {
  readonly slot: number;
  readonly opponent: string;
  readonly pairs: readonly PairObservation[];
}

function offensiveInvolvement(row: BoxStatsLike): number {
  return row.fga + 0.44 * row.fta + row.assists + row.turnovers;
}

function trueShootingAttempts(row: { readonly fga: number; readonly fta: number }): number {
  return row.fga + 0.44 * row.fta;
}

const boxFactors = [
  {
    key: 'shooting',
    label: 'Scoring efficiency',
    rate: (r: BoxStatsLike, ppp: number) => r.points - ppp * trueShootingAttempts(r),
    offense: 1,
    defense: 0,
  },
  {
    key: 'creation',
    label: 'Assists',
    rate: (r: BoxStatsLike) => r.assists,
    offense: 0.3,
    defense: 0,
  },
  {
    key: 'security',
    label: 'Ball security',
    rate: (r: BoxStatsLike, _ppp: number, turnoverRate: number) =>
      turnoverRate * offensiveInvolvement(r) - r.turnovers,
    offense: 0.85,
    defense: 0,
  },
  {
    key: 'second-chances',
    label: 'Offensive glass',
    rate: (r: BoxStatsLike) => r.offRebounds,
    offense: 0.75,
    defense: 0,
  },
  {
    key: 'steals',
    label: 'Steals',
    rate: (r: BoxStatsLike) => r.steals,
    offense: 0,
    defense: 2,
  },
  {
    key: 'blocks',
    label: 'Blocks',
    rate: (r: BoxStatsLike) => r.blocks,
    offense: 0,
    defense: 1.8,
  },
  {
    key: 'defensive-glass',
    label: 'Defensive glass',
    rate: (r: BoxStatsLike) => r.defRebounds,
    offense: 0,
    defense: 0.45,
  },
  {
    key: 'fouls',
    label: 'Foul avoidance',
    rate: (r: BoxStatsLike) => -r.fouls,
    offense: 0,
    defense: 0.15,
  },
] as const;

function buildBoxPercentiles(
  rows: readonly BoxStatsLike[],
  pointsPerPossession: number,
): Map<string, readonly FullCourtImpactFactor[]> {
  const eligible = rows.filter((row) => row.minutes > 0);
  const rotation = eligible.filter((row) => row.mpg >= 12);
  const baseline = rotation.length > 0 ? rotation : eligible;
  const turnoverRate =
    baseline.reduce((sum, row) => sum + row.turnovers, 0) /
    Math.max(
      1,
      baseline.reduce((sum, row) => sum + offensiveInvolvement(row), 0),
    );
  const floorPossessions = (row: BoxStatsLike) => row.minutes * ESTIMATED_POSSESSIONS_PER_MINUTE;
  const distributions = boxFactors.map((factor) => {
    const rate = (row: BoxStatsLike) => factor.rate(row, pointsPerPossession, turnoverRate);
    return {
      key: factor.key,
      label: factor.label,
      rate,
      rates: baseline.map((row) => (rate(row) * 100) / floorPossessions(row)),
    };
  });

  return new Map(
    eligible.map((row) => {
      const exposure = floorPossessions(row);
      const factors = distributions.map((factor) => {
        const rate = (factor.rate(row) * 100) / exposure;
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
      return [row.playerId, factors];
    }),
  );
}

function buildDecayedBoxRows(
  scores: readonly FullCourtSeasonScore[],
  playerRows: readonly FullCourtPlayerSeasonRow[],
  maxSlot: number,
  tau: number,
): BoxStatsLike[] {
  const metadata = new Map(playerRows.map((row) => [row.playerId, row]));
  const totals = new Map<
    string,
    {
      playerId: string;
      positions: readonly string[];
      minutes: number;
      weightSum: number;
      points: number;
      fga: number;
      fta: number;
      tpm: number;
      tpa: number;
      assists: number;
      turnovers: number;
      offRebounds: number;
      defRebounds: number;
      steals: number;
      blocks: number;
      fouls: number;
    }
  >();
  let foundPerGame = false;
  for (const score of scores) {
    if (score.outcome.kind !== 'played' || score.outcome.playerStats === undefined) continue;
    foundPerGame = true;
    const weight = Math.exp(-Math.max(0, maxSlot - score.slot) / tau);
    for (const side of ['home', 'away'] as const) {
      for (const line of score.outcome.playerStats[side]) {
        let entry = totals.get(line.playerId);
        if (entry === undefined) {
          entry = {
            playerId: line.playerId,
            positions: metadata.get(line.playerId)?.positions ?? [],
            minutes: 0,
            weightSum: 0,
            points: 0,
            fga: 0,
            fta: 0,
            tpm: 0,
            tpa: 0,
            assists: 0,
            turnovers: 0,
            offRebounds: 0,
            defRebounds: 0,
            steals: 0,
            blocks: 0,
            fouls: 0,
          };
          totals.set(line.playerId, entry);
        }
        entry.minutes += weight * (line.seconds / 60);
        entry.weightSum += weight;
        entry.points += weight * line.points;
        entry.fga += weight * line.fga;
        entry.fta += weight * line.fta;
        entry.tpm += weight * line.tpm;
        entry.tpa += weight * line.tpa;
        entry.assists += weight * line.assists;
        entry.turnovers += weight * line.turnovers;
        entry.offRebounds += weight * line.offRebounds;
        entry.defRebounds += weight * line.defRebounds;
        entry.steals += weight * line.steals;
        entry.blocks += weight * line.blocks;
        entry.fouls += weight * line.fouls;
      }
    }
  }
  if (!foundPerGame) return [...playerRows];
  return Array.from(totals.values(), (entry) => ({
    ...entry,
    mpg: entry.weightSum > 0 ? entry.minutes / entry.weightSum : 0,
  }));
}

function buildPillarBoxPrior(
  rows: readonly BoxStatsLike[],
  pointsPerPossession: number,
  config: ImpactPillarConfig,
): Map<string, { readonly offense: number; readonly defense: number }> {
  const eligible = rows.filter((row) => row.minutes > 0);
  const rotation = eligible.filter((row) => row.mpg >= 12);
  const baseline = rotation.length > 0 ? rotation : eligible;
  const floorPossessions = (row: BoxStatsLike) => row.minutes * ESTIMATED_POSSESSIONS_PER_MINUTE;
  const totalPossessions = Math.max(
    1,
    baseline.reduce((sum, row) => sum + floorPossessions(row), 0),
  );
  const turnoverRate =
    baseline.reduce((sum, row) => sum + row.turnovers, 0) /
    Math.max(
      1,
      baseline.reduce((sum, row) => sum + offensiveInvolvement(row), 0),
    );
  const priorFactors = [
    ...boxFactors,
    {
      key: 'spacing',
      label: 'Three-point spacing',
      rate: (r: BoxStatsLike) => r.tpm,
      offense: config.spacingWeight,
      defense: 0,
    },
  ];
  const averages = priorFactors.map(
    (factor) =>
      (baseline.reduce((sum, row) => sum + factor.rate(row, pointsPerPossession, turnoverRate), 0) *
        100) /
      totalPossessions,
  );

  return new Map(
    eligible.map((row) => {
      const exposure = floorPossessions(row);
      const reliability = exposure / (exposure + config.priorPossessions);
      let offRole = { spacing: 1, creation: 1, security: 1, oreb: 1 };
      let defRole = { steals: 1, blocks: 1, dreb: 1, fouls: 1 };
      if (config.roleAdjusted === true) {
        const assistShare = row.assists / Math.max(1, offensiveInvolvement(row));
        const threeShare = row.tpa / Math.max(1, row.fga);
        const isBig =
          row.positions.some((position) => position === 'C' || position === 'PF') ||
          row.blocks + 0.25 * row.defRebounds > row.steals * 1.4;
        offRole = {
          spacing: 0.9 + Math.min(0.25, threeShare * 0.5),
          creation: 0.95 + Math.min(0.2, assistShare * 0.4),
          security: 0.95 + Math.min(0.2, assistShare * 0.4),
          oreb: isBig ? 1.1 : 0.92,
        };
        defRole = {
          steals: isBig ? 0.85 : 1.12,
          blocks: isBig ? 1.2 : 0.8,
          dreb: isBig ? 1.15 : 0.88,
          fouls: isBig ? 1.15 : 0.92,
        };
      }
      let offense = 0;
      let defense = 0;
      for (let index = 0; index < priorFactors.length; index += 1) {
        const factor = priorFactors[index];
        if (factor === undefined) continue;
        const rate = (factor.rate(row, pointsPerPossession, turnoverRate) * 100) / exposure;
        const delta = (rate - (averages[index] ?? 0)) * reliability;
        let offMul = 1;
        let defMul = 1;
        if (factor.key === 'spacing') offMul = offRole.spacing;
        else if (factor.key === 'creation') offMul = offRole.creation;
        else if (factor.key === 'security') offMul = offRole.security;
        else if (factor.key === 'second-chances') offMul = offRole.oreb;
        else if (factor.key === 'steals') defMul = defRole.steals;
        else if (factor.key === 'blocks') defMul = defRole.blocks;
        else if (factor.key === 'defensive-glass') defMul = defRole.dreb;
        else if (factor.key === 'fouls') defMul = defRole.fouls;
        offense += factor.offense * offMul * delta;
        defense += factor.defense * defMul * delta;
      }
      return [
        row.playerId,
        {
          offense: offense * config.offensePriorScale,
          defense: defense * config.defensePriorScale,
        },
      ];
    }),
  );
}

function unitExpectedPointsPerTsa(
  playerIds: readonly string[],
  expectedByPlayer: ReadonlyMap<string, number>,
  usageByPlayer: ReadonlyMap<string, number>,
  fallback: number,
): number {
  let numerator = 0;
  let denominator = 0;
  for (const id of playerIds) {
    const efficiency = expectedByPlayer.get(id);
    if (efficiency === undefined) continue;
    const weight = usageByPlayer.get(id) ?? 0.1;
    numerator += efficiency * weight;
    denominator += weight;
  }
  return denominator > 0 ? numerator / denominator : fallback;
}

function fitImpactPillar(input: {
  readonly config: ImpactPillarConfig;
  readonly games: readonly GameObservation[];
  readonly maxSlot: number;
  readonly playerIds: readonly string[];
  readonly opponents: readonly string[];
  readonly totals: ReadonlyMap<string, PlayerTotals>;
  readonly box: ReadonlyMap<string, { readonly offense: number; readonly defense: number }>;
  readonly pointsPerPossession: number;
  readonly pointsPerTsa: number;
  readonly expectedByPlayer: ReadonlyMap<string, number>;
  readonly usageByPlayer: ReadonlyMap<string, number>;
  readonly independentPossessions: readonly number[];
}): Map<string, { readonly offense: number; readonly defense: number }> {
  const {
    config,
    games,
    maxSlot,
    playerIds,
    opponents,
    totals,
    box,
    pointsPerPossession,
    pointsPerTsa,
    expectedByPlayer,
    usageByPlayer,
    independentPossessions,
  } = input;
  const offenseRows: RidgeRow[] = [];
  const defenseRows: RidgeRow[] = [];
  const interceptColumn = playerIds.length + opponents.length;

  for (const game of games) {
    const opponentColumn = playerIds.length + opponents.indexOf(game.opponent);
    const offenseWeight =
      config.offenseDecayTau === undefined
        ? 1
        : Math.exp(-Math.max(0, maxSlot - game.slot) / config.offenseDecayTau);
    const defenseWeight =
      config.defenseDecayTau === undefined
        ? 1
        : Math.exp(-Math.max(0, maxSlot - game.slot) / config.defenseDecayTau);
    for (const pair of game.pairs) {
      // Fit deviations from the pillar's box-score priors for both fives on each scoring side.
      const design = new Map<number, number>([
        [opponentColumn, -1],
        [interceptColumn, 1],
      ]);
      let offensePrior = 0;
      let defensePrior = 0;
      for (const id of pair.players) {
        const total = totals.get(id);
        if (total !== undefined) design.set(total.column, 1);
        const profile = box.get(id);
        offensePrior += profile?.offense ?? 0;
        defensePrior += profile?.defense ?? 0;
      }
      for (const id of pair.defenders) {
        const profile = box.get(id);
        offensePrior -= profile?.defense ?? 0;
        defensePrior -= profile?.offense ?? 0;
      }
      if (pair.offensivePossessions > 0) {
        let pointsFor = pair.pointsFor;
        const shotVolume = pair.fgaFor + 0.44 * pair.ftaFor;
        if (config.offenseLuckBlend !== undefined && shotVolume > 0) {
          const expectedEfficiency = unitExpectedPointsPerTsa(
            pair.players,
            expectedByPlayer,
            usageByPlayer,
            pointsPerTsa,
          );
          pointsFor =
            (1 - config.offenseLuckBlend) * pair.pointsFor +
            config.offenseLuckBlend * (shotVolume * expectedEfficiency);
        }
        offenseRows.push({
          columns: design,
          weight: pair.offensivePossessions * offenseWeight,
          value: 100 * (pointsFor / pair.offensivePossessions - pointsPerPossession) - offensePrior,
        });
      }
      if (pair.defensivePossessions > 0) {
        let pointsAgainst = pair.pointsAgainst;
        const shotVolume = pair.fgaAgainst + 0.44 * pair.ftaAgainst;
        if (config.defenseLuckBlend !== undefined && shotVolume > 0) {
          const expectedEfficiency = unitExpectedPointsPerTsa(
            pair.defenders,
            expectedByPlayer,
            usageByPlayer,
            pointsPerTsa,
          );
          pointsAgainst =
            (1 - config.defenseLuckBlend) * pair.pointsAgainst +
            config.defenseLuckBlend * (shotVolume * expectedEfficiency);
        }
        defenseRows.push({
          columns: design,
          weight: pair.defensivePossessions * defenseWeight,
          value:
            100 * (pointsPerPossession - pointsAgainst / pair.defensivePossessions) - defensePrior,
        });
      }
    }
  }

  const basePenalties = [
    ...playerIds.map(() => config.playerPenalty),
    ...opponents.map(() => config.opponentPenalty),
    0,
  ];
  const offensePenalties = basePenalties.map((penalty, column) => {
    if (config.bayesianOffenseShrink !== true || column >= playerIds.length) return penalty;
    const support = independentPossessions[column] ?? 0;
    return (
      penalty *
      Math.max(
        1,
        (3 * FULL_COURT_IMPACT_MIN_POSSESSIONS) /
          Math.max(FULL_COURT_IMPACT_MIN_POSSESSIONS, support),
      )
    );
  });
  const defensePenalties = basePenalties.map((penalty, column) => {
    if (column >= playerIds.length) return penalty;
    const support = independentPossessions[column] ?? 0;
    return (
      config.defensePenaltyScale *
      penalty *
      Math.max(1, config.playerPenalty / Math.max(FULL_COURT_IMPACT_MIN_POSSESSIONS, support))
    );
  });

  const offenseFit = fitRidge(offenseRows, offensePenalties).coefficients;
  const defenseFit = fitRidge(defenseRows, defensePenalties).coefficients;

  return new Map(
    Array.from(totals, ([id, total]) => {
      const profile = box.get(id);
      const { column } = total;
      return [
        id,
        {
          offense: IMPACT_CALIBRATION_SCALE * ((profile?.offense ?? 0) + (offenseFit[column] ?? 0)),
          defense: IMPACT_CALIBRATION_SCALE * ((profile?.defense ?? 0) + (defenseFit[column] ?? 0)),
        },
      ];
    }),
  );
}

/**
 * Estimates player impact by averaging three complementary models over recorded
 * lineup pairs and box scores: EPM (box/spacing-stabilized RAPM), LEBRON
 * (luck-adjusted RAPM with role-adjusted priors), and DARKO (recency-weighted
 * Bayesian projection). Player values are not constrained to reconcile with the
 * team's net scoring margin; opponent and lineup context remain outside
 * individual values, and low-separation rotations lean on their box priors.
 */
export function buildFullCourtImpact(input: FullCourtImpactInput): FullCourtImpactSummary {
  const games: GameObservation[] = input.regularScores.flatMap((score) => {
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
        slot: score.slot,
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
                fgaFor: pair.homeFga,
                ftaFor: pair.homeFta,
                fgaAgainst: pair.awayFga,
                ftaAgainst: pair.awayFta,
              }
            : {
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
  if (games.length === 0) return { gamesRecorded: 0, pairsRecorded: 0, rows: [] };

  const pairs = games.flatMap((game) => game.pairs);
  const maxSlot = games.reduce((latest, game) => Math.max(latest, game.slot), 0);
  const league = emptyMargin();
  let totalShotVolume = 0;
  let totalShotPoints = 0;
  for (const pair of pairs) {
    addMargin(league, pair);
    totalShotVolume += pair.fgaFor + 0.44 * pair.ftaFor + pair.fgaAgainst + 0.44 * pair.ftaAgainst;
    totalShotPoints += pair.pointsFor + pair.pointsAgainst;
  }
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
  const pointsPerTsa =
    totalShotVolume > 0 ? totalShotPoints / totalShotVolume : pointsPerPossession;

  const percentiles = buildBoxPercentiles(input.playerRows, pointsPerPossession);
  const expectedByPlayer = new Map(
    input.playerRows.map((row) => {
      const volume = trueShootingAttempts(row);
      return [
        row.playerId,
        (row.points + EXPECTED_EFFICIENCY_PRIOR_TSA * pointsPerTsa) /
          (volume + EXPECTED_EFFICIENCY_PRIOR_TSA),
      ];
    }),
  );
  const usageByPlayer = new Map(
    input.playerRows.map((row) => [
      row.playerId,
      row.minutes > 0 ? Math.max(0.1, trueShootingAttempts(row) / row.minutes) : 0.1,
    ]),
  );

  const playerRows = new Map(input.playerRows.map((row) => [row.playerId, row]));
  const playerIds = [...new Set(pairs.flatMap((pair) => pair.players))].sort();
  const opponents = [...new Set(games.map((game) => game.opponent))].sort();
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
    for (const pair of game.pairs) {
      addMargin(gameTotal, pair);
      for (const id of pair.players) {
        const total = totals.get(id);
        if (total === undefined) continue;
        for (const teammateId of pair.players) {
          if (teammateId === id) continue;
          total.sharedPossessions.set(
            teammateId,
            (total.sharedPossessions.get(teammateId) ?? 0) + possessions(pair),
          );
        }
        const on = onByPlayer.get(total) ?? emptyMargin();
        addMargin(on, pair);
        onByPlayer.set(total, on);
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

  const pillarFits = IMPACT_PILLARS.map((config) => {
    const boxRows =
      config.boxDecayTau === undefined
        ? input.playerRows
        : buildDecayedBoxRows(input.regularScores, input.playerRows, maxSlot, config.boxDecayTau);
    const box = buildPillarBoxPrior(boxRows, pointsPerPossession, config);
    return {
      config,
      estimates: fitImpactPillar({
        config,
        games,
        maxSlot,
        playerIds,
        opponents,
        totals,
        box,
        pointsPerPossession,
        pointsPerTsa,
        expectedByPlayer,
        usageByPlayer,
        independentPossessions,
      }),
    };
  });

  const rows = Array.from(totals, ([id, total]): FullCourtImpactRow => {
    const { column } = total;
    const components: FullCourtImpactComponent[] = pillarFits.map(({ config, estimates }) => {
      const estimate = estimates.get(id) ?? { offense: 0, defense: 0 };
      const offense = tenth(estimate.offense);
      const defense = tenth(estimate.defense);
      return {
        key: config.key,
        label: config.label,
        description: config.description,
        index: tenth(estimate.offense + estimate.defense),
        offense,
        defense,
      };
    });
    const rawOffense =
      pillarFits.reduce((sum, { estimates }) => sum + (estimates.get(id)?.offense ?? 0), 0) /
      pillarFits.length;
    const rawDefense =
      pillarFits.reduce((sum, { estimates }) => sum + (estimates.get(id)?.defense ?? 0), 0) /
      pillarFits.length;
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
      components,
      seasonValue: Math.round((rawIndex * exposure) / 100) || 0,
      onOff: onNet === null || offNet === null ? null : tenth(onNet - offNet),
      factors: percentiles.get(id) ?? [],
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
