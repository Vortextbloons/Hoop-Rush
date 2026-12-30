import type { HotSeatRotationProjection, HotSeatState } from '@hoop-rush/data-contracts';
import { hotSeatRotationProjectionFor } from './rotation.ts';
import { compareIds } from './util.ts';

export function hotSeatRotationProjection(state: HotSeatState): HotSeatRotationProjection {
  const roster = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
  return hotSeatRotationProjectionFor(
    roster,
    state.coaching,
    state.season.health[state.userTeamId],
    {
      phase: state.phase,
      twoWayGamesPlayed: new Map(
        Object.entries(state.season.health[state.userTeamId]?.players ?? {}).map(
          ([playerId, entry]) => [playerId, entry.gamesPlayed],
        ),
      ),
    },
  );
}

export function hotSeatRosterSummary(state: HotSeatState): Array<{
  playerId: string;
  displayName: string;
  age: number;
  overall: number;
  positions: string[];
  salaryDollars: number;
  yearsRemaining: number;
  optionType: string;
  starPatience: number;
  isRookie: boolean;
}> {
  return state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    )
    .map((player) => ({
      playerId: player.playerId,
      displayName: player.displayName,
      age: player.age,
      overall: Math.round(player.summaryRatings.overallRating),
      positions: [...player.positions.playable],
      salaryDollars: player.contract.salaryDollars,
      yearsRemaining: player.contract.yearsRemaining,
      optionType: player.contract.optionType,
      starPatience: player.starPatience,
      isRookie: player.isRookie,
    }));
}
