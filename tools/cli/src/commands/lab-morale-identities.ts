import {
  REQUIRED_RATING_KEYS,
  type HotSeatPlayer,
  type HotSeatPlayerIdentity,
  type SeasonDraftCatalog,
  type Seed,
} from '@hoop-rush/data-contracts';
import { createRng } from '@hoop-rush/engine';

/**
 * Temporary lab-only derivation of lightweight historical identities.
 *
 * Shipped Hot Seat players built from the draft catalog carry no identity
 * (only drafted prospects get one from `buildProspectIdentity`), so
 * starting stars progress as blank slates. This module derives broad,
 * fair identity scores from observable career facts — catalog longevity,
 * durability/stamina, trajectory, playstyle tendencies, and IQ ratings —
 * with a small seeded jitter so two runs of the same seed agree exactly.
 * Nothing here is shipped behavior and nothing is persisted: the caller
 * injects the schema identity into a cloned state for the experiment arm.
 */

export type HistoricalArchetype =
  | 'ironman-floor-raiser'
  | 'fiery-alpha'
  | 'quiet-craft-vet'
  | 'fragile-high-ceiling'
  | 'late-blooming-craft'
  | 'volatile-spark'
  | 'steady-pro';

export type HistoricalGrowthCurve =
  'early-peak' | 'standard-peak' | 'late-bloom' | 'ageless-plateau' | 'boom-or-bust';

export interface HistoricalCareerFacts {
  /** Distinct catalog seasons observed for this player (longevity proxy). */
  readonly catalogSeasons: number;
  /** Total anchored games across catalog seasons (0 when unobserved). */
  readonly totalGames: number;
  /** Peak anchored minutes per game across catalog seasons. */
  readonly peakMinutesPerGame: number;
  /** Seasons with <=55 anchored games — the fair availability/durability signal. */
  readonly lowAvailabilitySeasons: number;
  /** Seasons with >=70 anchored games — ironman evidence. */
  readonly ironSeasons: number;
}

export interface HistoricalIdentityProfile {
  readonly playerId: string;
  readonly displayName: string;
  readonly catalogSeasons: number;
  readonly workEthicScore: number;
  readonly egoScore: number;
  readonly volatilityScore: number;
  readonly mentorAuraScore: number;
  readonly durabilityScore: number;
  readonly injuryPronenessScore: number;
  readonly clutchPoiseScore: number;
  readonly coachabilityScore: number;
  readonly competitivenessScore: number;
  readonly characterScore: number;
  readonly archetype: HistoricalArchetype;
  readonly growthCurve: HistoricalGrowthCurve;
  readonly derivationNotes: readonly string[];
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** Group draft-catalog candidates into per-player career facts. */
export function careerFactsByPlayer(
  catalog: SeasonDraftCatalog,
): Map<string, HistoricalCareerFacts> {
  const seasons = new Map<string, Set<string>>();
  const games = new Map<string, number>();
  const peakMpg = new Map<string, number>();
  const lowSeasons = new Map<string, number>();
  const iron = new Map<string, number>();
  const countedSeason = new Map<string, Set<string>>();
  for (const candidate of catalog.candidates) {
    const seasonSet = seasons.get(candidate.playerId) ?? new Set<string>();
    seasonSet.add(candidate.seasonKey);
    seasons.set(candidate.playerId, seasonSet);
    games.set(
      candidate.playerId,
      (games.get(candidate.playerId) ?? 0) + (candidate.anchors?.gamesPlayed ?? 0),
    );
    peakMpg.set(
      candidate.playerId,
      Math.max(peakMpg.get(candidate.playerId) ?? 0, candidate.anchors?.minutesPerGame ?? 0),
    );
    const counted = countedSeason.get(candidate.playerId) ?? new Set<string>();
    if (!counted.has(candidate.seasonKey)) {
      counted.add(candidate.seasonKey);
      countedSeason.set(candidate.playerId, counted);
      const played = candidate.anchors?.gamesPlayed ?? 0;
      if (played > 0 && played <= 55) {
        lowSeasons.set(candidate.playerId, (lowSeasons.get(candidate.playerId) ?? 0) + 1);
      }
      if (played >= 70) {
        iron.set(candidate.playerId, (iron.get(candidate.playerId) ?? 0) + 1);
      }
    }
  }
  const facts = new Map<string, HistoricalCareerFacts>();
  for (const [playerId, seasonSet] of seasons) {
    facts.set(playerId, {
      catalogSeasons: seasonSet.size,
      totalGames: games.get(playerId) ?? 0,
      peakMinutesPerGame: peakMpg.get(playerId) ?? 0,
      lowAvailabilitySeasons: lowSeasons.get(playerId) ?? 0,
      ironSeasons: iron.get(playerId) ?? 0,
    });
  }
  return facts;
}

const FALLBACK_FACTS: HistoricalCareerFacts = {
  catalogSeasons: 0,
  totalGames: 0,
  peakMinutesPerGame: 0,
  lowAvailabilitySeasons: 0,
  ironSeasons: 0,
};

export function historicalArchetypeLabel(archetype: HistoricalArchetype): string {
  switch (archetype) {
    case 'ironman-floor-raiser':
      return 'Ironman floor-raiser';
    case 'fiery-alpha':
      return 'Fiery alpha';
    case 'quiet-craft-vet':
      return 'Quiet late-blooming craft vet';
    case 'fragile-high-ceiling':
      return 'Fragile high-ceiling star';
    case 'late-blooming-craft':
      return 'Late-blooming craft';
    case 'volatile-spark':
      return 'Volatile spark';
    case 'steady-pro':
      return 'Steady pro';
  }
}

export function historicalGrowthCurveLabel(curve: HistoricalGrowthCurve): string {
  switch (curve) {
    case 'early-peak':
      return 'early peak';
    case 'standard-peak':
      return 'standard peak';
    case 'late-bloom':
      return 'late bloom';
    case 'ageless-plateau':
      return 'ageless plateau';
    case 'boom-or-bust':
      return 'boom-or-bust';
  }
}

/**
 * Derive one historical identity from observable facts. Scores are broad
 * bands pulled toward the middle on purpose: longevity, durability, and
 * role facts move them, a ±4 seeded jitter keeps runs reproducible
 * without inventing precision.
 */
export function deriveHistoricalIdentity(
  player: HotSeatPlayer,
  facts: HistoricalCareerFacts = FALLBACK_FACTS,
  seed: Seed,
): HistoricalIdentityProfile {
  const rng = createRng(`${seed}:hist-identity:${player.playerId}`);
  const jitter = (): number => rng.nextInt(-4, 4);
  const ratings = player.detailedRatings;
  const tendencies = player.tendencies;
  const overall = player.summaryRatings.overallRating;
  // Catalog durability ratings are ~95 for nearly everyone, so career
  // length and anchored availability carry the durability signal instead.
  const careerYears = Math.max(Math.min(facts.catalogSeasons, 15), clampScore(player.age - 19));
  const durability = player.durability.rating;
  const injuryPronenessScore = clampScore(
    facts.lowAvailabilitySeasons * 16 +
      (player.stamina.rating < 64 ? 10 : player.stamina.rating < 68 ? 5 : 0) +
      Math.max(0, 95 - durability) * 0.8 +
      jitter(),
  );
  const durabilityScore = clampScore(100 - injuryPronenessScore);

  const workEthicScore = clampScore(
    52 +
      careerYears * 1.3 +
      player.stamina.rating * 0.12 +
      ratings.offensiveIq * 0.08 +
      (player.trajectory === 'Late Bloomer' ? 5 : 0) +
      (facts.ironSeasons >= 3 ? 5 : 0) +
      (injuryPronenessScore >= 40 ? -4 : 0) +
      jitter(),
  );
  const egoScore = clampScore(
    38 +
      Math.max(0, tendencies.usageRate - 18) * 1.15 +
      tendencies.isolationRate * 0.22 +
      (overall >= 88 ? 10 : overall >= 84 ? 6 : overall >= 80 ? 3 : 0) +
      (player.age >= 33 ? -5 : 0) +
      jitter(),
  );
  const volatilityScore = clampScore(
    28 +
      egoScore * 0.28 +
      (player.trajectory === 'Boom-or-Bust' ? 16 : player.trajectory === 'Prodigy' ? 6 : 0) +
      (tendencies.usageRate >= 28 ? 7 : 0) +
      (workEthicScore < 50 ? 8 : 0) +
      jitter(),
  );
  const mentorAuraScore = clampScore(
    (player.age >= 30 ? 30 + (player.age - 30) * 4 : player.age >= 27 ? 16 : 0) +
      (careerYears >= 10 ? 8 : careerYears >= 7 ? 4 : 0) +
      (ratings.defensiveIq >= 75 ? 10 : ratings.defensiveIq >= 68 ? 5 : 0) +
      (ratings.passing >= 72 ? 8 : ratings.passing >= 66 ? 4 : 0) +
      workEthicScore * 0.14 +
      jitter(),
  );
  const clutchPoiseScore = clampScore(
    42 +
      ratings.offensiveIq * 0.24 +
      ratings.freeThrow * 0.14 +
      (careerYears >= 8 ? 8 : careerYears >= 4 ? 3 : 0) +
      (volatilityScore >= 65 ? -6 : 0) +
      jitter(),
  );
  const coachabilityScore = clampScore(56 + workEthicScore * 0.22 - egoScore * 0.16 + jitter());
  const competitivenessScore = clampScore(
    workEthicScore * 0.48 + egoScore * 0.3 + ratings.steal * 0.16 + jitter(),
  );
  const characterScore = clampScore(
    mentorAuraScore * 0.36 + coachabilityScore * 0.42 + (volatilityScore < 48 ? 10 : -4) + jitter(),
  );

  const headroom = Math.round(player.potentialOverall) - Math.round(overall);
  let archetype: HistoricalArchetype = 'steady-pro';
  if ((durability < 62 || injuryPronenessScore >= 34) && headroom >= 4 && overall >= 78) {
    archetype = 'fragile-high-ceiling';
  } else if (egoScore >= 62 && volatilityScore >= 50 && tendencies.usageRate >= 25) {
    archetype = 'fiery-alpha';
  } else if (
    durabilityScore >= 80 &&
    facts.ironSeasons >= 2 &&
    workEthicScore >= 64 &&
    (mentorAuraScore >= 40 || ratings.defensiveIq >= 70)
  ) {
    archetype = 'ironman-floor-raiser';
  } else if (
    player.age >= 29 &&
    egoScore < 56 &&
    ratings.offensiveIq >= 70 &&
    mentorAuraScore >= 38
  ) {
    archetype = 'quiet-craft-vet';
  } else if (player.trajectory === 'Late Bloomer' && ratings.offensiveIq >= 66) {
    archetype = 'late-blooming-craft';
  } else if (volatilityScore >= 62) {
    archetype = 'volatile-spark';
  }

  let growthCurve: HistoricalGrowthCurve = 'standard-peak';
  if (player.trajectory === 'Late Bloomer') growthCurve = 'late-bloom';
  else if (player.trajectory === 'Ageless Ironman' || facts.ironSeasons >= 5) {
    growthCurve = 'ageless-plateau';
  } else if (player.trajectory === 'Boom-or-Bust') growthCurve = 'boom-or-bust';
  else if (player.age <= 23 && overall >= 85) growthCurve = 'early-peak';

  const derivationNotes = [
    `${String(careerYears)} career yrs (${String(facts.catalogSeasons)} catalog seasons) · avail. proneness ${String(injuryPronenessScore)} · ${String(facts.ironSeasons)} iron seasons`,
    `USG tendency ${String(Math.round(tendencies.usageRate))} · IQ ${String(Math.round(ratings.offensiveIq))}/${String(Math.round(ratings.defensiveIq))}`,
    `${player.trajectory} curve`,
  ];

  return {
    playerId: player.playerId,
    displayName: player.displayName,
    catalogSeasons: facts.catalogSeasons,
    workEthicScore,
    egoScore,
    volatilityScore,
    mentorAuraScore,
    durabilityScore,
    injuryPronenessScore,
    clutchPoiseScore,
    coachabilityScore,
    competitivenessScore,
    characterScore,
    archetype,
    growthCurve,
    derivationNotes,
  };
}

function workEthicTierFor(score: number): HotSeatPlayerIdentity['workEthicTier'] {
  if (score >= 85) return 'relentless';
  if (score >= 70) return 'driven';
  if (score >= 52) return 'steady';
  if (score >= 36) return 'inconsistent';
  return 'low';
}

function characterTierFor(score: number): HotSeatPlayerIdentity['characterTier'] {
  if (score >= 84) return 'leader';
  if (score >= 68) return 'professional';
  if (score >= 56) return 'competitive';
  if (score >= 42) return 'quiet';
  if (score >= 28) return 'volatile';
  return 'immature';
}

function injuryTierFor(injuryPronenessScore: number): HotSeatPlayerIdentity['injuryHistoryTier'] {
  if (injuryPronenessScore <= 15) return 'clean';
  if (injuryPronenessScore <= 32) return 'minor';
  if (injuryPronenessScore <= 52) return 'recurrent';
  if (injuryPronenessScore <= 68) return 'major-answered';
  return 'major-red-flag';
}

/**
 * Project the lab profile onto the shipped identity schema so the real
 * progression/health code consumes work ethic, coachability, iron-man
 * aging resistance, and injury tiers exactly as it would for a prospect.
 */
export function historicalSchemaIdentityFor(
  profile: HistoricalIdentityProfile,
  player: HotSeatPlayer,
): HotSeatPlayerIdentity {
  const sorted = [...REQUIRED_RATING_KEYS].sort(
    (left, right) => player.detailedRatings[right] - player.detailedRatings[left],
  );
  const traits: HotSeatPlayerIdentity['traits'] = [];
  if (profile.workEthicScore >= 70) traits.push('gym-rat');
  if (profile.mentorAuraScore >= 68) traits.push('locker-room-glue');
  if (profile.egoScore >= 70) traits.push('alpha-mentality');
  if (profile.volatilityScore >= 68) traits.push('hot-head');
  if (profile.durabilityScore >= 82 && profile.injuryPronenessScore <= 15) traits.push('iron-man');
  if (player.trajectory === 'Late Bloomer') traits.push('late-bloomer');
  if (profile.coachabilityScore >= 74) traits.push('coach-favorite');
  if (player.detailedRatings.defensiveIq >= 72 && player.detailedRatings.steal >= 66) {
    traits.push('two-way-motor');
  }
  const injuryTier = injuryTierFor(profile.injuryPronenessScore);
  return {
    archetypeDetail: historicalArchetypeLabel(profile.archetype),
    originLabel: 'Historical catalog · derived identity',
    bodyType: player.identity?.bodyType ?? 'balanced',
    wingspanInches: player.identity?.wingspanInches ?? null,
    combine: player.identity?.combine ?? {
      verticalInches: null,
      laneAgilitySeconds: null,
      threeQuarterSprintSeconds: null,
      benchPressReps: null,
      wingspanInches: null,
      standingReachInches: null,
    },
    strengths: sorted.slice(0, 3),
    weaknesses: sorted.slice(-3).reverse(),
    swingSkill: sorted[sorted.length - 1] ?? 'Consistency',
    workEthicTier: workEthicTierFor(profile.workEthicScore),
    workEthicScore: profile.workEthicScore,
    characterTier: characterTierFor(profile.characterScore),
    characterScore: profile.characterScore,
    coachabilityScore: profile.coachabilityScore,
    competitivenessScore: profile.competitivenessScore,
    injuryHistoryTier: injuryTier,
    injuryHistoryNote:
      injuryTier === 'clean'
        ? 'Durable frame — clean availability record'
        : injuryTier === 'minor'
          ? 'Minor knocks, returns quickly'
          : injuryTier === 'recurrent'
            ? 'Recurrent availability concerns'
            : 'Significant injury history — monitor workload',
    injuryGamesMissed: Math.round(
      Math.max(0, Math.min(150, profile.injuryPronenessScore * 1.6)),
    ),
    traits: [...new Set(traits)].slice(0, 4),
  };
}
