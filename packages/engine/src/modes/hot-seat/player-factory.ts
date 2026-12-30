import {
  REQUIRED_RATING_KEYS,
  SEASON_DURABILITY_VERSION,
  SEASON_STAMINA_VERSION,
  SIMULATION_TENDENCIES,
  type HotSeatContract,
  type HotSeatPlayer,
  type HotSeatProspect,
  type PlayerId,
  type PlayerVersionId,
  type Position,
  type ProgressionRatingKey,
  type Seed,
  type SimulationRatings,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { assignProgressionTrajectory, progressionSummaryOf } from '../../progression/index.ts';
import { archetypeLabelFor } from '../../draft-lab/index.ts';
import { createRng } from '../../sim/rng.ts';
import { buildProspectIdentity } from './prospect-identity.ts';

const POSITION_RATING_OFFSETS: Readonly<
  Record<Position, Partial<Record<ProgressionRatingKey, number>>>
> = {
  PG: {
    ballHandling: 8,
    passing: 8,
    speed: 6,
    steal: 4,
    perimeterDefense: 2,
    interiorDefense: -8,
    block: -10,
    offensiveRebound: -8,
    defensiveRebound: -6,
    strength: -4,
    threePoint: 2,
  },
  SG: {
    threePoint: 6,
    midrange: 4,
    perimeterDefense: 3,
    ballHandling: 2,
    interiorDefense: -5,
    block: -6,
    offensiveRebound: -5,
    strength: -1,
  },
  SF: {
    perimeterDefense: 2,
    interiorDefense: 1,
    closeShot: 2,
    speed: 2,
    threePoint: 1,
  },
  PF: {
    offensiveRebound: 6,
    defensiveRebound: 5,
    interiorDefense: 5,
    strength: 6,
    block: 4,
    ballHandling: -4,
    passing: -4,
    threePoint: -1,
    speed: -3,
  },
  C: {
    interiorDefense: 8,
    block: 8,
    offensiveRebound: 8,
    defensiveRebound: 8,
    strength: 9,
    closeShot: 5,
    threePoint: -12,
    ballHandling: -8,
    passing: -5,
    speed: -8,
    steal: -6,
  },
};

const FIRST_NAMES = [
  'Amari',
  'Bennett',
  'Cameron',
  'Darius',
  'Elliot',
  'Finley',
  'Gavin',
  'Harper',
  'Isaiah',
  'Jalen',
  'Kofi',
  'Landon',
  'Marcus',
  'Noah',
  'Oscar',
  'Parker',
  'Quentin',
  'Devon',
  'Stefan',
  'Tobias',
  'Usman',
  'Viktor',
  'Wendell',
  'Xavier',
  'Yannick',
  'Zachary',
  'Andre',
  'Braden',
  'Caleb',
  'Derrick',
  'Evan',
  'Malik',
] as const;
const LAST_NAMES = [
  'Adair',
  'Bell',
  'Cross',
  'Dawson',
  'Ellis',
  'Foster',
  'Gentry',
  'Hayes',
  'Iversen',
  'Jankovic',
  'Keller',
  'Lowe',
  'Maldonado',
  'Novak',
  'Okonkwo',
  'Petrov',
  'Quintero',
  'Radovic',
  'Sorensen',
  'Thompson',
  'Umarov',
  'Valdez',
  'Williams',
  'Xiong',
  'Yilmaz',
  'Zander',
  'Adeyemi',
  'Bauer',
  'Cisse',
  'Diaz',
  'Eze',
  'Fofana',
  'Garba',
  'Hendricks',
  'Ivanov',
  'Jaiteh',
  'Kouyate',
  'Larsson',
  'Mensah',
  'Ndiaye',
  'Ozkan',
  'Peralta',
  'Rancic',
  'Sissoko',
  'Traore',
  'Vesely',
  'Whitaker',
  'Yates',
] as const;

/**
 * Deterministic varied name for a class slot. Strides are coprime to the
 * pool lengths, so names stay unique across a full 75-man class+UDFA pool
 * while the class seed shifts which combinations appear.
 */
function prospectNameFor(input: {
  readonly index: number;
  readonly classSeed: Seed;
  readonly draftYear: number;
}): string {
  const saltRng = createRng(`${input.classSeed}:names:${String(input.draftYear)}`);
  const firstSalt = saltRng.nextInt(0, 1000);
  const lastSalt = saltRng.nextInt(0, 1000);
  const first = FIRST_NAMES[(firstSalt + input.index * 13) % FIRST_NAMES.length] ?? 'Prospect';
  const last = LAST_NAMES[(lastSalt + input.index * 29) % LAST_NAMES.length] ?? 'Prospect';
  return `${first} ${last}`;
}

/**
 * Deterministic varied name from the shared synthetic name pools, on its
 * own seed stream. Attempt 0 is the historical salted choice, so
 * uncontested names (and existing saves) are unchanged. When takenNames
 * is supplied, probing walks the full Cartesian pool — the last-name
 * index advances every attempt and the first-name index every
 * LAST_NAMES.length attempts — so all
 * FIRST_NAMES.length * LAST_NAMES.length combinations are reachable
 * before any repeat, instead of cycling after lcm(FIRST, LAST) pairs.
 * If the entire pool is somehow taken, a deterministic numeric suffix
 * guarantees the fallback still differs from every taken name.
 */
export function syntheticNameForSeed(input: {
  readonly seed: Seed;
  readonly takenNames?: ReadonlySet<string>;
}): string {
  const saltRng = createRng(`${input.seed}:names`);
  const firstSalt = saltRng.nextInt(0, 1000);
  const lastSalt = saltRng.nextInt(0, 1000);
  const attempts = FIRST_NAMES.length * LAST_NAMES.length;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const first =
      FIRST_NAMES[(firstSalt + Math.floor(attempt / LAST_NAMES.length)) % FIRST_NAMES.length] ??
      'Prospect';
    const last = LAST_NAMES[(lastSalt + attempt) % LAST_NAMES.length] ?? 'Prospect';
    const candidate = `${first} ${last}`;
    if (input.takenNames?.has(candidate) !== true) return candidate;
  }
  const first = FIRST_NAMES[firstSalt % FIRST_NAMES.length] ?? 'Prospect';
  const last = LAST_NAMES[lastSalt % LAST_NAMES.length] ?? 'Prospect';
  let suffix = 2;
  let candidate = `${first} ${last} ${String(suffix)}`;
  while (input.takenNames?.has(candidate) === true) {
    suffix += 1;
    candidate = `${first} ${last} ${String(suffix)}`;
  }
  return candidate;
}

const POSITION_BODY_RANGES: Readonly<
  Record<
    Position,
    { readonly height: readonly [number, number]; readonly weight: readonly [number, number] }
  >
> = {
  PG: { height: [71, 76], weight: [165, 205] },
  SG: { height: [73, 79], weight: [175, 220] },
  SF: { height: [76, 82], weight: [190, 235] },
  PF: { height: [78, 84], weight: [205, 255] },
  C: { height: [80, 88], weight: [220, 285] },
};

function bodyForPosition(
  primary: Position,
  rng: ReturnType<typeof createRng>,
): { heightInches: number; weightLbs: number } {
  const range = POSITION_BODY_RANGES[primary];
  const heightInches = range.height[0] + rng.nextInt(0, range.height[1] - range.height[0]);
  const weightSpread = range.weight[1] - range.weight[0];
  const weightLbs = range.weight[0] + rng.nextInt(0, weightSpread);
  return { heightInches, weightLbs };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampRating(value: number): number {
  return Math.round(clamp(value, 20, 99));
}

function buildRatings(input: {
  overall: number;
  primary: Position;
  seed: Seed;
}): SimulationRatings {
  const rng = createRng(`${input.seed}:ratings:${input.primary}`);
  const offsets = POSITION_RATING_OFFSETS[input.primary];
  const raw: Record<string, number> = {};
  for (const key of REQUIRED_RATING_KEYS) {
    const offset = offsets[key] ?? 0;
    const jitter = (rng.next() * 2 - 1) * 5;
    raw[key] = clampRating(input.overall + offset + jitter);
  }
  return raw as unknown as SimulationRatings;
}

function buildTendencies(input: {
  overall: number;
  primary: Position;
  ratings: SimulationRatings;
  seed: Seed;
}): SimulationTendencies {
  const rng = createRng(`${input.seed}:tendencies:${input.primary}`);
  const next: Record<string, number> = {};
  for (const [key, value] of Object.entries(SIMULATION_TENDENCIES)) {
    let adjusted = value;
    if (input.primary === 'C' || input.primary === 'PF') {
      if (key === 'postUpRate') adjusted += 10;
      if (key === 'rimFrequency') adjusted += 8;
      if (key === 'crashOffensiveGlassRate') adjusted += 8;
      if (key === 'threePointRate') adjusted -= 10;
      if (key === 'driveRate') adjusted -= 6;
    } else if (input.primary === 'PG' || input.primary === 'SG') {
      if (key === 'driveRate') adjusted += 8;
      if (key === 'pickAndRollBallHandlerRate') adjusted += 8;
      if (key === 'passRate') adjusted += 6;
      if (key === 'threePointRate') adjusted += 4;
      if (key === 'postUpRate') adjusted -= 8;
      if (key === 'crashOffensiveGlassRate') adjusted -= 5;
    } else {
      if (key === 'spotUpRate') adjusted += 6;
      if (key === 'threePointRate') adjusted += 4;
      if (key === 'cutRate') adjusted += 4;
      if (key === 'postUpRate') adjusted -= 2;
    }
    if (key === 'usageRate') {
      adjusted = 12 + (input.overall - 55) * 0.7;
    }
    adjusted += (rng.next() * 2 - 1) * 3;
    next[key] = round2(clamp(adjusted, 0, 100));
  }
  return next as unknown as SimulationTendencies;
}

function skillsOf(ratings: SimulationRatings) {
  return {
    shooting: clampRating(
      ratings.threePoint * 0.45 + ratings.midrange * 0.3 + ratings.freeThrow * 0.25,
    ),
    creation: clampRating(
      ratings.ballHandling * 0.4 + ratings.passing * 0.35 + ratings.offensiveIq * 0.25,
    ),
    defense: clampRating(
      (ratings.perimeterDefense + ratings.interiorDefense + ratings.defensiveIq) / 3,
    ),
    rebounding: clampRating((ratings.offensiveRebound + ratings.defensiveRebound) / 2),
    athleticism: clampRating((ratings.speed + ratings.strength + ratings.vertical) / 3),
  };
}

function buildHealthProfiles(input: { overall: number; primary: Position; seed: Seed }): {
  stamina: HotSeatPlayer['stamina'];
  durability: HotSeatPlayer['durability'];
} {
  const rng = createRng(`${input.seed}:health:${input.primary}`);
  const bigPenalty = input.primary === 'C' ? 4 : input.primary === 'PF' ? 2 : 0;
  const staminaRating = Math.round(
    clamp(56 + (input.overall - 60) * 0.4 - bigPenalty + (rng.next() * 2 - 1) * 8, 45, 95),
  );
  const durabilityRating = Math.round(
    clamp(58 + (input.overall - 60) * 0.25 - bigPenalty + (rng.next() * 2 - 1) * 14, 45, 95),
  );
  const historicalMpg = round1(
    clamp(14 + (input.overall - 60) * 0.5 - bigPenalty * 0.4 + (rng.next() * 2 - 1) * 4, 8, 38),
  );
  return {
    stamina: {
      rating: staminaRating,
      historicalMpg,
      derivationVersion: SEASON_STAMINA_VERSION,
    },
    durability: {
      rating: durabilityRating,
      derivationVersion: SEASON_DURABILITY_VERSION,
    },
  };
}

export interface SyntheticPlayerInput {
  readonly playerId: PlayerId;
  readonly playerVersionId: PlayerVersionId;
  readonly displayName: string;
  readonly teamId: HotSeatPlayer['teamId'];
  readonly age: number;
  readonly primaryPosition: Position;
  readonly playablePositions: readonly Position[];
  readonly overall: number;
  readonly seed: Seed;
  readonly trajectorySeed: Seed;
  readonly contract: HotSeatContract;
  readonly isRookie: boolean;
  readonly draftYear: number | null;
}

export function createSyntheticHotSeatPlayer(input: SyntheticPlayerInput): HotSeatPlayer {
  const playable = [...new Set([input.primaryPosition, ...input.playablePositions])].sort();
  const detailedRatings = buildRatings({
    overall: input.overall,
    primary: input.primaryPosition,
    seed: input.seed,
  });
  const tendencies = buildTendencies({
    overall: input.overall,
    primary: input.primaryPosition,
    ratings: detailedRatings,
    seed: input.seed,
  });
  const summary = progressionSummaryOf(detailedRatings, tendencies, playable);
  const overall = summary.overall;
  const { stamina, durability } = buildHealthProfiles({
    overall,
    primary: input.primaryPosition,
    seed: input.seed,
  });
  const headroom = input.age <= 21 ? 12 : input.age <= 24 ? 7 : input.age <= 27 ? 3 : 0;
  const potentialOverall = clamp(overall + headroom, overall, 99);
  const trajectory = assignProgressionTrajectory(input.trajectorySeed, input.playerId);
  const bodyRng = createRng(`${input.seed}:body`);
  const body = bodyForPosition(input.primaryPosition, bodyRng);
  const identity =
    input.draftYear === null
      ? undefined
      : buildProspectIdentity({
          primaryPosition: input.primaryPosition,
          skills: skillsOf(detailedRatings),
          detailedRatings,
          heightInches: body.heightInches,
          weightLbs: body.weightLbs,
          durabilityRating: durability.rating,
          staminaRating: stamina.rating,
          draftYear: input.draftYear,
          age: input.age,
          seed: input.seed,
        });
  return {
    playerId: input.playerId,
    playerVersionId: input.playerVersionId,
    displayName: input.displayName,
    teamId: input.teamId,
    age: input.age,
    positions: {
      primary: input.primaryPosition,
      secondary: playable.filter((position) => position !== input.primaryPosition).slice(0, 4),
      playable,
    },
    heightInches: body.heightInches,
    weightLbs: body.weightLbs,
    ...(identity === undefined ? {} : { identity }),
    summaryRatings: {
      overallRating: summary.overall,
      offenseRating: summary.offense,
      defenseRating: summary.defense,
    },
    detailedRatings,
    tendencies,
    stamina,
    durability,
    isRookie: input.isRookie,
    draftYear: input.draftYear,
    trajectory,
    peakOverall: overall,
    potentialOverall,
    starPatience: 70,
    contract: input.contract,
  };
}

export function createHotSeatProspect(input: {
  readonly draftYear: number;
  readonly index: number;
  readonly classSeed: Seed;
  readonly profileSeed: Seed;
}): HotSeatProspect {
  const rng = createRng(`${input.classSeed}:prospect:${String(input.index)}`);
  const positions: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const primaryPosition = positions[(input.index + rng.nextInt(0, 4)) % positions.length] ?? 'SF';
  const secondaryPool = (
    primaryPosition === 'C'
      ? ['PF']
      : primaryPosition === 'PF'
        ? ['C', 'SF']
        : primaryPosition === 'SF'
          ? ['PF', 'SG']
          : primaryPosition === 'SG'
            ? ['PG', 'SF']
            : ['SG']
  ) as Position[];
  const playable = [...new Set([primaryPosition, ...secondaryPool])].sort();
  const age = 19 + rng.nextInt(0, 4);
  const prospectId = `hs-${String(input.draftYear)}-p${String(input.index + 1).padStart(3, '0')}`;
  const displayName = prospectNameFor({
    index: input.index,
    classSeed: input.classSeed,
    draftYear: input.draftYear,
  });
  // Calibrated to match historical draft classes (~64-65 mean OVR) while
  // preserving lottery studs, generational outliers, mid-round steals, and busts.
  const baseBySlot =
    input.index === 0
      ? 77
      : input.index < 5
        ? 75 - input.index * 0.6
        : input.index < 14
          ? 71.5 - (input.index - 5) * 0.45
          : input.index < 30
            ? 66.5 - (input.index - 14) * 0.32
            : 60.5 - (input.index - 30) * 0.22;
  const surpriseRoll = rng.next();
  const surprise =
    input.index < 3 && surpriseRoll < 0.25
      ? rng.nextInt(3, 7)
      : input.index >= 18 && input.index < 50 && surpriseRoll < 0.09
        ? rng.nextInt(5, 9)
        : input.index >= 5 && input.index < 18 && surpriseRoll > 0.88
          ? -rng.nextInt(4, 7)
          : 0;
  const targetOverall = Math.round(
    clamp(baseBySlot + (rng.next() * 4 - 2) + surprise, 52, 86),
  );
  const builtRatings = buildRatings({
    overall: targetOverall,
    primary: primaryPosition,
    seed: input.profileSeed,
  });
  const tendencies = buildTendencies({
    overall: targetOverall,
    primary: primaryPosition,
    ratings: builtRatings,
    seed: input.profileSeed,
  });
  // Anchor the generated profile to its class-position target: position
  // offsets can otherwise drag the derived summary several points away
  // from the slot, weakening the correlation between draft position and
  // credible talent. Shifting every rating by the summary gap keeps the
  // profile shape while making the seeded target the true level.
  const builtSummary = progressionSummaryOf(builtRatings, tendencies, playable);
  const summaryGap = targetOverall - builtSummary.overall;
  const shiftedRaw: Record<string, number> = {};
  for (const key of REQUIRED_RATING_KEYS) {
    shiftedRaw[key] = clampRating(builtRatings[key] + summaryGap);
  }
  const detailedRatings = shiftedRaw as unknown as SimulationRatings;
  const summary = progressionSummaryOf(detailedRatings, tendencies, playable);
  const trueOverall = clamp(summary.overall, 40, 99);
  const floorSpread = 3 + rng.nextInt(0, 5);
  let ceilingSpread = 6 + rng.nextInt(0, 6);
  if (input.index < 5) ceilingSpread += 3;
  else if (input.index < 14) ceilingSpread += 2;
  else if (input.index < 30) ceilingSpread += 1;
  if (age <= 20) ceilingSpread += 1;
  ceilingSpread = clamp(ceilingSpread, 6, 16);
  const skills = skillsOf(detailedRatings);
  const { stamina, durability } = buildHealthProfiles({
    overall: trueOverall,
    primary: primaryPosition,
    seed: input.profileSeed,
  });
  const bodyRng = createRng(`${input.profileSeed}:body`);
  const { heightInches, weightLbs } = bodyForPosition(primaryPosition, bodyRng);
  const identity = buildProspectIdentity({
    primaryPosition,
    skills,
    detailedRatings,
    heightInches,
    weightLbs,
    durabilityRating: durability.rating,
    staminaRating: stamina.rating,
    draftYear: input.draftYear,
    age,
    seed: input.profileSeed,
  });
  return {
    prospectId,
    displayName,
    primaryPosition,
    playablePositions: playable,
    age,
    trueOverall,
    trueFloorOverall: clamp(trueOverall - floorSpread, 40, 99),
    trueCeilingOverall: clamp(trueOverall + ceilingSpread, 40, 99),
    skills,
    compArchetype: archetypeLabelFor(primaryPosition, skills),
    detailedRatings,
    tendencies,
    summaryRatings: {
      overallRating: trueOverall,
      offenseRating: summary.offense,
      defenseRating: summary.defense,
    },
    stamina,
    durability,
    heightInches,
    weightLbs,
    identity,
  };
}

export function hotSeatProspectCount(): number {
  return 60;
}

/**
 * Post-draft UDFA pool: synthetic prospects at indices just past the draft
 * board, under the same class/profile seeds the draft phase uses. Names
 * stay clear of the drafted class via the coprime name strides.
 */
export function createHotSeatUdfaProspects(input: {
  readonly draftYear: number;
  readonly classSeed: Seed;
  readonly runSeed: Seed;
  readonly count?: number;
  readonly profileSeedFor: (index: number) => Seed;
}): HotSeatProspect[] {
  const count = input.count ?? 15;
  return Array.from({ length: count }, (_, offset) => {
    const index = hotSeatProspectCount() + offset;
    return createHotSeatProspect({
      draftYear: input.draftYear,
      index,
      classSeed: input.classSeed,
      profileSeed: input.profileSeedFor(index),
    });
  });
}

export function sequencePlayablePositions(prospect: HotSeatProspect): Position[] {
  return [...prospect.playablePositions];
}
