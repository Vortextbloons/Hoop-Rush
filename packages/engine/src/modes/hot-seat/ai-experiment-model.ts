import type {
  HotSeatLivingAiSnapshot,
  HotSeatPlayer,
  HotSeatState,
  HotSeatTeamHealth,
  HotSeatTrainingFocus,
  HotSeatTrainingIntensity,
  TradeGmPersonality,
  TradeProposal,
} from '@hoop-rush/data-contracts';
import type {
  HotSeatRuntimeHooks,
  HotSeatRuntimeGameExperiment,
  HotSeatRuntimeProgressionPlan,
  HotSeatRuntimeProgressionRequest,
} from './runtime-hooks.ts';

export const HOT_SEAT_TEAM_TIMELINES = [
  'all-in-contender',
  'playoff-hopeful',
  'stuck-in-the-middle',
  'soft-retool',
  'full-tank',
] as const;
export type HotSeatTeamTimeline = (typeof HOT_SEAT_TEAM_TIMELINES)[number];

export const HOT_SEAT_TEAM_TIMELINE_LABELS: Readonly<Record<HotSeatTeamTimeline, string>> = {
  'all-in-contender': 'All-In Contender',
  'playoff-hopeful': 'Playoff Hopeful',
  'stuck-in-the-middle': 'Stuck in the Middle',
  'soft-retool': 'Soft Retool',
  'full-tank': 'Full Tank',
};

export const HOT_SEAT_PLAYER_ROLES = [
  'ballhandler',
  'wing-shooter',
  'wing-defender',
  'rim-protector',
  'glass-cleaner',
  'stretch-big',
] as const;
export type HotSeatPlayerRole = (typeof HOT_SEAT_PLAYER_ROLES)[number];

export const HOT_SEAT_PLAYER_ROLE_LABELS: Readonly<Record<HotSeatPlayerRole, string>> = {
  ballhandler: 'ballhandler',
  'wing-shooter': 'wing shooter',
  'wing-defender': 'wing defender',
  'rim-protector': 'rim protector',
  'glass-cleaner': 'glass cleaner',
  'stretch-big': 'stretch big',
};

export const HOT_SEAT_LIVING_AI_FLAG_IDS = [
  'rotations',
  'rest',
  'training',
  'injuryCover',
  'pivots',
  'trades',
] as const;
export type HotSeatLivingAiFlagId = (typeof HOT_SEAT_LIVING_AI_FLAG_IDS)[number];

export interface HotSeatLivingAiFlags {
  readonly rotations: boolean;
  readonly rest: boolean;
  readonly training: boolean;
  readonly injuryCover: boolean;
  readonly pivots: boolean;
  readonly trades: boolean;
}

export const DEFAULT_HOT_SEAT_LIVING_AI_FLAGS: HotSeatLivingAiFlags = {
  rotations: true,
  rest: true,
  training: true,
  injuryCover: true,
  pivots: true,
  trades: true,
};

export interface HotSeatTeamSeasonPlan {
  readonly teamId: string;
  readonly timeline: HotSeatTeamTimeline;
  readonly baseTimeline: HotSeatTeamTimeline;
  readonly timelineReason: string;
  readonly gmPersonality: TradeGmPersonality;
  readonly trainingIntensity: HotSeatTrainingIntensity;
  readonly trainingFocus: HotSeatTrainingFocus | null;
  readonly developmentPlayerId: string | null;
  readonly rotationSize: number;
  readonly seller: boolean;
  readonly buyer: boolean;
  readonly wins: number;
  readonly losses: number;
  readonly winPct: number;
  readonly last10Pct: number;
}

export interface HotSeatExperimentPlayerSnapshot {
  readonly playerId: string | null;
  readonly displayName: string;
  readonly age: number | null;
  readonly overall: number | null;
  readonly role: HotSeatPlayerRole | null;
}

export interface HotSeatExperimentTradeSide {
  readonly teamId: string;
  readonly teamName: string;
  readonly gmPersonality: TradeGmPersonality;
  readonly timeline: HotSeatTeamTimeline | null;
  readonly role: 'buyer' | 'seller' | 'broker' | 'other';
  readonly outgoingPlayers: readonly HotSeatExperimentPlayerSnapshot[];
  readonly outgoingAssets: readonly string[];
  readonly incomingPlayers: readonly HotSeatExperimentPlayerSnapshot[];
  readonly incomingAssets: readonly string[];
  readonly wins: number;
  readonly losses: number;
}

export interface HotSeatExperimentSigningEvent {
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
  readonly role: HotSeatPlayerRole;
  readonly salaryDollars: number;
  readonly years: number;
  readonly fillKind: 'injury-cover' | 'roster-minimum';
  readonly injuredPlayerId: string | null;
  readonly injuredPlayerName: string | null;
  readonly injuryLabel: string | null;
  readonly injuryGamesOut: number | null;
  readonly timeline: HotSeatTeamTimeline | null;
  readonly gmPersonality: TradeGmPersonality;
  readonly waivedPlayerName: string | null;
  readonly why: string;
}

export interface HotSeatExperimentCallupEvent {
  readonly kind: 'callup';
  readonly arm: 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly playerId: string;
  readonly playerName: string;
  readonly age: number;
  readonly overall: number;
  readonly role: HotSeatPlayerRole;
  readonly injuredPlayerId: string;
  readonly injuredPlayerName: string;
  readonly injuryLabel: string | null;
  readonly injuryGamesOut: number;
  readonly timeline: HotSeatTeamTimeline | null;
  readonly gmPersonality: TradeGmPersonality;
  readonly isRepeat: boolean;
  readonly repeatReason: string | null;
  readonly why: string;
}

export interface HotSeatExperimentRestEvent {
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
  readonly timeline: HotSeatTeamTimeline | null;
  readonly gmPersonality: TradeGmPersonality;
  readonly why: string;
}

export interface HotSeatExperimentTimelinePivotEvent {
  readonly kind: 'timeline-pivot';
  readonly arm: 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly from: HotSeatTeamTimeline;
  readonly to: HotSeatTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
  readonly wins: number;
  readonly losses: number;
  readonly why: string;
}

export interface HotSeatExperimentTrainingEvent {
  readonly kind: 'training-plan';
  readonly arm: 'living';
  readonly slot: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly timeline: HotSeatTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
  readonly intensity: HotSeatTrainingIntensity;
  readonly focus: HotSeatTrainingFocus | null;
  readonly developmentPlayerName: string | null;
  readonly why: string;
}

export interface HotSeatExperimentTradeEvent {
  readonly kind: 'trade';
  readonly arm: 'baseline' | 'living';
  readonly slot: number;
  readonly window: 'early' | 'ramp-up' | 'deadline-week' | 'deadline-day';
  readonly summary: string;
  readonly why: string;
  readonly sides: readonly HotSeatExperimentTradeSide[];
  readonly proposal: TradeProposal | null;
  readonly legal: boolean;
  readonly panicUpgrade: boolean;
  readonly demandDriven?: boolean;
  readonly injuryCover?: boolean;
}

export interface HotSeatExperimentLog {
  readonly signings: HotSeatExperimentSigningEvent[];
  readonly callups: HotSeatExperimentCallupEvent[];
  readonly rests: HotSeatExperimentRestEvent[];
  readonly trades: HotSeatExperimentTradeEvent[];
  readonly timelinePivots: HotSeatExperimentTimelinePivotEvent[];
  readonly trainingChanges: HotSeatExperimentTrainingEvent[];
  readonly trainingCounters: {
    teamSlotsByIntensity: Record<HotSeatTrainingIntensity, number>;
    teamSlotsByFocus: Record<HotSeatTrainingFocus, number>;
  };
  bossFightGames: number;
  bossUpsets: number;
  repeatCallups: number;
}

export interface HotSeatExperimentalRotationPlan {
  readonly starters: readonly string[];
  readonly selected: readonly HotSeatPlayer[];
  readonly minuteTargets: Readonly<Record<string, number>>;
}

export interface HotSeatAiExperimentRuntime extends HotSeatRuntimeHooks {
  readonly mode: 'baseline' | 'living';
  readonly flags: HotSeatLivingAiFlags;
  readonly log: HotSeatExperimentLog;
  readonly baseTimelines: ReadonlyMap<string, HotSeatTeamTimeline>;
  readonly initialTalentRanks: ReadonlyMap<string, number>;
  readonly allTeamsAi: boolean;
  readonly skipDefaultAiMarket: true;
  beforeSlot(state: HotSeatState, slot: number, phase: 'regular' | 'playoff'): void;
  afterSlot(state: HotSeatState, slot: number, phase: 'regular' | 'playoff'): void;
  gameExperimentFor(input: {
    readonly state: HotSeatState;
    readonly descriptor: {
      readonly phase: 'regular' | 'playoff';
    };
  }): HotSeatRuntimeGameExperiment | null;
  trainingPlanFor(request: HotSeatRuntimeProgressionRequest): HotSeatRuntimeProgressionPlan | null;
  rotationPlanFor(
    state: HotSeatState,
    teamId: string,
    eligible: readonly HotSeatPlayer[],
    dayOffset: number,
    teamHealth: HotSeatTeamHealth,
  ): HotSeatExperimentalRotationPlan | null;
  trainingIntensityFor(teamId: string): HotSeatTrainingIntensity | null;
  injuryRiskScaleFor(teamId: string): number | null;
  teamPlanFor(teamId: string): HotSeatTeamSeasonPlan | null;
  /** Serializable living-AI memory for in-game living-managed saves. */
  snapshot(): HotSeatLivingAiSnapshot;
}

export interface CreateHotSeatAiExperimentOptions {
  readonly initialState: HotSeatState;
  readonly mode: 'baseline' | 'living';
  readonly flags?: Partial<HotSeatLivingAiFlags>;
  /** Lab default true keeps the nominal user team AI-controlled; in-game runs set false. */
  readonly includeUserTeamAsAi?: boolean;
  /** Persist snapshot back onto `state.livingAi` (in-game living-managed runs). */
  readonly persistSnapshot?: boolean;
  /** Resume in-game living runtime from the saved snapshot. */
  readonly snapshot?: HotSeatLivingAiSnapshot | null;
}
