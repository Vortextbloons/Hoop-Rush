import type {
  CapRushConferencePostseason,
  CapRushConferenceStandings,
  CapRushConferenceSeries,
  CapRushFinalsMvp,
  CapRushLeagueStandingsEntry,
  CapRushPlayoffGamePlan,
  Seed,
} from '@hoop-rush/data-contracts';
import {
  CAP_RUSH_PLAYOFF_ROUNDS,
  capRushPlayoffSeriesId,
  capRushSeriesConferenceOf,
  capRushSeriesComplete,
  capRushSeriesWins,
  capRushSeriesWinner,
} from '@hoop-rush/data-contracts';
import {
  advancePlayoffRound,
  openingSeries,
  playoffSeriesFields,
  playoffSeriesForTeam,
} from '../../league/playoffs.ts';
import { capRushFinalsMvpOf, capRushNextPlayoffGamePlan } from './playoff-shared.ts';
import { capRushFinalsHomeCourtOf } from './conference-standings.ts';

function seriesOf(
  round: number,
  seriesSlot: number,
  homeCourt: CapRushLeagueStandingsEntry,
  road: CapRushLeagueStandingsEntry,
): CapRushConferenceSeries {
  return {
    seriesId: capRushPlayoffSeriesId(round, seriesSlot),
    ...playoffSeriesFields(round, seriesSlot, homeCourt, road),
    conference: capRushSeriesConferenceOf(round, seriesSlot),
    games: [],
  };
}

export function capRushConferenceOpeningSeries(
  standings: CapRushConferenceStandings,
): CapRushConferenceSeries[] {
  return openingSeries(
    [standings.west.entries, standings.east.entries],
    (seriesSlot, homeCourt, road) => seriesOf(1, seriesSlot, homeCourt, road),
    'cap rush bracket: opening seeds are missing',
  );
}

export function capRushConferenceSeriesForTeam(
  postseason: CapRushConferencePostseason,
  teamId: string,
  round: number,
): CapRushConferenceSeries | null {
  return playoffSeriesForTeam(postseason.series, teamId, round) ?? null;
}

function createNextRound(input: {
  readonly postseason: CapRushConferencePostseason;
}): CapRushConferenceSeries[] {
  const { postseason } = input;
  const standings = postseason.standings;
  if (standings === null || postseason.series.length === 0) return [];
  const currentRound = Math.max(...postseason.series.map((series) => series.round));
  if (currentRound >= CAP_RUSH_PLAYOFF_ROUNDS) return [];
  const current = postseason.series
    .filter((series) => series.round === currentRound)
    .sort((left, right) => left.seriesSlot - right.seriesSlot);
  if (current.some((series) => !capRushSeriesComplete(series))) return [];
  if (postseason.series.some((series) => series.round === currentRound + 1)) return [];
  return advancePlayoffRound({
    round: currentRound + 1,
    previous: current,
    rows: [...standings.west.entries, ...standings.east.entries],
    finalsRound: CAP_RUSH_PLAYOFF_ROUNDS,
    seriesOf: (round, seriesSlot, homeCourt, road) => seriesOf(round, seriesSlot, homeCourt, road),
    finalsHomeCourtId: (left, right) => {
      if (left.conference === right.conference) {
        throw new Error('cap rush bracket: the Finals requires one champion per conference');
      }
      return capRushFinalsHomeCourtOf({
        leftTeamId: left.teamId,
        rightTeamId: right.teamId,
        standings,
        games: standings.games,
      });
    },
    incompleteSeriesMessage: () => 'cap rush bracket: incomplete series',
    unknownWinnerMessage: (teamId) => `cap rush bracket: unknown team ${teamId}`,
  });
}

export function capRushRefreshConferencePostseason(input: {
  readonly postseason: CapRushConferencePostseason;
  readonly userTeamId: string;
}): CapRushConferencePostseason {
  let next: CapRushConferencePostseason = {
    ...input.postseason,
    series: [...input.postseason.series],
  };
  const standings = next.standings;
  if (standings !== null && next.phase === 'playoffs' && next.series.length > 0) {
    const latestRound = Math.max(...next.series.map((series) => series.round));
    const userSeries = capRushConferenceSeriesForTeam(next, input.userTeamId, latestRound);
    if (
      userSeries !== null &&
      capRushSeriesComplete(userSeries) &&
      capRushSeriesWinner(userSeries) !== input.userTeamId
    ) {
      next = {
        ...next,
        userOutcome: { status: 'eliminated', round: latestRound },
      };
    }
  }
  const added = createNextRound({ postseason: next });
  if (added.length > 0) next = { ...next, series: [...next.series, ...added] };
  const finals = next.series.find(
    (series) => series.round === CAP_RUSH_PLAYOFF_ROUNDS && series.seriesSlot === 0,
  );
  const finalsWinner = finals === undefined ? null : capRushSeriesWinner(finals);
  if (finalsWinner !== null) {
    const decided = finalsWinner === input.userTeamId;
    return {
      ...next,
      championTeamId: finalsWinner,
      userOutcome: decided
        ? { status: 'champion', round: CAP_RUSH_PLAYOFF_ROUNDS }
        : next.userOutcome.status === 'pending'
          ? { status: 'eliminated', round: CAP_RUSH_PLAYOFF_ROUNDS }
          : next.userOutcome,
    };
  }
  return next;
}

export type CapRushConferencePostseasonStep =
  | { readonly kind: 'standings' }
  | { readonly kind: 'games'; readonly games: readonly CapRushPlayoffGamePlan[] }
  | { readonly kind: 'finalize' }
  | { readonly kind: 'complete' };

function nextGamePlanOf(input: {
  readonly series: CapRushConferenceSeries;
  readonly runSeed: Seed;
  readonly userTeamId: string;
}): CapRushPlayoffGamePlan {
  return capRushNextPlayoffGamePlan(input);
}

export function capRushConferencePostseasonStep(input: {
  readonly postseason: CapRushConferencePostseason;
  readonly runSeed: Seed;
  readonly userTeamId: string;
}): CapRushConferencePostseasonStep {
  const { postseason } = input;
  if (postseason.phase === 'awaiting-standings') return { kind: 'standings' };
  if (postseason.phase === 'complete') return { kind: 'complete' };
  if (postseason.championTeamId !== null) return { kind: 'finalize' };
  if (postseason.series.length === 0) return { kind: 'standings' };
  const currentRound = Math.max(...postseason.series.map((series) => series.round));
  const current = postseason.series
    .filter((series) => series.round === currentRound)
    .sort((left, right) => left.seriesSlot - right.seriesSlot);
  const userAlive = postseason.userOutcome.status === 'pending';
  const userSeries = userAlive
    ? capRushConferenceSeriesForTeam(postseason, input.userTeamId, currentRound)
    : null;
  const games: CapRushPlayoffGamePlan[] = [];
  for (const series of current) {
    if (series === userSeries) continue;
    if (capRushSeriesComplete(series)) continue;
    games.push(nextGamePlanOf({ series, runSeed: input.runSeed, userTeamId: input.userTeamId }));
  }
  if (userSeries !== null && !capRushSeriesComplete(userSeries)) {
    games.push(
      nextGamePlanOf({ series: userSeries, runSeed: input.runSeed, userTeamId: input.userTeamId }),
    );
  }
  if (games.length === 0) {
    if (
      postseason.series.length === 15 &&
      postseason.series.every((series) => capRushSeriesComplete(series))
    ) {
      return { kind: 'finalize' };
    }
    return { kind: 'games', games: [] };
  }
  return { kind: 'games', games };
}

export function capRushConferenceFinalsMvp(
  postseason: CapRushConferencePostseason,
  userTeamId: string,
): CapRushFinalsMvp | null {
  const champion = postseason.championTeamId;
  if (champion === null) return null;
  const finals = postseason.series.find(
    (series) => series.round === CAP_RUSH_PLAYOFF_ROUNDS && series.seriesSlot === 0,
  );
  if (finals === undefined || capRushSeriesWinner(finals) !== champion) return null;
  return capRushFinalsMvpOf({ games: finals.games, championTeamId: champion, userTeamId });
}

export { capRushSeriesWins, capRushSeriesComplete, capRushSeriesWinner };
