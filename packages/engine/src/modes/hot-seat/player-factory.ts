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
] as const;
const LAST_NAMES = [
  'Adair',
  'Bell',
  'Cross',
  'Dawson',
  'Ellis',
  'Foster',
  'Grimes',
  'Hayes',
  'Ives',
  'Jasper',
  'Keller',
  'Lowe',
] as const;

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
    heightInches:
      input.primaryPosition === 'C'
        ? 82
        : input.primaryPosition === 'PF'
          ? 80
          : input.primaryPosition === 'SF'
            ? 78
            : 75,
    weightLbs: input.primaryPosition === 'C' ? 245 : input.primaryPosition === 'PF' ? 230 : 205,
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
  const displayName = `${FIRST_NAMES[Math.floor(input.index / LAST_NAMES.length) % FIRST_NAMES.length] ?? 'Prospect'} ${LAST_NAMES[input.index % LAST_NAMES.length] ?? String(input.index + 1)}`;
  const targetOverall = Math.round(clamp(82 - input.index * 0.45 + (rng.next() * 4 - 2), 52, 88));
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
    heightInches:
      primaryPosition === 'C'
        ? 83
        : primaryPosition === 'PF'
          ? 80
          : primaryPosition === 'SF'
            ? 78
            : 75,
    weightLbs: primaryPosition === 'C' ? 248 : primaryPosition === 'PF' ? 232 : 206,
  };
}

export function hotSeatProspectCount(): number {
  return 60;
}

export function sequencePlayablePositions(prospect: HotSeatProspect): Position[] {
  return [...prospect.playablePositions];
}
