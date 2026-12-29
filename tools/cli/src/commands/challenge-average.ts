import { simulateChallengeAttempts } from '@hoop-rush/engine';
import type {
  ChallengeRun,
  PlayerSeasonAggregate,
  SimulationPlayer,
  TeamAggregate,
} from '@hoop-rush/data-contracts';
import { parseCount, UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { simChallengeAverageReportSchema } from '../report-schemas.ts';
import { round3, spread, type Spread } from '../stats.ts';
import {
  challengeNameWidth,
  formatChallengeTable,
  prepareChallenge,
  type ChallengeTableRow,
} from './challenge.ts';
export const CHALLENGE_AVERAGE_ATTEMPTS = 10;
interface PlayerSpread {
  gamesPlayed: Spread;
  minutes: Spread;
  points: Spread;
  rebounds: {
    total: Spread;
    offensive: Spread;
    defensive: Spread;
  };
  assists: Spread;
  steals: Spread;
  blocks: Spread;
  turnovers: Spread;
  fouls: Spread;
  fieldGoals: {
    made: Spread;
    attempted: Spread;
  };
  threes: {
    made: Spread;
    attempted: Spread;
  };
  freeThrows: {
    made: Spread;
    attempted: Spread;
  };
}
function playerSpread(
  rows: readonly PlayerSeasonAggregate[],
  pick: (row: PlayerSeasonAggregate) => number,
): Spread {
  return spread(rows.map(pick));
}
function computePlayerSpread(rows: readonly PlayerSeasonAggregate[]): PlayerSpread {
  return {
    gamesPlayed: playerSpread(rows, (row) => row.gamesPlayed),
    minutes: playerSpread(rows, (row) => row.minutes),
    points: playerSpread(rows, (row) => row.points),
    rebounds: {
      total: playerSpread(rows, (row) => row.rebounds.total),
      offensive: playerSpread(rows, (row) => row.rebounds.offensive),
      defensive: playerSpread(rows, (row) => row.rebounds.defensive),
    },
    assists: playerSpread(rows, (row) => row.assists),
    steals: playerSpread(rows, (row) => row.steals),
    blocks: playerSpread(rows, (row) => row.blocks),
    turnovers: playerSpread(rows, (row) => row.turnovers),
    fouls: playerSpread(rows, (row) => row.fouls),
    fieldGoals: {
      made: playerSpread(rows, (row) => row.fieldGoals.made),
      attempted: playerSpread(rows, (row) => row.fieldGoals.attempted),
    },
    threes: {
      made: playerSpread(rows, (row) => row.threes.made),
      attempted: playerSpread(rows, (row) => row.threes.attempted),
    },
    freeThrows: {
      made: playerSpread(rows, (row) => row.freeThrows.made),
      attempted: playerSpread(rows, (row) => row.freeThrows.attempted),
    },
  };
}
function teamSpread(rows: readonly TeamAggregate[], pick: (row: TeamAggregate) => number): Spread {
  return spread(rows.map(pick));
}
export function simChallengeAverage(args: {
  lineup?: string;
  seed?: string;
  reruns?: string;
  era?: string;
  profile?: string;
  bracket?: string;
}): CliReport {
  const { lineupSpec, seed, eraId, creation, profile, context } = prepareChallenge(
    args,
    'sim challenge-average',
  );
  const reruns = parseCount(args.reruns, '--reruns', CHALLENGE_AVERAGE_ATTEMPTS);
  if (reruns < 1) throw new UsageError('--reruns must be >= 1');
  const started = performance.now();
  let runs: ChallengeRun[];
  try {
    runs = simulateChallengeAttempts(creation, profile, context, reruns);
  } catch (error) {
    throw new Error(`challenge simulation failed: ${(error as Error).message}`);
  }
  const timingMs = performance.now() - started;
  const first = runs[0];
  if (!first) throw new Error('sim challenge-average produced no attempts');
  const teamRows = runs.map((run) => run.aggregates.team);
  const playerRowsByRun = runs.map(
    (run) => new Map(run.aggregates.players.map((row) => [row.playerId, row])),
  );
  const players: SimulationPlayer[] = first.players;
  const playerSpreads = players.map((player) => ({
    player,
    stats: computePlayerSpread(
      playerRowsByRun.flatMap((rows) => {
        const row = rows.get(player.playerId);
        return row === undefined ? [] : [row];
      }),
    ),
  }));
  const outcomes = { perfect: 0, eliminated: 0 };
  for (const run of runs) {
    if (run.outcome === 'perfect') outcomes.perfect += 1;
    else if (run.outcome === 'eliminated') outcomes.eliminated += 1;
  }
  const payload = simChallengeAverageReportSchema.parse({
    schemaVersion: 1,
    command: 'sim challenge-average',
    lineup: lineupSpec,
    seed,
    eraId,
    attempts: reruns,
    engineVersion: context.engineVersion,
    dataVersion: first.versions.dataVersion,
    profileVersion: first.eraProfileVersion,
    bracketVersion: first.versions.bracketVersion,
    scheduleVersion: first.versions.scheduleVersion,
    outcomes,
    record: {
      wins: teamSpread(teamRows, (row) => row.wins),
      losses: teamSpread(teamRows, (row) => row.losses),
      gamesPlayed: teamSpread(teamRows, (row) => row.gamesPlayed),
    },
    teamPossessions: teamSpread(teamRows, (row) => row.possessions),
    playerAverages: playerSpreads.map(({ player, stats }) => ({
      playerId: player.playerId,
      gamesPlayed: stats.gamesPlayed,
      minutes: stats.minutes,
      points: stats.points,
      rebounds: stats.rebounds,
      assists: stats.assists,
      steals: stats.steals,
      blocks: stats.blocks,
      turnovers: stats.turnovers,
      fouls: stats.fouls,
      fieldGoals: stats.fieldGoals,
      threes: stats.threes,
      freeThrows: stats.freeThrows,
    })),
    timingMs: round3(timingMs),
    invariantFailures: 0,
  });
  const displayName = new Map<string, string>(
    players.map((player) => [player.playerId, player.displayName]),
  );
  const avg = (value: number, games: number) => (games > 0 ? value / games : 0);
  const meanGames = payload.record.gamesPlayed.mean;
  const teamPoints = teamSpread(teamRows, (row) => row.points);
  const rows: ChallengeTableRow[] = payload.playerAverages.map((p) => ({
    name: displayName.get(p.playerId) ?? p.playerId,
    gamesPlayed: Math.round(p.gamesPlayed.mean),
    perGame: [
      avg(p.minutes.mean, meanGames),
      avg(p.points.mean, meanGames),
      avg(p.rebounds.total.mean, meanGames),
      avg(p.assists.mean, meanGames),
      avg(p.steals.mean, meanGames),
      avg(p.blocks.mean, meanGames),
      avg(p.turnovers.mean, meanGames),
      avg(p.fouls.mean, meanGames),
    ],
    fieldGoals: { made: p.fieldGoals.made.mean, attempted: p.fieldGoals.attempted.mean },
    threes: { made: p.threes.made.mean, attempted: p.threes.attempted.mean },
    freeThrows: { made: p.freeThrows.made.mean, attempted: p.freeThrows.attempted.mean },
  }));
  const nameWidth = challengeNameWidth(rows.map((row) => row.name));
  const padName = (value: string) => value.padEnd(nameWidth);
  const totals = payload.playerAverages.reduce(
    (acc, p) => {
      acc.minutes += p.minutes.mean;
      acc.points += p.points.mean;
      acc.rebounds += p.rebounds.total.mean;
      acc.assists += p.assists.mean;
      acc.steals += p.steals.mean;
      acc.blocks += p.blocks.mean;
      acc.turnovers += p.turnovers.mean;
      acc.fouls += p.fouls.mean;
      acc.fieldGoals.made += p.fieldGoals.made.mean;
      acc.fieldGoals.attempted += p.fieldGoals.attempted.mean;
      acc.threes.made += p.threes.made.mean;
      acc.threes.attempted += p.threes.attempted.mean;
      acc.freeThrows.made += p.freeThrows.made.mean;
      acc.freeThrows.attempted += p.freeThrows.attempted.mean;
      return acc;
    },
    {
      minutes: 0,
      points: 0,
      rebounds: 0,
      assists: 0,
      steals: 0,
      blocks: 0,
      turnovers: 0,
      fouls: 0,
      fieldGoals: { made: 0, attempted: 0 },
      threes: { made: 0, attempted: 0 },
      freeThrows: { made: 0, attempted: 0 },
    },
  );
  const tableLines = formatChallengeTable(rows, {
    gamesPlayed: Math.round(meanGames),
    stats: [
      totals.minutes.toFixed(1),
      totals.points.toFixed(1),
      totals.rebounds.toFixed(1),
      totals.assists.toFixed(1),
      totals.steals.toFixed(1),
      totals.blocks.toFixed(1),
      totals.turnovers.toFixed(1),
      totals.fouls.toFixed(1),
    ],
    fieldGoals: totals.fieldGoals,
    threes: totals.threes,
    freeThrows: totals.freeThrows,
  });
  const fmtSpread = (s: Spread) =>
    `${s.mean.toFixed(1)} ±${s.stddev.toFixed(1)} [${s.min.toFixed(1)}–${s.max.toFixed(1)}]`;
  const spreadLines = payload.playerAverages.map((p) =>
    [
      `  ${padName(displayName.get(p.playerId) ?? p.playerId)}`,
      `PTS ${fmtSpread(p.points)}`,
      `REB ${fmtSpread(p.rebounds.total)}`,
      `AST ${fmtSpread(p.assists)}`,
      `MIN ${fmtSpread(p.minutes)}`,
    ].join('  '),
  );
  const details = [
    `average of ${String(payload.attempts)} attempts · seed ${seed}`,
    `record ${payload.record.wins.mean.toFixed(1)}-${payload.record.losses.mean.toFixed(1)} (min ${payload.record.wins.min.toFixed(0)}-${payload.record.losses.min.toFixed(0)}, max ${payload.record.wins.max.toFixed(0)}-${payload.record.losses.max.toFixed(0)}) · wins sd ${payload.record.wins.stddev.toFixed(2)} · outcomes ${String(outcomes.perfect)} perfect / ${String(outcomes.eliminated)} eliminated`,
    `engine ${payload.engineVersion} · data ${payload.dataVersion} · profile ${payload.profileVersion} · bracket ${payload.bracketVersion} · schedule ${payload.scheduleVersion} · era ${eraId} · seed ${seed}`,
    `team: ${meanGames.toFixed(1)} games · ${payload.teamPossessions.mean.toFixed(1)} possessions (sd ${payload.teamPossessions.stddev.toFixed(1)})`,
    ...tableLines,
    `spread (season totals · mean ±sd [min–max])`,
    ...spreadLines,
    `  TEAM  W ${fmtSpread(payload.record.wins)}  PTS ${fmtSpread(teamPoints)}  POSS ${fmtSpread(payload.teamPossessions)}`,
    `${timingMs.toFixed(1)} ms`,
  ];
  return makeReport('sim challenge-average', { lineup: lineupSpec, seed }, { details, payload });
}
