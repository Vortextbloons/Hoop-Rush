import type {
  HotSeatCommand,
  HotSeatState,
  ProgressionSkillFamily,
  HotSeatTrainingIntensity,
} from '@hoop-rush/data-contracts';
import { createHotSeatFranchiseAiDriver } from './ai-experiment.ts';
import {
  hotSeatCpuTimelineForTeam,
  hotSeatGamePlanIsActive,
  hotSeatTeamCoachingFor,
} from './game-plan.ts';
import { hotSeatGameSeed } from './seeds.ts';
import type {
  HotSeatRuntimeHooks,
  HotSeatRuntimeGameExperiment,
  HotSeatRuntimeProgressionPlan,
} from './runtime-hooks.ts';
import {
  createCoachingGameExperiment,
  createCoachingRuntimeStats,
} from '../../franchise/coaching.ts';
import { NO_FRANCHISE_EVENTS } from '../../franchise/events.ts';
import { clamp, round2, teamGamesPlayed } from '../../franchise/util.ts';
import { repriceContractsForEra } from '../../franchise/era-fidelity.ts';
import {
  advanceStaffMarket,
  applyStaffQualityToHealthSettings,
  createStaffMarketState,
  hydrateStaffMarketState,
  serializeStaffMarketState,
  staffDevelopmentMultiplier,
  staffPerformanceForTeam,
  type StaffMarketState,
} from '../../franchise/staff-market.ts';
import {
  createCrisisRosterState,
  hydrateCrisisRosterState,
  runCrisisManagement,
  serializeCrisisRosterState,
  type CrisisRosterState,
} from '../../franchise/crisis-roster.ts';
import type { FranchiseTimeline } from '@hoop-rush/data-contracts';

export interface HotSeatRuntimeDriver extends HotSeatRuntimeHooks {
  readonly skipDefaultAiMarket: boolean;
  readonly allTeamsAi: boolean;
}

export function createHotSeatRuntimeDriver(initialState: HotSeatState): HotSeatRuntimeDriver {
  const living = createHotSeatFranchiseAiDriver(initialState);
  let staffState: StaffMarketState | null =
    initialState.franchiseSystems?.staff === undefined
      ? null
      : hydrateStaffMarketState(initialState.franchiseSystems.staff);
  let crisisState: CrisisRosterState | null =
    initialState.franchiseSystems?.crisis === undefined
      ? null
      : hydrateCrisisRosterState(initialState.franchiseSystems.crisis, initialState.runSeed);

  const ensureSystems = (state: HotSeatState): void => {
    if (state.franchiseSystems?.era?.repriced !== true) {
      repriceContractsForEra({ state, emit: NO_FRANCHISE_EVENTS });
    }
    if (staffState === null) {
      const snapshot = state.franchiseSystems?.staff;
      staffState =
        snapshot === undefined
          ? createStaffMarketState({
              state,
              runSeed: state.runSeed,
              emit: NO_FRANCHISE_EVENTS,
            })
          : hydrateStaffMarketState(snapshot);
    }
    if (crisisState === null) {
      const snapshot = state.franchiseSystems?.crisis;
      crisisState =
        snapshot === undefined
          ? createCrisisRosterState({ state, runSeed: state.runSeed })
          : hydrateCrisisRosterState(snapshot, state.runSeed);
    }
  };

  const persist = (state: HotSeatState): void => {
    state.franchiseSystems = {
      ...(state.franchiseSystems ?? {}),
      era: { repriced: true },
      ...(staffState === null ? {} : { staff: serializeStaffMarketState(staffState) }),
      ...(crisisState === null ? {} : { crisis: serializeCrisisRosterState(crisisState) }),
    };
  };

  const applyStaffHealthSettings = (state: HotSeatState): void => {
    if (staffState === null) return;
    applyStaffQualityToHealthSettings(state, staffState);
  };

  const applyStaffRecoveryEdge = (state: HotSeatState): void => {
    if (staffState === null) return;
    for (const team of state.teams) {
      if (team.teamId === state.userTeamId) continue;
      const performance = staffPerformanceForTeam(staffState, team.teamId);
      const recoveryEdge = clamp(((performance.recovery - 55) / 100) * 0.5, -0.1, 0.4);
      if (recoveryEdge === 0) continue;
      const health = state.season.health[team.teamId]?.players;
      if (health === undefined) continue;
      for (const entry of Object.values(health)) {
        if ((entry.injuryGamesRemaining ?? 0) > 0) continue;
        entry.fatigue = round2(clamp(entry.fatigue - recoveryEdge, 0, 100));
      }
    }
  };

  const rollStaffForCompletedSeason = (state: HotSeatState): void => {
    if (staffState === null) return;
    if (staffState.lastRolledSeasonYear === state.seasonYear) return;
    if (state.phase !== 'lottery-and-draft') return;
    if (state.status !== 'active' && state.status !== 'continued') return;
    const winsByTeam = new Map(
      state.teams.map((team) => [team.teamId, teamGamesPlayed(state, team.teamId)] as const),
    );
    const timelines = new Map<string, FranchiseTimeline>();
    for (const team of state.teams) {
      const plan = state.livingAi?.plans.find((entry) => entry.teamId === team.teamId);
      timelines.set(team.teamId, plan?.timeline ?? hotSeatCpuTimelineForTeam(state, team.teamId));
    }
    advanceStaffMarket({
      state,
      staffState,
      timelines,
      winsByTeam,
      emit: NO_FRANCHISE_EVENTS,
    });
    staffState.lastRolledSeasonYear = state.seasonYear;
    applyStaffQualityToHealthSettings(state, staffState);
  };

  return {
    get allTeamsAi() {
      return living?.allTeamsAi === true;
    },
    get skipDefaultAiMarket() {
      return living?.skipDefaultAiMarket === true;
    },
    prepare(state) {
      ensureSystems(state);
      applyStaffHealthSettings(state);
      persist(state);
    },
    afterCommand(
      state: HotSeatState,
      _command: HotSeatCommand,
      _phaseBefore: HotSeatState['phase'],
    ) {
      ensureSystems(state);
      rollStaffForCompletedSeason(state);
      persist(state);
    },
    beforeSlot(state, slot, phase) {
      living?.beforeSlot?.(state, slot, phase);
      ensureSystems(state);
      if (phase === 'regular') {
        if (crisisState !== null) {
          runCrisisManagement({
            state,
            crisisState,
            slot,
            phase,
            emit: NO_FRANCHISE_EVENTS,
          });
        }
        applyStaffHealthSettings(state);
        applyStaffRecoveryEdge(state);
      }
      persist(state);
    },
    afterSlot(state, slot, phase) {
      living?.afterSlot?.(state, slot, phase);
      persist(state);
    },
    gameExperimentFor(input): HotSeatRuntimeGameExperiment | null {
      const livingGame = living?.gameExperimentFor?.(input) ?? null;
      let coachingGame: HotSeatRuntimeGameExperiment | null = null;
      if (hotSeatGamePlanIsActive(input.state)) {
        const seed = hotSeatGameSeed(
          input.state.runSeed,
          input.state.seasonYear,
          input.descriptor.gameId,
        );
        coachingGame = createCoachingGameExperiment({
          state: input.state,
          descriptor: input.descriptor,
          seed,
          gameNumber: input.gameNumber,
          homeTeamId: input.descriptor.homeTeamId,
          awayTeamId: input.descriptor.awayTeamId,
          homeCoaching: hotSeatTeamCoachingFor(input.state, input.descriptor.homeTeamId),
          awayCoaching: hotSeatTeamCoachingFor(input.state, input.descriptor.awayTeamId),
          ...(input.state.coaching.prepId !== undefined &&
          input.descriptor.homeTeamId === input.state.userTeamId
            ? { homePrepId: input.state.coaching.prepId }
            : {}),
          ...(input.state.coaching.prepId !== undefined &&
          input.descriptor.awayTeamId === input.state.userTeamId
            ? { awayPrepId: input.state.coaching.prepId }
            : {}),
          emit: NO_FRANCHISE_EVENTS,
          stats: createCoachingRuntimeStats(),
        });
      }
      if (livingGame === null) return coachingGame;
      if (coachingGame === null) return livingGame;
      return {
        ...coachingGame,
        ...(livingGame.applyToUser === undefined ? {} : { applyToUser: livingGame.applyToUser }),
        ...(livingGame.rotationFor === undefined ? {} : { rotationFor: livingGame.rotationFor }),
      };
    },
    trainingIntensityFor(teamId) {
      return living?.trainingIntensityFor?.(teamId) ?? null;
    },
    injuryRiskScaleFor(teamId) {
      return living?.injuryRiskScaleFor?.(teamId) ?? null;
    },
    trainingPlanFor(request): HotSeatRuntimeProgressionPlan | null {
      const livingPlan = living?.trainingPlanFor?.(request) ?? null;
      const plan: {
        intensity?: HotSeatTrainingIntensity;
        focusFamily?: ProgressionSkillFamily | null;
        developmentFocus?: boolean;
        growthMultiplier?: number;
      } = livingPlan === null ? {} : { ...livingPlan };
      if (staffState !== null) {
        const multiplier = staffDevelopmentMultiplier(staffState, request.teamId);
        const combined = (livingPlan?.growthMultiplier ?? 1) * multiplier;
        if (Math.abs(combined - 1) > 0.0001) {
          plan.growthMultiplier = Math.round(combined * 1000) / 1000;
        }
      }
      return Object.keys(plan).length === 0 ? null : plan;
    },
  };
}
