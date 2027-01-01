import type {
  UniverseLivingAiSnapshot,
  UniversePlayer,
  UniverseState,
  UniverseTeamHealth,
  UniverseTrainingFocus,
  UniverseTrainingIntensity,
  TradeGmPersonality,
} from '@hoop-rush/data-contracts';
import type {
  UniverseRuntimeHooks,
  UniverseRuntimeGameExperiment,
  UniverseRuntimeProgressionPlan,
  UniverseRuntimeProgressionRequest,
} from '../runtime-hooks.ts';

export const UNIVERSE_TEAM_TIMELINES = ['all-in-contender', 'playoff-hopeful', 'stuck-in-the-middle', 'soft-retool', 'full-tank'] as const;
export type UniverseTeamTimeline = (typeof UNIVERSE_TEAM_TIMELINES)[number];

export const UNIVERSE_TEAM_TIMELINE_LABELS: Readonly<Record<UniverseTeamTimeline, string>> = {
  'all-in-contender': 'All-In Contender',
  'playoff-hopeful': 'Playoff Hopeful',
  'stuck-in-the-middle': 'Stuck in the Middle',
  'soft-retool': 'Soft Retool',
  'full-tank': 'Full Tank',
};

export const UNIVERSE_PLAYER_ROLES = [
  'ballhandler',
  'wing-shooter',
  'wing-defender',
  'rim-protector',
  'glass-cleaner',
  'stretch-big',
] as const;
export type UniversePlayerRole = (typeof UNIVERSE_PLAYER_ROLES)[number];

export const UNIVERSE_PLAYER_ROLE_LABELS: Readonly<Record<UniversePlayerRole, string>> = {
  ballhandler: 'ballhandler',
  'wing-shooter': 'wing shooter',
  'wing-defender': 'wing defender',
  'rim-protector': 'rim protector',
  'glass-cleaner': 'glass cleaner',
  'stretch-big': 'stretch big',
};
export interface UniverseLivingAiFlags {
  readonly rotations: boolean;
  readonly rest: boolean;
  readonly training: boolean;
  readonly injuryCover: boolean;
  readonly pivots: boolean;
  readonly trades: boolean;
}

export const DEFAULT_UNIVERSE_LIVING_AI_FLAGS: UniverseLivingAiFlags = {
  rotations: true,
  rest: true,
  training: true,
  injuryCover: true,
  pivots: true,
  trades: true,
};

export interface UniverseTeamSeasonPlan {
  readonly teamId: string;
  readonly timeline: UniverseTeamTimeline;
  readonly baseTimeline: UniverseTeamTimeline;
  readonly timelineReason: string;
  readonly gmPersonality: TradeGmPersonality;
  readonly trainingIntensity: UniverseTrainingIntensity;
  readonly trainingFocus: UniverseTrainingFocus | null;
  readonly developmentPlayerId: string | null;
  readonly rotationSize: number;
  readonly seller: boolean;
  readonly buyer: boolean;
  readonly wins: number;
  readonly losses: number;
  readonly winPct: number;
  readonly last10Pct: number;
}

export interface UniverseExperimentPlayerSnapshot {
  readonly playerId: string | null;
  readonly displayName: string;
  readonly age: number | null;
  readonly overall: number | null;
  readonly role: UniversePlayerRole | null;
}

export interface UniverseExperimentalRotationPlan {
  readonly starters: readonly string[];
  readonly selected: readonly UniversePlayer[];
  readonly minuteTargets: Readonly<Record<string, number>>;
}

export interface UniverseAiExperimentRuntime extends UniverseRuntimeHooks {
  readonly mode: 'baseline' | 'living';
  readonly flags: UniverseLivingAiFlags;
  readonly baseTimelines: ReadonlyMap<string, UniverseTeamTimeline>;
  readonly initialTalentRanks: ReadonlyMap<string, number>;
  readonly allTeamsAi: boolean;
  readonly skipDefaultAiMarket: true;
  beforeSlot(state: UniverseState, slot: number, phase: 'regular' | 'playoff'): void;
  afterSlot(state: UniverseState, slot: number, phase: 'regular' | 'playoff'): void;
  gameExperimentFor(input: {
    readonly state: UniverseState;
    readonly descriptor: { readonly phase: 'regular' | 'playoff' };
  }): UniverseRuntimeGameExperiment | null;
  trainingPlanFor(request: UniverseRuntimeProgressionRequest): UniverseRuntimeProgressionPlan | null;
  rotationPlanFor(
    state: UniverseState,
    teamId: string,
    eligible: readonly UniversePlayer[],
    dayOffset: number,
    teamHealth: UniverseTeamHealth,
  ): UniverseExperimentalRotationPlan | null;
  trainingIntensityFor(teamId: string): UniverseTrainingIntensity | null;
  injuryRiskScaleFor(teamId: string): number | null;
  teamPlanFor(teamId: string): UniverseTeamSeasonPlan | null;
  /** Serializable living-AI memory for in-game living-managed saves. */
  snapshot(state?: UniverseState): UniverseLivingAiSnapshot;
}
