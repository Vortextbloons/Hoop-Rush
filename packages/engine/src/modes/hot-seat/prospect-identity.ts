import {
  REQUIRED_RATING_KEYS,
  type HotSeatBodyType,
  type HotSeatCharacterTier,
  type HotSeatCombineMeasurables,
  type HotSeatInjuryHistoryTier,
  type HotSeatPlayer,
  type HotSeatPlayerIdentity,
  type HotSeatProspectTrait,
  type HotSeatScoutReport,
  type HotSeatWorkEthicTier,
  type Position,
  type ProspectSkillRatings,
  type ScoutingLevel,
  type SeasonDraftCandidate,
  type SeasonDraftCatalog,
  type Seed,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { createRng } from '../../sim/rng.ts';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

const RATING_LABELS: Record<string, string> = {
  insideScoring: 'Interior scoring',
  closeShot: 'Finishing at the rim',
  midrange: 'Midrange pull-up',
  threePoint: 'Three-point range',
  freeThrow: 'Free-throw touch',
  ballHandling: 'Ball handling',
  passing: 'Passing vision',
  offensiveIq: 'Offensive instincts',
  offensiveRebound: 'Offensive rebounding',
  defensiveRebound: 'Defensive rebounding',
  perimeterDefense: 'Perimeter defense',
  interiorDefense: 'Interior defense',
  steal: 'Ball pressure',
  block: 'Rim protection',
  defensiveIq: 'Team defense',
  speed: 'Speed in transition',
  strength: 'Physical strength',
  vertical: 'Explosiveness',
};

const COLLEGE_PROGRAMS = [
  'Kentucky',
  'Duke',
  'Kansas',
  'North Carolina',
  'UConn',
  'Michigan',
  'Texas',
  'Arizona',
  'Houston',
  'Purdue',
  'Arkansas',
  'LSU',
  'UCLA',
  'Gonzaga',
  'Baylor',
  'Auburn',
  'Indiana',
  'Florida',
  'Tennessee',
  'Iowa State',
] as const;

const INTERNATIONAL_ORIGINS = [
  'International · Real Madrid',
  'International · Fenerbahçe',
  'International · Barcelona',
  'International · Crvena Zvezda',
  'International · ASVEL',
  'International · NBL (Australia)',
  'International · SIG Strasbourg',
  'International · Gran Canaria',
] as const;

function pick<T>(rng: ReturnType<typeof createRng>, values: readonly T[]): T {
  const index = Math.min(values.length - 1, Math.floor(rng.next() * values.length));
  return values[index] as T;
}

/** Era-aware origin: prep-to-pro and Ignite/Overtime only exist in their eras. */
export function originLabelForEra(draftYear: number, rng: ReturnType<typeof createRng>): string {
  const roll = rng.next();
  if (draftYear < 1996) {
    // College game: mostly upperclassmen, occasional early departure.
    return roll < 0.72
      ? `College senior · ${pick(rng, COLLEGE_PROGRAMS)}`
      : roll < 0.9
        ? `College junior · ${pick(rng, COLLEGE_PROGRAMS)}`
        : pick(rng, INTERNATIONAL_ORIGINS);
  }
  if (draftYear < 2006) {
    if (roll < 0.22) return 'Prep-to-pro · high school';
    if (roll < 0.38) return pick(rng, INTERNATIONAL_ORIGINS);
    return roll < 0.62
      ? `One-and-done · ${pick(rng, COLLEGE_PROGRAMS)}`
      : `College · ${pick(rng, COLLEGE_PROGRAMS)}`;
  }
  if (draftYear < 2020) {
    if (roll < 0.5) return `One-and-done · ${pick(rng, COLLEGE_PROGRAMS)}`;
    if (roll < 0.68) return `College · ${pick(rng, COLLEGE_PROGRAMS)}`;
    if (roll < 0.86) return pick(rng, INTERNATIONAL_ORIGINS);
    return `College senior · ${pick(rng, COLLEGE_PROGRAMS)}`;
  }
  if (roll < 0.44) return `One-and-done · ${pick(rng, COLLEGE_PROGRAMS)}`;
  if (roll < 0.6) return pick(rng, INTERNATIONAL_ORIGINS);
  if (roll < 0.72) return 'G League Ignite';
  if (roll < 0.8) return 'Overtime Elite';
  if (roll < 0.92) return `College · ${pick(rng, COLLEGE_PROGRAMS)}`;
  return `College senior · ${pick(rng, COLLEGE_PROGRAMS)}`;
}

export function bodyTypeFor(
  primary: Position,
  heightInches: number,
  weightLbs: number,
  wingspanInches: number,
  strength: number,
): HotSeatBodyType {
  const wingspanHd = wingspanInches - heightInches;
  const heightLowForSpot =
    (primary === 'C' && heightInches <= 80) ||
    (primary === 'PF' && heightInches <= 78) ||
    ((primary === 'PG' || primary === 'SG') && heightInches <= 73);
  if (wingspanHd >= 6) return 'long';
  if (strength >= 80 && weightLbs >= 225) return 'powerful';
  if (heightLowForSpot && weightLbs >= 200) return 'stocky';
  if (wingspanHd >= 3 && weightLbs <= heightInches * 2.6) return 'lanky';
  if (heightLowForSpot) return 'compact';
  return 'balanced';
}

function bodyDescriptor(bodyType: HotSeatBodyType): string {
  switch (bodyType) {
    case 'long':
      return 'Long, springy frame';
    case 'powerful':
      return 'Powerful, fills out';
    case 'stocky':
      return 'Stocky, low center of gravity';
    case 'lanky':
      return 'Lanky, room to fill out';
    case 'compact':
      return 'Compact, quick first step';
    case 'balanced':
      return 'Balanced, NBA-ready frame';
  }
}

export interface ProspectIdentityInput {
  readonly primaryPosition: Position;
  readonly skills: ProspectSkillRatings;
  readonly detailedRatings: SimulationRatings;
  readonly heightInches: number | null;
  readonly weightLbs: number | null;
  readonly durabilityRating: number;
  readonly staminaRating: number;
  readonly draftYear: number;
  readonly age: number;
  readonly seed: Seed;
  /** Rich-profile origin detail (e.g. "One-and-Done · Kentucky"); overrides the era roll. */
  readonly originLabel?: string;
  /** Comp archetype label (archetypeLabelFor) used to word the archetype detail. */
  readonly compArchetype?: string;
}

const ARCHETYPE_WORDS: Readonly<Record<string, string>> = {
  'Primary Creator': 'creator',
  '3-and-D Wing': '3-and-D wing',
  'Defensive Wing': 'defensive stopper',
  'Floor Spacer': 'floor spacer',
  'Secondary Creator': 'secondary creator',
  'Glass Cleaner': 'glass cleaner',
  'Transition Athlete': 'transition athlete',
  'Rotation Swingman': 'rotation piece',
  'Post Anchor': 'post anchor',
  'Rim Runner': 'rim runner',
  'Stretch Five': 'stretch five',
  'Interior Big': 'interior big',
};

export function buildProspectIdentity(input: ProspectIdentityInput): HotSeatPlayerIdentity {
  const rng = createRng(`${input.seed}:identity`);
  const ratings = input.detailedRatings;
  const sorted = [...REQUIRED_RATING_KEYS].sort((a, b) => ratings[b] - ratings[a]);
  const topLabels = sorted.slice(0, 3).map((key) => RATING_LABELS[key] ?? key);
  const bottomLabels = sorted
    .slice(-3)
    .reverse()
    .map((key) => RATING_LABELS[key] ?? key);
  const swingSkill = bottomLabels[0] ?? 'Consistency';

  const height = input.heightInches ?? 78;
  const weight = input.weightLbs ?? 210;
  const wingspanInches = Math.round(
    clamp(height + Math.floor(rng.next() * 8) - (input.primaryPosition === 'PG' ? 2 : 0), 62, 104),
  );
  const standingReachInches = Math.round(clamp(height + 8 + Math.floor(rng.next() * 6), 68, 122));
  const bodyType = bodyTypeFor(
    input.primaryPosition,
    height,
    weight,
    wingspanInches,
    ratings.strength,
  );

  const verticalInches =
    Math.round(clamp(ratings.vertical * 0.38 + (rng.next() * 6 - 3), 18, 48) * 10) / 10;
  const laneAgilitySeconds =
    Math.round(clamp(12.4 - ratings.speed * 0.028 + (rng.next() * 0.8 - 0.4), 9.2, 14.5) * 100) /
    100;
  const threeQuarterSprintSeconds =
    Math.round(clamp(3.9 - ratings.speed * 0.011 + (rng.next() * 0.24 - 0.12), 2.7, 4.3) * 100) /
    100;
  const benchPressReps = Math.round(
    clamp(ratings.strength * 0.22 - 4 + (rng.next() * 6 - 3), 0, 32),
  );
  const combine: HotSeatCombineMeasurables = {
    verticalInches,
    laneAgilitySeconds,
    threeQuarterSprintSeconds,
    benchPressReps,
    wingspanInches,
    standingReachInches,
  };

  const workEthicScore = Math.round(
    clamp(52 + (rng.next() * 2 - 1) * 26 + ratings.offensiveIq * 0.12, 5, 99),
  );
  const characterScore = Math.round(clamp(55 + (rng.next() * 2 - 1) * 28, 5, 99));
  const coachabilityScore = Math.round(
    clamp(Math.round((workEthicScore + characterScore) / 2 + (rng.next() * 16 - 8)), 0, 100),
  );
  const competitivenessScore = Math.round(
    clamp(
      workEthicScore * 0.55 + characterScore * 0.25 + ratings.steal * 0.2 + (rng.next() * 10 - 5),
      0,
      100,
    ),
  );

  const workEthicTier: HotSeatWorkEthicTier =
    workEthicScore >= 85
      ? 'relentless'
      : workEthicScore >= 70
        ? 'driven'
        : workEthicScore >= 52
          ? 'steady'
          : workEthicScore >= 36
            ? 'inconsistent'
            : 'low';
  const characterTier: HotSeatCharacterTier =
    characterScore >= 84
      ? 'leader'
      : characterScore >= 68
        ? 'professional'
        : characterScore >= 56
          ? 'competitive'
          : characterScore >= 42
            ? 'quiet'
            : characterScore >= 28
              ? 'volatile'
              : 'immature';

  // Injury history is anchored to durability so the report and the sim
  // agree: fragile frames carry real medical flags.
  const durability = input.durabilityRating;
  let injuryHistoryTier: HotSeatInjuryHistoryTier;
  let injuryGamesMissed: number;
  let injuryHistoryNote: string;
  const durabilityRoll = rng.next();
  if (durability >= 74 && durabilityRoll < 0.75) {
    injuryHistoryTier = 'clean';
    injuryGamesMissed = rng.nextInt(0, 6);
    injuryHistoryNote = 'No significant injuries on record';
  } else if (durability >= 64) {
    injuryHistoryTier = 'minor';
    injuryGamesMissed = rng.nextInt(4, 22);
    injuryHistoryNote = 'Minor sprains, returned quickly';
  } else if (durability >= 55) {
    injuryHistoryTier = 'recurrent';
    injuryGamesMissed = rng.nextInt(16, 55);
    injuryHistoryNote = 'Recurrent soft-tissue issues';
  } else if (durability >= 48) {
    injuryHistoryTier = durabilityRoll < 0.5 ? 'major-answered' : 'recurrent';
    injuryGamesMissed = rng.nextInt(30, 80);
    injuryHistoryNote =
      injuryHistoryTier === 'major-answered'
        ? 'One major injury, fully cleared since'
        : 'Repeated time missed, needs monitoring';
  } else {
    injuryHistoryTier = durabilityRoll < 0.45 ? 'major-red-flag' : 'recurrent';
    injuryGamesMissed = rng.nextInt(45, 110);
    injuryHistoryNote =
      injuryHistoryTier === 'major-red-flag'
        ? 'Major injury history — medical red flag'
        : 'Chronic availability concerns';
  }
  if (input.staminaRating < 58 && injuryHistoryTier === 'clean') {
    injuryHistoryTier = 'minor';
    injuryGamesMissed = Math.max(injuryGamesMissed, 8);
    injuryHistoryNote = 'Minor niggles; conditioning questioned';
  }

  const traits: HotSeatProspectTrait[] = [];
  if (workEthicTier === 'relentless' || workEthicTier === 'driven') traits.push('gym-rat');
  if (ratings.defensiveIq >= 70 && ratings.steal >= 64) traits.push('two-way-motor');
  if (coachabilityScore >= 72) traits.push('coach-favorite');
  if (characterTier === 'leader') traits.push('locker-room-glue');
  if (competitivenessScore >= 80) traits.push('alpha-mentality');
  if (characterTier === 'volatile' || characterTier === 'immature') traits.push('hot-head');
  if (workEthicTier === 'inconsistent' || workEthicTier === 'low') traits.push('needs-structure');
  if (injuryHistoryTier === 'clean' && durability >= 80) traits.push('iron-man');
  if (injuryHistoryTier === 'major-red-flag' || injuryHistoryTier === 'recurrent')
    traits.push('raw');
  if (ratings.offensiveIq >= 72 && ratings.defensiveIq >= 68) traits.push('film-junkie');
  if (input.age <= 19 && workEthicScore >= 66) traits.push('early-bloomer');
  if (input.age >= 21 && workEthicScore < 66) traits.push('late-bloomer');
  if (input.skills.shooting >= 74 && input.skills.creation < 66) traits.push('polished');
  if (traits.length === 0 && rng.next() < 0.5) traits.push('streaky');
  const dedupedTraits = [...new Set(traits)].slice(0, 4);

  // Word the archetype from the comp label when the caller computed one, so
  // the detail line can never call a 7-foot center a "wing" or a "creator".
  // The legacy threshold path stays position-aware for centers/big forwards.
  const compWord =
    input.compArchetype === undefined ? undefined : ARCHETYPE_WORDS[input.compArchetype];
  const archetypeWord =
    compWord ??
    (input.primaryPosition === 'C'
      ? input.skills.shooting >= 72
        ? 'stretch five'
        : input.skills.athleticism >= 76
          ? 'rim runner'
          : input.skills.rebounding >= 74 || input.skills.defense >= 74
            ? 'post anchor'
            : 'interior big'
      : input.skills.creation >= 76
        ? 'creator'
        : input.skills.shooting >= 74 && input.skills.defense >= 66
          ? '3-and-D wing'
          : input.skills.defense >= 74
            ? 'defensive stopper'
            : input.skills.shooting >= 74
              ? 'floor spacer'
              : input.skills.athleticism >= 76
                ? 'transition athlete'
                : input.skills.creation >= 68
                  ? 'secondary creator'
                  : input.skills.rebounding >= 74
                    ? 'glass cleaner'
                    : 'rotation piece');
  const archetypeDetail = `${bodyDescriptor(bodyType)} ${archetypeWord}`;

  return {
    archetypeDetail,
    originLabel: input.originLabel ?? originLabelForEra(input.draftYear, rng),
    bodyType,
    wingspanInches,
    combine,
    strengths: topLabels,
    weaknesses: bottomLabels,
    swingSkill,
    workEthicTier,
    workEthicScore,
    characterTier,
    characterScore,
    coachabilityScore,
    competitivenessScore,
    injuryHistoryTier,
    injuryHistoryNote,
    injuryGamesMissed,
    traits: dedupedTraits,
  };
}

/** Development multiplier implied by work ethic: relentless gym work grows, low doesn't. */
export function workEthicGrowthMultiplier(identity: HotSeatPlayerIdentity | undefined): number {
  if (identity === undefined) return 1;
  const score = identity.workEthicScore;
  if (score >= 85) return 1.28;
  if (score >= 70) return 1.14;
  if (score >= 52) return 1;
  if (score >= 36) return 0.82;
  return 0.64;
}

export function coachabilityFor(identity: HotSeatPlayerIdentity | undefined): number {
  return identity?.coachabilityScore ?? 60;
}

export function injuryRiskMultiplier(identity: HotSeatPlayerIdentity | undefined): number {
  if (identity === undefined) return 1;
  switch (identity.injuryHistoryTier) {
    case 'clean':
      return 0.8;
    case 'minor':
      return 1;
    case 'recurrent':
      return 1.35;
    case 'major-answered':
      return 1.18;
    case 'major-red-flag':
      return 1.6;
  }
}

/**
 * Fog an identity into the draft-room report. Basic scouting knows the body,
 * origin, top strengths/weaknesses, and that health/character exist; exact
 * tiers/scores and verified combine numbers need the workout. Values are
 * fuzzed (never true) except the broad tiers at full-workout fidelity.
 */
export function scoutReportFor(
  prospectId: string,
  identity: HotSeatPlayerIdentity,
  scoutingLevel: ScoutingLevel,
  seed: Seed,
): HotSeatScoutReport {
  const rng = createRng(`${seed}:report:${prospectId}:${scoutingLevel}`);
  const fuzz = (value: number, range: number): number =>
    Math.round(clamp(value + (rng.next() * 2 - 1) * range, 0, 100));
  const fuzzOptional = (value: number | null, range: number): number | null =>
    value === null ? null : Math.round((value + (rng.next() * 2 - 1) * range) * 10) / 10;

  if (scoutingLevel === 'unscouted') {
    return {
      prospectId,
      scoutingLevel,
      archetypeDetail: identity.archetypeDetail,
      originLabel: identity.originLabel,
      bodyType: identity.bodyType,
      wingspanInches: null,
      combine: {
        verticalInches: null,
        laneAgilitySeconds: null,
        threeQuarterSprintSeconds: null,
        benchPressReps: null,
        wingspanInches: null,
        standingReachInches: null,
      },
      combineConfidence: 'none',
      strengths: identity.strengths.slice(0, 2),
      weaknesses: identity.weaknesses.slice(0, 1),
      swingSkill: identity.swingSkill,
      workEthicTier: 'unknown',
      workEthicScore: null,
      characterTier: 'unknown',
      characterScore: null,
      coachabilityScore: null,
      competitivenessScore: null,
      injuryHistoryTier: 'unknown',
      injuryHistoryNote: 'No medicals on file — workout needed',
      injuryGamesMissed: null,
      traits: [],
      confidenceNote: 'Unscouted: film only. Traits, health, and combine are unknown.',
    };
  }

  if (scoutingLevel === 'basic') {
    const verifiedBench = rng.next() < 0.4;
    return {
      prospectId,
      scoutingLevel,
      archetypeDetail: identity.archetypeDetail,
      originLabel: identity.originLabel,
      bodyType: identity.bodyType,
      wingspanInches:
        rng.next() < 0.55
          ? Math.round(clamp((identity.wingspanInches ?? 80) + (rng.next() * 4 - 2), 62, 104))
          : null,
      combine: {
        verticalInches: rng.next() < 0.5 ? fuzzOptional(identity.combine.verticalInches, 3) : null,
        laneAgilitySeconds:
          rng.next() < 0.3 ? fuzzOptional(identity.combine.laneAgilitySeconds, 0.35) : null,
        threeQuarterSprintSeconds:
          rng.next() < 0.3 ? fuzzOptional(identity.combine.threeQuarterSprintSeconds, 0.15) : null,
        benchPressReps: verifiedBench
          ? Math.round(clamp((identity.combine.benchPressReps ?? 10) + (rng.next() * 4 - 2), 0, 35))
          : null,
        wingspanInches: identity.wingspanInches,
        standingReachInches: rng.next() < 0.4 ? identity.combine.standingReachInches : null,
      },
      combineConfidence: identity.combine.verticalInches === null ? 'none' : 'reported',
      strengths: identity.strengths,
      weaknesses: identity.weaknesses.slice(0, 2),
      swingSkill: identity.swingSkill,
      workEthicTier: identity.workEthicTier,
      workEthicScore: fuzz(identity.workEthicScore, 12),
      characterTier: 'unknown',
      characterScore: null,
      coachabilityScore: fuzz(identity.coachabilityScore, 14),
      competitivenessScore: fuzz(identity.competitivenessScore, 14),
      injuryHistoryTier: identity.injuryHistoryTier,
      injuryHistoryNote: identity.injuryHistoryNote,
      injuryGamesMissed:
        rng.next() < 0.7
          ? Math.round(clamp(identity.injuryGamesMissed + (rng.next() * 10 - 5), 0, 240))
          : null,
      traits: identity.traits.filter(
        (trait) => trait === 'raw' || trait === 'polished' || trait === 'iron-man',
      ),
      confidenceNote:
        'Basic scouting: reports are estimates and combine numbers are gym-reported, not verified. A workout confirms character and measurables.',
    };
  }

  return {
    prospectId,
    scoutingLevel,
    archetypeDetail: identity.archetypeDetail,
    originLabel: identity.originLabel,
    bodyType: identity.bodyType,
    wingspanInches: identity.wingspanInches,
    combine: {
      verticalInches: fuzzOptional(identity.combine.verticalInches, 1.5),
      laneAgilitySeconds: fuzzOptional(identity.combine.laneAgilitySeconds, 0.12),
      threeQuarterSprintSeconds: fuzzOptional(identity.combine.threeQuarterSprintSeconds, 0.06),
      benchPressReps:
        identity.combine.benchPressReps === null
          ? null
          : Math.round(clamp(identity.combine.benchPressReps + (rng.next() * 2 - 1), 0, 35)),
      wingspanInches: identity.wingspanInches,
      standingReachInches: identity.combine.standingReachInches,
    },
    combineConfidence: 'verified',
    strengths: identity.strengths,
    weaknesses: identity.weaknesses,
    swingSkill: identity.swingSkill,
    workEthicTier: identity.workEthicTier,
    workEthicScore: fuzz(identity.workEthicScore, 5),
    characterTier: identity.characterTier,
    characterScore: fuzz(identity.characterScore, 6),
    coachabilityScore: fuzz(identity.coachabilityScore, 6),
    competitivenessScore: fuzz(identity.competitivenessScore, 6),
    injuryHistoryTier: identity.injuryHistoryTier,
    injuryHistoryNote: identity.injuryHistoryNote,
    injuryGamesMissed: Math.round(clamp(identity.injuryGamesMissed + (rng.next() * 4 - 2), 0, 240)),
    traits: identity.traits,
    confidenceNote:
      'Full workout: character, medicals, and combine verified in person. Small fuzz remains — prospects can still surprise.',
  };
}

// ---------------------------------------------------------------------------
// Historical identities for catalog veterans
//
// Players built from the draft catalog (historical scenarios, franchise
// mode, fantasy drafts) previously carried no identity, so starting stars
// progressed as blank slates while drafted prospects got full personas.
// These helpers derive a lightweight identity from observable career
// facts — longevity, anchored availability, stamina, trajectory,
// playstyle tendencies, and IQ ratings — with a small seeded jitter.
// Scores are broad bands on purpose: facts move them, jitter keeps runs
// reproducible without inventing precision. Catalog durability ratings
// are ~95 for nearly everyone, so anchored games-played availability
// carries the durability signal instead.
// ---------------------------------------------------------------------------

export type HistoricalArchetype =
  | 'ironman-floor-raiser'
  | 'fiery-alpha'
  | 'quiet-craft-vet'
  | 'fragile-high-ceiling'
  | 'late-blooming-craft'
  | 'volatile-spark'
  | 'steady-pro';

export type HistoricalGrowthCurve =
  | 'early-peak'
  | 'standard-peak'
  | 'late-bloom'
  | 'ageless-plateau'
  | 'boom-or-bust';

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

/** Single-season career facts for builders that only see one catalog row. */
export function careerFactsForCandidate(
  candidate: Pick<SeasonDraftCandidate, 'anchors'>,
): HistoricalCareerFacts {
  const anchors = candidate.anchors;
  const played = anchors?.gamesPlayed ?? 0;
  return {
    catalogSeasons: 1,
    totalGames: played,
    peakMinutesPerGame: anchors?.minutesPerGame ?? 0,
    lowAvailabilitySeasons: played > 0 && played <= 55 ? 1 : 0,
    ironSeasons: played >= 70 ? 1 : 0,
  };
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

function historicalWorkEthicTierFor(score: number): HotSeatPlayerIdentity['workEthicTier'] {
  if (score >= 85) return 'relentless';
  if (score >= 70) return 'driven';
  if (score >= 52) return 'steady';
  if (score >= 36) return 'inconsistent';
  return 'low';
}

function historicalCharacterTierFor(score: number): HotSeatPlayerIdentity['characterTier'] {
  if (score >= 84) return 'leader';
  if (score >= 68) return 'professional';
  if (score >= 56) return 'competitive';
  if (score >= 42) return 'quiet';
  if (score >= 28) return 'volatile';
  return 'immature';
}

function historicalInjuryTierFor(
  injuryPronenessScore: number,
): HotSeatPlayerIdentity['injuryHistoryTier'] {
  if (injuryPronenessScore <= 15) return 'clean';
  if (injuryPronenessScore <= 32) return 'minor';
  if (injuryPronenessScore <= 52) return 'recurrent';
  if (injuryPronenessScore <= 68) return 'major-answered';
  return 'major-red-flag';
}

/**
 * Project a derived historical profile onto the shipped identity schema
 * so progression/health code consumes work ethic, coachability, iron-man
 * aging resistance, and injury tiers exactly as it would for a prospect.
 * Any pre-existing identity detail (body/combine) is preserved.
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
  const injuryTier = historicalInjuryTierFor(profile.injuryPronenessScore);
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
    workEthicTier: historicalWorkEthicTierFor(profile.workEthicScore),
    workEthicScore: profile.workEthicScore,
    characterTier: historicalCharacterTierFor(profile.characterScore),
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
    injuryGamesMissed: Math.round(Math.max(0, Math.min(150, profile.injuryPronenessScore * 1.6))),
    traits: [...new Set(traits)].slice(0, 4),
  };
}
