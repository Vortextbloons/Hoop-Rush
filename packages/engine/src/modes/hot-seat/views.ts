import {
  hotSeatRotationProjectionSchema,
  type HotSeatRotationProjection,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import { rotationForPlayers } from '../../league/rotation.ts';
import { compareIds } from './util.ts';

export function hotSeatRotationProjection(state: HotSeatState): HotSeatRotationProjection {
  const roster = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
  const selection = rotationForPlayers(roster, {
    tiers: state.coaching.tiers,
    minuteTargets: state.coaching.minuteTargets,
    developmentPlayerId: state.coaching.developmentPlayerId ?? null,
  });
  const starterSet = new Set(selection.starters);
  const health = state.season.health[state.userTeamId];
  const players = roster.map((player) => {
    const playerHealth = health?.players[player.playerId];
    return {
      playerId: player.playerId,
      displayName: player.displayName,
      overall: Math.max(0, Math.min(100, Math.round(player.summaryRatings.overallRating))),
      tier: state.coaching.tiers[player.playerId] ?? 'bench',
      projectedMinutes: Math.max(
        0,
        Math.min(48, Math.round(selection.minuteTargets[player.playerId] ?? 0)),
      ),
      starter: starterSet.has(player.playerId),
      injured: (playerHealth?.injuryGamesRemaining ?? 0) > 0,
      fatigue: Math.max(0, Math.min(100, playerHealth?.fatigue ?? 0)),
      developmentFocus: state.coaching.developmentPlayerId === player.playerId,
    };
  });
  const minuteTotal = players.reduce((sum, player) => sum + player.projectedMinutes, 0);
  const warnings: string[] = [];
  if (roster.length < 8) {
    warnings.push(`Roster has ${String(roster.length)} players; minimum is 8.`);
  }
  const activeCount = players.filter((player) => player.projectedMinutes > 0).length;
  if (activeCount < 5) {
    warnings.push('Fewer than five players are projected for minutes.');
  }
  const injuredStarters = players.filter((player) => player.starter && player.injured);
  if (injuredStarters.length > 0) {
    warnings.push(
      `Injured projected starter(s): ${injuredStarters.map((player) => player.displayName).join(', ')}.`,
    );
  }
  if (
    state.coaching.developmentPlayerId !== undefined &&
    state.coaching.developmentPlayerId !== null &&
    !roster.some((player) => player.playerId === state.coaching.developmentPlayerId)
  ) {
    warnings.push('Development focus player is no longer on the roster.');
  }
  if (minuteTotal > 240) {
    warnings.push('Projected minutes exceed 240; rotation will be normalized in game.');
  }
  return hotSeatRotationProjectionSchema.parse({
    starters: selection.starters.slice(0, 5),
    players,
    minuteTotal,
    trainingIntensity: state.coaching.trainingIntensity ?? 'standard',
    warnings,
  });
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
