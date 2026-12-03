import {
  DEFAULT_ERA_SIM_PROFILE,
  buildSimulationPlayer,
  seedFromString,
} from '@hoop-rush/test-fixtures';
import {
  buildFullCourtGameLineups,
  buildFullCourtImpact,
  buildFullCourtPlayerSeasonStats,
  createEngineContext,
  simulateRecordedFullCourtGame,
  type FullCourtImpactRow,
} from '@hoop-rush/engine';
import {
  fullCourtSeasonScoreSchema,
  playerIdSchema,
  seedSchema,
  type FullCourtSeasonScore,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { makeReport, type CliReport } from '../report.ts';

/**
 * Deterministic counterfactual harness: archetype teams play a uniform league,
 * then their lead player is swapped for a league-average player. The impact
 * index should move with the team's actual net rating.
 */

type Ratings = SimulationPlayer['ratings'];
type Tendencies = SimulationPlayer['tendencies'];

interface Archetype {
  readonly id: string;
  readonly label: string;
  readonly usage: number;
  readonly ratings: Partial<Ratings>;
  readonly tendencies?: Partial<Tendencies>;
  readonly anchors?: Readonly<Record<string, number>>;
}

const ARCHETYPES: readonly Archetype[] = [
  {
    id: 'volume',
    label: 'Volume scorer',
    usage: 32,
    ratings: {
      insideScoring: 86,
      closeShot: 84,
      midrange: 82,
      threePoint: 78,
      freeThrow: 80,
      ballHandling: 70,
      passing: 58,
      perimeterDefense: 56,
      interiorDefense: 54,
      defensiveIq: 58,
    },
    anchors: { pointsPerGame: 26, assistsPerGame: 3, turnoversPerGame: 3.4 },
  },
  {
    id: 'playmaker',
    label: 'Low-usage playmaker',
    usage: 17,
    ratings: {
      insideScoring: 64,
      midrange: 70,
      threePoint: 74,
      ballHandling: 88,
      passing: 92,
      offensiveIq: 90,
      perimeterDefense: 80,
      interiorDefense: 72,
      defensiveIq: 84,
    },
    tendencies: { passRate: 68, shotRate: 30, turnoverRate: 10 },
    anchors: { pointsPerGame: 12, assistsPerGame: 11, turnoversPerGame: 2 },
  },
  {
    id: 'two-way',
    label: 'Two-way wing',
    usage: 21,
    ratings: {
      insideScoring: 76,
      midrange: 76,
      threePoint: 76,
      ballHandling: 74,
      passing: 76,
      offensiveIq: 78,
      perimeterDefense: 86,
      interiorDefense: 82,
      defensiveIq: 86,
      steal: 80,
      block: 72,
    },
    anchors: {
      pointsPerGame: 18,
      assistsPerGame: 5,
      stealsPerGame: 1.8,
      blocksPerGame: 1.2,
    },
  },
  {
    id: 'pure-scorer',
    label: 'Pure scorer',
    usage: 35,
    ratings: {
      insideScoring: 90,
      closeShot: 88,
      midrange: 86,
      threePoint: 80,
      ballHandling: 72,
      passing: 52,
      offensiveIq: 62,
      perimeterDefense: 48,
      interiorDefense: 48,
      defensiveIq: 52,
    },
    anchors: {
      pointsPerGame: 28,
      assistsPerGame: 2,
      turnoversPerGame: 3.5,
      fieldGoalAttemptsPerGame: 23,
    },
  },
  {
    id: 'anchor',
    label: 'Defensive anchor',
    usage: 12,
    ratings: {
      insideScoring: 58,
      midrange: 56,
      threePoint: 50,
      ballHandling: 50,
      passing: 56,
      offensiveIq: 64,
      perimeterDefense: 82,
      interiorDefense: 94,
      defensiveIq: 92,
      block: 94,
      defensiveRebound: 92,
    },
    anchors: {
      pointsPerGame: 8,
      assistsPerGame: 1,
      blocksPerGame: 3,
      reboundsPerGame: 10,
    },
  },
  {
    id: 'distributor',
    label: 'Pure distributor',
    usage: 14,
    ratings: {
      insideScoring: 56,
      midrange: 64,
      threePoint: 70,
      freeThrow: 74,
      ballHandling: 90,
      passing: 94,
      offensiveIq: 92,
      perimeterDefense: 70,
      interiorDefense: 62,
      defensiveIq: 72,
    },
    tendencies: { passRate: 72, shotRate: 26, turnoverRate: 9 },
    anchors: { pointsPerGame: 10, assistsPerGame: 13, turnoversPerGame: 2 },
  },
];

const FLAT_RATING = 72;
const ctx = createEngineContext();

function buildPlayer(prefix: string, index: number, archetype?: Archetype): SimulationPlayer {
  const base = buildSimulationPlayer();
  const ratings = Object.fromEntries(
    Object.keys(base.ratings).map((key) => [
      key,
      archetype?.ratings[key as keyof Ratings] ?? FLAT_RATING,
    ]),
  ) as Ratings;
  return buildSimulationPlayer({
    playerId: playerIdSchema.parse(`${prefix}-${String(index)}`),
    displayName: `${prefix} ${String(index)}`,
    positions: [(['PG', 'SG', 'SF', 'PF', 'C'] as const)[index % 5] ?? 'PG'],
    ratings,
    tendencies: {
      ...base.tendencies,
      usageRate: archetype?.usage ?? base.tendencies.usageRate,
      ...(archetype?.tendencies ?? {}),
    },
    anchors: {
      gamesPlayed: 70,
      minutesPerGame: 30,
      pointsPerGame: 14,
      reboundsPerGame: 5,
      offensiveReboundsPerGame: 1.2,
      defensiveReboundsPerGame: 3.8,
      assistsPerGame: 3,
      stealsPerGame: 0.9,
      blocksPerGame: 0.5,
      turnoversPerGame: 1.8,
      fieldGoalPct: 0.47,
      threePointPct: 0.34,
      freeThrowPct: 0.75,
      threePointAttemptRate: 0.28,
      freeThrowAttemptRate: 0.26,
      ...(archetype?.anchors ?? {}),
    },
  });
}

function roster(prefix: string, archetype?: Archetype): SimulationPlayer[] {
  return Array.from({ length: 8 }, (_, index) =>
    buildPlayer(prefix, index, index === 0 ? archetype : undefined),
  );
}

interface RunResult {
  readonly scores: FullCourtSeasonScore[];
  readonly rows: readonly FullCourtImpactRow[];
  readonly netRating: number;
}

function runTeam(teamId: string, archetype: Archetype | undefined, games: number): RunResult {
  const home = roster(teamId, archetype);
  const away = roster('flat-league');
  const scores: FullCourtSeasonScore[] = [];
  let pointsFor = 0;
  let pointsAgainst = 0;
  let possessions = 0;
  for (let game = 1; game <= games; game += 1) {
    const gameId = `impact-${teamId}-${String(game)}`;
    const { result, tape } = simulateRecordedFullCourtGame(
      {
        schemaVersion: 1,
        seed: seedSchema.parse(seedFromString(gameId)),
        gameNumber: game,
        dataVersion: 'impact-v1',
        profile: DEFAULT_ERA_SIM_PROFILE,
        home: { teamId, displayName: teamId, roster: home },
        away: { teamId: 'flat-league', displayName: 'Flat league', roster: away },
      },
      ctx,
    );
    const lineups = buildFullCourtGameLineups({
      kind: 'played',
      gameId,
      userSide: 'home',
      result,
      tape,
    });
    const score = fullCourtSeasonScoreSchema.parse({
      gameId,
      slot: game,
      homeTeamId: teamId,
      awayTeamId: 'flat-league',
      outcome: {
        kind: 'played',
        homePoints: result.home.box.points,
        awayPoints: result.away.box.points,
        lineups,
      },
    });
    scores.push(score);
    pointsFor += result.home.box.points;
    pointsAgainst += result.away.box.points;
    for (const pair of lineups.pairs) possessions += pair.homePossessions;
  }
  const playerRows = buildFullCourtPlayerSeasonStats({
    teams: [
      { teamId, displayName: teamId, roster: home },
      { teamId: 'flat-league', displayName: 'Flat league', roster: away },
    ],
    scores,
  });
  const impact = buildFullCourtImpact({ userTeamId: teamId, regularScores: scores, playerRows });
  return {
    scores,
    rows: impact.rows,
    netRating: possessions > 0 ? ((pointsFor - pointsAgainst) * 100) / possessions : 0,
  };
}

interface DeltaPair {
  readonly base: FullCourtImpactRow;
  readonly swapped: FullCourtImpactRow;
  readonly netDelta: number;
}

/**
 * Fit the blend to counterfactual deltas, not to raw scores: replacing a
 * player should move the index with the team's observed net rating. A prior
 * toward the conceptual weights keeps a three-archetype sample from producing
 * a degenerate one-component answer.
 */
function tunedWeights(pairs: readonly DeltaPair[]) {
  const prior = { offense: 0.65, defense: 0.35, context: 0 };
  let best: { offense: number; defense: number; context: number; error: number } | null = null;
  for (let offense = 0; offense <= 1.0001; offense += 0.05) {
    for (let defense = 0; defense <= 1.0001 - offense; defense += 0.05) {
      const context = 1 - offense - defense;
      const predictions = pairs.map(
        (pair) =>
          offense * (pair.swapped.offense - pair.base.offense) +
          defense * (pair.swapped.defense - pair.base.defense) +
          context * (pair.swapped.context - pair.base.context),
      );
      const targets = pairs.map((pair) => pair.netDelta);
      const denominator = predictions.reduce((total, value) => total + value * value, 0);
      const scale =
        denominator > 0
          ? predictions.reduce((total, value, index) => total + value * (targets[index] ?? 0), 0) /
            denominator
          : 0;
      let error = 0;
      for (let index = 0; index < predictions.length; index += 1) {
        error += (scale * (predictions[index] ?? 0) - (targets[index] ?? 0)) ** 2;
      }
      const rmse = Math.sqrt(error / Math.max(1, pairs.length));
      const drift = Math.hypot(
        offense - prior.offense,
        defense - prior.defense,
        context - prior.context,
      );
      const score = rmse + 2 * drift;
      if (best === null || score < best.error) {
        best = { offense, defense, context, error: score };
      }
    }
  }
  return best;
}

function fixed(value: number, digits = 1): string {
  return value.toFixed(digits);
}

export function impactExperiment(input: {
  readonly games?: string | null;
  readonly tune?: boolean;
}): CliReport {
  const games = Math.max(4, Math.min(40, Number(input.games ?? 24) || 24));
  const details: string[] = [];
  try {
    const runs = ARCHETYPES.map((archetype) => ({
      archetype,
      base: runTeam(archetype.id, archetype, games),
      swapped: runTeam(`${archetype.id}-swap`, undefined, games),
    }));

    details.push(
      'Team                         NET/100  IMPACT   OFF   DEF  SWAP Δ IMPACT  SWAP Δ NET',
    );
    const pairs: DeltaPair[] = [];
    for (const run of runs) {
      const star = run.base.rows.find((row) =>
        row.player.playerId.startsWith(`${run.archetype.id}-0`),
      );
      const replacement = run.swapped.rows.find((row) =>
        row.player.playerId.startsWith(`${run.archetype.id}-swap-0`),
      );
      if (star === undefined || replacement === undefined) continue;
      const indexDelta = replacement.index - star.index;
      const netDelta = run.swapped.netRating - run.base.netRating;
      pairs.push({ base: star, swapped: replacement, netDelta });
      details.push(
        `${run.archetype.label.padEnd(28)} ${fixed(run.base.netRating).padStart(7)} ${String(star.index).padStart(7)} ${String(star.offense).padStart(5)} ${String(star.defense).padStart(5)} ${String(indexDelta).padStart(12)} ${fixed(netDelta).padStart(12)}`,
      );
    }

    if (input.tune === true && pairs.length > 0) {
      const best = tunedWeights(pairs);
      if (best !== null) {
        details.push(
          `Counterfactual weight fit: offense ${fixed(best.offense, 2)} / defense ${fixed(best.defense, 2)} / context ${fixed(best.context, 2)} (RMSE ${fixed(best.error, 2)})`,
        );
      }
    }

    details.push(
      'Index deltas should follow net-rating deltas; a wrong-signed pair means the index is misleading.',
    );
    return makeReport('calibrate impact', { games, tune: input.tune === true }, { details });
  } catch (error) {
    return makeReport(
      'calibrate impact',
      { games, tune: input.tune === true },
      { failures: [(error as Error).message], exitCode: 2 },
    );
  }
}
