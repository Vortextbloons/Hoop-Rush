import type { EffectsHook } from '../game/effects.ts';
import { MAX_PERIODS_HARD_CAP } from '../sim/clock.ts';
import { ENGINE_CONSTANTS } from '../sim/constants.ts';
import type { EngineContext } from '../sim/kernel.ts';
import { createGameState, createTripContext, resolveTrip } from '../sim/possession.ts';
import { GameRecorder, type SideIndex } from '../sim/recorder.ts';
import { createRng } from '../sim/rng.ts';
import {
  FULL_COURT_FOUL_LIMIT,
  FULL_COURT_MIN_ROSTER,
  FullCourtSetupError,
  fullCourtEraHomeCourtScale,
  fullCourtEraMarginScale,
  resolveRotationPlan,
} from './rotation.ts';
import { fullCourtPaceMultiplier, fullCourtProfiledPace, fullCourtTacticsEffects, resolveFullCourtTactics } from './tactics.ts';
import { LineupFactTracker, TripDeltaTracker } from './game-trackers.ts';
import {
  OVERTIME_PERIOD_SECONDS,
  REGULATION_PERIOD_SECONDS,
  RotationRuntime,
  applyBreakRecovery,
  awardEmergencyTechnicals,
  chargeTime,
  drawInGameInjuries,
  fullCourtStaggering,
  fullCourtStreamSeed,
  gameRotationInput,
  refreshFouls,
  refreshLineups,
  resolveSubstitutions,
  setRecorderActiveUnits,
  syncKernel,
  teamResult,
  type FullCourtCoachContext,
  type FullCourtCoachRosterEntry,
  type FullCourtGameInput,
  type FullCourtGameLineupFacts,
  type FullCourtGameOptions,
  type FullCourtGameResult,
  type FullCourtInGameInjury,
  type FullCourtRecordedGameOutput,
  type FullCourtTapeEvent,
  type FoulCharge,
} from './game-runtime.ts';

export {
  FULL_COURT_SEED_VERSION,
  fullCourtStreamSeed,
  type FullCourtCoachContext,
  type FullCourtCoachDecision,
  type FullCourtCoachRosterEntry,
  type FullCourtGameInput,
  type FullCourtGameLineupFacts,
  type FullCourtGameOptions,
  type FullCourtGameResult,
  type FullCourtInGameInjury,
  type FullCourtLineupFactRow,
  type FullCourtLineupPairFactRow,
  type FullCourtLineupStint,
  type FullCourtPlayerLine,
  type FullCourtRecordedGameOutput,
  type FullCourtSeedStream,
  type FullCourtTapeEvent,
  type FullCourtTapePlayerDelta,
  type FullCourtTeamGameInput,
  type FullCourtTeamResult,
} from './game-runtime.ts';
export { checkFullCourtGameResult, fullCourtGameDigest, fullCourtPlayerSecondCeiling, fullCourtTeamSeconds } from './game-checks.ts';

const EMPTY_FOUL_CHARGES: readonly FoulCharge[] = [];

export function simulateFullCourtGame(
  input: FullCourtGameInput,
  context: EngineContext,
  options: FullCourtGameOptions = {},
): FullCourtGameResult {
  return runFullCourtGame(input, context, options).result;
}

export function simulateRecordedFullCourtGame(
  input: FullCourtGameInput,
  context: EngineContext,
  options: FullCourtGameOptions = {},
): FullCourtRecordedGameOutput {
  const run = runFullCourtGame(input, context, { ...options, record: true });
  return { result: run.result, tape: run.tape ?? [] };
}

const profiledPaceCache = new WeakMap<Parameters<typeof fullCourtProfiledPace>[0], Map<number, ReturnType<typeof fullCourtProfiledPace>>>();

function cachedFullCourtProfiledPace(
  profile: Parameters<typeof fullCourtProfiledPace>[0],
  multiplier: number,
): ReturnType<typeof fullCourtProfiledPace> {
  if (multiplier === 1) return profile;
  let byMultiplier = profiledPaceCache.get(profile);
  if (byMultiplier === undefined) {
    byMultiplier = new Map();
    profiledPaceCache.set(profile, byMultiplier);
  }
  const existing = byMultiplier.get(multiplier);
  if (existing !== undefined) return existing;
  const created = fullCourtProfiledPace(profile, multiplier);
  byMultiplier.set(multiplier, created);
  return created;
}

export const FULL_COURT_HOME_COURT_MAKE_BONUS = 8_000;

function fullCourtHomeCourtEffects(base: EffectsHook | undefined, bonus: number): EffectsHook {
  return {
    makeAdjustment(facts) {
      return (base?.makeAdjustment(facts) ?? 0) + (facts.offenseSide === 0 ? bonus : -bonus);
    },
    turnoverAdjustment(facts) {
      return base?.turnoverAdjustment(facts) ?? 0;
    },
    assistAdjustment(facts) {
      return base?.assistAdjustment(facts) ?? 0;
    },
    setActiveUnits(homeUnit, awayUnit) {
      base?.setActiveUnits(homeUnit, awayUnit);
    },
    recordStintSeconds(side, seconds, activeVersions) {
      base?.recordStintSeconds(side, seconds, activeVersions);
    },
    recordTrip(facts) {
      base?.recordTrip(facts);
    },
    halftime() {
      base?.halftime();
    },
  };
}

export interface FullCourtGameRun {
  readonly result: FullCourtGameResult;
  readonly tape: readonly FullCourtTapeEvent[] | null;
  readonly lineupFacts?: FullCourtGameLineupFacts | null;
  readonly inGameInjuries?: readonly FullCourtInGameInjury[];
}

export function runFullCourtGame(input: FullCourtGameInput, context: EngineContext, options: FullCourtGameOptions = {}): FullCourtGameRun {
  return runFullCourtGameInner(input, context, options);
}

function runFullCourtGameInner(input: FullCourtGameInput, context: EngineContext, options: FullCourtGameOptions = {}): FullCourtGameRun {
  const interactionPass = options.interactionPass !== false;
  const adaptationScale = options.adaptationScale ?? 1;
  const fatigueScale = options.fatigueScale ?? 1;
  if (input.home.teamId === input.away.teamId) {
    throw new FullCourtSetupError('invalid-lineup', 'full court requires distinct home and away team ids');
  }
  if (input.home.roster.length < FULL_COURT_MIN_ROSTER || input.away.roster.length < FULL_COURT_MIN_ROSTER) {
    throw new FullCourtSetupError('roster-size', `full court requires at least ${String(FULL_COURT_MIN_ROSTER)} players per roster`);
  }
  const homePlan = resolveRotationPlan(
    input.home.roster,
    gameRotationInput(input.home.rotation),
    input.home.availability ?? [],
    fullCourtStaggering(input.home),
  );
  const awayPlan = resolveRotationPlan(
    input.away.roster,
    gameRotationInput(input.away.rotation),
    input.away.availability ?? [],
    fullCourtStaggering(input.away),
  );
  const homeTactics = resolveFullCourtTactics(input.home.tactics);
  const awayTactics = resolveFullCourtTactics(input.away.tactics);
  const profile = cachedFullCourtProfiledPace(input.profile, fullCourtPaceMultiplier([homeTactics, awayTactics]));
  const garbageMarginScale = fullCourtEraMarginScale(input.profile.parameters);
  const home = new RotationRuntime(
    homePlan,
    0,
    input.home.teamId,
    input.home.displayName,
    profile,
    homeTactics,
    awayTactics.defense,
    input.home.hierarchy,
    interactionPass,
    adaptationScale,
  );
  const away = new RotationRuntime(
    awayPlan,
    1,
    input.away.teamId,
    input.away.displayName,
    profile,
    awayTactics,
    homeTactics.defense,
    input.away.hierarchy,
    interactionPass,
    adaptationScale,
  );
  const runtimes: readonly [RotationRuntime, RotationRuntime] = [home, away];
  refreshLineups(runtimes);

  const recorder = new GameRecorder([homePlan.roster.length, awayPlan.roster.length]);
  setRecorderActiveUnits(recorder, 0, home.activeRecorderIndices());
  setRecorderActiveUnits(recorder, 1, away.activeRecorderIndices());
  const state = createGameState();
  const possessionRng = context.rngFactory(fullCourtStreamSeed(input.seed, 'possession'));
  const tipRng = context.rngFactory(fullCourtStreamSeed(input.seed, 'tip'));
  const technicalRng = context.rngFactory(fullCourtStreamSeed(input.seed, 'technical'));
  const injuryRng = options.inGameInjuryHazards === undefined ? null : context.rngFactory(fullCourtStreamSeed(input.seed, 'injury'));
  const inGameInjuries: FullCourtInGameInjury[] = [];
  const tacticalEffects = fullCourtTacticsEffects(options.effects, [homeTactics, awayTactics]);
  const chosenEffects =
    tacticalEffects !== options.effects &&
    [homePlan, awayPlan].some((plan) => plan.roster.some((player, index) => plan.available[index] && player.playerVersionId === undefined))
      ? options.effects
      : tacticalEffects;
  const legacyVersionless = [homePlan, awayPlan].some((plan) =>
    plan.roster.some((player, index) => plan.available[index] && player.playerVersionId === undefined),
  );
  const homeCourtBonus =
    options.neutralVenue === true
      ? 0
      : Math.round(
          FULL_COURT_HOME_COURT_MAKE_BONUS * fullCourtEraHomeCourtScale(input.profile.parameters) * (options.homeCourtBonusScale ?? 1),
        );
  const effects = legacyVersionless ? chosenEffects : fullCourtHomeCourtEffects(chosenEffects, homeCourtBonus);
  const ctx = createTripContext(possessionRng, recorder, state, profile, [home.lineup.team, away.lineup.team], effects, [
    home.lineup.prep,
    away.lineup.prep,
  ]);
  ctx.externalRng = context.rngFactory !== createRng;
  ctx.disqualificationLimit = FULL_COURT_FOUL_LIMIT;
  ctx.teamUnits = [home.lineup.units, away.lineup.units];
  effects?.setActiveUnits(home.lineup.units, away.lineup.units);

  const coachHook = options.coach;
  const homeRosterEntries: FullCourtCoachRosterEntry[] = home.plan.roster.map((player) => ({
    playerId: player.playerId,
    playerVersionId: player.playerVersionId,
    displayName: player.displayName,
  }));
  const awayRosterEntries: FullCourtCoachRosterEntry[] = away.plan.roster.map((player) => ({
    playerId: player.playerId,
    playerVersionId: player.playerVersionId,
    displayName: player.displayName,
  }));
  const foulsOf = (runtime: RotationRuntime, side: SideIndex): Record<string, number> => {
    const counts: Record<string, number> = {};
    const map = ctx.personalFouls[side];
    const roster = runtime.plan.roster;
    for (let index = 0; index < roster.length; index += 1) {
      const player = roster[index]!;
      const key = runtime.plan.playerKeys[index];
      counts[player.playerId] = key === undefined ? (runtime.fouls[index] ?? 0) : (map[key] ?? runtime.fouls[index] ?? 0);
    }
    return counts;
  };
  let homeFoulsCache: Record<string, number> | null = null;
  let awayFoulsCache: Record<string, number> | null = null;
  type MutableCoachContext = { -readonly [K in keyof FullCourtCoachContext]: FullCourtCoachContext[K] };
  const coachContext = {
    period: 0,
    secondsRemaining: 0,
    periodSecondsRemaining: 0,
    globalSeconds: 0,
    homePoints: 0,
    awayPoints: 0,
    homePlayerIds: [] as readonly string[],
    awayPlayerIds: [] as readonly string[],
    get homeFouls() {
      homeFoulsCache ??= foulsOf(home, 0);
      return homeFoulsCache;
    },
    get awayFouls() {
      awayFoulsCache ??= foulsOf(away, 1);
      return awayFoulsCache;
    },
    homeRoster: homeRosterEntries,
    awayRoster: awayRosterEntries,
    deadBall: false,
  } as MutableCoachContext;
  const resetClosing = (runtime: RotationRuntime, five: readonly string[] | undefined): void => {
    if (five === undefined) return;
    runtime.setClosingFive(five);
  };
  const timeoutCoach = (runtime: RotationRuntime): void => {
    for (const index of runtime.slots) {
      runtime.energy[index] = Math.min(1, (runtime.energy[index] ?? 1) + 0.06);
    }
  };
  const challengeCoach = (
    runtime: RotationRuntime,
    side: SideIndex,
    ruling: { readonly playerId: string; readonly upheld: boolean } | undefined,
  ): void => {
    if (ruling === undefined || !ruling.upheld) return;
    const index = runtime.plan.roster.findIndex(
      (player) => player.playerId === ruling.playerId || player.playerVersionId === ruling.playerId,
    );
    if (index < 0 || (runtime.fouls[index] ?? 0) <= 0) return;
    runtime.fouls[index] = Math.max(0, (runtime.fouls[index] ?? 0) - 1);
    const key = runtime.plan.playerKeys[index];
    if (key !== undefined) {
      const map = ctx.personalFouls[side];
      map[key] = Math.max(0, (map[key] ?? 0) - 1);
    }
    const recordedPlayer = recorder.players[side][index];
    if (recordedPlayer !== undefined && recordedPlayer.fouls > 0) recordedPlayer.fouls -= 1;
    if (recorder.sides[side].fouls > 0) recorder.sides[side].fouls -= 1;
  };
  const runCoach = (globalSeconds: number, period: number, secondsRemaining: number, deadBall: boolean): void => {
    if (coachHook === undefined) return;
    homeFoulsCache = null;
    awayFoulsCache = null;
    coachContext.period = period;
    coachContext.secondsRemaining = secondsRemaining;
    coachContext.periodSecondsRemaining = secondsRemaining;
    coachContext.globalSeconds = globalSeconds;
    coachContext.homePoints = recorder.sides[0].points;
    coachContext.awayPoints = recorder.sides[1].points;
    coachContext.homePlayerIds = home.activePlayerIds();
    coachContext.awayPlayerIds = away.activePlayerIds();
    coachContext.deadBall = deadBall;
    const decision = coachHook(coachContext);
    if (decision === undefined || decision === null) return;
    resetClosing(home, decision.homeClosingFive);
    resetClosing(away, decision.awayClosingFive);
    if (decision.homeTimeout === true) timeoutCoach(home);
    if (decision.awayTimeout === true) timeoutCoach(away);
    challengeCoach(home, 0, decision.homeChallenge);
    challengeCoach(away, 1, decision.awayChallenge);
  };

  const tape: FullCourtTapeEvent[] | null = options.record === true ? [] : null;
  const lineupFacts = options.lineupFacts === true ? new LineupFactTracker() : null;
  const tripDeltas = tape === null && lineupFacts === null ? null : new TripDeltaTracker([home.plan.roster, away.plan.roster]);
  home.beginStint(0, recorder);
  away.beginStint(0, recorder);

  const openingTipWinner: SideIndex = tipRng.chance(0.5) ? 0 : 1;
  let offense = openingTipWinner;
  let globalSeconds = 0;
  let period = 0;
  const largestDeficit = { home: 0, away: 0 };
  const trackDeficit = () => {
    const margin = recorder.sides[0].points - recorder.sides[1].points;
    if (margin > largestDeficit.away) largestDeficit.away = margin;
    else if (-margin > largestDeficit.home) largestDeficit.home = -margin;
  };

  for (;;) {
    if (period > 0) {
      const homeScore = recorder.sides[0].points;
      const awayScore = recorder.sides[1].points;
      if (period >= 4 && homeScore !== awayScore) break;
      if (period >= MAX_PERIODS_HARD_CAP) {
        throw new Error(
          `full court: exceeded ${String(MAX_PERIODS_HARD_CAP)} periods without a winner (${String(homeScore)}-${String(awayScore)})`,
        );
      }
      for (const runtime of runtimes) runtime.closeStint(globalSeconds, recorder);
      recorder.nextPeriod();
      state.periodIndex = period;
      state.periodFouls = [0, 0];
      ctx.possessionStart = 'neutral';
      if (period >= 4) {
        offense = tipRng.chance(0.5) ? 0 : 1;
      } else {
        offense = period === 3 ? openingTipWinner : ((1 - openingTipWinner) as SideIndex);
      }
      applyBreakRecovery(runtimes, period, effects);
      tape?.push({ kind: 'period', period, homeScore: recorder.sides[0].points, awayScore: recorder.sides[1].points });
      runCoach(globalSeconds, period, period < 4 ? REGULATION_PERIOD_SECONDS : OVERTIME_PERIOD_SECONDS, true);
      refreshFouls(runtimes, ctx);
      resolveSubstitutions(
        runtimes,
        recorder,
        {
          globalSeconds,
          period,
          periodSecondsRemaining: period < 4 ? REGULATION_PERIOD_SECONDS : OVERTIME_PERIOD_SECONDS,
          scoreMargin: Math.abs(recorder.sides[0].points - recorder.sides[1].points),
          legalWindow: true,
          garbageMarginScale,
          ...(options.playoffFoulTolerance === undefined ? {} : { playoffFoulTolerance: options.playoffFoulTolerance }),
          ...(options.maxPlayerSeconds === undefined ? {} : { maxPlayerSeconds: options.maxPlayerSeconds }),
        },
        tape,
      );
      refreshLineups(runtimes);
      syncKernel(ctx, runtimes, recorder, effects);
    } else {
      runCoach(globalSeconds, period, REGULATION_PERIOD_SECONDS, true);
      resolveSubstitutions(
        runtimes,
        recorder,
        {
          globalSeconds,
          period,
          periodSecondsRemaining: REGULATION_PERIOD_SECONDS,
          scoreMargin: 0,
          legalWindow: true,
          garbageMarginScale,
          ...(options.playoffFoulTolerance === undefined ? {} : { playoffFoulTolerance: options.playoffFoulTolerance }),
          ...(options.maxPlayerSeconds === undefined ? {} : { maxPlayerSeconds: options.maxPlayerSeconds }),
        },
        tape,
      );
      refreshLineups(runtimes);
      syncKernel(ctx, runtimes, recorder, effects);
    }

    let secondsRemaining = period < 4 ? REGULATION_PERIOD_SECONDS : OVERTIME_PERIOD_SECONDS;
    while (secondsRemaining > 0) {
      state.secondsRemaining = secondsRemaining;
      const trackTrip = tape !== null || lineupFacts !== null;
      const homeUnit = trackTrip ? home.activePlayerIds() : null;
      const awayUnit = trackTrip ? away.activePlayerIds() : null;
      const trip = resolveTrip(ctx, offense);
      if (!trip.ended && trip.secondsElapsed === 0 && state.secondsRemaining > 0) {
        if (state.secondsRemaining >= ENGINE_CONSTANTS.minimumStartSeconds) {
          throw new Error(`full court: trip stalled with ${String(state.secondsRemaining)}s remaining`);
        }
        state.secondsRemaining = 0;
      }
      const secondsElapsed = secondsRemaining - state.secondsRemaining;
      secondsRemaining = state.secondsRemaining;
      globalSeconds += secondsElapsed;
      chargeTime(runtimes, secondsElapsed, effects, fatigueScale);
      if (injuryRng !== null && options.inGameInjuryHazards !== undefined) {
        drawInGameInjuries(runtimes, options.inGameInjuryHazards, secondsElapsed, injuryRng, period, secondsRemaining, inGameInjuries);
      }
      trackDeficit();
      runCoach(globalSeconds, period, secondsRemaining, trip.ended || secondsRemaining === 0);
      let foulCharges: readonly FoulCharge[] = EMPTY_FOUL_CHARGES;
      if (ctx.foulsChanged === true) {
        ctx.foulsChanged = false;
        foulCharges = refreshFouls(runtimes, ctx);
      }

      // Tape needs full 14-field deltas; facts-only tracking reads just the
      // four counters pairs accumulate (see TripDeltaTracker.captureLight).
      const deltas = tape !== null ? tripDeltas?.capture(recorder) : undefined;
      const lightDeltas = tape === null && lineupFacts !== null ? tripDeltas?.captureLight(recorder) : undefined;
      if (tape !== null && homeUnit !== null && awayUnit !== null) {
        tape.push({
          kind: 'trip',
          period,
          clockSeconds: secondsRemaining,
          secondsElapsed,
          offense,
          ended: trip.ended,
          nextPossessionStart: ctx.possessionStart,
          homeScore: recorder.sides[0].points,
          awayScore: recorder.sides[1].points,
          homeUnit,
          awayUnit,
          ...(deltas === undefined ? {} : { deltas }),
        });
      }
      if (lineupFacts !== null && homeUnit !== null && awayUnit !== null) {
        if (tape !== null) {
          lineupFacts.recordTrip(homeUnit, awayUnit, offense, trip.ended, recorder.sides[0].points, recorder.sides[1].points, deltas);
        } else {
          lineupFacts.recordTripLight(
            homeUnit,
            awayUnit,
            offense,
            trip.ended,
            recorder.sides[0].points,
            recorder.sides[1].points,
            lightDeltas,
          );
        }
      }

      if (trip.ended) offense = (1 - offense) as SideIndex;
      const legalWindow = secondsRemaining > 0 && ctx.possessionStart === 'deadBall';
      const boundary = {
        globalSeconds,
        period,
        periodSecondsRemaining: secondsRemaining,
        scoreMargin: Math.abs(recorder.sides[0].points - recorder.sides[1].points),
        legalWindow,
        garbageMarginScale,
        ...(options.playoffFoulTolerance === undefined ? {} : { playoffFoulTolerance: options.playoffFoulTolerance }),
        ...(options.maxPlayerSeconds === undefined ? {} : { maxPlayerSeconds: options.maxPlayerSeconds }),
      };
      if (foulCharges.length > 0) {
        const foulUnits: readonly [readonly string[], readonly string[]] = [home.lineup.units, away.lineup.units];
        resolveSubstitutions(runtimes, recorder, { ...boundary, legalWindow: false }, tape);
        if (refreshLineups(runtimes)) {
          syncKernel(ctx, runtimes, recorder, effects);
        }
        awardEmergencyTechnicals(
          runtimes,
          recorder,
          foulCharges,
          foulUnits,
          technicalRng,
          profile,
          period,
          secondsRemaining,
          tape,
          lineupFacts,
          trackDeficit,
        );
      }
      resolveSubstitutions(
        runtimes,
        recorder,
        { ...boundary, scoreMargin: Math.abs(recorder.sides[0].points - recorder.sides[1].points) },
        tape,
      );
      if (refreshLineups(runtimes)) {
        syncKernel(ctx, runtimes, recorder, effects);
      }
    }
    period += 1;
    if (period >= MAX_PERIODS_HARD_CAP) break;
  }

  for (const runtime of runtimes) runtime.closeStint(globalSeconds, recorder);
  const overtimePeriods = Math.max(0, recorder.sides[0].periodPoints.length - 4);
  const homeScore = recorder.sides[0].points;
  const awayScore = recorder.sides[1].points;
  if (homeScore === awayScore) {
    throw new Error(
      `full court: game ended tied ${String(homeScore)}-${String(awayScore)} after ${String(overtimePeriods)} overtime periods`,
    );
  }
  const result: FullCourtGameResult = {
    schemaVersion: 1,
    seed: input.seed,
    gameNumber: input.gameNumber,
    engineVersion: context.engineVersion,
    dataVersion: input.dataVersion,
    profileVersion: profile.profileVersion,
    home: teamResult(home, recorder),
    away: teamResult(away, recorder),
    periodScores: { home: [...recorder.sides[0].periodPoints], away: [...recorder.sides[1].periodPoints] },
    winner: homeScore > awayScore ? 'home' : 'away',
    overtimePeriods,
    totalSeconds: globalSeconds,
    largestDeficit,
  };
  return {
    result,
    tape,
    lineupFacts: lineupFacts?.finish(result) ?? null,
    ...(options.inGameInjuryHazards === undefined ? {} : { inGameInjuries }),
  };
}
