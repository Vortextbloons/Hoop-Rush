import type {
  EraSimulationProfile,
  FullCourtOffensiveHierarchy,
  FullCourtTactics,
  UniverseCommand,
  UniversePlayer,
  UniverseState,
  UniverseTeamHealth,
  UniverseTrainingIntensity,
  ProgressionSkillFamily,
  Seed,
} from '@hoop-rush/data-contracts';
import type { EffectsHook } from '../game/effects.ts';
import type { FranchiseEventDraft } from './systems/events.ts';
import type { FullCourtCoachContext, FullCourtCoachDecision } from '../league-game/game.ts';
import type { LeagueGameDescriptor } from '../league/season.ts';

/**
 * Runtime hooks used by the shipped franchise driver (living AI, staff market,
 * crisis roster, era systems, and coaching). Every hook is optional and only
 * invoked when a caller passes a driver through the command environment.
 */

export interface UniverseRuntimeRotationRequest {
  readonly state: UniverseState;
  readonly teamId: string;
  readonly isUser: boolean;
  readonly roster: readonly UniversePlayer[];
  readonly eligible: readonly UniversePlayer[];
  readonly teamHealth: UniverseTeamHealth;
  readonly dayOffset: number;
  readonly phase: 'regular' | 'playoff';
  readonly descriptor: LeagueGameDescriptor;
  readonly profile: EraSimulationProfile;
}

export interface UniverseRuntimeRotationPlan {
  readonly minuteTargets: Readonly<Record<string, number>>;
  readonly starters?: readonly string[];
}

export interface UniverseRuntimeTeamPlanRequest {
  readonly state: UniverseState;
  readonly descriptor: LeagueGameDescriptor;
  readonly teamId: string;
  readonly isUser: boolean;
  readonly side: 'home' | 'away';
  readonly selected: readonly UniversePlayer[];
  readonly starters: readonly string[];
  readonly minuteTargets: Readonly<Record<string, number>>;
  readonly profile: EraSimulationProfile;
  readonly seed: Seed;
  readonly gameNumber: number;
}

export interface UniverseRuntimeTeamPlan {
  readonly tactics?: FullCourtTactics;
  readonly hierarchy?: FullCourtOffensiveHierarchy;
  readonly closingFive?: readonly string[];
}

export interface UniverseRuntimeGameExperiment {
  /** Route the nominal user team through this runtime's AI rotation too. */
  applyToUser?: boolean;
  rotationFor?(request: UniverseRuntimeRotationRequest): UniverseRuntimeRotationPlan | null;
  teamPlan?(request: UniverseRuntimeTeamPlanRequest): UniverseRuntimeTeamPlan | null;
  /** Set by teamPlan() when a live effects hook is assembled for this game. */
  effects?: EffectsHook;
  coach?: (context: FullCourtCoachContext) => FullCourtCoachDecision | void;
  /**
   * Sideline events the systems emitted while this game ran (prep picks,
   * timeouts, closing-lineup switches, challenges). Set by drivers that
   * collect events instead of discarding them; game-sim records them on
   * user-game summaries as coaching notes.
   */
  collectedEvents?: () => readonly FranchiseEventDraft[];
}

export interface UniverseRuntimeProgressionRequest {
  readonly state: UniverseState;
  readonly teamId: string;
  readonly player: UniversePlayer;
  readonly isUser: boolean;
}

export interface UniverseRuntimeProgressionPlan {
  readonly intensity?: UniverseTrainingIntensity;
  readonly focusFamily?: ProgressionSkillFamily | null;
  readonly developmentFocus?: boolean;
  readonly growthMultiplier?: number;
}

export interface UniverseRuntimeSlotInfo {
  readonly gamesSimulated: number;
}

export interface UniverseRuntimeHooks {
  /** Treat every franchise (including the nominal user team) as AI-controlled. */
  readonly allTeamsAi?: boolean;
  /** The driver owns the AI market tick and skips the shipped one. */
  readonly skipDefaultAiMarket?: boolean;
  /** One-time setup before a command handler runs on the cloned next state. */
  prepare?(state: UniverseState): void;
  /** Post-command hook after a successful handler, before state validation. */
  afterCommand?(state: UniverseState, command: UniverseCommand, phaseBefore: UniverseState['phase']): void;
  beforeSlot?(state: UniverseState, slot: number, phase: 'regular' | 'playoff'): void;
  afterSlot?(state: UniverseState, slot: number, phase: 'regular' | 'playoff', info: UniverseRuntimeSlotInfo): void;
  gameExperimentFor?(input: {
    readonly state: UniverseState;
    readonly descriptor: LeagueGameDescriptor;
    readonly profile: EraSimulationProfile;
    readonly gameNumber: number;
  }): UniverseRuntimeGameExperiment | null;
  /** In-season training load override for AI-managed team health profiles. */
  trainingIntensityFor?(teamId: string): UniverseTrainingIntensity | null;
  /** Sports-science / load-management injury risk multiplier for AI teams. */
  injuryRiskScaleFor?(teamId: string): number | null;
  trainingPlanFor?(request: UniverseRuntimeProgressionRequest): UniverseRuntimeProgressionPlan | null;
}
