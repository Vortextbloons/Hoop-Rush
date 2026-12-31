import type { GameTapeStatLine, GameResult, GameSimulationInput, SimulationTeam } from '@hoop-rush/data-contracts';
import type { EngineContext } from './kernel.ts';
import { createRng } from './rng.ts';
import { MAX_PERIODS_HARD_CAP, OVERTIME_PERIOD_SECONDS, REGULATION_PERIOD_SECONDS, overtimePeriodsOf } from './clock.ts';
import { GameRecorder, recorderPlayerStatLine, recorderSideStatLine, type SideIndex } from './recorder.ts';
import { createGameState, createTripContext, resolveTrip } from './possession.ts';
import { buildFacts } from './facts.ts';
import { LEAGUE_TALENT_COMPRESSION, prepareTeam, type TeamPrep } from './prepare.ts';

export interface TripObservation {
  period: number;
  offense: SideIndex;
  clockSeconds: number;
  secondsElapsed: number;
  ended: boolean;
  homeScore: number;
  awayScore: number;
  homeLines: readonly GameTapeStatLine[];
  awayLines: readonly GameTapeStatLine[];
  homeTeamLine: GameTapeStatLine;
  awayTeamLine: GameTapeStatLine;
}
export interface PeriodObservation {
  period: number;
  homeScore: number;
  awayScore: number;
}
export interface GameObservers {
  onTrip?: (observation: TripObservation) => void;
  onPeriod?: (observation: PeriodObservation) => void;
}
function playFixedFivePeriods(
  rng: ReturnType<EngineContext['rngFactory']>,
  recorder: GameRecorder,
  state: ReturnType<typeof createGameState>,
  tripContext: ReturnType<typeof createTripContext>,
  observers?: GameObservers,
): { overtimePeriods: number; winner: 'home' | 'away' } {
  let offense: SideIndex = rng.chance(0.5) ? 0 : 1;
  let secondsRemaining = REGULATION_PERIOD_SECONDS;
  let period = 0;
  for (;;) {
    if (period > 0) {
      if (period >= 4 && recorder.sides[0].points !== recorder.sides[1].points) break;
      if (period >= MAX_PERIODS_HARD_CAP) {
        throw new Error(
          `simulation: exceeded hard cap ${String(MAX_PERIODS_HARD_CAP)} periods without a winner (${String(recorder.sides[0].points)}-${String(recorder.sides[1].points)})`,
        );
      }
      observers?.onPeriod?.({ period, homeScore: recorder.sides[0].points, awayScore: recorder.sides[1].points });
      recorder.nextPeriod();
      secondsRemaining = period < 4 ? REGULATION_PERIOD_SECONDS : OVERTIME_PERIOD_SECONDS;
      state.periodIndex = period;
      state.periodFouls = [0, 0];
      tripContext.possessionStart = 'neutral';
    }
    while (secondsRemaining > 0) {
      state.secondsRemaining = secondsRemaining;
      const result = resolveTrip(tripContext, offense);
      secondsRemaining = state.secondsRemaining;
      observers?.onTrip?.({
        period: state.periodIndex + 1,
        offense,
        clockSeconds: secondsRemaining,
        secondsElapsed: result.secondsElapsed,
        ended: result.ended,
        homeScore: recorder.sides[0].points,
        awayScore: recorder.sides[1].points,
        homeLines: recorder.players[0].map(recorderPlayerStatLine),
        awayLines: recorder.players[1].map(recorderPlayerStatLine),
        homeTeamLine: recorderSideStatLine(recorder.sides[0]),
        awayTeamLine: recorderSideStatLine(recorder.sides[1]),
      });
      if (result.ended) offense = (1 - offense) as SideIndex;
      if (!result.ended && result.secondsElapsed === 0 && secondsRemaining > 0) {
        break;
      }
    }
    period += 1;
    if (period >= MAX_PERIODS_HARD_CAP) break;
  }
  const overtimePeriods = overtimePeriodsOf(recorder.sides[0].periodPoints.length);
  recorder.assignMinutes(48 + overtimePeriods * 5);
  const homeScore = recorder.sides[0].points;
  const awayScore = recorder.sides[1].points;
  if (homeScore === awayScore) {
    throw new Error(
      `simulation: game ended tied ${String(homeScore)}-${String(awayScore)} after ${String(overtimePeriods)} overtime periods`,
    );
  }
  const winner = homeScore > awayScore ? 'home' : 'away';
  return { overtimePeriods, winner };
}
function simulatePreparedGame(
  input: GameSimulationInput,
  context: EngineContext,
  observers?: GameObservers,
  preps?: [TeamPrep, TeamPrep],
  interactionPass = true,
): GameResult {
  const rng = context.rngFactory(input.seed);
  const profile = input.profile;
  const teams: [SimulationTeam, SimulationTeam] = [input.home, input.away];
  const recorder = new GameRecorder();
  const state = createGameState();
  const tripContext = createTripContext(rng, recorder, state, profile, teams, undefined, preps, {
    talentCompression: LEAGUE_TALENT_COMPRESSION,
    interactionPass,
  });
  tripContext.externalRng = context.rngFactory !== createRng;
  const { overtimePeriods, winner } = playFixedFivePeriods(rng, recorder, state, tripContext, observers);
  const side = (index: SideIndex): GameResult['home'] => ({
    teamId: index === 0 ? input.home.teamId : input.away.teamId,
    displayName: index === 0 ? input.home.displayName : input.away.displayName,
    box: recorder.teamBox(index, index === 0 ? input.home.teamId : input.away.teamId),
    players: teams[index].players.map((p, slot) => {
      const box = recorder.playerBox(index, slot);
      return { ...box, playerId: p.playerId };
    }),
    shotZones: recorder.zoneSummary(index),
  });
  const result: GameResult = {
    schemaVersion: 1,
    gameNumber: input.gameNumber,
    seed: input.seed,
    engineVersion: context.engineVersion,
    dataVersion: input.dataVersion,
    profileVersion: profile.profileVersion,
    home: side(0),
    away: side(1),
    periodScores: { home: recorder.sides[0].periodPoints, away: recorder.sides[1].periodPoints },
    winner,
    overtimePeriods,
    facts: [],
  };
  result.facts = buildFacts(result);
  return result;
}

export interface GameSimulationOptions {
  /** Basketball interaction pass; fixed-five duel modes opt out to keep seeded series/receipts stable. */
  interactionPass?: boolean;
}
export function simulateGame(
  input: GameSimulationInput,
  context: EngineContext,
  observers?: GameObservers,
  options?: GameSimulationOptions,
): GameResult {
  return simulatePreparedGame(input, context, observers, undefined, options?.interactionPass !== false);
}
export function createGameBatchSimulator(
  context: EngineContext,
  options?: GameSimulationOptions,
): (input: GameSimulationInput, observers?: GameObservers) => GameResult {
  const interactionPass = options?.interactionPass !== false;
  const profiles = new WeakMap<GameSimulationInput['profile'], WeakMap<SimulationTeam['players'], TeamPrep>>();
  return (input, observers) => {
    let teams = profiles.get(input.profile);
    if (teams === undefined) {
      teams = new WeakMap();
      profiles.set(input.profile, teams);
    }
    const preps = [input.home, input.away].map((team) => {
      let prep = teams.get(team.players);
      if (prep === undefined) {
        prep = prepareTeam(team, input.profile, { talentCompression: LEAGUE_TALENT_COMPRESSION, interactionPass });
        teams.set(team.players, prep);
      }
      return prep;
    }) as [TeamPrep, TeamPrep];
    return simulatePreparedGame(input, context, observers, preps, interactionPass);
  };
}
