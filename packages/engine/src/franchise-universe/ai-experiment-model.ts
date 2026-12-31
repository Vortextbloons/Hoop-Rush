import type {
  UniverseLivingAiSnapshot,
  UniversePlayer,
  UniverseState,
  UniverseTeamHealth,
  UniverseTrainingFocus,
  UniverseTrainingIntensity,
  TradeGmPersonality,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import type {
  UniverseRuntimeHooks,
  UniverseRuntimeGameExperiment,
  UniverseRuntimeProgressionPlan,
  UniverseRuntimeProgressionRequest,
} from './runtime-hooks.ts';

export const UNIVERSE_TEAM_TIMELINES = [
  'all-in-contender',
  'playoff-hopeful',
  'stuck-in-the-middle',
  'soft-retool',
  'full-tank',
] as const;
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

export const UNIVERSE_LIVING_AI_FLAG_IDS = [
  'rotations',
  'rest',
  'training',
  'injuryCover',
  'pivots',
  'trades',
] as const;
export type UniverseLivingAiFlagId = (typeof UNIVERSE_LIVING_AI_FLAG_IDS)[number];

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

export interface UniverseExperimentTradeSide {
  readonly teamId: string;
  readonly teamName: string;
  readonly gmPersonality: TradeGmPersonality;
  readonly timeline: UniverseTeamTimeline | null;
  readonly role: 'buyer' | 'seller' | 'broker' | 'other';
  readonly outgoingPlayers: readonly UniverseExperimentPlayerSnapshot[];
  readonly outgoingAssets: readonly string[];
  readonly incomingPlayers: readonly UniverseExperimentPlayerSnapshot[];
  readonly incomingAssets: readonly string[];
  readonly wins: number;
  readonly losses: number;
}

export interface UniverseExperimentSigningEvent {
  readonly kind: 'signing';
  readonly arm: 'baseline' | 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly playerId: string;
  readonly playerName: string;
  readonly age: number;
  readonly overall: number;
  readonly position: string;
  readonly role: UniversePlayerRole;
  readonly salaryDollars: number;
  readonly years: number;
  readonly fillKind: 'injury-cover' | 'roster-minimum';
  readonly injuredPlayerId: string | null;
  readonly injuredPlayerName: string | null;
  readonly injuryLabel: string | null;
  readonly injuryGamesOut: number | null;
  readonly timeline: UniverseTeamTimeline | null;
  readonly gmPersonality: TradeGmPersonality;
  readonly waivedPlayerName: string | null;
  readonly why: string;
}

export interface UniverseExperimentCallupEvent {
  readonly kind: 'callup';
  readonly arm: 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly playerId: string;
  readonly playerName: string;
  readonly age: number;
  readonly overall: number;
  readonly role: UniversePlayerRole;
  readonly injuredPlayerId: string;
  readonly injuredPlayerName: string;
  readonly injuryLabel: string | null;
  readonly injuryGamesOut: number;
  readonly timeline: UniverseTeamTimeline | null;
  readonly gmPersonality: TradeGmPersonality;
  readonly isRepeat: boolean;
  readonly repeatReason: string | null;
  readonly why: string;
}

export interface UniverseExperimentRestEvent {
  readonly kind: 'rest' | 'shutdown';
  readonly arm: 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly playerId: string;
  readonly playerName: string;
  readonly age: number;
  readonly overall: number;
  readonly reason: string;
  readonly backToBack: boolean;
  readonly star: boolean;
  readonly controversy: boolean;
  readonly opponentTeamId: string;
  readonly opponentName: string;
  readonly opponentSeed: number | null;
  readonly opponentWinPct: number | null;
  readonly marquee: boolean;
  readonly heat: 'quiet' | 'notable' | 'prime-time';
  readonly timeline: UniverseTeamTimeline | null;
  readonly gmPersonality: TradeGmPersonality;
  readonly why: string;
}

export interface UniverseExperimentTimelinePivotEvent {
  readonly kind: 'timeline-pivot';
  readonly arm: 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly from: UniverseTeamTimeline;
  readonly to: UniverseTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
  readonly wins: number;
  readonly losses: number;
  readonly why: string;
}

export interface UniverseExperimentTrainingEvent {
  readonly kind: 'training-plan';
  readonly arm: 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly timeline: UniverseTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
  readonly intensity: UniverseTrainingIntensity;
  readonly focus: UniverseTrainingFocus | null;
  readonly developmentPlayerName: string | null;
  readonly why: string;
}

export interface UniverseExperimentTradeEvent {
  readonly kind: 'trade';
  readonly arm: 'baseline' | 'living';
  readonly slot: number;
  readonly window: 'early' | 'ramp-up' | 'deadline-week' | 'deadline-day';
  readonly summary: string;
  readonly why: string;
  readonly sides: readonly UniverseExperimentTradeSide[];
  readonly proposal: TradeProposal | null;
  readonly legal: boolean;
  readonly panicUpgrade: boolean;
  readonly demandDriven?: boolean;
  readonly injuryCover?: boolean;
}

export interface UniverseExperimentLog {
  readonly signings: UniverseExperimentSigningEvent[];
  readonly callups: UniverseExperimentCallupEvent[];
  readonly rests: UniverseExperimentRestEvent[];
  readonly trades: UniverseExperimentTradeEvent[];
  readonly timelinePivots: UniverseExperimentTimelinePivotEvent[];
  readonly trainingChanges: UniverseExperimentTrainingEvent[];
  readonly trainingCounters: {
    teamSlotsByIntensity: Record<UniverseTrainingIntensity, number>;
    teamSlotsByFocus: Record<UniverseTrainingFocus, number>;
  };
  bossFightGames: number;
  bossUpsets: number;
  repeatCallups: number;
}

export interface UniverseExperimentalRotationPlan {
  readonly starters: readonly string[];
  readonly selected: readonly UniversePlayer[];
  readonly minuteTargets: Readonly<Record<string, number>>;
}

export interface UniverseAiExperimentRuntime extends UniverseRuntimeHooks {
  readonly mode: 'baseline' | 'living';
  readonly flags: UniverseLivingAiFlags;
  readonly log: UniverseExperimentLog;
  readonly baseTimelines: ReadonlyMap<string, UniverseTeamTimeline>;
  readonly initialTalentRanks: ReadonlyMap<string, number>;
  readonly allTeamsAi: boolean;
  readonly skipDefaultAiMarket: true;
  beforeSlot(state: UniverseState, slot: number, phase: 'regular' | 'playoff'): void;
  afterSlot(state: UniverseState, slot: number, phase: 'regular' | 'playoff'): void;
  gameExperimentFor(input: {
    readonly state: UniverseState;
    readonly descriptor: {
      readonly phase: 'regular' | 'playoff';
    };
  }): UniverseRuntimeGameExperiment | null;
  trainingPlanFor(
    request: UniverseRuntimeProgressionRequest,
  ): UniverseRuntimeProgressionPlan | null;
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
  snapshot(): UniverseLivingAiSnapshot;
}

export interface CreateUniverseAiExperimentOptions {
  readonly initialState: UniverseState;
  readonly mode: 'baseline' | 'living';
  readonly flags?: Partial<UniverseLivingAiFlags>;
  /** Lab default true keeps the nominal user team AI-controlled; in-game runs set false. */
  readonly includeUserTeamAsAi?: boolean;
  /** Persist snapshot back onto `state.livingAi` (in-game living-managed runs). */
  readonly persistSnapshot?: boolean;
  /** Resume in-game living runtime from the saved snapshot. */
  readonly snapshot?: UniverseLivingAiSnapshot | null;
}
