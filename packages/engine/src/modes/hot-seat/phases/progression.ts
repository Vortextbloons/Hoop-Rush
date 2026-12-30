import type {
  HotSeatPlayer,
  HotSeatRetirementRecord,
  HotSeatState,
  ProgressionMentorship,
  ProgressionRole,
} from '@hoop-rush/data-contracts';
import { progressionRoleOf, simulatePlayerProgression } from '../../../progression/index.ts';
import { minutesBaselineOf } from '../../../league/rotation.ts';
import { ensureHotSeatAwardsLocks } from '../awards.ts';
import { ensureHealthForRoster, hotSeatPlayerStatsMap } from './game-sim.ts';
import { hotSeatProgressionCareerSeed } from '../seeds.ts';
import { syncHotSeatCoachingTiers } from '../state.ts';
import { clamp, compareIds } from '../util.ts';

function mentorshipFor(state: HotSeatState, player: HotSeatPlayer): ProgressionMentorship {
  const teammates = state.players.filter(
    (entry) => entry.teamId === player.teamId && entry.playerId !== player.playerId,
  );
  if (
    teammates.some(
      (entry) =>
        entry.age >= 30 &&
        entry.summaryRatings.overallRating >= 80 &&
        minutesBaselineOf(entry) >= 24,
    )
  ) {
    return 'elite';
  }
  if (teammates.some((entry) => entry.age >= 27 && entry.summaryRatings.overallRating >= 75)) {
    return 'standard';
  }
  return 'none';
}

export function advanceHotSeatProgression(state: HotSeatState): {
  progressed: number;
  retirements: HotSeatRetirementRecord[];
} {
  ensureHotSeatAwardsLocks(state);
  const statsByPlayer = hotSeatPlayerStatsMap(state);
  const seasonIndex = Math.max(0, state.seasonYear - state.header.startedSeasonYear);
  const retirements: HotSeatRetirementRecord[] = [];
  const nextPlayers: HotSeatPlayer[] = [];
  let progressed = 0;
  for (const player of [...state.players].sort((left, right) =>
    compareIds(left.playerId, right.playerId),
  )) {
    const isNewlyDrafted =
      player.isRookie && player.draftYear !== null && player.draftYear === state.seasonYear + 1;
    if (isNewlyDrafted) {
      nextPlayers.push(player);
      continue;
    }
    const stats = statsByPlayer.get(player.playerId);
    const minutes =
      stats !== undefined && stats.gamesPlayed > 0
        ? stats.seconds / 60 / stats.gamesPlayed
        : minutesBaselineOf(player);
    const minutesPerGame = clamp(Math.round(minutes * 10) / 10, 0, 48);
    const role: ProgressionRole = progressionRoleOf(
      player.summaryRatings.overallRating,
      minutesPerGame,
    );
    const result = simulatePlayerProgression({
      seed: hotSeatProgressionCareerSeed(state.runSeed, player.playerId),
      years: 1,
      yearOffset: seasonIndex,
      player: {
        playerId: player.playerId,
        displayName: player.displayName,
        positions: player.positions.playable,
        age: player.age,
        ratings: player.detailedRatings,
        tendencies: player.tendencies,
        minutesPerGame,
        mentorship: mentorshipFor(state, player),
        trajectory: player.trajectory,
        role,
        peakOverall: player.peakOverall,
        potentialOverall: player.potentialOverall,
        baselineSummary: player.summaryRatings,
      },
    });
    const last = result.rows[result.rows.length - 1];
    if (last === undefined) {
      nextPlayers.push(player);
      continue;
    }
    const peakDrop = Math.max(0, result.peakOverall - last.overall);
    const stillEliteStarter =
      last.overall >= 82 && last.age <= 36 && peakDrop <= 5 && minutesPerGame >= 24;
    if ((result.retirement !== null && !stillEliteStarter) || last.age > 45) {
      retirements.push({
        playerId: player.playerId,
        displayName: player.displayName,
        teamId: player.teamId,
        age: Math.min(60, last.age),
        overall: Math.round(last.overall),
        seasonKey: state.seasonKey,
      });
      continue;
    }
    progressed += 1;
    nextPlayers.push({
      ...player,
      age: clamp(last.age, 18, 45),
      detailedRatings: last.ratings,
      tendencies: last.tendencies,
      summaryRatings: {
        overallRating: Math.round(last.overall),
        offenseRating: Math.round(last.offense),
        defenseRating: Math.round(last.defense),
      },
      peakOverall: Math.max(player.peakOverall, result.peakOverall),
      potentialOverall: result.potentialOverall,
      trajectory: result.trajectory,
    });
  }
  state.players = nextPlayers.sort((left, right) => compareIds(left.playerId, right.playerId));
  state.progression = { completed: true, retirements };
  syncHotSeatCoachingTiers(state);
  ensureHealthForRoster(state);
  return { progressed, retirements };
}
