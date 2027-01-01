import type {
  FranchiseId,
  PlayerId,
  UniverseCommand,
  UniverseLeagueStoryKind,
  UniverseState,
  ProgressionSkillFamily,
  UniverseTrainingIntensity,
} from '@hoop-rush/data-contracts';
import { createUniverseFranchiseAiDriver } from './ai/franchise-ai.ts';
import { createUniverseCoachingExperiment, universeCoachingExperimentApplies, universeCpuTimelineForTeam } from './game-plan.ts';
import { universeGameSeed, universeLedgerEntryId } from './seeds.ts';
import type { UniverseRuntimeGameExperiment, UniverseRuntimeHooks, UniverseRuntimeProgressionPlan } from './runtime-hooks.ts';
import { createCoachingRuntimeStats } from './systems/coaching.ts';
import { NO_FRANCHISE_EVENTS, type FranchiseEventDraft, type FranchiseEventSink } from './systems/events.ts';
import { clamp, round2, teamGamesPlayed } from './systems/util.ts';
import { repriceContractsForEra } from './systems/era-fidelity.ts';
import {
  advanceStaffMarket,
  applyStaffQualityToHealthSettings,
  createStaffMarketState,
  hydrateStaffMarketState,
  serializeStaffMarketState,
  staffDevelopmentMultiplier,
  staffPerformanceForTeam,
  type StaffMarketState,
} from './systems/staff-market.ts';
import {
  createCrisisRosterState,
  hydrateCrisisRosterState,
  runCrisisManagement,
  serializeCrisisRosterState,
  type CrisisRosterState,
} from './systems/crisis-roster.ts';
import type { FranchiseTimeline } from '@hoop-rush/data-contracts';

interface UniverseRuntimeDriver extends UniverseRuntimeHooks {
  readonly skipDefaultAiMarket: boolean;
  readonly allTeamsAi: boolean;
}

export function createUniverseRuntimeDriver(initialState: UniverseState): UniverseRuntimeDriver {
  const living = createUniverseFranchiseAiDriver(initialState);
  let staffState: StaffMarketState | null =
    initialState.franchiseSystems?.staff === undefined ? null : hydrateStaffMarketState(initialState.franchiseSystems.staff);
  let crisisState: CrisisRosterState | null =
    initialState.franchiseSystems?.crisis === undefined
      ? null
      : hydrateCrisisRosterState(initialState.franchiseSystems.crisis, initialState.runSeed);

  const ensureSystems = (state: UniverseState): void => {
    if (state.franchiseSystems?.era?.repriced !== true) {
      repriceContractsForEra({ state, emit: NO_FRANCHISE_EVENTS });
    }
    if (staffState === null) {
      const snapshot = state.franchiseSystems?.staff;
      staffState =
        snapshot === undefined
          ? createStaffMarketState({ state, runSeed: state.runSeed, emit: NO_FRANCHISE_EVENTS })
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

  const persist = (state: UniverseState): void => {
    if (living !== null) {
      state.livingAi = living.snapshot(state);
    }
    state.franchiseSystems = {
      ...(state.franchiseSystems ?? {}),
      era: { repriced: true },
      ...(staffState === null ? {} : { staff: serializeStaffMarketState(staffState) }),
      ...(crisisState === null ? {} : { crisis: serializeCrisisRosterState(crisisState) }),
    };
  };

  const applyStaffHealthSettings = (state: UniverseState): void => {
    if (staffState === null) return;
    applyStaffQualityToHealthSettings(state, staffState);
  };

  const applyStaffRecoveryEdge = (state: UniverseState): void => {
    if (staffState === null) return;
    for (const team of state.teams) {
      if (team.teamId === state.userTeamId) continue;
      const performance = staffPerformanceForTeam(staffState, team.teamId);
      const recoveryEdge = clamp(((performance.recovery - 55) / 100) * 2.2, -1.2, 3);
      if (recoveryEdge === 0) continue;
      const health = state.season.health[team.teamId]?.players;
      if (health === undefined) continue;
      for (const entry of Object.values(health)) {
        if ((entry.injuryGamesRemaining ?? 0) > 0) continue;
        entry.fatigue = round2(clamp(entry.fatigue - recoveryEdge, 0, 100));
      }
    }
  };

  const createLeagueStorySink = (state: UniverseState, slot: number | null): FranchiseEventSink => {
    return (draft: FranchiseEventDraft) => {
      if (draft.importance < 2) return;
      const teamId = (draft.teamId ?? state.userTeamId) as FranchiseId;
      const teamName = state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
      const playerId = (draft.playerId ?? null) as PlayerId | null;
      const playerName = playerId === null ? null : (state.players.find((player) => player.playerId === playerId)?.displayName ?? null);
      const kind: UniverseLeagueStoryKind =
        draft.kind === 'crisis-hardship-signing' || draft.kind === 'crisis-disabled-exception'
          ? 'signing'
          : draft.kind === 'crisis-load-management'
            ? 'rest'
            : draft.kind === 'staff-fire'
              ? 'shutdown'
              : 'timeline-pivot';
      const storyId = universeLedgerEntryId(
        state.runSeed,
        'league-story',
        state.seasonYear,
        `sys:${draft.kind}:${teamId}:${String(slot ?? 'off')}:${draft.headline.slice(0, 32)}`,
      );
      if (state.leagueStories.some((story) => story.storyId === storyId)) return;
      state.leagueStories = [
        ...state.leagueStories,
        {
          storyId,
          seasonKey: state.seasonKey,
          slot: slot === null ? null : Math.max(0, Math.min(82, slot)),
          kind,
          teamId,
          teamName: teamName.slice(0, 96),
          playerId,
          playerName: playerName === null ? null : playerName.slice(0, 96),
          headline: draft.headline.slice(0, 160),
          detail: draft.detail.slice(0, 320),
        },
      ].slice(-240);
    };
  };

  const rollStaffForCompletedSeason = (state: UniverseState): void => {
    if (staffState === null) return;
    if (staffState.lastRolledSeasonYear === state.seasonYear) return;
    if (state.phase !== 'lottery-and-draft') return;
    if (state.status !== 'active' && state.status !== 'continued') return;
    const winsByTeam = new Map(state.teams.map((team) => [team.teamId, teamGamesPlayed(state, team.teamId)] as const));
    const timelines = new Map<string, FranchiseTimeline>();
    for (const team of state.teams) {
      const plan = state.livingAi?.plans.find((entry) => entry.teamId === team.teamId);
      timelines.set(team.teamId, plan?.timeline ?? universeCpuTimelineForTeam(state, team.teamId));
    }
    advanceStaffMarket({ state, staffState, timelines, winsByTeam, emit: createLeagueStorySink(state, null) });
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
    afterCommand(state: UniverseState, _command: UniverseCommand, _phaseBefore: UniverseState['phase']) {
      ensureSystems(state);
      rollStaffForCompletedSeason(state);
      persist(state);
    },
    beforeSlot(state, slot, phase) {
      living?.beforeSlot?.(state, slot, phase);
      ensureSystems(state);
      if (phase === 'regular') {
        if (crisisState !== null) {
          runCrisisManagement({ state, crisisState, slot, phase, emit: createLeagueStorySink(state, slot) });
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
    gameExperimentFor(input): UniverseRuntimeGameExperiment | null {
      const livingGame = living?.gameExperimentFor?.(input) ?? null;
      let coachingGame: UniverseRuntimeGameExperiment | null = null;
      if (universeCoachingExperimentApplies(input.state, input.descriptor.homeTeamId, input.descriptor.awayTeamId)) {
        const seed = universeGameSeed(input.state.runSeed, input.state.seasonYear, input.descriptor.gameId);
        // Collect sideline decisions instead of discarding them: game-sim
        // records user-game notes on the summary for the postgame screen.
        const collected: FranchiseEventDraft[] = [];
        const base = createUniverseCoachingExperiment({
          state: input.state,
          descriptor: input.descriptor,
          seed,
          gameNumber: input.gameNumber,
          emit: (draft) => {
            if (collected.length < 24) collected.push(draft);
          },
          stats: createCoachingRuntimeStats(),
        });
        coachingGame = { ...base, collectedEvents: () => collected };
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
    trainingPlanFor(request): UniverseRuntimeProgressionPlan | null {
      const livingPlan = living?.trainingPlanFor?.(request) ?? null;
      const plan: {
        intensity?: UniverseTrainingIntensity;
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
