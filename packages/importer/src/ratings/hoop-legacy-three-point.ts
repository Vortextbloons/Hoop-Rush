import type { ModernRoster } from '@hoop-rush/data-contracts';
import { clamp } from '../json.ts';
import { threePointEvidence } from './statistical-attributes.ts';
import type { StatsRow } from './stats.ts';
import type { SeasonContext } from './v2.ts';

/**
 * Hoop Legacy-only three-point calibration candidate.
 *
 * The production estimator remains the single owner of the rating mapping.
 * This module only feeds the same mapper a strictly-prior-career accuracy
 * prior, applies a bounded delta to the shipped rating, and leaves every other
 * rating, tendency, overall, contract, and saved snapshot untouched.
 *
 * Ordinary samples (>= minimumCurrentAttempts current attempts with a
 * reliable prior) keep the proven 0.5 career weight and ±3 bound. Thin
 * current samples (1..minimumCurrentAttempts-1 attempts) instead enter the
 * capped career prior at full weight under a separate ±5 bound: with so few
 * current attempts, the strictly-prior career sample is the reliable
 * evidence even when the early current streak points the other way. Players
 * with no current attempts or too little prior evidence keep the shipped
 * rating exactly.
 */
export const HOOP_LEGACY_THREE_POINT_CANDIDATE_VERSION = 'hoop-legacy-three-point-prior-v2';

export interface HoopLegacyThreePointCandidateRules {
  careerAttemptWeight: number;
  thinCareerAttemptWeight: number;
  careerAttemptCap: number;
  leaguePriorAttempts: number;
  minimumCareerAttempts: number;
  minimumCurrentAttempts: number;
  maximumRatingDelta: number;
  thinMaximumRatingDelta: number;
}

export const HOOP_LEGACY_THREE_POINT_CANDIDATE_RULES: HoopLegacyThreePointCandidateRules = {
  careerAttemptWeight: 0.5,
  thinCareerAttemptWeight: 1.0,
  careerAttemptCap: 400,
  leaguePriorAttempts: 200,
  minimumCareerAttempts: 200,
  minimumCurrentAttempts: 30,
  maximumRatingDelta: 3,
  thinMaximumRatingDelta: 5,
};

export interface ThreePointPriorSample {
  attempts: number;
  makes: number;
  seasons: number;
}

export type ThreePointCandidateSkipReason =
  'no-current-stats' | 'thin-current-sample' | 'thin-career-sample';

export interface ThreePointCandidateForPlayerInput {
  stats: StatsRow | undefined;
  era: Pick<SeasonContext, 'pace' | 'league3PARate'>;
  shippedRating: number;
  prior: ThreePointPriorSample | undefined;
  rules?: Partial<HoopLegacyThreePointCandidateRules>;
}

export interface ThreePointCandidateForPlayer {
  eligible: boolean;
  reason: ThreePointCandidateSkipReason | null;
  thinCurrentSample: boolean;
  shippedRating: number;
  canonicalBaselineRating: number | null;
  candidateRatingRaw: number | null;
  rawDelta: number;
  boundedDelta: number;
  rating: number;
  changed: boolean;
  currentAttempts: number;
  careerAttempts: number;
  careerMakes: number;
  careerSeasons: number;
  effectivePriorAttempts: number;
}

function rulesOf(overrides: Partial<typeof HOOP_LEGACY_THREE_POINT_CANDIDATE_RULES> | undefined) {
  return { ...HOOP_LEGACY_THREE_POINT_CANDIDATE_RULES, ...overrides };
}

export function calibrateThreePointRatingForPlayer(
  input: ThreePointCandidateForPlayerInput,
): ThreePointCandidateForPlayer {
  const rules = rulesOf(input.rules);
  const stats = input.stats;
  const currentAttempts = typeof stats?.['tpa'] === 'number' ? stats['tpa'] : 0;
  const prior = input.prior;
  const careerAttempts = prior?.attempts ?? 0;
  const careerMakes = prior?.makes ?? 0;
  const careerSeasons = prior?.seasons ?? 0;
  const thinCurrentSample = currentAttempts < rules.minimumCurrentAttempts;
  const fallback = (reason: ThreePointCandidateSkipReason): ThreePointCandidateForPlayer => ({
    eligible: false,
    reason,
    thinCurrentSample,
    shippedRating: input.shippedRating,
    canonicalBaselineRating: null,
    candidateRatingRaw: null,
    rawDelta: 0,
    boundedDelta: 0,
    rating: input.shippedRating,
    changed: false,
    currentAttempts,
    careerAttempts,
    careerMakes,
    careerSeasons,
    effectivePriorAttempts: 0,
  });

  if (stats === undefined) return fallback('no-current-stats');
  if (currentAttempts <= 0) return fallback('thin-current-sample');
  if (prior === undefined || careerAttempts < rules.minimumCareerAttempts) {
    return fallback('thin-career-sample');
  }

  const baseline = threePointEvidence(stats, input.era);
  if (baseline === null) return fallback('no-current-stats');

  const careerAttemptWeight = thinCurrentSample
    ? rules.thinCareerAttemptWeight
    : rules.careerAttemptWeight;
  const maximumRatingDelta = thinCurrentSample
    ? rules.thinMaximumRatingDelta
    : rules.maximumRatingDelta;
  const cappedAttempts = Math.min(careerAttempts, rules.careerAttemptCap);
  const careerRate = careerMakes / Math.max(1, careerAttempts);
  const cappedMakes = careerRate * cappedAttempts;
  const priorAttempts = careerAttemptWeight * cappedAttempts;
  const candidate = threePointEvidence(stats, input.era, {
    makes: careerAttemptWeight * cappedMakes,
    attempts: priorAttempts,
    priorAttempts: rules.leaguePriorAttempts,
  });
  if (candidate === null) return fallback('no-current-stats');

  const rawDelta = candidate.value - baseline.value;
  const boundedDelta = clamp(rawDelta, -maximumRatingDelta, maximumRatingDelta);
  const rating = clamp(Math.round(input.shippedRating + boundedDelta), 0, 100);

  return {
    eligible: true,
    reason: null,
    thinCurrentSample,
    shippedRating: input.shippedRating,
    canonicalBaselineRating: baseline.value,
    candidateRatingRaw: candidate.value,
    rawDelta,
    boundedDelta,
    rating,
    changed: rating !== input.shippedRating,
    currentAttempts,
    careerAttempts,
    careerMakes,
    careerSeasons,
    effectivePriorAttempts: priorAttempts + rules.leaguePriorAttempts,
  };
}

export interface HoopLegacyThreePointCandidateOptions {
  season: string;
  era: Pick<SeasonContext, 'pace' | 'league3PARate'>;
  statsFor: (playerExternalId: string) => StatsRow | undefined;
  priorFor: (playerExternalId: string) => ThreePointPriorSample | undefined;
  rules?: Partial<HoopLegacyThreePointCandidateRules>;
}

export interface HoopLegacyThreePointCandidateReport {
  candidateVersion: string;
  season: string;
  maximumRatingDelta: number;
  thinMaximumRatingDelta: number;
  playersEvaluated: number;
  playersEligible: number;
  playersChanged: number;
  playersUnchanged: number;
  skipped: Record<ThreePointCandidateSkipReason | 'rounded-to-shipped', number>;
  players: Array<
    ThreePointCandidateForPlayer & {
      playerExternalId: string;
      displayName: string;
      position: string;
    }
  >;
  notes: string[];
}

export function applyHoopLegacyThreePointCandidate(
  roster: ModernRoster,
  options: HoopLegacyThreePointCandidateOptions,
): { roster: ModernRoster; report: HoopLegacyThreePointCandidateReport } {
  const rules = rulesOf(options.rules);
  const skipped: HoopLegacyThreePointCandidateReport['skipped'] = {
    'no-current-stats': 0,
    'thin-current-sample': 0,
    'thin-career-sample': 0,
    'rounded-to-shipped': 0,
  };
  const players: HoopLegacyThreePointCandidateReport['players'] = [];
  let changed = 0;

  const franchises = roster.franchises.map((franchise) => ({
    ...franchise,
    players: franchise.players.map((player) => {
      const result = calibrateThreePointRatingForPlayer({
        stats: options.statsFor(player.playerExternalId),
        era: options.era,
        shippedRating: player.ratings.threePoint,
        prior: options.priorFor(player.playerExternalId),
        rules,
      });
      players.push({
        ...result,
        playerExternalId: player.playerExternalId,
        displayName: player.displayName,
        position: player.positions.primary,
      });
      if (result.reason !== null) {
        skipped[result.reason] += 1;
        return player;
      }
      if (!result.changed) {
        skipped['rounded-to-shipped'] += 1;
        return player;
      }
      changed += 1;
      const threePointProvenance = player.provenance.ratings.threePoint;
      if (threePointProvenance === undefined) {
        throw new Error(`player ${player.playerId} is missing three-point provenance`);
      }
      const sourceFields = threePointProvenance.sourceFields;
      return {
        ...player,
        ratings: { ...player.ratings, threePoint: result.rating },
        provenance: {
          ...player.provenance,
          ratings: {
            ...player.provenance.ratings,
            threePoint: {
              ...threePointProvenance,
              sourceFields: sourceFields.includes('threePointPrior')
                ? sourceFields
                : [...sourceFields, 'threePointPrior'],
              notesCode: HOOP_LEGACY_THREE_POINT_CANDIDATE_VERSION,
            },
          },
        },
      };
    }),
  }));

  return {
    roster: { ...roster, franchises },
    report: {
      candidateVersion: HOOP_LEGACY_THREE_POINT_CANDIDATE_VERSION,
      season: options.season,
      maximumRatingDelta: rules.maximumRatingDelta,
      thinMaximumRatingDelta: rules.thinMaximumRatingDelta,
      playersEvaluated: players.length,
      playersEligible: players.filter((player) => player.eligible).length,
      playersChanged: changed,
      playersUnchanged: players.length - changed,
      skipped,
      players,
      notes: [
        'Only ratings.threePoint changes; tendencies, contract, and all other ratings are preserved. The roster artifact does not store overall.',
        'The career prior is expected to be built from strictly earlier seasons by createCareerThreePointPriorReader.',
        'Ordinary current samples use the 0.5 career weight bounded at ±3. Thin current samples (1-29 attempts) with at least 200 strictly-prior career attempts use the full capped career weight bounded at ±5, so reliable career history outweighs an early streak. Players with no current attempts or too little prior evidence keep the shipped rating. The shipped overall scale is not recomputed because this artifact does not carry it.',
      ],
    },
  };
}
