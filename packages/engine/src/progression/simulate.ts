import {
  PLAYER_PROGRESSION_VERSION,
  PROGRESSION_TENDENCY_KEYS,
  REQUIRED_RATING_KEYS,
  progressionPlayerInputSchema,
  playerProgressionResultSchema,
  seedSchema,
  simulationRatingsSchema,
  simulationTendenciesSchema,
  rawSummaryRatingsOfRatings,
  type PlayerProgressionResult,
  type ProgressionFamilyDeltas,
  type ProgressionFamilyScores,
  type ProgressionMentorship,
  type ProgressionPlayerInput,
  type ProgressionRetirement,
  type ProgressionRole,
  type ProgressionYearRow,
  type Seed,
  type SimulationRatings,
  type SimulationTendencies,
  type PositionUnion,
} from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import {
  GROWTH_FAMILY_RATINGS,
  GROWTH_FAMILY_STREAM,
  PROGRESSION_GROWTH_FAMILIES,
  PROGRESSION_MAX_YEARLY_GAIN,
  PROGRESSION_MAX_YEARLY_LOSS,
  PROGRESSION_RATING_DECLINE_FACTOR,
  PROGRESSION_RATING_GROWTH_FACTOR,
  progressionGrowthBaseDelta,
  progressionSoftCapFactor,
  skillFamilyScores,
} from './families.ts';
import { applyPlaystyleReinvention, type RatingRecord, type TendencyRecord } from './tendencies.ts';
import {
  assignProgressionTrajectory,
  careerPotentialOverall,
  growthHeadroomFactor,
  mentorshipGrowthMultiplier,
  mentorshipIqBonus,
  mentorshipVarianceMultiplier,
  minutesDeclineWearMultiplier,
  minutesGrowthMultiplier,
  peakPaceFactor,
  resolveCareerTrajectoryProfile,
  trajectoryGrowthMultiplier,
} from './trajectories.ts';
import { retirementProbability } from './retirement.ts';
import { clamp, roundTo } from './utils.ts';

export interface PlayerProgressionInput {
  seed: Seed;
  years: number;
  player: ProgressionPlayerInput;
  minutesByYear?: readonly number[];
  yearOffset?: number;
}

function ratingRecordOf(ratings: SimulationRatings): RatingRecord {
  const record = {} as RatingRecord;
  for (const key of REQUIRED_RATING_KEYS) record[key] = ratings[key];
  return record;
}

function tendencyRecordOf(tendencies: SimulationTendencies): TendencyRecord {
  const record = {} as TendencyRecord;
  for (const key of PROGRESSION_TENDENCY_KEYS) record[key] = tendencies[key];
  return record;
}

function roundedRatings(record: Readonly<RatingRecord>): SimulationRatings {
  const raw: Record<string, number> = {};
  for (const key of REQUIRED_RATING_KEYS) raw[key] = Math.round(clamp(record[key], 0, 100));
  return simulationRatingsSchema.parse(raw);
}

function roundedTendencies(record: Readonly<TendencyRecord>): SimulationTendencies {
  const raw: Record<string, number> = {};
  for (const key of PROGRESSION_TENDENCY_KEYS) {
    raw[key] = roundTo(clamp(record[key], 0, 100), 2);
  }
  return simulationTendenciesSchema.parse(raw);
}

function roundFamilyScores(scores: ProgressionFamilyScores): ProgressionFamilyScores {
  return {
    athleticism: roundTo(scores.athleticism, 2),
    shooting: roundTo(scores.shooting, 2),
    iq: roundTo(scores.iq, 2),
    defense: roundTo(scores.defense, 2),
    rebounding: roundTo(scores.rebounding, 2),
  };
}

function familyDeltas(before: ProgressionFamilyScores, after: ProgressionFamilyScores): ProgressionFamilyDeltas {
  return {
    athleticism: roundTo(after.athleticism - before.athleticism, 2),
    shooting: roundTo(after.shooting - before.shooting, 2),
    iq: roundTo(after.iq - before.iq, 2),
    defense: roundTo(after.defense - before.defense, 2),
    rebounding: roundTo(after.rebounding - before.rebounding, 2),
  };
}

function zeroFamilyDeltas(): ProgressionFamilyDeltas {
  return { athleticism: 0, shooting: 0, iq: 0, defense: 0, rebounding: 0 };
}

function positionGroupOf(positions: PositionUnion): 'G' | 'F' | 'C' {
  if (positions.includes('C')) return 'C';
  if (positions.includes('PG') || positions.includes('SG')) return 'G';
  return 'F';
}

export function progressionSummaryOf(
  ratings: SimulationRatings,
  tendencies: SimulationTendencies,
  positions: PositionUnion,
): { overall: number; offense: number; defense: number } {
  const summary = rawSummaryRatingsOfRatings(ratings, tendencies, undefined, positionGroupOf(positions));
  return {
    overall: Math.round(summary.overallRating),
    offense: Math.round(summary.offenseRating),
    defense: Math.round(summary.defenseRating),
  };
}

export function progressionRoleOf(overall: number, minutesPerGame: number): ProgressionRole {
  if (overall >= 86 && minutesPerGame >= 28) return 'star';
  if (minutesPerGame >= 28) return 'starter';
  if (minutesPerGame >= 18) return 'rotation';
  return 'bench';
}

function familyNoise(rng: ReturnType<typeof createRng>): number {
  return (rng.next() + rng.next() + rng.next() + rng.next() - 2) * 1.1;
}

export function simulatePlayerProgression(input: PlayerProgressionInput): PlayerProgressionResult {
  const seed = seedSchema.parse(input.seed);
  if (!Number.isInteger(input.years) || input.years < 1 || input.years > 30) {
    throw new Error(`progression years must be an integer in 1..30 (got ${String(input.years)})`);
  }
  const yearOffset = input.yearOffset ?? 0;
  if (!Number.isInteger(yearOffset) || yearOffset < 0 || yearOffset > 1000) {
    throw new Error(`progression yearOffset must be an integer in 0..1000 (got ${String(input.yearOffset)})`);
  }
  if (input.minutesByYear !== undefined) {
    if (input.minutesByYear.length === 0 || input.minutesByYear.length > 30) {
      throw new Error('minutesByYear must contain between 1 and 30 entries');
    }
    for (const minutes of input.minutesByYear) {
      if (!Number.isFinite(minutes) || minutes < 0 || minutes > 48) {
        throw new Error(`minutesByYear entries must be in 0..48 (got ${String(minutes)})`);
      }
    }
  }
  const player = progressionPlayerInputSchema.parse(input.player);
  const trajectory = player.trajectory ?? assignProgressionTrajectory(seed, player.playerId);
  const profile = resolveCareerTrajectoryProfile(seed, player.playerId, trajectory, player.boomOrBustOutcome ?? null);
  const startingAge = player.age;
  const initialMentorship = player.mentorship ?? 'none';
  let ratings = ratingRecordOf(player.ratings);
  let tendencies = tendencyRecordOf(player.tendencies);

  const initialRoundedRatings = roundedRatings(ratings);
  const initialRoundedTendencies = roundedTendencies(tendencies);
  const rawInitialSummary = progressionSummaryOf(initialRoundedRatings, initialRoundedTendencies, player.positions);
  const summaryAnchor =
    player.baselineSummary === undefined
      ? rawInitialSummary
      : {
          overall: player.baselineSummary.overallRating,
          offense: player.baselineSummary.offenseRating,
          defense: player.baselineSummary.defenseRating,
        };
  const anchorSummary = (rawSummary: {
    overall: number;
    offense: number;
    defense: number;
  }): { overall: number; offense: number; defense: number } => ({
    overall: Math.round(clamp(summaryAnchor.overall + rawSummary.overall - rawInitialSummary.overall, 0, 100)),
    offense: Math.round(clamp(summaryAnchor.offense + rawSummary.offense - rawInitialSummary.offense, 0, 100)),
    defense: Math.round(clamp(summaryAnchor.defense + rawSummary.defense - rawInitialSummary.defense, 0, 100)),
  });
  const initialSummary = anchorSummary(rawInitialSummary);
  const potentialOverall = roundTo(
    player.potentialOverall ??
      careerPotentialOverall(initialSummary.overall, startingAge, profile, createRng(`${seed}/progression/${player.playerId}/potential`)),
    2,
  );
  // Effective ceiling can rarely break upward by a point or two when a young
  // player first reaches it (boom overshoot); normally it stays as seeded.
  // Elite mentorship also raises a young player's developmental ceiling a
  // touch, reflecting the extra polish a veteran mentor can unlock.
  const mentorshipCeilingBonus = startingAge <= 24 ? (initialMentorship === 'elite' ? 1 : initialMentorship === 'standard' ? 0.5 : 0) : 0;
  let effectivePotentialOverall = Math.min(99, potentialOverall + mentorshipCeilingBonus);
  let ceilingBreakUsed = false;
  const initialFamilyScores = roundFamilyScores(skillFamilyScores(ratings));
  const initialRole = player.role ?? progressionRoleOf(initialSummary.overall, player.minutesPerGame);
  let peakOverall = Math.max(player.peakOverall ?? initialSummary.overall, initialSummary.overall);

  const rows: ProgressionYearRow[] = [
    {
      year: 0,
      age: startingAge,
      overall: initialSummary.overall,
      offense: initialSummary.offense,
      defense: initialSummary.defense,
      minutesPerGame: roundTo(player.minutesPerGame, 2),
      mentorship: initialMentorship,
      role: initialRole,
      ratings: initialRoundedRatings,
      tendencies: initialRoundedTendencies,
      familyScores: initialFamilyScores,
      familyDeltas: zeroFamilyDeltas(),
      overallDelta: 0,
      topTendencyShift: null,
      retired: false,
    },
  ];

  let currentAge = startingAge;
  let previousOverall = initialSummary.overall;
  let retirement: ProgressionRetirement | null = null;

  for (let year = 1; year <= input.years; year += 1) {
    const targetAge = currentAge + 1;
    const minutesPerGame = input.minutesByYear?.[year - 1] ?? player.minutesPerGame;
    const mentorship: ProgressionMentorship = initialMentorship;
    const beforeFamilies = skillFamilyScores(ratings);
    const headroom = growthHeadroomFactor(previousOverall, effectivePotentialOverall);
    const growthMultiplier = trajectoryGrowthMultiplier(profile, targetAge);
    const minutesMultiplier = minutesGrowthMultiplier(targetAge, minutesPerGame);
    const declineWear = minutesDeclineWearMultiplier(targetAge, minutesPerGame);
    const mentorGrowth = mentorshipGrowthMultiplier(targetAge, mentorship);
    // Prime-age (23-27) development variance is dampened: established
    // players swing less year to year, which stabilizes team persistence
    // without changing mean growth.
    const primeAgeVarianceScale = targetAge >= 23 && targetAge <= 27 ? 0.75 : 1;
    const varianceMultiplier = profile.varianceMultiplier * mentorshipVarianceMultiplier(targetAge, mentorship) * primeAgeVarianceScale;
    const iqBonus = mentorshipIqBonus(targetAge, mentorship);
    const paceFactor = peakPaceFactor(profile, targetAge, effectivePotentialOverall - previousOverall);

    const nextRatings = { ...ratings };
    for (const family of PROGRESSION_GROWTH_FAMILIES) {
      const rng = createRng(
        `${seed}/progression/${player.playerId}/year/${String(year + yearOffset)}/family/${GROWTH_FAMILY_STREAM[family]}`,
      );
      const baseDelta = progressionGrowthBaseDelta(family, targetAge);
      let delta: number;
      if (baseDelta >= 0 && growthMultiplier >= 0) {
        delta = baseDelta * growthMultiplier * profile.growthTemperament * headroom * minutesMultiplier * mentorGrowth * paceFactor;
      } else if (baseDelta >= 0) {
        delta = baseDelta * growthMultiplier * minutesMultiplier * (1 / Math.max(0.75, mentorGrowth));
      } else {
        delta = baseDelta * profile.declineMultiplier * declineWear;
      }
      delta += familyNoise(rng) * varianceMultiplier;
      if (family === 'playmaking') delta += iqBonus;
      for (const key of GROWTH_FAMILY_RATINGS[family]) {
        // Skill-specific aging: explosive traits fall first while touch,
        // passing vision and positional IQ hold up.
        let ratingDelta = delta * (delta >= 0 ? PROGRESSION_RATING_GROWTH_FACTOR[key] : PROGRESSION_RATING_DECLINE_FACTOR[key]);
        if (key === 'strength' && delta < 0) ratingDelta *= targetAge <= 34 ? 0.85 : 1;
        // Per-skill soft caps: bound any single rating's yearly move and
        // shrink gains near the ceiling so multiplier stacks cannot push
        // one skill to an outlier while overall OVR still has headroom.
        if (ratingDelta > 0) {
          ratingDelta = Math.min(ratingDelta, PROGRESSION_MAX_YEARLY_GAIN) * progressionSoftCapFactor(nextRatings[key] ?? 0);
        } else {
          ratingDelta = Math.max(ratingDelta, -PROGRESSION_MAX_YEARLY_LOSS);
        }
        nextRatings[key] = clamp(nextRatings[key] + ratingDelta, 0, 100);
      }
    }
    ratings = nextRatings;
    const afterFamilies = skillFamilyScores(ratings);
    const athleticDelta = afterFamilies.athleticism - beforeFamilies.athleticism;
    const reinvention = applyPlaystyleReinvention({
      tendencies,
      ratings,
      positions: player.positions,
      age: targetAge,
      athleticDelta,
      shootingDelta: afterFamilies.shooting - beforeFamilies.shooting,
      iqDelta: afterFamilies.iq - beforeFamilies.iq,
      reinventionMultiplier: profile.reinventionMultiplier,
    });
    tendencies = reinvention.tendencies;

    const nextRoundedRatings = roundedRatings(ratings);
    const nextRoundedTendencies = roundedTendencies(tendencies);
    const nextRawSummary = progressionSummaryOf(nextRoundedRatings, nextRoundedTendencies, player.positions);
    const nextSummary = anchorSummary(nextRawSummary);
    const nextFamilyScores = roundFamilyScores(afterFamilies);
    const nextFamilyDeltas = familyDeltas(beforeFamilies, afterFamilies);
    const role = player.role ?? progressionRoleOf(nextSummary.overall, minutesPerGame);
    const previousPeak = peakOverall;
    peakOverall = Math.max(peakOverall, nextSummary.overall);
    // Rare ceiling break on first crossing into the ceiling zone before peak
    // start: at most once per crossing and +2, so exceeding the seeded
    // potential stays a boom-only event.
    if (
      !ceilingBreakUsed &&
      targetAge <= profile.peakStartAge &&
      previousOverall < effectivePotentialOverall - 1 &&
      nextSummary.overall >= effectivePotentialOverall - 1 &&
      nextSummary.overall > previousOverall &&
      effectivePotentialOverall < 99
    ) {
      ceilingBreakUsed = true;
      const breakRng = createRng(`${seed}/progression/${player.playerId}/year/${String(year + yearOffset)}/ceiling-break`);
      if (breakRng.chance(0.24)) {
        effectivePotentialOverall = Math.min(99, effectivePotentialOverall + (breakRng.next() < 0.65 ? 1 : 2));
      }
    }
    const probability = retirementProbability({
      age: targetAge,
      overall: nextSummary.overall,
      previousOverall,
      peakOverall: previousPeak,
      role,
      longevityYears: profile.longevityYears,
      minutesPerGame,
      ...(player.recentProduction === undefined ? {} : { recentProduction: player.recentProduction }),
      ...(player.contractYearsRemaining === undefined ? {} : { contractYearsRemaining: player.contractYearsRemaining }),
    });
    const retired = createRng(`${seed}/progression/${player.playerId}/year/${String(year + yearOffset)}/retirement`).chance(probability);

    rows.push({
      year,
      age: targetAge,
      overall: nextSummary.overall,
      offense: nextSummary.offense,
      defense: nextSummary.defense,
      minutesPerGame: roundTo(minutesPerGame, 2),
      mentorship,
      role,
      ratings: nextRoundedRatings,
      tendencies: nextRoundedTendencies,
      familyScores: nextFamilyScores,
      familyDeltas: nextFamilyDeltas,
      overallDelta: nextSummary.overall - previousOverall,
      topTendencyShift: reinvention.topShift,
      retired,
    });
    currentAge = targetAge;
    previousOverall = nextSummary.overall;
    if (retired) {
      retirement = { year, age: targetAge, overall: nextSummary.overall, probability: roundTo(probability, 4) };
      break;
    }
  }

  const result: PlayerProgressionResult = {
    schemaVersion: PLAYER_PROGRESSION_VERSION,
    playerId: player.playerId,
    displayName: player.displayName,
    positions: player.positions,
    startingAge,
    trajectory,
    peakOverall: Math.round(peakOverall),
    potentialOverall: effectivePotentialOverall,
    rows,
    retirement,
    retirementYear: retirement?.year ?? null,
  };
  return playerProgressionResultSchema.parse(result);
}
