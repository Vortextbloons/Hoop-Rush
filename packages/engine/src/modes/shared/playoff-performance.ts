import type {
  CapRushPlayoffApplied,
  CapRushPlayoffObserved,
  CapRushPlayoffStatLine,
  PlayoffPerformance,
  SimulationAnchors,
  SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { CAP_RUSH_PLAYOFF_CAPS, CAP_RUSH_PLAYOFF_SAMPLE_MINUTES } from '@hoop-rush/data-contracts';

/**
 * Concrete bounded mappings from a measured playoff difference to the engine inputs the
 * possession simulation already reads. Slopes are deliberately small and every channel is
 * capped, so the observed difference is directionally visible without becoming a guarantee.
 */
export const PLAYOFF_EFFECT_FORMULA = {
  tsPctSlope: 0.8,
  pointsPer36Slope: 0.35,
  assistsPer36AnchorSlope: 0.35,
  assistsPer36PassRateSlope: 2,
  reboundsPer36Slope: 0.35,
  offensiveReboundShare: 0.3,
  turnoversPer36Slope: 1.6,
} as const;

export const PLAYOFF_EFFECT_STRENGTH = 1.25;

/** A points-per-36 shift may never move a player's shot volume by more than half its own rate. */
export const PLAYOFF_ATTEMPTS_SHARE = 0.5;

export const NEUTRAL_PLAYOFF_APPLIED: CapRushPlayoffApplied = {
  fieldGoalPct: 0,
  threePointPct: 0,
  fieldGoalAttemptsPerGame: 0,
  passRate: 0,
  assistsPerGame: 0,
  offensiveReboundsPerGame: 0,
  defensiveReboundsPerGame: 0,
  turnoverRate: 0,
};

function clamp(value: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, value));
}

function shift(value: number, delta: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value + delta));
}

/** Small playoff samples shrink toward neutral; every recorded sample keeps a nonzero share. */
export function playoffSampleWeight(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return minutes / (minutes + CAP_RUSH_PLAYOFF_SAMPLE_MINUTES);
}

function per36(total: number, minutes: number): number | null {
  if (!(minutes > 0)) return null;
  return (total * 36) / minutes;
}

export function playoffStatLine(
  profile: PlayoffPerformance,
  side: 'regular' | 'playoffs',
): CapRushPlayoffStatLine {
  const source = side === 'regular' ? profile.regularSeason : profile.playoffs;
  return {
    gamesPlayed: Math.max(1, source.gamesPlayed),
    minutes: Math.max(1, source.minutes),
    tsPct: source.tsPct,
    pointsPer36: per36(source.points, source.minutes),
    assistsPer36: per36(source.assists, source.minutes),
    reboundsPer36: per36(source.rebounds, source.minutes),
    turnoversPer36: source.turnovers === null ? null : per36(source.turnovers, source.minutes),
  };
}

export function playoffObservedOf(profile: PlayoffPerformance): CapRushPlayoffObserved {
  const differences = profile.adjustment?.differences ?? profile.differences;
  return {
    tsPct: differences.tsPct,
    pointsPer36: differences.pointsPer36,
    assistsPer36: differences.assistsPer36,
    reboundsPer36: differences.reboundsPer36,
    turnoversPer36: differences.turnoversPer36,
  };
}

/**
 * Maps a measured difference to bounded gameplay deltas. A missing measurement contributes
 * nothing instead of being treated as a zero difference, and a positive turnover difference is a
 * cost because the engine reads a higher turnover tendency as a worse outcome.
 */
export function playoffAppliedOf(input: {
  readonly observed: CapRushPlayoffObserved;
  readonly weight: number;
  readonly fieldGoalAttemptsPer36?: number | null;
  readonly observedFieldGoalAttemptsPerGame: number | null;
  readonly authoritativeChannels: readonly string[];
}): CapRushPlayoffApplied {
  const f = PLAYOFF_EFFECT_FORMULA;
  const c = CAP_RUSH_PLAYOFF_CAPS;
  const owned = new Set(input.authoritativeChannels);
  const scale = (value: number | null): number => (value === null ? 0 : value * input.weight);
  const observed = input.observed;
  const shooting = clamp(f.tsPctSlope * scale(observed.tsPct), c.fieldGoalPct);
  const rawAttempts = clamp(
    input.fieldGoalAttemptsPer36 === undefined
      ? f.pointsPer36Slope * scale(observed.pointsPer36)
      : scale(input.fieldGoalAttemptsPer36),
    c.fieldGoalAttemptsPerGame,
  );
  const attempts =
    input.observedFieldGoalAttemptsPerGame === null
      ? rawAttempts
      : clamp(rawAttempts, input.observedFieldGoalAttemptsPerGame * PLAYOFF_ATTEMPTS_SHARE);
  const rebounds = f.reboundsPer36Slope * scale(observed.reboundsPer36);
  const plays = scale(observed.assistsPer36);
  return {
    fieldGoalPct: owned.has('two-point-accuracy') ? 0 : shooting,
    threePointPct: owned.has('three-point-accuracy') ? 0 : shooting,
    fieldGoalAttemptsPerGame: owned.has('offensive-allocation') ? 0 : attempts,
    passRate: owned.has('assist-anchor')
      ? 0
      : clamp(f.assistsPer36PassRateSlope * plays, c.passRate),
    assistsPerGame: owned.has('assist-anchor')
      ? 0
      : clamp(f.assistsPer36AnchorSlope * plays, c.assistsPerGame),
    offensiveReboundsPerGame: owned.has('rebound-weights')
      ? 0
      : clamp(rebounds * f.offensiveReboundShare, c.offensiveReboundsPerGame),
    defensiveReboundsPerGame: owned.has('rebound-weights')
      ? 0
      : clamp(rebounds * (1 - f.offensiveReboundShare), c.defensiveReboundsPerGame),
    turnoverRate: owned.has('turnover-blend')
      ? 0
      : clamp(f.turnoversPer36Slope * scale(observed.turnoversPer36), c.turnoverRate),
  };
}

export function playoffIsNeutral(applied: CapRushPlayoffApplied): boolean {
  return Object.values(applied).every((value) => value === 0);
}

export function playoffEffectOf(input: {
  readonly profile: PlayoffPerformance;
  readonly authoritativeChannels: readonly string[];
  readonly observedFieldGoalAttemptsPerGame: number | null;
}): CapRushPlayoffApplied {
  const adjustment = input.profile.adjustment;
  if (adjustment === undefined) return { ...NEUTRAL_PLAYOFF_APPLIED };
  const differences = adjustment.differences;
  const weights = adjustment.weights;
  const modern = adjustment.modelVersion === 'opponent-pace-v2';
  const volume = adjustment.shotVolume;
  const applied = playoffAppliedOf({
    observed: {
      tsPct: modern || differences.tsPct === null ? null : differences.tsPct * weights.tsPct,
      pointsPer36: modern
        ? volume
          ? volume.differencePer36 * volume.weight
          : null
        : differences.pointsPer36 === null
          ? null
          : differences.pointsPer36 * weights.pointsPer36,
      assistsPer36:
        differences.assistsPer36 === null ? null : differences.assistsPer36 * weights.assistsPer36,
      reboundsPer36:
        differences.reboundsPer36 === null
          ? null
          : differences.reboundsPer36 * weights.reboundsPer36,
      turnoversPer36:
        differences.turnoversPer36 === null
          ? null
          : differences.turnoversPer36 * weights.turnoversPer36,
    },
    weight: modern ? PLAYOFF_EFFECT_STRENGTH : 1,
    ...(modern
      ? { fieldGoalAttemptsPer36: volume ? volume.differencePer36 * volume.weight : null }
      : {}),
    authoritativeChannels: input.authoritativeChannels,
    observedFieldGoalAttemptsPerGame: input.observedFieldGoalAttemptsPerGame,
  });
  if (!modern) return applied;
  const owned = new Set(input.authoritativeChannels);
  const shooting = (
    channel: 'twoPoint' | 'threePoint' | 'freeThrow',
    cap: number,
    ownership: string,
  ) => {
    const evidence = adjustment.shooting?.[channel];
    return !evidence || owned.has(ownership)
      ? 0
      : clamp(evidence.difference * evidence.weight * PLAYOFF_EFFECT_STRENGTH, cap);
  };
  return {
    ...applied,
    twoPointPct: shooting('twoPoint', CAP_RUSH_PLAYOFF_CAPS.twoPointPct, 'two-point-accuracy'),
    threePointPct: shooting(
      'threePoint',
      CAP_RUSH_PLAYOFF_CAPS.threePointPct,
      'three-point-accuracy',
    ),
    freeThrowPct: shooting('freeThrow', CAP_RUSH_PLAYOFF_CAPS.freeThrowPct, 'free-throw-accuracy'),
  };
}

export function adjustedAnchors(
  anchors: SimulationAnchors,
  applied: CapRushPlayoffApplied,
): SimulationAnchors {
  const capped = applied.fieldGoalPct;
  const cappedThree = applied.threePointPct;
  const threeRate = anchors.threePointAttemptRate ?? 0;
  const modernFieldGoalShift =
    (applied.twoPointPct ?? 0) * (1 - threeRate) + cappedThree * threeRate;
  const offensiveRebounds = Math.max(
    0,
    anchors.offensiveReboundsPerGame + applied.offensiveReboundsPerGame,
  );
  const defensiveRebounds = Math.max(
    0,
    anchors.defensiveReboundsPerGame + applied.defensiveReboundsPerGame,
  );
  const reboundDelta =
    offensiveRebounds -
    anchors.offensiveReboundsPerGame +
    (defensiveRebounds - anchors.defensiveReboundsPerGame);
  return {
    ...anchors,
    fieldGoalPct: shift(
      anchors.fieldGoalPct,
      applied.twoPointPct === undefined ? capped : modernFieldGoalShift,
      0.2,
      0.85,
    ),
    ...(applied.freeThrowPct === undefined
      ? {}
      : { freeThrowPct: shift(anchors.freeThrowPct, applied.freeThrowPct, 0, 1) }),
    ...(anchors.threePointPct === null
      ? {}
      : { threePointPct: shift(anchors.threePointPct, cappedThree, 0, 1) }),
    ...(anchors.fieldGoalAttemptsPerGame === undefined
      ? {}
      : {
          fieldGoalAttemptsPerGame: Math.max(
            0,
            anchors.fieldGoalAttemptsPerGame + applied.fieldGoalAttemptsPerGame,
          ),
        }),
    assistsPerGame: Math.max(0, anchors.assistsPerGame + applied.assistsPerGame),
    reboundsPerGame: Math.max(0, anchors.reboundsPerGame + reboundDelta),
    offensiveReboundsPerGame: offensiveRebounds,
    defensiveReboundsPerGame: defensiveRebounds,
  };
}

export function adjustedTendencies(
  tendencies: SimulationTendencies,
  applied: CapRushPlayoffApplied,
): SimulationTendencies {
  return {
    ...tendencies,
    passRate: shift(tendencies.passRate, applied.passRate, 0, 100),
    turnoverRate: shift(tendencies.turnoverRate, applied.turnoverRate, 0, 100),
  };
}
