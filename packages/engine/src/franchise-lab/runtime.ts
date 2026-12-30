import {
  hotSeatStateSchema,
  type EraSimulationProfile,
  type FranchiseDemandStage,
  type FranchiseEraSnapshot,
  type FranchiseLabConfig,
  type FranchiseLabEvent,
  type FranchiseSchemeId,
  type FranchiseTimeline,
  type HotSeatCommand,
  type HotSeatPlayer,
  type HotSeatState,
  type HotSeatTrainingIntensity,
  type ProgressionSkillFamily,
  type Seed,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { createEngineContext, type EngineContext } from '../sim/kernel.ts';
import { applyHotSeatCommand } from '../modes/hot-seat/commands.ts';
import type { HotSeatCommandEnvironment } from '../modes/hot-seat/command-results.ts';
import type {
  HotSeatLabDriver,
  HotSeatLabGameExperiment,
  HotSeatLabProgressionPlan,
} from '../modes/hot-seat/lab-hooks.ts';
import {
  chooseCoachingIdentity,
  chooseSchemeForTeam,
  createCoachingGameExperiment,
  createCoachingRuntimeStats,
  summarizeCoachingStats,
  type CoachingRuntimeStats,
  type TeamCoachingState,
} from './coaching.ts';
import {
  SCHEME_DEFINITIONS,
  growSchemeFit,
  initialSchemeFitState,
  teamSchemeFit,
  type SchemeFitState,
} from './schemes.ts';
import {
  assignWeeklyTrainingFocus,
  createLivingAiState,
  inferInitialTimelines,
  livingAfterSlot,
  livingRotationForTeam,
  livingSummary,
  livingTrainingPlanFor,
  maintainLivingRoster,
  timelineLabel,
  type LivingAiState,
} from './living-ai.ts';
import {
  attemptMoraleDemandTrades,
  createMoraleRuntimeState,
  deriveLabHistoricalIdentity,
  ensureMoralePlayer,
  ensureMoraleTeam,
  finalizeMoraleDemandAudit,
  moraleGrowthMultiplier,
  moraleNudgesForState,
  applyMoodNudges,
  restoreRatingBaseFromDelta,
  selectSpotlightPlayers,
  snapshotRatingBase,
  updateMoraleAfterBlock,
  type MoraleRuntimeState,
  type MoraleStageEvent,
  type MoraleTradeEvent,
} from './morale-identity.ts';
import {
  historicalArchetypeLabel,
  historicalGrowthCurveLabel,
  historicalSchemaIdentityFor,
  type HistoricalCareerFacts,
  type HistoricalIdentityProfile,
} from '../modes/hot-seat/prospect-identity.ts';
import {
  advanceStaffMarket,
  applyStaffQualityToHealthSettings,
  createStaffMarketState,
  headCoachFor,
  staffBudgetRows,
  staffDevelopmentMultiplier,
  staffPerformanceForTeam,
  staffPrepBonus,
  staffSummary,
  type StaffMarketState,
} from './staff-market.ts';
import {
  createCrisisRosterState,
  crisisSummary,
  runCrisisManagement,
  type CrisisRosterState,
} from './crisis-roster.ts';
import {
  applyEraFidelityToProfile,
  eraEconomicSnapshot,
  repriceContractsForEra,
  eraSummary,
  type EraRepriceSummary,
} from './era-fidelity.ts';
import type { LabEventSink } from './events.ts';
import { franchiseLabConfigIsAllOff, normalizeFranchiseLabConfig } from '@hoop-rush/data-contracts';
import {
  hotSeatTradeOffersForPlayer,
  hotSeatTradeOffersForUserBestPlayer,
} from '../modes/hot-seat/commands.ts';
import {
  emptyHotSeatPlayerHealth,
  normalizeHotSeatPlayerHealth,
} from '../modes/hot-seat/health.ts';
import { minutesBaselineOf } from '../league/rotation.ts';
import { clamp, compareIds, labSeed, round1, round2, teamGamesPlayed, teamRoster } from './util.ts';

export interface FranchiseLabRunInput {
  readonly initialState: HotSeatState;
  readonly config: Partial<FranchiseLabConfig> | FranchiseLabConfig;
  readonly seed?: Seed;
  readonly baseEraProfile: EraSimulationProfile;
  readonly nowIso?: string;
  /** Stop cleanly after this many archived seasons; omit/full clock runs to completion. */
  readonly seasons?: number;
  readonly historicalFactsByPlayerId?: ReadonlyMap<string, HistoricalCareerFacts>;
  readonly attemptTrades?: boolean;
  /** Inject a forced DPE injury crunch and a disgruntled-star formal demand at season start. */
  readonly stressDrama?: boolean;
  readonly protectedPlayerIds?: readonly string[];
  readonly maxGuard?: number;
  readonly context?: EngineContext;
  readonly historicalCatalog?: HotSeatCommandEnvironment['historicalCatalog'];
}

export interface FranchiseLabCoachingSummary {
  readonly identities: Array<{
    teamId: string;
    teamName: string;
    schemeId: FranchiseSchemeId;
    schemeLabel: string;
    identityLabel: string;
    archetype: string;
    personality: string;
    preferredScheme: FranchiseSchemeId | null;
    staffId: string | null;
    fit: number;
    offenseFit: number;
    defenseFit: number;
    prepSkill: number;
    leverIq: number;
    closingTightness: number;
    experimentation: number;
    reason: string;
  }>;
  readonly stats: ReturnType<typeof summarizeCoachingStats>;
  readonly prepByTeam: Array<{
    teamId: string;
    teamName: string;
    picks: number;
    hits: number;
    hitRate: number;
    preps: Record<string, number>;
  }>;
  readonly timeoutsByTeam: Array<{ teamId: string; teamName: string; count: number }>;
  readonly schemesByTeam: Array<{ teamId: string; schemeId: FranchiseSchemeId }>;
}

export interface FranchiseLabMoraleSummary {
  readonly profileCount: number;
  readonly identitiesInjected: number;
  readonly spotlight: Array<{
    playerId: string;
    displayName: string;
    teamId: string;
    overall: number;
    archetype: string;
    growthCurve: string;
    workEthicScore: number;
    egoScore: number;
    volatilityScore: number;
    mentorAuraScore: number;
    clutchPoiseScore: number;
    derivation: string;
  }>;
  readonly moodRows: Array<{
    playerId: string;
    displayName: string;
    teamId: string;
    overall: number;
    age: number;
    mood: number;
    derivedMorale: number;
    stage: FranchiseDemandStage;
    chemistry: number;
    patience: number;
    minutesPerGame: number;
  }>;
  readonly stageCounts: Record<FranchiseDemandStage, number>;
  readonly tradeEvents: MoraleTradeEvent[];
  readonly stageEvents: MoraleStageEvent[];
  readonly stats: {
    moodObservations: number;
    meanMoodSwing: number;
    meltdowns: number;
    comebacks: number;
    formalEntries: number;
    formalPlayers: number;
    cooledDown: number;
    moved: number;
    stillDemanding: number;
    noTaker: number;
  };
}

export interface FranchiseLabStaffSummary {
  readonly summary: ReturnType<typeof staffSummary>;
  readonly rows: ReturnType<typeof staffBudgetRows>;
  readonly hireLog: StaffMarketState['hireLog'];
}

export interface FranchiseLabRunResult {
  readonly config: FranchiseLabConfig;
  readonly state: HotSeatState;
  readonly events: FranchiseLabEvent[];
  readonly status: HotSeatState['status'];
  readonly seasonsCompleted: number;
  readonly commandCount: number;
  readonly coaching: FranchiseLabCoachingSummary | null;
  readonly livingAi: ReturnType<typeof livingSummary> | null;
  readonly moraleIdentity: FranchiseLabMoraleSummary | null;
  readonly staffMarket: FranchiseLabStaffSummary | null;
  readonly crisisRoster: ReturnType<typeof crisisSummary> | null;
  readonly eraFidelity: {
    readonly snapshots: FranchiseEraSnapshot[];
    readonly current: FranchiseEraSnapshot;
    readonly repricedPlayers: number;
    readonly payrollDeltaDollars: number;
    readonly profileVersion: string;
  } | null;
}

const DEMAND_STAGE_LABELS: Readonly<Record<FranchiseDemandStage, string>> = {
  content: 'Content',
  grumbling: 'Grumbling',
  'role-pushback': 'Role pushback',
  'press-leak': 'Press leak',
  'formal-demand': 'Formal trade demand',
};

function fallbackFacts(player: HotSeatPlayer): HistoricalCareerFacts {
  return {
    catalogSeasons: clamp(player.age - 19, 0, 12),
    totalGames: 0,
    peakMinutesPerGame: 0,
    lowAvailabilitySeasons: 0,
    ironSeasons: 0,
  };
}

function coachSchemeLevelFor(
  head: ReturnType<typeof headCoachFor>,
  schemeId: FranchiseSchemeId,
): number {
  if (head === null || head.preferredScheme !== schemeId) return 0;
  const blend = head.attributes.tactics * 0.6 + head.attributes.adaptability * 0.4;
  return clamp(Math.round((blend - 50) * 0.35), -12, 12);
}

export function runFranchiseLab(input: FranchiseLabRunInput): FranchiseLabRunResult {
  const config = normalizeFranchiseLabConfig(input.config);
  const active = !franchiseLabConfigIsAllOff(config);
  const commandEnvContext = input.context ?? createEngineContext();
  const nowIso = input.nowIso ?? '2026-01-01T00:00:00.000Z';
  let state: HotSeatState = structuredClone(input.initialState);
  let activeStateRef: HotSeatState = state;
  let currentSlot: number | null = null;
  let eventCounter = 0;
  const events: FranchiseLabEvent[] = [];
  const emit: LabEventSink = (draft) => {
    if (events.length >= 8000 && draft.importance < 2) return;
    eventCounter += 1;
    events.push({
      eventId: `franchise-lab-event-${String(eventCounter)}`,
      kind: draft.kind,
      seasonKey: activeStateRef.seasonKey,
      seasonYear: activeStateRef.seasonYear,
      slot: currentSlot !== null && currentSlot >= 0 && currentSlot <= 200 ? currentSlot : null,
      teamId: draft.teamId as FranchiseLabEvent['teamId'],
      ...(draft.playerId === null || draft.playerId === undefined
        ? {}
        : { playerId: draft.playerId as FranchiseLabEvent['playerId'] }),
      headline: draft.headline.slice(0, 180),
      detail: draft.detail.slice(0, 400),
      importance: draft.importance,
    });
  };

  let currentProfile = input.baseEraProfile;
  const baseSeasonYear = state.header.startedSeasonYear;
  let staffState: StaffMarketState | null = null;
  let livingState: LivingAiState | null = null;
  let moraleState: MoraleRuntimeState | null = null;
  let crisisState: CrisisRosterState | null = null;
  let eraReprice: EraRepriceSummary | null = null;
  const eraSnapshots: FranchiseEraSnapshot[] = [];
  const coachingTeams = new Map<string, TeamCoachingState>();
  const coachingStats: CoachingRuntimeStats = createCoachingRuntimeStats();
  const coachingTimelines = new Map<string, FranchiseTimeline>();
  const attemptedTradeSeasons = new Set<number>();
  const staffRolledSeasons = new Set<number>();
  const finalizedMoraleSeasons = new Set<number>();
  let identitiesInjected = 0;
  let coachingAnnounceAll = true;
  let lastCoachingTimelineSignature = '';
  let stressApplied = false;
  let stressStarPlayerId: string | null = null;

  const ensureMoraleProfiles = (target: HotSeatState): void => {
    if (moraleState === null) return;
    for (const team of target.teams) ensureMoraleTeam(moraleState, team.teamId);
    for (const player of target.players) {
      ensureMoralePlayer(moraleState, player);
      if (!moraleState.profiles.has(player.playerId)) {
        const facts =
          input.historicalFactsByPlayerId?.get(player.playerId) ?? fallbackFacts(player);
        const profile = deriveLabHistoricalIdentity(player, facts, target.runSeed);
        moraleState.profiles.set(player.playerId, profile);
        if (player.identity === undefined) {
          player.identity = historicalSchemaIdentityFor(profile, player);
          identitiesInjected += 1;
        }
      }
    }
  };

  const refreshEraForSeason = (target: HotSeatState): void => {
    if (!config.eraFidelity && !config.eraEvolution) return;
    currentProfile = applyEraFidelityToProfile({
      profile: input.baseEraProfile,
      seasonYear: target.seasonYear,
      baseSeasonYear,
      eraFidelity: config.eraFidelity,
      eraEvolution: config.eraEvolution,
    });
    const snapshot = eraEconomicSnapshot({
      seasonYear: target.seasonYear,
      baseSeasonYear,
      eraEvolution: config.eraEvolution,
    });
    if (!eraSnapshots.some((entry) => entry.seasonYear === snapshot.seasonYear)) {
      eraSnapshots.push(snapshot);
      emit({
        kind: 'era-style',
        teamId: null,
        headline: `Era fidelity ${String(snapshot.seasonYear)}: pace ${String(snapshot.pace)} · 3P rate ${(snapshot.threePointRate * 100).toFixed(1)}%`,
        detail: `Cap $${(snapshot.salaryCapDollars / 1_000_000).toFixed(1)}M sim-$, growth x${String(snapshot.capGrowthFactorFromOpening)} from ${String(baseSeasonYear)}; assist rate ${(snapshot.assistRate * 100).toFixed(1)}%, FTr ${String(snapshot.freeThrowAttemptRate)}${snapshot.evolved ? ' · evolution drift active' : ''}.`,
        importance: config.eraFidelity ? 2 : 1,
      });
      if (snapshot.evolved) {
        emit({
          kind: 'era-evolution',
          teamId: null,
          headline: `Era evolution drift enters ${String(snapshot.seasonYear)}`,
          detail: `Style curve moved to pace ${String(snapshot.pace)}, 3P rate ${(snapshot.threePointRate * 100).toFixed(1)}%; league rules/economics drift deterministically with the calendar.`,
          importance: 2,
        });
      }
    }
  };

  const startCoachingSeason = (target: HotSeatState, announceAll: boolean): void => {
    if (!config.coaching) return;
    const timelines = livingState !== null ? livingState.timelines : inferInitialTimelines(target);
    for (const [teamId, timeline] of timelines) coachingTimelines.set(teamId, timeline);
    for (const team of [...target.teams].sort((left, right) =>
      compareIds(left.teamId, right.teamId),
    )) {
      const roster = teamRoster(target, team.teamId);
      if (roster.length === 0) continue;
      const timeline = coachingTimelines.get(team.teamId) ?? 'stuck-in-the-middle';
      const head = staffState === null ? null : headCoachFor(staffState, team.teamId);
      let identity = chooseCoachingIdentity({ teamId: team.teamId, timeline, staff: head });
      if (staffState !== null) {
        const bonus = staffPrepBonus(staffState, team.teamId);
        identity = {
          ...identity,
          prepSkill: clamp(identity.prepSkill + bonus.prepSkillDelta, 0, 100),
          leverIq: clamp(identity.leverIq + bonus.leverIqDelta, 0, 100),
        };
      }
      const previous = coachingTeams.get(team.teamId);
      const chosen = chooseSchemeForTeam({ roster, identity });
      const coachLevel = coachSchemeLevelFor(head, chosen.schemeId);
      let fit: SchemeFitState;
      if (previous !== undefined && previous.schemeId === chosen.schemeId) {
        fit = previous.fit;
      } else {
        fit = initialSchemeFitState(
          team.teamId,
          chosen.schemeId,
          roster,
          target.seasonYear,
          coachLevel,
        );
      }
      const next: TeamCoachingState = {
        teamId: team.teamId,
        schemeId: chosen.schemeId,
        reason: chosen.reason,
        identity,
        fit,
        coachSchemeLevel: coachLevel,
      };
      const changed =
        previous === undefined ||
        previous.schemeId !== chosen.schemeId ||
        previous.identity.label !== identity.label ||
        previous.identity.preferredScheme !== identity.preferredScheme;
      coachingTeams.set(team.teamId, next);
      coachingStats.schemesByTeam.set(team.teamId, chosen.schemeId);
      coachingStats.schemeAssignments += 1;
      if (changed || announceAll) {
        emit({
          kind: 'scheme-assigned',
          teamId: team.teamId,
          headline: `${team.displayName} install ${SCHEME_DEFINITIONS[chosen.schemeId].label}`,
          detail: `${chosen.reason} · head coach ${identity.label} · system fit ${String(chosen.fit)} · preferred ${identity.preferredScheme ?? 'none'}.`,
          importance: previous === undefined ? 1 : 2,
        });
        emit({
          kind: 'coaching-identity',
          teamId: team.teamId,
          headline: `${team.displayName} coaching identity: ${identity.label}`,
          detail: `${timelineLabel(timeline)} · prep ${String(identity.prepSkill)} · lever IQ ${String(identity.leverIq)} · closing tightness ${String(identity.closingTightness)} · experimentation ${String(identity.experimentation)}.`,
          importance: 1,
        });
      }
    }
    lastCoachingTimelineSignature = [...coachingTimelines.entries()]
      .sort((left, right) => compareIds(left[0], right[0]))
      .map(([teamId, timeline]) => `${teamId}:${timeline}`)
      .join('|');
  };

  if (active) {
    activeStateRef = state;
    refreshEraForSeason(state);
    if (config.eraFidelity) {
      eraReprice = repriceContractsForEra({ state, emit });
    }
    if (config.staffMarket) {
      staffState = createStaffMarketState({ state, runSeed: state.runSeed, emit });
      applyStaffQualityToHealthSettings(state, staffState);
    }
    if (config.livingAi) {
      livingState = createLivingAiState({ state, runSeed: state.runSeed, emit });
      for (const [teamId, timeline] of livingState.timelines)
        coachingTimelines.set(teamId, timeline);
    }
    if (config.moraleIdentity) {
      const profiles = new Map<string, HistoricalIdentityProfile>();
      for (const player of state.players) {
        const facts =
          input.historicalFactsByPlayerId?.get(player.playerId) ?? fallbackFacts(player);
        const profile = deriveLabHistoricalIdentity(player, facts, state.runSeed);
        profiles.set(player.playerId, profile);
        if (player.identity === undefined) {
          player.identity = historicalSchemaIdentityFor(profile, player);
          identitiesInjected += 1;
        }
      }
      moraleState = createMoraleRuntimeState(profiles, state.players);
      for (const player of selectSpotlightPlayers(state.players, profiles)) {
        const profile = profiles.get(player.playerId);
        if (profile === undefined) continue;
        emit({
          kind: 'morale-identity',
          teamId: player.teamId,
          playerId: player.playerId,
          headline: `${player.displayName}: ${historicalArchetypeLabel(profile.archetype)} (${historicalGrowthCurveLabel(profile.growthCurve)})`,
          detail: `Work ethic ${String(profile.workEthicScore)} · ego ${String(profile.egoScore)} · volatility ${String(profile.volatilityScore)} · mentor aura ${String(profile.mentorAuraScore)} · clutch poise ${String(profile.clutchPoiseScore)} · ${profile.derivationNotes.join(' · ')}.`,
          importance: 2,
        });
      }
    }
    if (config.crisisRoster) {
      crisisState = createCrisisRosterState({ state, runSeed: state.runSeed });
    }
    if (config.coaching) {
      startCoachingSeason(state, true);
      coachingAnnounceAll = false;
    }
  }

  const driver: HotSeatLabDriver | null = active
    ? {
        beforeSlot(target, slot, phase) {
          activeStateRef = target;
          currentSlot = phase === 'regular' && slot <= 200 ? slot : null;
          if (input.stressDrama === true && !stressApplied && phase === 'regular' && slot === 1) {
            stressApplied = true;
            stressStarPlayerId = applyStressDrama(target, moraleState, config);
          }
          if (config.moraleIdentity) ensureMoraleProfiles(target);
          if (config.livingAi && livingState !== null && phase === 'regular') {
            assignWeeklyTrainingFocus({
              state: target,
              livingState,
              slot,
              emit,
              force: slot === 1,
            });
            maintainLivingRoster({ state: target, livingState, slot, emit });
          }
          if (config.crisisRoster && crisisState !== null) {
            runCrisisManagement({
              state: target,
              crisisState,
              slot,
              phase,
              emit,
            });
          }
          if (config.staffMarket && staffState !== null) {
            applyStaffQualityToHealthSettings(target, staffState);
            // The shipped health path reads trainingStaffQuality only for the
            // user team; give AI teams the same real performance-staff edge
            // through a small pre-game fatigue recovery.
            for (const team of target.teams) {
              if (team.teamId === target.userTeamId) continue;
              const performance = staffPerformanceForTeam(staffState, team.teamId);
              const recoveryEdge = clamp(((performance.recovery - 55) / 100) * 0.5, -0.1, 0.4);
              if (recoveryEdge === 0) continue;
              const health = target.season.health[team.teamId]?.players;
              if (health === undefined) continue;
              for (const entry of Object.values(health)) {
                if ((entry.injuryGamesRemaining ?? 0) > 0) continue;
                entry.fatigue = round2(clamp(entry.fatigue - recoveryEdge, 0, 100));
              }
            }
          }
          if (config.moraleIdentity) ensureMoraleProfiles(target);
        },
        afterSlot(target, slot, phase) {
          activeStateRef = target;
          currentSlot = phase === 'regular' && slot <= 200 ? slot : null;
          if (config.livingAi && livingState !== null && phase === 'regular') {
            livingAfterSlot({ state: target, livingState, slot, phase, emit });
            if (config.coaching) {
              const signature = [...livingState.timelines.entries()]
                .sort((left, right) => compareIds(left[0], right[0]))
                .map(([teamId, timeline]) => `${teamId}:${timeline}`)
                .join('|');
              if (signature !== lastCoachingTimelineSignature) {
                startCoachingSeason(target, false);
              }
            }
            if (config.moraleIdentity) ensureMoraleProfiles(target);
          }
        },
        gameExperimentFor({ state: target, descriptor, gameNumber }) {
          activeStateRef = target;
          currentSlot =
            descriptor.phase === 'regular' && descriptor.slot <= 200 ? descriptor.slot : null;
          const perimeter =
            config.coaching &&
            coachingTeams.has(descriptor.homeTeamId) &&
            coachingTeams.has(descriptor.awayTeamId)
              ? createCoachingGameExperiment({
                  state: target,
                  descriptor,
                  seed: labGameSeed(target, descriptor.gameId),
                  gameNumber,
                  homeTeamId: descriptor.homeTeamId,
                  awayTeamId: descriptor.awayTeamId,
                  homeCoaching: coachingTeams.get(descriptor.homeTeamId)!,
                  awayCoaching: coachingTeams.get(descriptor.awayTeamId)!,
                  emit,
                  stats: coachingStats,
                })
              : null;
          const rotation =
            config.livingAi && livingState !== null
              ? (request: Parameters<NonNullable<HotSeatLabGameExperiment['rotationFor']>>[0]) =>
                  livingRotationForTeam(request, livingState!, emit)
              : undefined;
          if (perimeter === null && rotation === undefined) return null;
          const labGame: HotSeatLabGameExperiment = {};
          if (perimeter !== null) {
            labGame.teamPlan = perimeter.teamPlan;
            labGame.effects = perimeter.effects;
            labGame.coach = perimeter.coach;
          }
          if (rotation !== undefined) labGame.rotationFor = rotation;
          return labGame;
        },
        trainingPlanFor({ state: target, teamId, player, isUser }) {
          const plan: {
            intensity?: HotSeatTrainingIntensity;
            focusFamily?: ProgressionSkillFamily | null;
            developmentFocus?: boolean;
            growthMultiplier?: number;
          } = {};
          if (config.livingAi && livingState !== null && !isUser) {
            const livingPlan = livingTrainingPlanFor({
              state: target,
              livingState,
              teamId,
              player,
              isUser,
            });
            if (livingPlan !== null) {
              plan.intensity = livingPlan.intensity;
              plan.focusFamily = livingPlan.focusFamily;
              plan.developmentFocus = livingPlan.developmentFocus;
            }
          }
          let growthMultiplier = 1;
          if (config.staffMarket && staffState !== null) {
            growthMultiplier *= staffDevelopmentMultiplier(staffState, teamId);
          }
          if (config.moraleIdentity && moraleState !== null) {
            growthMultiplier *= moraleGrowthMultiplier(moraleState, player.playerId);
          }
          if (Math.abs(growthMultiplier - 1) > 0.0001) {
            plan.growthMultiplier = Math.round(growthMultiplier * 1000) / 1000;
          }
          return Object.keys(plan).length === 0 ? null : (plan as HotSeatLabProgressionPlan);
        },
      }
    : null;

  const makeEnv = (): HotSeatCommandEnvironment => ({
    nowIso,
    profile: currentProfile,
    context: commandEnvContext,
    ...(input.historicalCatalog === undefined
      ? {}
      : { historicalCatalog: input.historicalCatalog }),
    ...(driver === null ? {} : { experiment: driver }),
  });

  let commandCounter = 0;
  type CommandDraft =
    | { type: 'advance-hot-seat-regular'; slots: number }
    | { type: 'advance-hot-seat-playoffs' }
    | { type: 'run-hot-seat-draft' }
    | { type: 'advance-hot-seat-offseason' }
    | { type: 'advance-hot-seat-progression' }
    | { type: 'advance-hot-seat-next-season' }
    | { type: 'execute-hot-seat-trade'; proposal: TradeProposal };

  const runCommand = (command: CommandDraft): void => {
    commandCounter += 1;
    const fullCommand = {
      ...command,
      commandId: `cmd-${String(commandCounter).padStart(4, '0')}`,
      runId: state.runId,
      expectedRevision: state.revision,
    } as HotSeatCommand;
    const outcome = applyHotSeatCommand(state, fullCommand, makeEnv());
    if (outcome.result.status !== 'accepted') {
      throw new Error(
        `franchise lab: command ${fullCommand.type} rejected (${outcome.result.rejection?.code ?? 'unknown'}): ${outcome.result.rejection?.message ?? 'no message'}`,
      );
    }
    state = outcome.state;
    activeStateRef = state;
  };

  let lastSeasonStartYear: number | null = null;
  const stopAfter = input.seasons;
  const maxGuard = input.maxGuard ?? 400;
  let guard = 0;
  while (state.status === 'active' && guard < maxGuard) {
    guard += 1;
    if (active && state.phase === 'regular-season' && state.season.completedRegularSlots === 0) {
      if (lastSeasonStartYear !== state.seasonYear) {
        lastSeasonStartYear = state.seasonYear;
        activeStateRef = state;
        currentSlot = null;
        refreshEraForSeason(state);
        if (config.staffMarket && staffState !== null)
          applyStaffQualityToHealthSettings(state, staffState);
        if (config.moraleIdentity) ensureMoraleProfiles(state);
        if (config.coaching) startCoachingSeason(state, coachingAnnounceAll);
        coachingAnnounceAll = false;
      }
      if (
        stopAfter !== undefined &&
        stopAfter >= 1 &&
        stopAfter < state.header.clockYears &&
        state.history.length >= stopAfter &&
        state.seasonYear > input.initialState.seasonYear
      ) {
        break;
      }
    }
    switch (state.phase) {
      case 'regular-season': {
        if (
          input.attemptTrades !== false &&
          !attemptedTradeSeasons.has(state.seasonYear) &&
          state.season.completedRegularSlots < state.header.tradeDeadlineSlot
        ) {
          attemptedTradeSeasons.add(state.seasonYear);
          const protectedIds = new Set(input.protectedPlayerIds ?? []);
          const offers =
            protectedIds.size === 0
              ? hotSeatTradeOffersForUserBestPlayer(state)
              : state.players
                  .filter(
                    (player) =>
                      player.teamId === state.userTeamId && !protectedIds.has(player.playerId),
                  )
                  .sort(
                    (left, right) =>
                      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
                      compareIds(left.playerId, right.playerId),
                  )
                  .slice(0, 3)
                  .flatMap((player) => hotSeatTradeOffersForPlayer(state, player.playerId));
          for (const offer of offers.slice(0, 3)) {
            const userSide = offer.proposal.sides.find((side) => side.teamId === state.userTeamId);
            if (
              userSide !== undefined &&
              userSide.playerIds.some((playerId) => protectedIds.has(playerId))
            ) {
              continue;
            }
            commandCounter += 1;
            const command = {
              type: 'execute-hot-seat-trade',
              commandId: `cmd-${String(commandCounter).padStart(4, '0')}`,
              runId: state.runId,
              expectedRevision: state.revision,
              proposal: offer.proposal,
            } as HotSeatCommand;
            const outcome = applyHotSeatCommand(state, command, makeEnv());
            if (outcome.result.status === 'accepted') {
              state = outcome.state;
              break;
            }
          }
        }
        let appliedMood: ReturnType<typeof applyMoodNudges> | null = null;
        if (config.moraleIdentity && moraleState !== null) {
          ensureMoraleProfiles(state);
          const base = snapshotRatingBase(state);
          appliedMood = applyMoodNudges(state, base, moraleNudgesForState(state, moraleState));
        }
        const gamesBefore = state.season.games.length;
        const stageEventsBefore = moraleState?.stageEvents.length ?? 0;
        const tradeEventsBefore = moraleState?.tradeEvents.length ?? 0;
        const remaining = 82 - state.season.completedRegularSlots;
        runCommand({
          type: 'advance-hot-seat-regular',
          slots: Math.max(1, Math.min(10, remaining)),
        });
        if (appliedMood !== null) {
          restoreRatingBaseFromDelta(state, appliedMood);
        }
        if (config.moraleIdentity && moraleState !== null) {
          activeStateRef = state;
          currentSlot = state.season.completedRegularSlots;
          const blockGames = state.season.games.slice(gamesBefore);
          if (blockGames.length > 0) {
            if (
              input.stressDrama === true &&
              stressStarPlayerId !== null &&
              !moraleState.everFormalTeam.has(stressStarPlayerId)
            ) {
              const stressedStar = state.players.find(
                (player) => player.playerId === stressStarPlayerId,
              );
              if (stressedStar !== undefined) {
                armStressStarDemand(state, moraleState, stressedStar);
              }
            }
            updateMoraleAfterBlock(state, moraleState, {
              games: blockGames,
              slot: state.season.completedRegularSlots,
            });
            for (const stageEvent of moraleState.stageEvents.slice(stageEventsBefore)) {
              emit({
                kind:
                  stageEvent.to === 'formal-demand' || stageEvent.to === 'press-leak'
                    ? 'morale-demand'
                    : 'morale-shift',
                teamId: stageEvent.teamId,
                playerId: stageEvent.playerId,
                headline: `${stageEvent.displayName}: ${DEMAND_STAGE_LABELS[stageEvent.from]} -> ${DEMAND_STAGE_LABELS[stageEvent.to]}`,
                detail: `Persisted mood ${String(stageEvent.mood)} · patience ${String(stageEvent.patience)} · ${state.teams.find((team) => team.teamId === stageEvent.teamId)?.displayName ?? stageEvent.teamId} · ${String(stageEvent.seasonYear)} slot ${String(stageEvent.slot)}.`,
                importance:
                  stageEvent.to === 'formal-demand' ? 3 : stageEvent.to === 'press-leak' ? 2 : 1,
              });
            }
            const demand = attemptMoraleDemandTrades(
              state,
              moraleState,
              state.season.completedRegularSlots,
            );
            for (const tradeEvent of moraleState.tradeEvents.slice(tradeEventsBefore)) {
              emit({
                kind: 'morale-trade-demand',
                teamId: tradeEvent.fromTeamId,
                playerId: tradeEvent.playerId,
                headline:
                  tradeEvent.outcome === 'moved'
                    ? `${tradeEvent.displayName} moved after formal trade demand`
                    : `${tradeEvent.displayName} trade demand: ${tradeEvent.outcome}`,
                detail: tradeEvent.note,
                importance: 3,
              });
            }
            void demand;
            ensureMoraleProfiles(state);
          }
        }
        break;
      }
      case 'playoffs': {
        let appliedMood: ReturnType<typeof applyMoodNudges> | null = null;
        if (config.moraleIdentity && moraleState !== null) {
          ensureMoraleProfiles(state);
          const base = snapshotRatingBase(state);
          appliedMood = applyMoodNudges(state, base, moraleNudgesForState(state, moraleState));
        }
        runCommand({ type: 'advance-hot-seat-playoffs' });
        if (appliedMood !== null) restoreRatingBaseFromDelta(state, appliedMood);
        break;
      }
      case 'lottery-and-draft': {
        if (state.seasonYear !== undefined && !staffRolledSeasons.has(state.seasonYear)) {
          staffRolledSeasons.add(state.seasonYear);
          activeStateRef = state;
          currentSlot = null;
          // Coaching fit growth happens off the completed season's minutes.
          if (config.coaching && coachingTeams.size > 0) {
            const regularStats =
              state.season.regularPlayerStats ??
              state.season.priorRegularStats ??
              state.season.playerStats;
            const minutesByPlayer: Record<string, number> = {};
            for (const row of regularStats) {
              if (row.gamesPlayed <= 0) continue;
              minutesByPlayer[row.playerId] = row.seconds / 60 / row.gamesPlayed;
            }
            for (const [teamId, teamCoaching] of coachingTeams) {
              const roster = teamRoster(state, teamId);
              const head = staffState === null ? null : headCoachFor(staffState, teamId);
              const grown = growSchemeFit(teamCoaching.fit, roster, {
                seasonYear: state.seasonYear,
                minutesByPlayer,
                ...(moraleState === null ? {} : { identities: moraleState.profiles }),
                ...(head === null
                  ? {}
                  : { coachDevelopment: Math.round(head.attributes.development * 0.6) }),
              });
              coachingTeams.set(teamId, {
                ...teamCoaching,
                fit: grown.state,
              });
              if (grown.growthNotes.length > 0) {
                emit({
                  kind: 'scheme-fit-growth',
                  teamId,
                  headline: `${state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId} system fit grows`,
                  detail: grown.growthNotes.join('; '),
                  importance: 1,
                });
              }
            }
          }
          if (config.staffMarket && staffState !== null) {
            const winsByTeam = new Map(
              state.teams.map(
                (team) => [team.teamId, teamGamesPlayed(state, team.teamId)] as const,
              ),
            );
            const timelines = livingState !== null ? livingState.timelines : coachingTimelines;
            const roll = advanceStaffMarket({
              state,
              staffState,
              timelines,
              winsByTeam,
              emit,
            });
            void roll;
          }
          if (
            config.moraleIdentity &&
            moraleState !== null &&
            !finalizedMoraleSeasons.has(state.seasonYear)
          ) {
            finalizedMoraleSeasons.add(state.seasonYear);
            finalizeMoraleDemandAudit(state, moraleState, null);
          }
        }
        runCommand({ type: 'run-hot-seat-draft' });
        activeStateRef = state;
        if (config.moraleIdentity) ensureMoraleProfiles(state);
        break;
      }
      case 'options-extensions-fa': {
        runCommand({ type: 'advance-hot-seat-offseason' });
        activeStateRef = state;
        if (config.moraleIdentity) ensureMoraleProfiles(state);
        break;
      }
      case 'progression-and-retirements': {
        runCommand({ type: 'advance-hot-seat-progression' });
        activeStateRef = state;
        if (config.moraleIdentity) ensureMoraleProfiles(state);
        break;
      }
      case 'next-season-setup': {
        runCommand({ type: 'advance-hot-seat-next-season' });
        activeStateRef = state;
        currentSlot = null;
        if (config.moraleIdentity) ensureMoraleProfiles(state);
        break;
      }
    }
    // Break early after early-season target completed (before next-season roll).
    if (
      stopAfter !== undefined &&
      stopAfter >= 1 &&
      stopAfter < state.header.clockYears &&
      state.history.length >= stopAfter &&
      state.phase === 'regular-season' &&
      state.season.completedRegularSlots === 0 &&
      state.seasonYear > input.initialState.seasonYear
    ) {
      break;
    }
  }

  const validated = hotSeatStateSchema.parse(state);

  const coachingSummary: FranchiseLabCoachingSummary | null =
    config.coaching && coachingTeams.size > 0
      ? {
          identities: [...coachingTeams.values()]
            .sort((left, right) => compareIds(left.teamId, right.teamId))
            .map((teamCoaching) => {
              const team = validated.teams.find((entry) => entry.teamId === teamCoaching.teamId);
              const roster = teamRoster(validated, teamCoaching.teamId);
              const breakdown = teamSchemeFit(roster, teamCoaching.schemeId, {
                fitOverrides: teamCoaching.fit.fitByPlayer,
                ...(teamCoaching.coachSchemeLevel === undefined
                  ? {}
                  : { coachSchemeLevel: teamCoaching.coachSchemeLevel }),
              });
              return {
                teamId: teamCoaching.teamId,
                teamName: team?.displayName ?? teamCoaching.teamId,
                schemeId: teamCoaching.schemeId,
                schemeLabel: SCHEME_DEFINITIONS[teamCoaching.schemeId].label,
                identityLabel: teamCoaching.identity.label,
                archetype: teamCoaching.identity.archetype,
                personality: teamCoaching.identity.personality,
                preferredScheme: teamCoaching.identity.preferredScheme,
                staffId: teamCoaching.identity.staffId,
                fit: breakdown.fit,
                offenseFit: breakdown.offenseFit,
                defenseFit: breakdown.defenseFit,
                prepSkill: teamCoaching.identity.prepSkill,
                leverIq: teamCoaching.identity.leverIq,
                closingTightness: teamCoaching.identity.closingTightness,
                experimentation: teamCoaching.identity.experimentation,
                reason: teamCoaching.reason,
              };
            }),
          stats: summarizeCoachingStats(coachingStats),
          prepByTeam: [...coachingStats.prepByTeam.entries()]
            .sort((left, right) => compareIds(left[0], right[0]))
            .map(([teamId, record]) => ({
              teamId,
              teamName:
                validated.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId,
              picks: record.picks,
              hits: record.hits,
              hitRate: record.picks === 0 ? 0 : round1((record.hits / record.picks) * 100),
              preps: record.preps,
            })),
          timeoutsByTeam: [...coachingStats.timeoutsByTeam.entries()]
            .sort((left, right) => compareIds(left[0], right[0]))
            .map(([teamId, count]) => ({
              teamId,
              teamName:
                validated.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId,
              count,
            })),
          schemesByTeam: [...coachingStats.schemesByTeam.entries()]
            .sort((left, right) => compareIds(left[0], right[0]))
            .map(([teamId, schemeId]) => ({ teamId, schemeId })),
        }
      : null;

  const livingSummaryValue =
    config.livingAi && livingState !== null
      ? livingSummary({ state: validated, livingState })
      : null;

  let moraleSummary: FranchiseLabMoraleSummary | null = null;
  if (config.moraleIdentity && moraleState !== null) {
    const statsByPlayer = new Map(
      (
        validated.season.regularPlayerStats ??
        validated.season.priorRegularStats ??
        validated.season.playerStats
      ).map((row) => [row.playerId, row]),
    );
    const stageCounts: Record<FranchiseDemandStage, number> = {
      content: 0,
      grumbling: 0,
      'role-pushback': 0,
      'press-leak': 0,
      'formal-demand': 0,
    };
    const moodRows = validated.players
      .map((player) => {
        const stage = moraleState!.stageByPlayer.get(player.playerId) ?? 'content';
        stageCounts[stage] += 1;
        const row = statsByPlayer.get(player.playerId);
        return {
          playerId: player.playerId,
          displayName: player.displayName,
          teamId: player.teamId,
          overall: Math.round(player.summaryRatings.overallRating),
          age: player.age,
          mood: round1(moraleState!.moodByPlayer.get(player.playerId) ?? 62),
          derivedMorale: round1(moraleState!.derivedMoodByPlayer.get(player.playerId) ?? 62),
          stage,
          chemistry: round1(moraleState!.chemByTeam.get(player.teamId) ?? 62),
          patience: player.starPatience,
          minutesPerGame:
            row !== undefined && row.gamesPlayed > 0
              ? round1(row.seconds / 60 / row.gamesPlayed)
              : 0,
        };
      })
      .sort(
        (left, right) =>
          left.mood - right.mood ||
          right.overall - left.overall ||
          compareIds(left.playerId, right.playerId),
      );
    const spotlight = selectSpotlightPlayers(validated.players, moraleState.profiles).map(
      (player) => {
        const profile = moraleState!.profiles.get(player.playerId);
        return {
          playerId: player.playerId,
          displayName: player.displayName,
          teamId: player.teamId,
          overall: Math.round(player.summaryRatings.overallRating),
          archetype:
            profile === undefined ? 'unknown' : historicalArchetypeLabel(profile.archetype),
          growthCurve:
            profile === undefined ? 'unknown' : historicalGrowthCurveLabel(profile.growthCurve),
          workEthicScore: profile?.workEthicScore ?? 0,
          egoScore: profile?.egoScore ?? 0,
          volatilityScore: profile?.volatilityScore ?? 0,
          mentorAuraScore: profile?.mentorAuraScore ?? 0,
          clutchPoiseScore: profile?.clutchPoiseScore ?? 0,
          derivation: profile?.derivationNotes.join(' · ') ?? '',
        };
      },
    );
    moraleSummary = {
      profileCount: moraleState.profiles.size,
      identitiesInjected,
      spotlight,
      moodRows,
      stageCounts,
      tradeEvents: moraleState.tradeEvents.slice(-60),
      stageEvents: moraleState.stageEvents.slice(-80),
      stats: {
        moodObservations: moraleState.moodObservations,
        meanMoodSwing:
          moraleState.moodObservations === 0
            ? 0
            : round1(moraleState.moodSwingTotal / moraleState.moodObservations),
        meltdowns: moraleState.meltdowns,
        comebacks: moraleState.comebacks,
        formalEntries: moraleState.formalEntries,
        formalPlayers: moraleState.everFormalTeam.size,
        cooledDown: moraleState.cooledDown,
        moved: moraleState.tradeEvents.filter((event) => event.outcome === 'moved').length,
        stillDemanding: moraleState.tradeEvents.filter(
          (event) => event.outcome === 'still-demanding',
        ).length,
        noTaker: moraleState.tradeEvents.filter((event) => event.outcome === 'no-taker').length,
      },
    };
  }

  const staffSummaryValue: FranchiseLabStaffSummary | null =
    config.staffMarket && staffState !== null
      ? {
          summary: staffSummary(validated, staffState),
          rows: staffBudgetRows(validated, staffState),
          hireLog: staffState.hireLog.slice(-60),
        }
      : null;

  const crisisSummaryValue =
    config.crisisRoster && crisisState !== null
      ? crisisSummary({ state: validated, crisisState })
      : null;

  const eraSummaryValue =
    config.eraFidelity || config.eraEvolution
      ? {
          ...eraSummary({
            state: validated,
            config: { eraFidelity: config.eraFidelity, eraEvolution: config.eraEvolution },
            snapshots: eraSnapshots,
            reprice: eraReprice,
          }),
          profileVersion: currentProfile.profileVersion,
        }
      : null;

  return {
    config,
    state: validated,
    events,
    status: validated.status,
    seasonsCompleted: validated.history.length,
    commandCount: commandCounter,
    coaching: coachingSummary,
    livingAi: livingSummaryValue,
    moraleIdentity: moraleSummary,
    staffMarket: staffSummaryValue,
    crisisRoster: crisisSummaryValue,
    eraFidelity: eraSummaryValue,
  };
}

function labTeamTalentScore(state: HotSeatState, teamId: string): number {
  const overalls = teamRoster(state, teamId)
    .map((player) => player.summaryRatings.overallRating)
    .sort((left, right) => right - left)
    .slice(0, 5);
  if (overalls.length === 0) return 0;
  return overalls.reduce((sum, value) => sum + value, 0) / overalls.length;
}

/**
 * Forced stress scenario (not a balance arm): a contender loses four rotation
 * players (two season-ending) on opening night to exercise the DPE + hardship
 * path, and a star on a weaker team opens the season at the end of his rope
 * (press-leak, 20-game promise mismatch, zero patience) to exercise the
 * formal trade-demand path inside the first block.
 */
function armStressStarDemand(
  state: HotSeatState,
  moraleState: MoraleRuntimeState,
  star: HotSeatPlayer,
): void {
  star.starPatience = 0;
  ensureMoralePlayer(moraleState, star);
  ensureMoraleTeam(moraleState, star.teamId);
  moraleState.moodByPlayer.set(
    star.playerId,
    Math.min(moraleState.moodByPlayer.get(star.playerId) ?? 2, 2),
  );
  moraleState.stageByPlayer.set(star.playerId, 'press-leak');
  moraleState.pressBlocks.set(star.playerId, 2);
  moraleState.formalBlocks.set(star.playerId, 1);
  if (state.rolePromises?.[star.playerId]?.teamId !== star.teamId) {
    state.rolePromises = {
      ...(state.rolePromises ?? {}),
      [star.playerId]: { teamId: star.teamId, role: 'star', minutes: 40 },
    };
  }
  if (state.persistedMorale !== undefined) {
    state.persistedMorale.pressLeakBlocks[star.playerId] = 2;
    star.persistedMood = 5;
    star.demandStage = 'formal-demand';
    star.moodSeasonYear = state.seasonYear;
  }
}

function applyStressDrama(
  state: HotSeatState,
  moraleState: MoraleRuntimeState | null,
  config: FranchiseLabConfig,
): string | null {
  const teams = [...state.teams].sort((left, right) => compareIds(left.teamId, right.teamId));
  if (teams.length === 0) return null;
  let crisisTeamId: string | null = null;

  if (config.crisisRoster) {
    const viable = teams.filter((team) => teamRoster(state, team.teamId).length >= 6);
    const pool = viable.length > 0 ? viable : teams;
    const nonUser = pool.filter((team) => team.teamId !== state.userTeamId);
    const candidates = nonUser.length > 0 ? nonUser : pool;
    const crisisTeam = [...candidates].sort((left, right) => {
      const diff = labTeamTalentScore(state, right.teamId) - labTeamTalentScore(state, left.teamId);
      return diff !== 0 ? diff : compareIds(left.teamId, right.teamId);
    })[0]!;
    crisisTeamId = crisisTeam.teamId;
    const roster = [...teamRoster(state, crisisTeamId)].sort(
      (left, right) =>
        minutesBaselineOf(right) - minutesBaselineOf(left) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
    const injuries: ReadonlyArray<{
      readonly games: number;
      readonly severity: 'season-ending' | 'long-term';
      readonly label: string;
    }> = [
      { games: 82, severity: 'season-ending', label: 'torn Achilles' },
      { games: 60, severity: 'season-ending', label: 'torn meniscus' },
      { games: 40, severity: 'long-term', label: 'stress fracture' },
      { games: 22, severity: 'long-term', label: 'high ankle sprain' },
    ];
    let teamHealth = state.season.health[crisisTeamId];
    if (teamHealth === undefined) {
      teamHealth = { teamId: crisisTeam.teamId, players: {}, trainingLoad: 20 };
      state.season.health[crisisTeamId] = teamHealth;
    }
    for (let index = 0; index < Math.min(roster.length, injuries.length); index += 1) {
      const player = roster[index];
      const injury = injuries[index];
      if (player === undefined || injury === undefined) continue;
      const existing = teamHealth.players[player.playerId];
      const entry =
        existing === undefined
          ? normalizeHotSeatPlayerHealth(emptyHotSeatPlayerHealth(player.playerId))
          : normalizeHotSeatPlayerHealth(existing);
      entry.injuryGamesRemaining = injury.games;
      entry.injuryLabel = injury.label;
      entry.injurySeverity = injury.severity;
      entry.returnGamesRemaining = 0;
      entry.minutesLimit = null;
      teamHealth.players[player.playerId] = entry;
    }
  }

  if (config.moraleIdentity && moraleState !== null) {
    const others = teams.filter(
      (team) => team.teamId !== state.userTeamId && team.teamId !== crisisTeamId,
    );
    const pool = others.length > 0 ? others : teams.filter((team) => team.teamId !== crisisTeamId);
    const ranked = [...pool].sort((left, right) => {
      const diff = labTeamTalentScore(state, left.teamId) - labTeamTalentScore(state, right.teamId);
      return diff !== 0 ? diff : compareIds(left.teamId, right.teamId);
    });
    let star: HotSeatPlayer | null = null;
    for (const team of ranked) {
      const best = [...teamRoster(state, team.teamId)].sort(
        (left, right) =>
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      )[0];
      if (best !== undefined && best.summaryRatings.overallRating >= 76) {
        star = best;
        break;
      }
    }
    if (star === null) {
      star =
        [...state.players]
          .filter((player) => player.teamId !== crisisTeamId && player.teamId !== state.userTeamId)
          .sort(
            (left, right) =>
              right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
              compareIds(left.playerId, right.playerId),
          )[0] ?? null;
    }
    if (star !== null) {
      armStressStarDemand(state, moraleState, star);
      return star.playerId;
    }
  }
  return null;
}

function labGameSeed(state: HotSeatState, gameId: string): Seed {
  return labSeed(state.runSeed, 'game', state.seasonYear, gameId);
}
