import { auditSideAccounting } from '../../sim/accounting-core.ts';
import type { FullCourtGameResult, FullCourtTeamResult } from './game-runtime.ts';
import {
  FULL_COURT_FOUL_LIMIT,
  FULL_COURT_MAX_PLAYER_SECONDS,
  FULL_COURT_MIN_ROSTER,
  FULL_COURT_OVERTIME_PLAYER_SECONDS,
  FULL_COURT_REGULATION_SECONDS,
  FULL_COURT_REGULATION_TEAM_SECONDS,
} from './rotation.ts';

export function fullCourtTeamSeconds(overtimePeriods: number): number {
  return FULL_COURT_REGULATION_SECONDS + overtimePeriods * 5 * 60;
}

export function fullCourtPlayerSecondCeiling(overtimePeriods: number): number {
  return FULL_COURT_MAX_PLAYER_SECONDS + overtimePeriods * FULL_COURT_OVERTIME_PLAYER_SECONDS;
}

const ACCOUNTING_LABELS: Readonly<Record<string, string>> = {
  fieldGoalMakes: 'field goals made',
  fieldGoalAttempts: 'field goals attempted',
  threeMakes: 'three makes',
  threeAttempts: 'three attempts',
  freeThrowMakes: 'free-throw makes',
  freeThrowAttempts: 'free-throw attempts',
  offensiveRebounds: 'offensive rebounds',
  defensiveRebounds: 'defensive rebounds',
};

/**
 * Structural and accounting checks. Mirrors the shared invariants where they
 * apply and adds rotation guarantees: exact team seconds, legal playing-time
 * ceilings, and five-player lineup stints.
 */
export function checkFullCourtGameResult(result: FullCourtGameResult): string[] {
  const failures: string[] = [];
  const expectedLiveSeconds = fullCourtTeamSeconds(result.overtimePeriods);
  const playerCeiling = fullCourtPlayerSecondCeiling(result.overtimePeriods);

  for (const side of ['home', 'away'] as const) {
    const team = result[side];
    const box = team.box;
    const expectedTeamSeconds = expectedLiveSeconds * FULL_COURT_MIN_ROSTER;
    const ids = new Set<string>(team.players.map((player) => player.playerId));
    if (ids.size !== team.players.length) failures.push(`${side}: duplicate player ids`);
    if (team.players.length < FULL_COURT_MIN_ROSTER) {
      failures.push(`${side}: fewer than five players in the box score`);
    }
    if (team.liveSeconds !== expectedLiveSeconds) {
      failures.push(
        `${side}: live seconds (${String(team.liveSeconds)}) != ${String(expectedLiveSeconds)}`,
      );
    }
    if (team.teamSeconds !== expectedTeamSeconds) {
      failures.push(
        `${side}: team seconds (${String(team.teamSeconds)}) != ${String(expectedTeamSeconds)}`,
      );
    }
    if (Math.abs(team.plannedTeamSeconds - FULL_COURT_REGULATION_TEAM_SECONDS) > 1) {
      failures.push(
        `${side}: planned team seconds (${String(team.plannedTeamSeconds)}) != ${String(FULL_COURT_REGULATION_TEAM_SECONDS)}`,
      );
    }
    const plannedLive = team.players.reduce((sum, player) => sum + player.plannedSeconds, 0);
    if (Math.abs(plannedLive - FULL_COURT_REGULATION_TEAM_SECONDS) > 1) {
      failures.push(
        `${side}: summed minute targets (${String(plannedLive)}) != ${String(FULL_COURT_REGULATION_TEAM_SECONDS)}`,
      );
    }
    for (const player of team.players) {
      if (player.seconds > playerCeiling) {
        failures.push(
          `${side}: ${player.playerId} played ${String(player.seconds)}s above ${String(playerCeiling)}s`,
        );
      }
      if (player.seconds < 0) failures.push(`${side}: ${player.playerId} has negative seconds`);
      if (player.fouls > FULL_COURT_FOUL_LIMIT && !player.emergencyContinuation) {
        failures.push(
          `${side}: ${player.playerId} has ${String(player.fouls)} fouls without emergency continuation`,
        );
      }
    }
    const accounting = auditSideAccounting(team.players, box, [], (player) => player.playerId);
    if (accounting.playerPointsTotal !== box.points) {
      failures.push(
        `${side}: player points (${String(accounting.playerPointsTotal)}) != team points (${String(box.points)})`,
      );
    }
    if (!accounting.pointsIdentityOk) {
      failures.push(
        `${side}: points ${String(box.points)} != 2*2fg + 3*3fg + 4*4fg + ft (${String(accounting.pointsIdentity)})`,
      );
    }
    const makeLabels = {
      fieldGoal: 'field-goal',
      three: 'three-point',
      freeThrow: 'free-throw',
    } as const;
    for (const kind of accounting.makesExceed) {
      // Full Court predates shared deep-four checks; preserve its original diagnostics.
      if (kind === 'deepFour') continue;
      failures.push(`${side}: ${makeLabels[kind]} makes exceed attempts`);
    }
    if (accounting.assistsExceedMade) failures.push(`${side}: assists exceed made field goals`);
    if (!accounting.reboundBucketsOk) failures.push(`${side}: rebound buckets do not sum to total`);
    for (const row of accounting.reconciliations) {
      if (row.label === 'deepFourMakes' || row.label === 'deepFourAttempts') continue;
      if (row.playerTotal !== row.teamValue) {
        failures.push(
          `${side}: player ${ACCOUNTING_LABELS[row.label] ?? row.label} (${String(row.playerTotal)}) != team (${String(row.teamValue)})`,
        );
      }
    }
    const other = result[side === 'home' ? 'away' : 'home'];
    const misses =
      box.fieldGoals.attempted -
      box.fieldGoals.made +
      box.freeThrows.attempted -
      box.freeThrows.made;
    const claimed = box.rebounds.offensive + other.box.rebounds.defensive + other.box.rebounds.team;
    if (misses !== claimed) {
      failures.push(
        `${side}: misses (${String(misses)}) != own OReb + opponent DREB/team (${String(claimed)})`,
      );
    }
    const stintSecondsByPlayer = new Map<string, number>();
    let stintSeconds = 0;
    for (const stint of team.stints) {
      const validStintSize = stint.playerIds.length === FULL_COURT_MIN_ROSTER;
      if (!validStintSize) {
        failures.push(`${side}: stint has ${String(stint.playerIds.length)} players`);
      }
      if (new Set(stint.playerIds).size !== stint.playerIds.length) {
        failures.push(`${side}: stint repeats a player`);
      }
      if (stint.seconds < 0) failures.push(`${side}: stint has negative seconds`);
      if (stint.startSeconds !== stintSeconds)
        failures.push(`${side}: noncontiguous lineup stints`);
      stintSeconds += stint.seconds;
      for (const playerId of stint.playerIds) {
        if (!ids.has(playerId)) failures.push(`${side}: stint includes unknown player ${playerId}`);
        stintSecondsByPlayer.set(
          playerId,
          (stintSecondsByPlayer.get(playerId) ?? 0) + stint.seconds,
        );
      }
    }
    if (stintSeconds !== team.liveSeconds) {
      failures.push(
        `${side}: stint seconds (${String(stintSeconds)}) != live seconds (${String(team.liveSeconds)})`,
      );
    }
    for (const player of team.players) {
      if ((stintSecondsByPlayer.get(player.playerId) ?? 0) !== player.seconds) {
        failures.push(`${side}: ${player.playerId} box score seconds differ from lineup stints`);
      }
    }
    const stintPoints = team.stints.reduce((sum, stint) => sum + stint.points, 0);
    if (stintPoints !== box.points) {
      failures.push(
        `${side}: stint points (${String(stintPoints)}) != team points (${String(box.points)})`,
      );
    }
  }

  if (result.home.teamSeconds !== result.away.teamSeconds) {
    failures.push('home and away team seconds differ');
  }
  if (result.home.liveSeconds !== result.away.liveSeconds) {
    failures.push('home and away live seconds differ');
  }
  if (result.periodScores.home.length !== 4 + result.overtimePeriods) {
    failures.push(
      `period count (${String(result.periodScores.home.length)}) != 4 + OT (${String(result.overtimePeriods)})`,
    );
  }
  if (result.periodScores.home.length !== result.periodScores.away.length) {
    failures.push('period score lengths differ');
  }
  for (const side of ['home', 'away'] as const) {
    const total = result.periodScores[side].reduce((sum, value) => sum + value, 0);
    if (total !== result[side].box.points) {
      failures.push(
        `${side} period scores (${String(total)}) != ${side} points (${String(result[side].box.points)})`,
      );
    }
  }
  if (result.largestDeficit !== undefined) {
    if (result.largestDeficit.home < 0 || result.largestDeficit.away < 0) {
      failures.push('largest deficit cannot be negative');
    }
    if (result.largestDeficit.home > result.away.box.points) {
      failures.push('home largest deficit exceeds the away score');
    }
    if (result.largestDeficit.away > result.home.box.points) {
      failures.push('away largest deficit exceeds the home score');
    }
  }
  if (result.home.box.points === result.away.box.points) {
    failures.push('tied final score: exactly one winner required');
  }
  return failures;
}

export function fullCourtGameDigest(result: FullCourtGameResult): string {
  return JSON.stringify({
    seed: result.seed,
    winner: result.winner,
    overtimePeriods: result.overtimePeriods,
    totalSeconds: result.totalSeconds,
    periodScores: result.periodScores,
    home: teamDigest(result.home),
    away: teamDigest(result.away),
  });
}

function teamDigest(team: FullCourtTeamResult): unknown {
  return {
    teamId: team.teamId,
    points: team.box.points,
    teamSeconds: team.teamSeconds,
    technicalFouls: team.technicalFouls,
    disqualifications: team.disqualifications,
    players: team.players.map((player) => [
      player.playerId,
      player.seconds,
      player.points,
      `${String(player.fieldGoals.made)}/${String(player.fieldGoals.attempted)}`,
      `${String(player.threes.made)}/${String(player.threes.attempted)}`,
      `${String(player.freeThrows.made)}/${String(player.freeThrows.attempted)}`,
      `${String(player.rebounds.offensive)}+${String(player.rebounds.defensive)}`,
      player.assists,
      player.steals,
      player.blocks,
      player.turnovers,
      player.fouls,
      player.energyRemaining,
    ]),
  };
}
