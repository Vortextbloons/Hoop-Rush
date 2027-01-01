import {
  UNIVERSE_DEFAULT_HEALTH_SETTINGS,
  UNIVERSE_MAX_INJURY_GAMES,
  type FranchiseId,
  type UniverseHealthSettings,
  type UniverseInjuryEvent,
  type UniverseInjurySeverity,
  type UniversePlayer,
  type UniversePlayerHealth,
  type UniverseState,
  type UniverseTrainingIntensity,
  type UniverseTrainingStaffQuality,
} from '@hoop-rush/data-contracts';
import {
  LEAGUE_INJURY_SEVERITY_BOUNDS,
  leagueInjuryFrequencyScale,
  leagueInjuryProbability,
  leagueLoadProfile,
  leagueTrainingProfile,
  sampleLeagueInjuryOutcome,
  type LeagueInjuryModifiers,
  type LeagueLoadProfile,
  type LeagueTrainingProfile,
} from '../league/health.ts';
import { minutesBaselineOf } from '../league/rotation.ts';
import { progressionSummaryOf } from '../progression/index.ts';
import type { Rng } from '../sim/rng.ts';
import { recordUniverseCareerEvent } from './career-history.ts';
import { injuryRiskMultiplier } from './prospect-identity.ts';
import { interpolateUniverseSlider, resolveUniverseSettings } from './universe-settings.ts';
import { clamp, round2 } from './util.ts';
import { isRebuildRushProtectedPlayer } from './variants/rebuild-rush/protection.ts';

const UNIVERSE_IN_GAME_INJURY_SHARE = 0.22;
export const UNIVERSE_POST_GAME_INJURY_SHARE = 1 - UNIVERSE_IN_GAME_INJURY_SHARE;

interface UniverseDurabilityProfile {
  readonly baseRating: number;
  readonly effectiveRating: number;
  readonly adjustment: number;
  readonly historyTier: string;
  readonly historyNote: string | null;
  readonly severityScale: number;
  readonly rustScale: number;
}

interface UniverseInjurySample {
  readonly severity: UniverseInjurySeverity;
  readonly gamesOut: number;
  readonly seasonEnding: boolean;
  readonly careerEnding?: boolean;
  readonly label: string;
}

interface UniverseReturnPlan {
  readonly returnGamesRemaining: number;
  readonly minutesLimit: number;
  readonly returnRust: number;
}

interface UniverseInjuryContext {
  readonly state: UniverseState;
  readonly player: UniversePlayer;
  readonly health: UniversePlayerHealth;
  readonly minutes: number;
  readonly gapDays: number;
  readonly trainingLoadHigh: boolean;
  readonly dayOffset: number;
  /** Whether this is the user's team (staff quality + practice load apply). */
  readonly teamControlled?: boolean;
  /** Experimental AI policy override for non-user workload profiles. */
  readonly trainingIntensity?: UniverseTrainingIntensity;
  /** Experimental sports-science / load-management risk multiplier. */
  readonly injuryRiskScale?: number;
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

const INJURY_FATIGUE_BOOST: Readonly<Record<UniverseInjurySeverity, number>> = {
  'day-to-day': 4,
  'short-term': 7,
  'long-term': 11,
  'season-ending': 16,
};

const RETURN_PLAN_BY_SEVERITY: Readonly<
  Record<UniverseInjurySeverity, { readonly games: number; readonly minutesFraction: number; readonly rust: number }>
> = {
  'day-to-day': { games: 1, minutesFraction: 0.9, rust: 12 },
  'short-term': { games: 2, minutesFraction: 0.8, rust: 20 },
  'long-term': { games: 3, minutesFraction: 0.68, rust: 32 },
  'season-ending': { games: 4, minutesFraction: 0.55, rust: 42 },
};

/**
 * Health view over the run rules: injury frequency is owned by Universe
 * Settings (the legacy healthSettings value is only a synced mirror read
 * for pre-settings saves), while training staff quality stays here.
 */
export function universeHealthSettingsOf(state: Pick<UniverseState, 'healthSettings' | 'universeSettings'>): UniverseHealthSettings {
  return {
    injuryFrequency: resolveUniverseSettings(state).values.injuryFrequency,
    trainingStaffQuality: state.healthSettings?.trainingStaffQuality ?? UNIVERSE_DEFAULT_HEALTH_SETTINGS.trainingStaffQuality,
  };
}

/** Extra severity multiplier for a severity slider position (0.35× / 1× / 2.5× stops). */
export function universeInjurySeverityMultiplier(value: number): number {
  return interpolateUniverseSlider(value, 0.35, 1, 2.5);
}

/** Game-strain multiplier for a fatigue slider position (value / 50). */
export function universeFatigueStrainScale(value: number): number {
  return value / 50;
}

/**
 * Move a sampled games-missed total toward its severity band's minimum
 * (slider below 50) or maximum (above 50) by |value − 50| / 50, rounding
 * once. The sampled result (staff/training included) is preserved exactly
 * at 50, and season-ending injuries are never shortened.
 */
export function universeInjuryGamesForDurationSetting(gamesOut: number, severity: UniverseInjurySeverity, value: number): number {
  if (severity === 'season-ending') return gamesOut;
  const slider = clamp(Math.round(value), 0, 100);
  if (slider === 50) return gamesOut;
  const [minGames, maxGames] = LEAGUE_INJURY_SEVERITY_BOUNDS[severity];
  const share = Math.abs(slider - 50) / 50;
  const target = slider < 50 ? minGames : maxGames;
  return clamp(Math.round(gamesOut + (target - gamesOut) * share), minGames, maxGames);
}

export function universeTrainingIntensityOf(state: Pick<UniverseState, 'coaching'>): UniverseTrainingIntensity {
  return state.coaching.trainingIntensity ?? 'standard';
}

export function universeTrainingProfileOf(
  state: Pick<UniverseState, 'coaching' | 'healthSettings'>,
  teamControlled = true,
  intensityOverride?: UniverseTrainingIntensity,
): LeagueTrainingProfile {
  const settings = universeHealthSettingsOf(state);
  const intensity = teamControlled ? universeTrainingIntensityOf(state) : (intensityOverride ?? 'standard');
  return leagueTrainingProfile(intensity, teamControlled ? settings.trainingStaffQuality : 'standard');
}

export function universeRecoveryScaleOf(
  state: Pick<UniverseState, 'coaching' | 'healthSettings'>,
  teamControlled = true,
  intensityOverride?: UniverseTrainingIntensity,
): number {
  return universeTrainingProfileOf(state, teamControlled, intensityOverride).recoveryScale;
}

export function universeInjurySeverityFromGames(gamesRemaining: number): UniverseInjurySeverity {
  if (gamesRemaining <= 2) return 'day-to-day';
  if (gamesRemaining <= 7) return 'short-term';
  if (gamesRemaining <= 24) return 'long-term';
  return 'season-ending';
}

export function universeInjurySeverityOf(health: UniversePlayerHealth, fallbackGames?: number): UniverseInjurySeverity | null {
  if (health.injurySeverity !== undefined && health.injurySeverity !== null) {
    return health.injurySeverity;
  }
  const games = fallbackGames ?? health.injuryGamesRemaining;
  if (games <= 0) return null;
  return universeInjurySeverityFromGames(games);
}

export function emptyUniversePlayerHealth(playerId: UniversePlayerHealth['playerId']): UniversePlayerHealth {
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

export function normalizeUniversePlayerHealth(health: UniversePlayerHealth): UniversePlayerHealth {
  if (health.injuryGamesRemaining > 0) {
    health.injurySeverity = health.injurySeverity ?? universeInjurySeverityFromGames(health.injuryGamesRemaining);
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

export function universeDurabilityProfile(player: UniversePlayer): UniverseDurabilityProfile {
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

export function universeLoadProfileFor(
  player: UniversePlayer,
  health: UniversePlayerHealth | undefined,
  dayOffset: number,
): LeagueLoadProfile {
  const loads = health?.recentLoads?.map((load) => ({ day: load.dayOffset, minutes: load.minutes }));
  return leagueLoadProfile(loads, dayOffset, minutesBaselineOf(player));
}

export function universeInjuryModifiersFor(
  state: UniverseState,
  player: UniversePlayer,
  health: UniversePlayerHealth,
  dayOffset: number,
  teamControlled = true,
  trainingIntensity?: UniverseTrainingIntensity,
  injuryRiskScale = 1,
): LeagueInjuryModifiers {
  const settings = universeHealthSettingsOf(state);
  const training = universeTrainingProfileOf(state, teamControlled, trainingIntensity);
  const load = universeLoadProfileFor(player, health, dayOffset);
  return {
    frequencyScale: leagueInjuryFrequencyScale(settings.injuryFrequency),
    staffRiskScale: training.injuryRiskScale * injuryRiskMultiplier(player.identity) * Math.max(0.25, Math.min(1.5, injuryRiskScale)),
    durabilityAdjustment: universeDurabilityProfile(player).adjustment,
    loadRiskMultiplier: load.riskMultiplier,
  };
}

export function universeInjuryProbabilityFor(input: UniverseInjuryContext): number {
  return leagueInjuryProbability(
    input.player,
    input.minutes,
    input.health.fatigue,
    input.gapDays,
    input.trainingLoadHigh,
    universeInjuryModifiersFor(
      input.state,
      input.player,
      input.health,
      input.dayOffset,
      input.teamControlled !== false,
      input.trainingIntensity,
      input.injuryRiskScale ?? 1,
    ),
  );
}

export function universeInGameInjuryHazardFor(input: UniverseInjuryContext): number {
  const probability = universeInjuryProbabilityFor(input);
  if (probability <= 0) return 0;
  const share = probability * UNIVERSE_IN_GAME_INJURY_SHARE;
  if (share <= 0) return 0;
  const exposureSeconds = Math.max(600, Math.max(8, minutesBaselineOf(input.player)) * 60);
  return -Math.log1p(-Math.min(0.95, share)) / exposureSeconds;
}

export function sampleUniverseInjury(
  rng: Rng,
  input: {
    readonly state: UniverseState;
    readonly player: UniversePlayer;
    readonly phase: 'regular' | 'playoff';
    readonly teamControlled?: boolean;
    readonly trainingIntensity?: UniverseTrainingIntensity;
  },
): UniverseInjurySample {
  const training = universeTrainingProfileOf(input.state, input.teamControlled !== false, input.trainingIntensity);
  const durability = universeDurabilityProfile(input.player);
  const settings = resolveUniverseSettings(input.state).values;
  // Severity multiplies the existing durability×training result; the league
  // sampler still applies its final [0.35, 2.5] bounds. Duration samples
  // today's outcome first (staff/training included), then the duration
  // rule moves games missed within the severity band — exact at 50.
  const outcome = sampleLeagueInjuryOutcome(rng, {
    severityScale: training.severityScale * durability.severityScale * universeInjurySeverityMultiplier(settings.injurySeverity),
    durationScale: training.durationScale,
    seasonEndingGames: UNIVERSE_MAX_INJURY_GAMES,
  });
  const durationAdjustedGames = universeInjuryGamesForDurationSetting(outcome.gamesOut, outcome.severity, settings.injuryDuration);
  let careerEnding = false;
  if (outcome.seasonEnding) {
    let chance = 0.06;
    if (input.player.age >= 36) chance += 0.24;
    else if (input.player.age >= 33) chance += 0.12;
    else if (input.player.age >= 30) chance += 0.04;
    else if (input.player.age <= 24) chance *= 0.45;
    if (durability.historyTier === 'major-red-flag') chance += 0.08;
    else if (durability.historyTier === 'recurrent') chance += 0.04;
    if (durability.effectiveRating < 55) chance += 0.06;
    if ((input.player.identity?.injuryGamesMissed ?? 0) >= 120) chance += 0.05;
    if (input.player.identity?.traits.includes('iron-man')) chance *= 0.4;
    const isCatastrophicLabel = /achilles|acl/i.test(outcome.label);
    if (isCatastrophicLabel) chance *= 1.4;
    const rolledCareerEnding = rng.chance(clamp(chance, 0.01, 0.5));
    // A mandatory Rebuild Rush retain-player objective cannot be lost to a
    // career-ending injury while the attempt is active. Keep the RNG draw so
    // every other injury outcome stays on its existing sequence.
    careerEnding = rolledCareerEnding && !isRebuildRushProtectedPlayer(input.state, input.player.playerId);
  }
  return {
    severity: outcome.severity,
    gamesOut: durationAdjustedGames,
    seasonEnding: outcome.seasonEnding,
    ...(careerEnding ? { careerEnding: true } : {}),
    label: outcome.label,
  };
}

/**
 * Permanent wear from serious injuries: long-term knocks shave durability,
 * while season-ending tears can cost a step of speed/vertical and accelerate
 * long-term fragility (older players and Achilles/ACL tears feel it most).
 */
export function applyPermanentInjuryWear(player: UniversePlayer, outcome: UniverseInjurySample, rng: Rng): void {
  if (outcome.severity === 'day-to-day' || outcome.severity === 'short-term') return;
  if (outcome.careerEnding === true) {
    player.durability = { ...player.durability, rating: 45 };
    return;
  }
  const durabilityDrop = outcome.severity === 'season-ending' ? rng.nextInt(3, 5) : rng.chance(0.55) ? rng.nextInt(1, 2) : 1;
  player.durability = { ...player.durability, rating: clamp(Math.round(player.durability.rating - durabilityDrop), 45, 95) };
  if (outcome.severity !== 'season-ending') return;
  const ageScale = player.age >= 32 ? 1.5 : player.age >= 28 ? 1.15 : 0.75;
  const isLowerLegTear = /achilles|acl|meniscus|ankle|foot/i.test(outcome.label);
  const speedLoss = Math.max(1, Math.round((isLowerLegTear ? rng.nextInt(1, 4) : rng.nextInt(0, 2)) * ageScale));
  const verticalLoss = Math.max(1, Math.round((isLowerLegTear ? rng.nextInt(1, 4) : rng.nextInt(0, 2)) * ageScale));
  const before = progressionSummaryOf(player.detailedRatings, player.tendencies, player.positions.playable);
  const lateralLoss = Math.max(0, Math.round(speedLoss * 0.75));
  const accelerationLoss = Math.max(0, Math.round(speedLoss * 0.85));
  const nextRatings = {
    ...player.detailedRatings,
    speed: clamp(player.detailedRatings.speed - speedLoss, 20, 99),
    vertical: clamp(player.detailedRatings.vertical - verticalLoss, 20, 99),
    lateralQuickness: clamp(player.detailedRatings.lateralQuickness - lateralLoss, 20, 99),
    acceleration: clamp(player.detailedRatings.acceleration - accelerationLoss, 20, 99),
    drivingDunk: clamp(player.detailedRatings.drivingDunk - Math.max(1, verticalLoss), 20, 99),
    pullUpThree: clamp(player.detailedRatings.pullUpThree - Math.max(0, Math.floor(verticalLoss * 0.5)), 20, 99),
  };
  const after = progressionSummaryOf(nextRatings, player.tendencies, player.positions.playable);
  player.detailedRatings = nextRatings;
  const overallDelta = after.overall - before.overall;
  const offenseDelta = after.offense - before.offense;
  const defenseDelta = after.defense - before.defense;
  player.summaryRatings = {
    overallRating: clamp(Math.round(player.summaryRatings.overallRating + overallDelta), 40, 99),
    offenseRating: clamp(Math.round(player.summaryRatings.offenseRating + offenseDelta), 40, 99),
    defenseRating: clamp(Math.round(player.summaryRatings.defenseRating + defenseDelta), 40, 99),
  };
}

/**
 * Offseason rehab carryover: severe late-season injuries don't magically vanish
 * on opening night. Subtracts ~48 games worth of summer recovery; players
 * who finish rehab over the summer still open camp with light rust.
 */
export function carryOverUniverseHealthForNewSeason(
  previous: UniversePlayerHealth | undefined,
  playerId: UniversePlayerHealth['playerId'],
  offseasonRecoveryGames = 48,
): UniversePlayerHealth {
  const fresh = emptyUniversePlayerHealth(playerId);
  if (previous === undefined) return fresh;
  normalizeUniversePlayerHealth(previous);
  if (previous.careerEnding === true) {
    return {
      ...fresh,
      injuryGamesRemaining: UNIVERSE_MAX_INJURY_GAMES,
      injuryLabel: previous.injuryLabel,
      injurySeverity: 'season-ending',
      careerEnding: true,
    };
  }
  if (previous.injuryGamesRemaining <= 0) return fresh;
  const remaining = previous.injuryGamesRemaining - offseasonRecoveryGames;
  if (remaining > 0) {
    return {
      ...fresh,
      injuryGamesRemaining: clamp(Math.round(remaining), 1, UNIVERSE_MAX_INJURY_GAMES),
      injuryLabel: previous.injuryLabel,
      injurySeverity: previous.injurySeverity ?? universeInjurySeverityFromGames(Math.round(remaining)),
    };
  }
  // Recovered over the summer, but severe injuries leave opening-night rust.
  if (previous.injurySeverity === 'season-ending' || previous.injurySeverity === 'long-term') {
    const games = previous.injurySeverity === 'season-ending' ? 3 : 1;
    const rust = previous.injurySeverity === 'season-ending' ? 24 : 10;
    return { ...fresh, returnGamesRemaining: games, returnRust: rust, minutesLimit: null };
  }
  return fresh;
}

export function applyUniverseInjuryToHealth(health: UniversePlayerHealth, outcome: UniverseInjurySample): void {
  normalizeUniversePlayerHealth(health);
  const gamesOut = clamp(Math.round(outcome.gamesOut), 1, UNIVERSE_MAX_INJURY_GAMES);
  health.injuryGamesRemaining = outcome.seasonEnding ? UNIVERSE_MAX_INJURY_GAMES : gamesOut;
  health.injuryLabel = outcome.label;
  health.injurySeverity = outcome.severity;
  if (outcome.careerEnding === true) health.careerEnding = true;
  else delete health.careerEnding;
  health.returnGamesRemaining = 0;
  health.returnRust = 0;
  health.minutesLimit = null;
  health.restUntilDay = null;
  health.fatigue = round2(clamp(health.fatigue + INJURY_FATIGUE_BOOST[outcome.severity], 0, 100));
}

function universeReturnPlanFor(input: {
  readonly state: UniverseState;
  readonly player: UniversePlayer;
  readonly severity: UniverseInjurySeverity;
  readonly teamControlled?: boolean;
  readonly trainingIntensity?: UniverseTrainingIntensity;
}): UniverseReturnPlan {
  const base = RETURN_PLAN_BY_SEVERITY[input.severity];
  const training = universeTrainingProfileOf(input.state, input.teamControlled !== false, input.trainingIntensity);
  const durability = universeDurabilityProfile(input.player);
  const rustScale = clamp(training.rustScale * durability.rustScale, 0.55, 1.55);
  const baseline = Math.max(12, minutesBaselineOf(input.player));
  const returnGamesRemaining = clamp(Math.round(base.games * rustScale), 1, 6);
  const returnRust = clamp(Math.round(base.rust * rustScale), 0, 75);
  const minutesLimit = clamp(Math.round(baseline * base.minutesFraction * training.minutesLimitScale), 10, 48);
  return { returnGamesRemaining, minutesLimit, returnRust };
}

export function advanceUniverseInjuryAfterMissedGame(
  state: UniverseState,
  player: UniversePlayer,
  health: UniversePlayerHealth,
  teamControlled = true,
  trainingIntensity?: UniverseTrainingIntensity,
): void {
  normalizeUniversePlayerHealth(health);
  const before = health.injuryGamesRemaining;
  if (before <= 0) return;
  const severity = universeInjurySeverityOf(health, before) ?? 'day-to-day';
  health.injuryGamesRemaining = Math.max(0, before - 1);
  if (health.injuryGamesRemaining === 0) {
    health.injuryLabel = null;
    health.injurySeverity = null;
    const plan = universeReturnPlanFor({
      state,
      player,
      severity,
      teamControlled,
      ...(trainingIntensity === undefined ? {} : { trainingIntensity }),
    });
    health.returnGamesRemaining = plan.returnGamesRemaining;
    health.minutesLimit = plan.minutesLimit;
    health.returnRust = plan.returnRust;
  }
}

export function advanceUniverseReturnAfterGame(health: UniversePlayerHealth, minutesPlayed: number): void {
  normalizeUniversePlayerHealth(health);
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

export function recordUniverseRecentLoad(health: UniversePlayerHealth, dayOffset: number, minutes: number): void {
  normalizeUniversePlayerHealth(health);
  const kept = (health.recentLoads ?? [])
    .filter((load) => load.dayOffset !== dayOffset && dayOffset - load.dayOffset <= 28)
    .map((load) => ({ ...load }));
  if (minutes > 0) kept.push({ dayOffset, minutes: round2(minutes) });
  kept.sort((left, right) => left.dayOffset - right.dayOffset);
  health.recentLoads = kept.slice(-30);
}

export function expireUniverseRestAfterGame(health: UniversePlayerHealth, dayOffset: number): void {
  normalizeUniversePlayerHealth(health);
  if (health.restUntilDay !== null && health.restUntilDay !== undefined && dayOffset >= health.restUntilDay) {
    health.restUntilDay = null;
  }
}

export function universeRestingForDay(health: UniversePlayerHealth | undefined, dayOffset?: number): boolean {
  const until = health?.restUntilDay;
  if (until === null || until === undefined) return false;
  return dayOffset === undefined || dayOffset <= until;
}

export function updateUniverseTrainingLoadAfterGame(input: {
  readonly current: number;
  readonly isUser: boolean;
  readonly intensity: UniverseTrainingIntensity;
  readonly staffQuality: UniverseTrainingStaffQuality;
  readonly gapDays: number;
}): number {
  let load = input.current;
  const staffRecovery = input.staffQuality === 'elite' ? 2 : input.staffQuality === 'advanced' ? 1 : 0;
  if (input.gapDays > 1) {
    load = Math.max(0, load - (input.gapDays - 1) * (0.6 + staffRecovery * 0.35));
  }
  if (input.isUser) {
    load =
      input.intensity === 'light' ? load - 3 : input.intensity === 'heavy' ? load + 4 : load < 30 ? load + 1 : load > 70 ? load - 1 : load;
  } else {
    load = load < 30 ? load + 2 : load - 2;
  }
  if (load > 35) load -= staffRecovery;
  return round2(clamp(load, 0, 100));
}

export function createUniverseInjuryEvent(input: {
  readonly eventId: string;
  readonly state: UniverseState;
  readonly teamId: FranchiseId;
  readonly player: UniversePlayer;
  readonly outcome: UniverseInjurySample;
  readonly descriptor: { readonly dayOffset: number; readonly slot: number | null; readonly phase: 'regular' | 'playoff' };
  readonly inGame?: { readonly period: number; readonly clockSeconds: number } | null;
}): UniverseInjuryEvent {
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
      ? UNIVERSE_MAX_INJURY_GAMES
      : clamp(Math.round(input.outcome.gamesOut), 1, UNIVERSE_MAX_INJURY_GAMES),
    severity: input.outcome.severity,
    inGame: inGame !== null,
    period: inGame?.period ?? null,
    clockSeconds: inGame?.clockSeconds ?? null,
    seasonEnding: input.outcome.seasonEnding,
    ...(input.outcome.careerEnding === true ? { careerEnding: true } : {}),
  };
}

export function recordUniverseInjuryEvent(state: UniverseState, event: UniverseInjuryEvent): boolean {
  if (state.injuryEvents.some((entry) => entry.eventId === event.eventId)) return false;
  state.injuryEvents.push(event);
  if (state.injuryEvents.length > 300) {
    state.injuryEvents = state.injuryEvents.slice(-300);
  }
  // Career memory keeps only majors: season-ending or long absences.
  if (event.gamesOut >= 20 || event.seasonEnding === true || event.careerEnding === true) {
    const player =
      state.players.find((entry) => entry.playerId === event.playerId) ??
      state.freeAgentPlayers.find((entry) => entry.playerId === event.playerId);
    if (player !== undefined) {
      recordUniverseCareerEvent(
        state,
        player,
        'major-injury',
        event.teamId,
        `${event.injuryLabel} — ${String(event.gamesOut)} games${event.seasonEnding === true ? ', season ended' : ''}`,
      );
    }
  }
  return true;
}
