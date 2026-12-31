import type {
  EraSimulationProfile,
  FullCourtOffensiveHierarchy,
  FullCourtTactics,
  HotSeatCommand,
  HotSeatPlayer,
  HotSeatState,
  HotSeatTeamHealth,
  HotSeatTrainingIntensity,
  ProgressionSkillFamily,
  Seed,
} from '@hoop-rush/data-contracts';
import type { EffectsHook } from '../../game/effects.ts';
import type { FullCourtCoachContext, FullCourtCoachDecision } from '../../league-game/game.ts';
import type { LeagueGameDescriptor } from '../../league/season.ts';

/**
 * Runtime hooks used by the shipped franchise driver (living AI, staff market,
 * crisis roster, era systems, and coaching). Every hook is optional and only
 * invoked when a caller passes a driver through the command environment.
 */

export interface HotSeatRuntimeRotationRequest {
  readonly state: HotSeatState;
  readonly teamId: string;
  readonly isUser: boolean;
  readonly roster: readonly HotSeatPlayer[];
  readonly eligible: readonly HotSeatPlayer[];
  readonly teamHealth: HotSeatTeamHealth;
  readonly dayOffset: number;
  readonly phase: 'regular' | 'playoff';
  readonly descriptor: LeagueGameDescriptor;
  readonly profile: EraSimulationProfile;
}

export interface HotSeatRuntimeRotationPlan {
  readonly minuteTargets: Readonly<Record<string, number>>;
  readonly starters?: readonly string[];
}

export interface HotSeatRuntimeTeamPlanRequest {
  readonly state: HotSeatState;
  readonly descriptor: LeagueGameDescriptor;
  readonly teamId: string;
  readonly isUser: boolean;
  readonly side: 'home' | 'away';
  readonly selected: readonly HotSeatPlayer[];
  readonly starters: readonly string[];
  readonly minuteTargets: Readonly<Record<string, number>>;
  readonly profile: EraSimulationProfile;
  readonly seed: Seed;
  readonly gameNumber: number;
}

export interface HotSeatRuntimeTeamPlan {
  readonly tactics?: FullCourtTactics;
  readonly hierarchy?: FullCourtOffensiveHierarchy;
  readonly closingFive?: readonly string[];
}

export interface HotSeatRuntimeGameExperiment {
  /** Route the nominal user team through this runtime's AI rotation too. */
  applyToUser?: boolean;
  rotationFor?(request: HotSeatRuntimeRotationRequest): HotSeatRuntimeRotationPlan | null;
  teamPlan?(request: HotSeatRuntimeTeamPlanRequest): HotSeatRuntimeTeamPlan | null;
  /** Set by teamPlan() when a live effects hook is assembled for this game. */
  effects?: EffectsHook;
  coach?: (context: FullCourtCoachContext) => FullCourtCoachDecision | void;
}

export interface HotSeatRuntimeProgressionRequest {
  readonly state: HotSeatState;
  readonly teamId: string;
  readonly player: HotSeatPlayer;
  readonly isUser: boolean;
}

export interface HotSeatRuntimeProgressionPlan {
  readonly intensity?: HotSeatTrainingIntensity;
  readonly focusFamily?: ProgressionSkillFamily | null;
  readonly developmentFocus?: boolean;
  readonly growthMultiplier?: number;
}

export interface HotSeatRuntimeSlotInfo {
  readonly gamesSimulated: number;
}

export interface HotSeatRuntimeHooks {
  /** Treat every franchise (including the nominal user team) as AI-controlled. */
  readonly allTeamsAi?: boolean;
  /** The driver owns the AI market tick and skips the shipped one. */
  readonly skipDefaultAiMarket?: boolean;
  /** One-time setup before a command handler runs on the cloned next state. */
  prepare?(state: HotSeatState): void;
  /** Post-command hook after a successful handler, before state validation. */
  afterCommand?(
    state: HotSeatState,
    command: HotSeatCommand,
    phaseBefore: HotSeatState['phase'],
  ): void;
  beforeSlot?(state: HotSeatState, slot: number, phase: 'regular' | 'playoff'): void;
  afterSlot?(
    state: HotSeatState,
    slot: number,
    phase: 'regular' | 'playoff',
    info: HotSeatRuntimeSlotInfo,
  ): void;
  gameExperimentFor?(input: {
    readonly state: HotSeatState;
    readonly descriptor: LeagueGameDescriptor;
    readonly profile: EraSimulationProfile;
    readonly gameNumber: number;
  }): HotSeatRuntimeGameExperiment | null;
  /** In-season training load override for AI-managed team health profiles. */
  trainingIntensityFor?(teamId: string): HotSeatTrainingIntensity | null;
  /** Sports-science / load-management injury risk multiplier for AI teams. */
  injuryRiskScaleFor?(teamId: string): number | null;
  trainingPlanFor?(request: HotSeatRuntimeProgressionRequest): HotSeatRuntimeProgressionPlan | null;
}
