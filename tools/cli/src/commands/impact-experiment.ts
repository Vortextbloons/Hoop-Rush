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
  fullCourtTeamPlayerStats,
  simulateRecordedFullCourtGame,
  type FullCourtImpactRow,
} from '@hoop-rush/engine';
import {
  fullCourtSeasonScoreSchema,
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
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
  {
    id: 'inefficient-volume',
    label: 'Inefficient volume scorer',
    usage: 0.37,
    ratings: { insideScoring: 45, midrange: 43, threePoint: 40, freeThrow: 50, ballHandling: 52 },
    anchors: { pointsPerGame: 19, fieldGoalPct: 0.37, threePointPct: 0.27, turnoversPerGame: 3.5 },
  },
  {
    id: 'weak-defense',
    label: 'Weak defender',
    usage: 0.19,
    ratings: {
      perimeterDefense: 32,
      interiorDefense: 32,
      steal: 32,
      block: 32,
      defensiveRebound: 38,
    },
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

function roster(prefix: string, lead?: Archetype, support?: Archetype): SimulationPlayer[] {
  return Array.from({ length: 8 }, (_, index) =>
    buildPlayer(
      prefix,
      index,
      index === 0 ? lead : index === 2 || index === 4 ? support : undefined,
    ),
  );
}

interface RunResult {
  readonly possessions: number;
  readonly rows: readonly FullCourtImpactRow[];
  readonly netRating: number;
}

function runTeam(
  teamId: string,
  archetype: Archetype | undefined,
  games: number,
  seed: string,
  support?: Archetype,
): RunResult {
  const home = roster(teamId, archetype, support);
  const away = roster('flat-league');
  const scores: FullCourtSeasonScore[] = [];
  let pointsFor = 0;
  let pointsAgainst = 0;
  let homePossessions = 0;
  let awayPossessions = 0;
  for (let game = 1; game <= games; game += 1) {
    const gameId = `impact-${teamId}-${String(game)}`;
    const { result, tape } = simulateRecordedFullCourtGame(
      {
        schemaVersion: 1,
        seed: seedSchema.parse(seedFromString(seed === '' ? gameId : `${gameId}-${seed}`)),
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
        playerStats: {
          home: fullCourtTeamPlayerStats(result.home),
          away: fullCourtTeamPlayerStats(result.away),
        },
      },
    });
    scores.push(score);
    pointsFor += result.home.box.points;
    pointsAgainst += result.away.box.points;
    homePossessions += result.home.box.possessions;
    awayPossessions += result.away.box.possessions;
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
    possessions: (homePossessions + awayPossessions) / 2,
    rows: impact.rows,
    netRating:
      100 *
      (pointsFor / Math.max(1, homePossessions) - pointsAgainst / Math.max(1, awayPossessions)),
  };
}

export function impactExperiment(input: {
  readonly games?: string | null;
  readonly seed?: string | null;
  readonly support?: string | null;
}): CliReport {
  const games = Math.max(
    4,
    Math.min(NBA_REGULAR_SEASON_GAMES_PER_TEAM, Math.trunc(Number(input.games)) || 24),
  );
  const seed = input.seed ?? '';
  const supportId = input.support ?? 'balanced';
  const options = { games, seed, support: supportId };
  const support = ARCHETYPES.find((archetype) => archetype.id === supportId);
  if (supportId !== 'balanced' && support === undefined) {
    return makeReport('calibrate impact', options, {
      failures: [
        `Unknown support lineup ${supportId}. Choose balanced or ${ARCHETYPES.map((archetype) => archetype.id).join(', ')}.`,
      ],
    });
  }
  try {
    const results = ARCHETYPES.flatMap((archetype) => {
      const base = runTeam(archetype.id, archetype, games, seed, support);
      const swapped = runTeam(archetype.id, undefined, games, seed, support);
      const leadId = `${archetype.id}-0`;
      const lead = base.rows.find((row) => row.player.playerId === leadId);
      const replacement = swapped.rows.find((row) => row.player.playerId === leadId);
      if (lead === undefined || replacement === undefined) return [];
      return [
        {
          archetype: archetype.label,
          impact: lead.index,
          offense: lead.offense,
          defense: lead.defense,
          seasonValue: lead.seasonValue,
          replacementImpact: replacement.index,
          predictedDelta:
            (replacement.seasonValue * 100) / swapped.possessions -
            (lead.seasonValue * 100) / base.possessions,
          actualDelta: swapped.netRating - base.netRating,
        },
      ];
    });
    const correct = results.filter(
      (row) => Math.sign(row.predictedDelta) === Math.sign(row.actualDelta),
    ).length;
    const mae =
      results.reduce((sum, row) => sum + Math.abs(row.predictedDelta - row.actualDelta), 0) /
      Math.max(1, results.length);
    const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}`;
    return makeReport(
      'calibrate impact',
      { games, seed },
      {
        details: [
          'Lead player                   IMPACT    OFF    DEF  VALUE  REPLACEMENT   EST. SWAP   ACTUAL SWAP',
          ...results.map(
            (row) =>
              `${row.archetype.padEnd(28)} ${signed(row.impact).padStart(7)} ${signed(row.offense).padStart(6)} ${signed(row.defense).padStart(6)} ${String(row.seasonValue).padStart(6)} ${signed(row.replacementImpact).padStart(12)} ${signed(row.predictedDelta).padStart(11)} ${signed(row.actualDelta).padStart(13)}`,
          ),
          `Swap direction agreed in ${String(correct)}/${String(results.length)} cases. Mean absolute error ${mae.toFixed(2)} points per 100 team possessions.`,
        ],
        payload: { results, correct, mae },
      },
    );
  } catch (error) {
    return makeReport(
      'calibrate impact',
      { games, seed },
      {
        failures: [error instanceof Error ? error.message : String(error)],
      },
    );
  }
}
