import type {
  EraSimulationProfile,
  FranchiseId,
  HotSeatPlayoffState,
  HotSeatState,
  RewritePlayoffFinish,
  RewritePlayoffSeries,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../../sim/kernel.ts';
import {
  advancePlayoffRound,
  openingSeries,
  playoffHomeTeamIdOf,
  playoffSeriesFields,
  seriesWinnerOf,
  winsNeededForBestOf,
  PLAYOFF_OPENING_PAIRS,
} from '../../../league/playoffs.ts';
import { computeHotSeatStandings, playoffTeamsPerConferenceFor } from '../projections.ts';
import { simulateHotSeatGame } from './game-sim.ts';
import { compareIds } from '../util.ts';

const SERIES_WINS_NEEDED = winsNeededForBestOf(7);

function seriesWinner(series: RewritePlayoffSeries): string | null {
  return seriesWinnerOf(series, SERIES_WINS_NEEDED);
}

export function finishForLostRoundForTotal(
  round: number,
  totalRounds: number,
): RewritePlayoffFinish {
  if (round >= totalRounds) return 'finals';
  if (round === totalRounds - 1) return 'conference-finals';
  if (round === totalRounds - 2) return 'semifinals';
  return 'first-round';
}

function openingPairings(teamCount: number): readonly (readonly [number, number])[] {
  if (teamCount === 2) return [[1, 2]];
  if (teamCount === 4)
    return [
      [1, 4],
      [2, 3],
    ];
  // Eight-team bracket keeps the shared 1v8 / 4v5 / 3v6 / 2v7 order.
  return PLAYOFF_OPENING_PAIRS;
}

function matchupSeries(
  seriesId: string,
  round: number,
  seriesSlot: number,
  high: { teamId: string; seed: number },
  low: { teamId: string; seed: number },
): RewritePlayoffSeries {
  return {
    seriesId,
    ...playoffSeriesFields(round, seriesSlot, high, low),
    games: [],
  };
}

export function seedHotSeatPlayoffs(state: HotSeatState): HotSeatPlayoffState {
  const qualifiedPerConference = playoffTeamsPerConferenceFor(state.teams);
  const standings = computeHotSeatStandings(state, qualifiedPerConference);
  const conferenceRounds = Math.max(1, Math.log2(qualifiedPerConference));
  const totalRounds = conferenceRounds + 1;
  const conferences: Array<{ prefix: 'e' | 'w'; rows: typeof standings.east }> = [
    { prefix: 'e', rows: standings.east },
    { prefix: 'w', rows: standings.west },
  ];
  const series: RewritePlayoffSeries[] = [];
  for (const { prefix, rows } of conferences) {
    const qualified = rows.filter((row) => row.qualified).slice(0, qualifiedPerConference);
    for (const [slot, [highSeed, lowSeed]] of openingPairings(qualifiedPerConference).entries()) {
      const high = qualified[highSeed - 1];
      const low = qualified[lowSeed - 1];
      if (high === undefined || low === undefined) {
        throw new Error(`hot seat playoffs: missing seed for ${prefix}${String(slot)}`);
      }
      series.push(
        matchupSeries(
          `r1-${prefix}${String(slot)}`,
          1,
          slot,
          { teamId: high.teamId, seed: high.seed },
          { teamId: low.teamId, seed: low.seed },
        ),
      );
    }
  }
  const userQualified = series.some(
    (entry) => entry.highTeamId === state.userTeamId || entry.lowTeamId === state.userTeamId,
  );
  return {
    totalRounds,
    series,
    championTeamId: null,
    userFinish: userQualified ? null : 'missed',
  };
}

function maybeAdvanceRounds(state: HotSeatState): void {
  const playoffs = state.playoffs;
  if (playoffs === null) return;
  const rows = new Map<string, { teamId: string; seed: number }>();
  for (const series of playoffs.series) {
    rows.set(series.highTeamId, { teamId: series.highTeamId, seed: series.highSeed });
    rows.set(series.lowTeamId, { teamId: series.lowTeamId, seed: series.lowSeed });
  }
  const roundSeries = (round: number, prefix: 'e' | 'w'): RewritePlayoffSeries[] =>
    playoffs.series
      .filter(
        (series) =>
          series.round === round && series.seriesId.startsWith(`r${String(round)}-${prefix}`),
      )
      .sort((left, right) => left.seriesSlot - right.seriesSlot);
  const hasRound = (round: number): boolean =>
    playoffs.series.some((series) => series.round === round);
  const roundDone = (round: number): boolean => {
    const list = playoffs.series.filter((series) => series.round === round);
    return list.length > 0 && list.every((series) => seriesWinner(series) !== null);
  };
  for (let round = 1; round < playoffs.totalRounds - 1; round += 1) {
    if (!roundDone(round) || hasRound(round + 1)) continue;
    for (const prefix of ['e', 'w'] as const) {
      const previous = roundSeries(round, prefix);
      if (previous.length < 2 || previous.length % 2 !== 0) continue;
      playoffs.series.push(
        ...advancePlayoffRound({
          round: round + 1,
          previous,
          rows,
          finalsRound: playoffs.totalRounds,
          winnerOf: seriesWinner,
          seriesOf: (nextRound, slot, high, low) =>
            matchupSeries(
              `r${String(nextRound)}-${prefix}${String(slot)}`,
              nextRound,
              slot,
              high,
              low,
            ),
        }),
      );
    }
    return;
  }
  const finalConferenceRound = playoffs.totalRounds - 1;
  if (
    roundDone(finalConferenceRound) &&
    !hasRound(playoffs.totalRounds) &&
    playoffs.totalRounds > 1
  ) {
    const eastFinal = roundSeries(finalConferenceRound, 'e')[0];
    const westFinal = roundSeries(finalConferenceRound, 'w')[0];
    if (eastFinal === undefined || westFinal === undefined) return;
    const eastWinner = seriesWinner(eastFinal);
    const westWinner = seriesWinner(westFinal);
    if (eastWinner === null || westWinner === null) return;
    const finalsRows = new Map<string, { teamId: string; seed: number }>();
    finalsRows.set(eastWinner, rows.get(eastWinner) ?? { teamId: eastWinner, seed: 1 });
    finalsRows.set(westWinner, rows.get(westWinner) ?? { teamId: westWinner, seed: 1 });
    playoffs.series.push(
      ...advancePlayoffRound({
        round: playoffs.totalRounds,
        previous: [eastFinal, westFinal],
        rows: finalsRows,
        finalsRound: playoffs.totalRounds,
        winnerOf: seriesWinner,
        finalsHomeCourtId: (left, right) => (left.seed <= right.seed ? left.teamId : right.teamId),
        seriesOf: (round, slot, high, low) => ({
          seriesId: `r${String(round)}-f${String(slot)}`,
          ...playoffSeriesFields(round, slot, high, low),
          games: [],
        }),
      }),
    );
    return;
  }
  // Degenerate one-round league: both conference leaders meet in the finals directly.
  if (playoffs.totalRounds === 1 && !hasRound(1)) {
    const east = roundSeries(1, 'e')[0];
    const west = roundSeries(1, 'w')[0];
    if (east !== undefined && west !== undefined && roundDone(1)) {
      const eastWinner = seriesWinner(east);
      const westWinner = seriesWinner(west);
      if (eastWinner !== null && westWinner !== null) {
        playoffs.series.push(
          ...advancePlayoffRound({
            round: 1,
            previous: [east, west],
            rows,
            finalsRound: 1,
            winnerOf: seriesWinner,
            seriesOf: (round, slot, high, low) => ({
              seriesId: `r${String(round)}-f${String(slot)}`,
              ...playoffSeriesFields(round, slot, high, low),
              games: [],
            }),
          }),
        );
      }
    }
  }
}

/**
 * Seeds the bracket from standings; only called once when the regular season
 * reaches slot 82 (or lazily by the first playoff advance).
 */
export function ensureHotSeatPlayoffsSeeded(state: HotSeatState): void {
  if (state.playoffs !== null || state.season.completedRegularSlots < 82) return;
  state.playoffs = seedHotSeatPlayoffs(state);
}

export function advanceHotSeatPlayoffs(
  state: HotSeatState,
  profile: EraSimulationProfile,
  context: EngineContext,
): { championReached: boolean; gamesSimulated: number } {
  ensureHotSeatPlayoffsSeeded(state);
  const playoffs = state.playoffs;
  if (playoffs === null) return { championReached: false, gamesSimulated: 0 };
  if (playoffs.championTeamId !== null) return { championReached: true, gamesSimulated: 0 };
  const active = playoffs.series
    .filter((series) => seriesWinner(series) === null)
    .sort(
      (left, right) =>
        left.round - right.round ||
        left.seriesSlot - right.seriesSlot ||
        compareIds(left.seriesId, right.seriesId),
    );
  for (const series of active) {
    const ordinal = series.games.length + 1;
    if (ordinal > 7) continue;
    const homeTeamId = playoffHomeTeamIdOf(series.highTeamId, series.lowTeamId, ordinal, 7);
    const awayTeamId = homeTeamId === series.highTeamId ? series.lowTeamId : series.highTeamId;
    const gameId = `hs-${series.seriesId}-g${String(ordinal)}`;
    const dayOffset = 246 + (series.round - 1) * 20 + ordinal * 3;
    const simulated = simulateHotSeatGame(
      state,
      {
        gameId,
        phase: 'playoff',
        slot: 0,
        round: series.round,
        seriesId: series.seriesId,
        gameOrdinal: ordinal,
        dayOffset,
        homeTeamId,
        awayTeamId,
      },
      profile,
      context,
    );
    series.games.push({
      gameId,
      gameOrdinal: ordinal,
      homeTeamId,
      awayTeamId,
      dayOffset: simulated.summary.dayOffset,
      homePoints: simulated.summary.homePoints,
      awayPoints: simulated.summary.awayPoints,
      winnerTeamId:
        simulated.summary.homePoints > simulated.summary.awayPoints ? homeTeamId : awayTeamId,
    });
  }
  for (const series of playoffs.series) {
    if (series.highTeamId !== state.userTeamId && series.lowTeamId !== state.userTeamId) continue;
    const winner = seriesWinner(series);
    if (winner === null) continue;
    if (winner === state.userTeamId) {
      if (series.round === playoffs.totalRounds) playoffs.userFinish = 'champion';
    } else if (playoffs.userFinish === null) {
      playoffs.userFinish = finishForLostRoundForTotal(series.round, playoffs.totalRounds);
    }
  }
  maybeAdvanceRounds(state);
  const finals = playoffs.series.find((series) => series.round === playoffs.totalRounds);
  if (finals !== undefined) {
    const champion = seriesWinner(finals);
    if (champion !== null) {
      playoffs.championTeamId = champion as FranchiseId;
      if (champion === state.userTeamId) playoffs.userFinish = 'champion';
      return { championReached: true, gamesSimulated: active.length };
    }
  }
  return { championReached: false, gamesSimulated: active.length };
}
