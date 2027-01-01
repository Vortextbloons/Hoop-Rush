import type {
  EraSimulationProfile,
  FranchiseId,
  UniverseGamePlayback,
  UniversePlayoffState,
  UniverseState,
  LeaguePlayoffFinish,
  LeaguePlayoffSeries,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../sim/kernel.ts';
import {
  advancePlayoffRound,
  playoffHomeTeamIdOf,
  playoffSeriesFields,
  seriesWinnerOf,
  winsNeededForBestOf,
  PLAYOFF_OPENING_PAIRS,
} from '../../league/playoffs.ts';
import { ensureUniverseAwardsLocks, lockUniverseFinalsMvp } from '../awards.ts';
import { awardUniverseBadge } from '../badges.ts';
import { computeUniverseStandings, playoffTeamsPerConferenceFor } from '../projections.ts';
import type { UniverseRuntimeHooks } from '../runtime-hooks.ts';
import { applyUniverseAutoDevelopmentFocus, applyUniverseAutoHealth, applyUniverseAutoRotation } from '../automation-duties.ts';
import { universeAutomationSettingsOf } from '../automation-settings.ts';
import { syncUniverseCoaching } from '../state.ts';
import { simulateUniverseGame } from './game-sim.ts';
import { compareIds } from '../util.ts';

const SERIES_WINS_NEEDED = winsNeededForBestOf(7);

function seriesWinner(series: LeaguePlayoffSeries): string | null {
  return seriesWinnerOf(series, SERIES_WINS_NEEDED);
}

export function finishForLostRoundForTotal(round: number, totalRounds: number): LeaguePlayoffFinish {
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
  return PLAYOFF_OPENING_PAIRS;
}

function matchupSeries(
  seriesId: string,
  round: number,
  seriesSlot: number,
  high: { teamId: string; seed: number },
  low: { teamId: string; seed: number },
): LeaguePlayoffSeries {
  return { seriesId, ...playoffSeriesFields(round, seriesSlot, high, low), games: [] };
}

function seedUniversePlayoffs(state: UniverseState): UniversePlayoffState {
  const qualifiedPerConference = playoffTeamsPerConferenceFor(state.teams);
  const standings = computeUniverseStandings(state, qualifiedPerConference);
  const conferenceRounds = Math.max(1, Math.log2(qualifiedPerConference));
  const totalRounds = conferenceRounds + 1;
  const conferences: Array<{ prefix: 'e' | 'w'; rows: typeof standings.east }> = [
    { prefix: 'e', rows: standings.east },
    { prefix: 'w', rows: standings.west },
  ];
  const series: LeaguePlayoffSeries[] = [];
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
  const userQualified = series.some((entry) => entry.highTeamId === state.userTeamId || entry.lowTeamId === state.userTeamId);
  return { totalRounds, series, championTeamId: null, userFinish: userQualified ? null : 'missed' };
}

function maybeAdvanceRounds(state: UniverseState): void {
  const playoffs = state.playoffs;
  if (playoffs === null) return;
  const rows = new Map<string, { teamId: string; seed: number }>();
  for (const series of playoffs.series) {
    rows.set(series.highTeamId, { teamId: series.highTeamId, seed: series.highSeed });
    rows.set(series.lowTeamId, { teamId: series.lowTeamId, seed: series.lowSeed });
  }
  const roundSeries = (round: number, prefix: 'e' | 'w'): LeaguePlayoffSeries[] =>
    playoffs.series
      .filter((series) => series.round === round && series.seriesId.startsWith(`r${String(round)}-${prefix}`))
      .sort((left, right) => left.seriesSlot - right.seriesSlot);
  const hasRound = (round: number): boolean => playoffs.series.some((series) => series.round === round);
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
            matchupSeries(`r${String(nextRound)}-${prefix}${String(slot)}`, nextRound, slot, high, low),
        }),
      );
    }
    return;
  }
  const finalConferenceRound = playoffs.totalRounds - 1;
  if (roundDone(finalConferenceRound) && !hasRound(playoffs.totalRounds) && playoffs.totalRounds > 1) {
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

export function ensureUniversePlayoffsSeeded(state: UniverseState): void {
  if (state.playoffs !== null || state.season.completedRegularSlots < 82) return;
  state.playoffs = seedUniversePlayoffs(state);
}

export function advanceUniversePlayoffs(
  state: UniverseState,
  profile: EraSimulationProfile,
  context: EngineContext,
  options?: {
    readonly maxGames?: number;
    readonly finish?: boolean;
    readonly record?: boolean;
    readonly experiment?: UniverseRuntimeHooks;
  },
): {
  championReached: boolean;
  gamesSimulated: number;
  userGamesSimulated: number;
  playback: UniverseGamePlayback | null;
  staffNotes: readonly string[];
} {
  const staffSettings = universeAutomationSettingsOf(state);
  const staffNotes: string[] = [];
  const runStaffDuties = (): void => {
    if (staffSettings.autoDevelopmentFocus) {
      const focusNote = applyUniverseAutoDevelopmentFocus(state);
      if (focusNote !== null) staffNotes.push(focusNote);
    }
    if (staffSettings.autoHealth) staffNotes.push(...applyUniverseAutoHealth(state).notes);
    if (staffSettings.autoRotation) {
      const rotationNote = applyUniverseAutoRotation(state);
      if (rotationNote !== null) staffNotes.push(rotationNote);
    }
    syncUniverseCoaching(state);
  };
  if (options?.finish !== true && options?.maxGames === undefined) {
    runStaffDuties();
    return { ...advanceUniversePlayoffStep(state, profile, context, undefined, options?.record === true, options?.experiment), staffNotes };
  }
  const budget = options.finish === true ? Number.POSITIVE_INFINITY : Math.max(1, Math.floor(options.maxGames ?? 1));
  let gamesSimulated = 0;
  let userGamesSimulated = 0;
  let championReached = false;
  let playback: UniverseGamePlayback | null = null;
  for (let guard = 0; guard < 512 && gamesSimulated < budget; guard += 1) {
    runStaffDuties();
    const step = advanceUniversePlayoffStep(
      state,
      profile,
      context,
      budget === Number.POSITIVE_INFINITY ? undefined : budget - gamesSimulated,
      options.record === true,
      options.experiment,
    );
    gamesSimulated += step.gamesSimulated;
    userGamesSimulated += step.userGamesSimulated;
    championReached = step.championReached;
    if (step.playback !== null) playback = step.playback;
    if (step.championReached || step.gamesSimulated === 0) break;
  }
  return { championReached, gamesSimulated, userGamesSimulated, playback, staffNotes };
}

function advanceUniversePlayoffStep(
  state: UniverseState,
  profile: EraSimulationProfile,
  context: EngineContext,
  gameBudget?: number,
  record = false,
  experiment?: UniverseRuntimeHooks,
): { championReached: boolean; gamesSimulated: number; userGamesSimulated: number; playback: UniverseGamePlayback | null } {
  ensureUniverseAwardsLocks(state);
  ensureUniversePlayoffsSeeded(state);
  const playoffs = state.playoffs;
  if (playoffs === null) return { championReached: false, gamesSimulated: 0, userGamesSimulated: 0, playback: null };
  if (playoffs.championTeamId !== null) {
    lockUniverseFinalsMvp(state);
    return { championReached: true, gamesSimulated: 0, userGamesSimulated: 0, playback: null };
  }
  const active = playoffs.series
    .filter((series) => seriesWinner(series) === null)
    .sort((left, right) => left.round - right.round || left.seriesSlot - right.seriesSlot || compareIds(left.seriesId, right.seriesId));
  let simulatedCount = 0;
  let userSimulatedCount = 0;
  let playback: UniverseGamePlayback | null = null;
  for (const series of active) {
    if (gameBudget !== undefined && simulatedCount >= gameBudget) break;
    const ordinal = series.games.length + 1;
    if (ordinal > 7) continue;
    const homeTeamId = playoffHomeTeamIdOf(series.highTeamId, series.lowTeamId, ordinal, 7);
    const awayTeamId = homeTeamId === series.highTeamId ? series.lowTeamId : series.highTeamId;
    const gameId = `hs-${series.seriesId}-g${String(ordinal)}`;
    const dayOffset = 246 + (series.round - 1) * 20 + ordinal * 3;
    const playoffSlot = series.round * 100 + ordinal;
    experiment?.beforeSlot?.(state, playoffSlot, 'playoff');
    const simulated = simulateUniverseGame(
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
      { record, ...(experiment === undefined ? {} : { experiment }) },
    );
    experiment?.afterSlot?.(state, playoffSlot, 'playoff', { gamesSimulated: 1 });
    series.games.push({
      gameId,
      gameOrdinal: ordinal,
      homeTeamId,
      awayTeamId,
      dayOffset: simulated.summary.dayOffset,
      homePoints: simulated.summary.homePoints,
      awayPoints: simulated.summary.awayPoints,
      winnerTeamId: simulated.summary.homePoints > simulated.summary.awayPoints ? homeTeamId : awayTeamId,
    });
    simulatedCount += 1;
    if (homeTeamId === state.userTeamId || awayTeamId === state.userTeamId) {
      userSimulatedCount += 1;
      if (simulated.playback !== null) playback = simulated.playback;
    }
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
  updatePlayoffBadges(state);
  const finals = playoffs.series.find((series) => series.round === playoffs.totalRounds);
  if (finals !== undefined) {
    const champion = seriesWinner(finals);
    if (champion !== null) {
      playoffs.championTeamId = champion as FranchiseId;
      // Immutable championship roster, captured before any offseason moves
      // so permanent accounting credits the players who actually won it.
      playoffs.championRosterPlayerIds ??= state.players.filter((player) => player.teamId === champion).map((player) => player.playerId);
      if (champion === state.userTeamId) playoffs.userFinish = 'champion';
      lockUniverseFinalsMvp(state);
      updatePlayoffBadges(state);
      return { championReached: true, gamesSimulated: simulatedCount, userGamesSimulated: userSimulatedCount, playback };
    }
  }
  return { championReached: false, gamesSimulated: simulatedCount, userGamesSimulated: userSimulatedCount, playback };
}

function updatePlayoffBadges(state: UniverseState): void {
  const playoffs = state.playoffs;
  if (playoffs === null) return;
  let seriesWins = 0;
  for (const series of playoffs.series) {
    if (series.highTeamId !== state.userTeamId && series.lowTeamId !== state.userTeamId) continue;
    if (seriesWinner(series) === state.userTeamId) seriesWins += 1;
  }
  if (seriesWins > 0) {
    awardUniverseBadge(state, {
      id: 'series-winner',
      label: 'Series Winner',
      detail: `${String(seriesWins)} playoff series win(s)`,
      earnedSeasonKey: state.seasonKey,
    });
  }
  const finish = playoffs.userFinish;
  if (finish === 'conference-finals' || finish === 'finals' || finish === 'champion') {
    awardUniverseBadge(state, {
      id: 'conference-finals',
      label: 'Conference Finals',
      detail: `${state.seasonKey} conference finals run`,
      earnedSeasonKey: state.seasonKey,
    });
  }
  if (finish === 'finals' || finish === 'champion') {
    awardUniverseBadge(state, {
      id: 'finals-bound',
      label: 'Finals Bound',
      detail: `${state.seasonKey} NBA Finals appearance`,
      earnedSeasonKey: state.seasonKey,
    });
  }
  if (finish === 'champion') {
    awardUniverseBadge(state, { id: 'champion', label: 'Champions', detail: `${state.seasonKey} title`, earnedSeasonKey: state.seasonKey });
  }
}
