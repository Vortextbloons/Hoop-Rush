import {
  HOT_SEAT_DEFAULT_HEALTH_SETTINGS,
  HOT_SEAT_MAX_INJURY_GAMES,
  type FranchiseId,
  type HotSeatHealthSettings,
  type HotSeatInjuryEvent,
  type HotSeatInjurySeverity,
  type HotSeatPlayer,
  type HotSeatPlayerHealth,
  type HotSeatState,
  type HotSeatTrainingIntensity,
  type HotSeatTrainingStaffQuality,
} from '@hoop-rush/data-contracts';
import {
  leagueInjuryFrequencyScale,
  leagueInjuryProbability,
  leagueLoadProfile,
  leagueTrainingProfile,
  sampleLeagueInjuryOutcome,
  type LeagueInjuryModifiers,
  type LeagueLoadProfile,
  type LeagueTrainingProfile,
} from '../../league/health.ts';
import { minutesBaselineOf } from '../../league/rotation.ts';
import type { Rng } from '../../sim/rng.ts';
import { injuryRiskMultiplier } from './prospect-identity.ts';
import { clamp, round2 } from './util.ts';

export const HOT_SEAT_IN_GAME_INJURY_SHARE = 0.22;
export const HOT_SEAT_POST_GAME_INJURY_SHARE = 1 - HOT_SEAT_IN_GAME_INJURY_SHARE;

export interface HotSeatDurabilityProfile {
  readonly baseRating: number;
  readonly effectiveRating: number;
  readonly adjustment: number;
  readonly historyTier: string;
  readonly historyNote: string | null;
  readonly severityScale: number;
  readonly rustScale: number;
}

export interface HotSeatInjurySample {
  readonly severity: HotSeatInjurySeverity;
  readonly gamesOut: number;
  readonly seasonEnding: boolean;
  readonly label: string;
}

export interface HotSeatReturnPlan {
  readonly returnGamesRemaining: number;
  readonly minutesLimit: number;
  readonly returnRust: number;
}

export interface HotSeatInjuryContext {
  readonly state: HotSeatState;
  readonly player: HotSeatPlayer;
  readonly health: HotSeatPlayerHealth;
  readonly minutes: number;
  readonly gapDays: number;
  readonly trainingLoadHigh: boolean;
  readonly dayOffset: number;
  /** Whether this is the user's team (staff quality + practice load apply). */
  readonly teamControlled?: boolean;
}

interface DurabilityTierEffect {
  readonly adjustment: number;
  readonly severityScale: number;
  readonly rustScale: number;
}

const DURABILITY_TIER_EFFECTS: Readonly<Record<string, DurabilityTierEffect>> = {
  clean: { adjustment: 4, severityScale: 0.85, rustScale: 0.9 },
  minor: { adjustment: 0, severityScale: 1, rustScale: 1 },
  recurrent: { adjustment: -4, severityScale: 1.22, rustScale: 1.1 },
  'major-answered': { adjustment: -2, severityScale: 1.05, rustScale: 1 },
  'major-red-flag': { adjustment: -8, severityScale: 1.38, rustScale: 1.15 },
  unknown: { adjustment: 0, severityScale: 1, rustScale: 1 },
};

const INJURY_FATIGUE_BOOST: Readonly<Record<HotSeatInjurySeverity, number>> = {
  'day-to-day': 4,
  'short-term': 7,
  'long-term': 11,
  'season-ending': 16,
};

const RETURN_PLAN_BY_SEVERITY: Readonly<
  Record<
    HotSeatInjurySeverity,
    { readonly games: number; readonly minutesFraction: number; readonly rust: number }
  >
> = {
  'day-to-day': { games: 1, minutesFraction: 0.9, rust: 12 },
  'short-term': { games: 2, minutesFraction: 0.8, rust: 20 },
  'long-term': { games: 3, minutesFraction: 0.68, rust: 32 },
  'season-ending': { games: 4, minutesFraction: 0.55, rust: 42 },
};

export function hotSeatHealthSettingsOf(
  state: Pick<HotSeatState, 'healthSettings'>,
): HotSeatHealthSettings {
  return {
    injuryFrequency:
      state.healthSettings?.injuryFrequency ?? HOT_SEAT_DEFAULT_HEALTH_SETTINGS.injuryFrequency,
    trainingStaffQuality:
      state.healthSettings?.trainingStaffQuality ??
      HOT_SEAT_DEFAULT_HEALTH_SETTINGS.trainingStaffQuality,
  };
}

export function hotSeatTrainingIntensityOf(
  state: Pick<HotSeatState, 'coaching'>,
): HotSeatTrainingIntensity {
  return state.coaching.trainingIntensity ?? 'standard';
}

export function hotSeatTrainingProfileOf(
  state: Pick<HotSeatState, 'coaching' | 'healthSettings'>,
  teamControlled = true,
): LeagueTrainingProfile {
  const settings = hotSeatHealthSettingsOf(state);
  return leagueTrainingProfile(
    teamControlled ? hotSeatTrainingIntensityOf(state) : 'standard',
    teamControlled ? settings.trainingStaffQuality : 'standard',
  );
}

export function hotSeatRecoveryScaleOf(
  state: Pick<HotSeatState, 'coaching' | 'healthSettings'>,
  teamControlled = true,
): number {
  return hotSeatTrainingProfileOf(state, teamControlled).recoveryScale;
}

export function hotSeatInjurySeverityFromGames(gamesRemaining: number): HotSeatInjurySeverity {
  if (gamesRemaining <= 2) return 'day-to-day';
  if (gamesRemaining <= 7) return 'short-term';
  if (gamesRemaining <= 24) return 'long-term';
  return 'season-ending';
}

export function hotSeatInjurySeverityOf(
  health: HotSeatPlayerHealth,
  fallbackGames?: number,
): HotSeatInjurySeverity | null {
  if (health.injurySeverity !== undefined && health.injurySeverity !== null) {
    return health.injurySeverity;
  }
  const games = fallbackGames ?? health.injuryGamesRemaining;
  if (games <= 0) return null;
  return hotSeatInjurySeverityFromGames(games);
}

export function emptyHotSeatPlayerHealth(
  playerId: HotSeatPlayerHealth['playerId'],
): HotSeatPlayerHealth {
  return {
    playerId,
    fatigue: 0,
    injuryGamesRemaining: 0,
    injuryLabel: null,
    injurySeverity: null,
    gamesMissed: 0,
    totalMinutes: 0,
    gamesPlayed: 0,
    returnGamesRemaining: 0,
    returnRust: 0,
    minutesLimit: null,
    restUntilDay: null,
    recentLoads: [],
  };
}

export function normalizeHotSeatPlayerHealth(health: HotSeatPlayerHealth): HotSeatPlayerHealth {
  if (health.injuryGamesRemaining > 0) {
    health.injurySeverity =
      health.injurySeverity ?? hotSeatInjurySeverityFromGames(health.injuryGamesRemaining);
  } else {
    health.injuryGamesRemaining = 0;
    health.injuryLabel = null;
    health.injurySeverity = null;
  }
  health.returnGamesRemaining ??= 0;
  health.returnRust ??= 0;
  health.minutesLimit ??= null;
  health.restUntilDay ??= null;
  health.recentLoads ??= [];
  if ((health.returnGamesRemaining ?? 0) <= 0) {
    health.returnGamesRemaining = 0;
    health.returnRust = 0;
    health.minutesLimit = null;
  }
  return health;
}

export function hotSeatDurabilityProfile(player: HotSeatPlayer): HotSeatDurabilityProfile {
  const baseRating = clamp(Math.round(player.durability.rating), 45, 99);
  const historyTier = player.identity?.injuryHistoryTier ?? 'unknown';
  const tier = DURABILITY_TIER_EFFECTS[historyTier] ?? DURABILITY_TIER_EFFECTS['unknown'];
  if (tier === undefined) throw new Error('missing durability tier effect');
  const historyNote = player.identity?.injuryHistoryNote ?? null;
  let adjustment = tier.adjustment;
  let severityScale = tier.severityScale;
  let rustScale = tier.rustScale;
  const missed = player.identity?.injuryGamesMissed ?? 0;
  if (missed >= 120) {
    adjustment -= 4;
    severityScale *= 1.12;
  } else if (missed >= 60) {
    adjustment -= 2;
    severityScale *= 1.06;
  } else if (missed >= 24) {
    adjustment -= 1;
    severityScale *= 1.03;
  }
  if (player.identity?.traits.includes('iron-man')) {
    adjustment += 3;
    severityScale *= 0.9;
    rustScale *= 0.9;
  }
  const effectiveRating = clamp(baseRating + adjustment, 35, 99);
  return {
    baseRating,
    effectiveRating,
    adjustment: effectiveRating - baseRating,
    historyTier,
    historyNote,
    severityScale: clamp(severityScale, 0.55, 1.85),
    rustScale: clamp(rustScale, 0.7, 1.4),
  };
}

export function hotSeatEffectiveDurability(player: HotSeatPlayer): number {
  return hotSeatDurabilityProfile(player).effectiveRating;
}

export function hotSeatLoadProfileFor(
  player: HotSeatPlayer,
  health: HotSeatPlayerHealth | undefined,
  dayOffset: number,
): LeagueLoadProfile {
  const loads = health?.recentLoads?.map((load) => ({
    day: load.dayOffset,
    minutes: load.minutes,
  }));
  return leagueLoadProfile(loads, dayOffset, minutesBaselineOf(player));
}

export function hotSeatInjuryModifiersFor(
  state: HotSeatState,
  player: HotSeatPlayer,
  health: HotSeatPlayerHealth,
  dayOffset: number,
  teamControlled = true,
): LeagueInjuryModifiers {
  const settings = hotSeatHealthSettingsOf(state);
  const training = hotSeatTrainingProfileOf(state, teamControlled);
  const load = hotSeatLoadProfileFor(player, health, dayOffset);
  return {
    frequencyScale: leagueInjuryFrequencyScale(settings.injuryFrequency),
    staffRiskScale: training.injuryRiskScale * injuryRiskMultiplier(player.identity),
    durabilityAdjustment: hotSeatDurabilityProfile(player).adjustment,
    loadRiskMultiplier: load.riskMultiplier,
  };
}

export function hotSeatInjuryProbabilityFor(input: HotSeatInjuryContext): number {
  return leagueInjuryProbability(
    input.player,
    input.minutes,
    input.health.fatigue,
    input.gapDays,
    input.trainingLoadHigh,
    hotSeatInjuryModifiersFor(
      input.state,
      input.player,
      input.health,
      input.dayOffset,
      input.teamControlled !== false,
    ),
  );
}

export function hotSeatInGameInjuryHazardFor(input: HotSeatInjuryContext): number {
  const probability = hotSeatInjuryProbabilityFor(input);
  if (probability <= 0) return 0;
  const share = probability * HOT_SEAT_IN_GAME_INJURY_SHARE;
  if (share <= 0) return 0;
  const exposureSeconds = Math.max(600, Math.max(8, minutesBaselineOf(input.player)) * 60);
  return -Math.log1p(-Math.min(0.95, share)) / exposureSeconds;
}

export function sampleHotSeatInjury(
  rng: Rng,
  input: {
    readonly state: HotSeatState;
    readonly player: HotSeatPlayer;
    readonly phase: 'regular' | 'playoff';
    readonly teamControlled?: boolean;
  },
): HotSeatInjurySample {
  const training = hotSeatTrainingProfileOf(input.state, input.teamControlled !== false);
  const durability = hotSeatDurabilityProfile(input.player);
  const outcome = sampleLeagueInjuryOutcome(rng, {
    severityScale: training.severityScale * durability.severityScale,
    durationScale: training.durationScale,
    seasonEndingGames: HOT_SEAT_MAX_INJURY_GAMES,
  });
  return {
    severity: outcome.severity,
    gamesOut: outcome.gamesOut,
    seasonEnding: outcome.seasonEnding,
    label: outcome.label,
  };
}

export function applyHotSeatInjuryToHealth(
  health: HotSeatPlayerHealth,
  outcome: HotSeatInjurySample,
): void {
  normalizeHotSeatPlayerHealth(health);
  const gamesOut = clamp(Math.round(outcome.gamesOut), 1, HOT_SEAT_MAX_INJURY_GAMES);
  health.injuryGamesRemaining = outcome.seasonEnding ? HOT_SEAT_MAX_INJURY_GAMES : gamesOut;
  health.injuryLabel = outcome.label;
  health.injurySeverity = outcome.severity;
  health.returnGamesRemaining = 0;
  health.returnRust = 0;
  health.minutesLimit = null;
  health.restUntilDay = null;
  health.fatigue = round2(clamp(health.fatigue + INJURY_FATIGUE_BOOST[outcome.severity], 0, 100));
}

export function hotSeatReturnPlanFor(input: {
  readonly state: HotSeatState;
  readonly player: HotSeatPlayer;
  readonly severity: HotSeatInjurySeverity;
  readonly teamControlled?: boolean;
}): HotSeatReturnPlan {
  const base = RETURN_PLAN_BY_SEVERITY[input.severity];
  const training = hotSeatTrainingProfileOf(input.state, input.teamControlled !== false);
  const durability = hotSeatDurabilityProfile(input.player);
  const rustScale = clamp(training.rustScale * durability.rustScale, 0.55, 1.55);
  const baseline = Math.max(12, minutesBaselineOf(input.player));
  const returnGamesRemaining = clamp(Math.round(base.games * rustScale), 1, 6);
  const returnRust = clamp(Math.round(base.rust * rustScale), 0, 75);
  const minutesLimit = clamp(
    Math.round(baseline * base.minutesFraction * training.minutesLimitScale),
    10,
    48,
  );
  return { returnGamesRemaining, minutesLimit, returnRust };
}

export function advanceHotSeatInjuryAfterMissedGame(
  state: HotSeatState,
  player: HotSeatPlayer,
  health: HotSeatPlayerHealth,
  teamControlled = true,
): void {
  normalizeHotSeatPlayerHealth(health);
  const before = health.injuryGamesRemaining;
  if (before <= 0) return;
  const severity = hotSeatInjurySeverityOf(health, before) ?? 'day-to-day';
  health.injuryGamesRemaining = Math.max(0, before - 1);
  if (health.injuryGamesRemaining === 0) {
    health.injuryLabel = null;
    health.injurySeverity = null;
    const plan = hotSeatReturnPlanFor({ state, player, severity, teamControlled });
    health.returnGamesRemaining = plan.returnGamesRemaining;
    health.minutesLimit = plan.minutesLimit;
    health.returnRust = plan.returnRust;
  }
}

export function advanceHotSeatReturnAfterGame(
  health: HotSeatPlayerHealth,
  minutesPlayed: number,
): void {
  normalizeHotSeatPlayerHealth(health);
  const remaining = health.returnGamesRemaining ?? 0;
  if (minutesPlayed <= 0 || remaining <= 0) return;
  health.returnGamesRemaining = Math.max(0, remaining - 1);
  if (health.returnGamesRemaining === 0) {
    health.returnRust = 0;
    health.minutesLimit = null;
  } else {
    health.returnRust = round2(clamp((health.returnRust ?? 0) * 0.55, 0, 100));
  }
}

export function recordHotSeatRecentLoad(
  health: HotSeatPlayerHealth,
  dayOffset: number,
  minutes: number,
): void {
  normalizeHotSeatPlayerHealth(health);
  const kept = (health.recentLoads ?? [])
    .filter((load) => load.dayOffset !== dayOffset && dayOffset - load.dayOffset <= 28)
    .map((load) => ({ ...load }));
  if (minutes > 0) kept.push({ dayOffset, minutes: round2(minutes) });
  kept.sort((left, right) => left.dayOffset - right.dayOffset);
  health.recentLoads = kept.slice(-30);
}

export function expireHotSeatRestAfterGame(health: HotSeatPlayerHealth, dayOffset: number): void {
  normalizeHotSeatPlayerHealth(health);
  if (
    health.restUntilDay !== null &&
    health.restUntilDay !== undefined &&
    dayOffset >= health.restUntilDay
  ) {
    health.restUntilDay = null;
  }
}

export function hotSeatRestingForDay(
  health: HotSeatPlayerHealth | undefined,
  dayOffset?: number,
): boolean {
  const until = health?.restUntilDay;
  if (until === null || until === undefined) return false;
  return dayOffset === undefined || dayOffset <= until;
}

export function hotSeatUnavailableReason(
  health: HotSeatPlayerHealth | undefined,
  dayOffset?: number,
): 'injury' | 'rest' | null {
  if ((health?.injuryGamesRemaining ?? 0) > 0) return 'injury';
  if (hotSeatRestingForDay(health, dayOffset)) return 'rest';
  return null;
}

export function updateHotSeatTrainingLoadAfterGame(input: {
  readonly current: number;
  readonly isUser: boolean;
  readonly intensity: HotSeatTrainingIntensity;
  readonly staffQuality: HotSeatTrainingStaffQuality;
  readonly gapDays: number;
}): number {
  let load = input.current;
  const staffRecovery =
    input.staffQuality === 'elite' ? 2 : input.staffQuality === 'advanced' ? 1 : 0;
  if (input.gapDays > 1) {
    load = Math.max(0, load - (input.gapDays - 1) * (0.6 + staffRecovery * 0.35));
  }
  if (input.isUser) {
    load =
      input.intensity === 'light'
        ? load - 3
        : input.intensity === 'heavy'
          ? load + 4
          : load < 30
            ? load + 1
            : load > 70
              ? load - 1
              : load;
  } else {
    load = load < 30 ? load + 2 : load - 2;
  }
  if (load > 35) load -= staffRecovery;
  return round2(clamp(load, 0, 100));
}

export function createHotSeatInjuryEvent(input: {
  readonly eventId: string;
  readonly state: HotSeatState;
  readonly teamId: FranchiseId;
  readonly player: HotSeatPlayer;
  readonly outcome: HotSeatInjurySample;
  readonly descriptor: {
    readonly dayOffset: number;
    readonly slot: number | null;
    readonly phase: 'regular' | 'playoff';
  };
  readonly inGame?: { readonly period: number; readonly clockSeconds: number } | null;
}): HotSeatInjuryEvent {
  const inGame = input.inGame ?? null;
  return {
    eventId: input.eventId,
    seasonKey: input.state.seasonKey,
    seasonYear: input.state.seasonYear,
    dayOffset: input.descriptor.dayOffset,
    slot: input.descriptor.phase === 'regular' ? input.descriptor.slot : null,
    phase: input.descriptor.phase,
    teamId: input.teamId,
    playerId: input.player.playerId,
    displayName: input.player.displayName,
    injuryLabel: input.outcome.label,
    gamesOut: input.outcome.seasonEnding
      ? HOT_SEAT_MAX_INJURY_GAMES
      : clamp(Math.round(input.outcome.gamesOut), 1, HOT_SEAT_MAX_INJURY_GAMES),
    severity: input.outcome.severity,
    inGame: inGame !== null,
    period: inGame?.period ?? null,
    clockSeconds: inGame?.clockSeconds ?? null,
    seasonEnding: input.outcome.seasonEnding,
  };
}

export function recordHotSeatInjuryEvent(state: HotSeatState, event: HotSeatInjuryEvent): boolean {
  if (state.injuryEvents.some((entry) => entry.eventId === event.eventId)) return false;
  state.injuryEvents.push(event);
  if (state.injuryEvents.length > 300) {
    state.injuryEvents = state.injuryEvents.slice(-300);
  }
  return true;
}
