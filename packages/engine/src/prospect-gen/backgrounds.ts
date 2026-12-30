import {
  OFFSEASON_MOTIVATION_TAGS,
  PROSPECT_CLASS_THEMES,
  PROSPECT_REGIONS,
  type BloodlineParent,
  type OffseasonMotivation,
  type Position,
  type ProspectClassStrengthTier,
  type ProspectClassTheme,
  type ProspectHiddenArc,
  type ProspectOriginPath,
  type ProspectRegion,
  type SimulationRatings,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import type { Rng } from '../sim/rng.ts';

export const ROLLABLE_ORIGIN_PATHS = [
  'one-and-done',
  'four-year-college',
  'overseas-pro',
  'prep-academy',
  'late-bloomer',
] as const satisfies readonly ProspectOriginPath[];

export type RatingKey = keyof SimulationRatings;
export type TendencyKey = keyof SimulationTendencies;

export interface OriginPathDefinition {
  readonly id: ProspectOriginPath;
  readonly label: string;
  readonly ageRange: readonly [number, number];
  readonly ratingDelta: Readonly<Partial<Record<RatingKey, number>>>;
  readonly tendencyDelta: Readonly<Partial<Record<TendencyKey, number>>>;
  readonly floorSpread: readonly [number, number];
  readonly ceilingSpread: readonly [number, number];
  readonly arcWeights: Readonly<Record<ProspectHiddenArc, number>>;
  readonly motivationWeights: Readonly<Record<OffseasonMotivation, number>>;
  readonly weight: number;
  readonly bioTemplates: readonly string[];
  readonly greenFlags: readonly string[];
  readonly redFlags: readonly string[];
}

const COMMON_GREEN_FLAGS: readonly string[] = [
  'First in the gym, last off the bus',
  'Coachable to a fault',
  'Film-room regular who asks the right questions',
  'Plays every possession like a tryout',
  'Teammates swear by his passes',
  'Never misses a treatment session',
  'Vocal leader in huddles',
  'Owns the rookie handbook before he owns a car',
  'Remembers every scout’s name and every rotation',
  'Stays after practice for free throws',
  'Shows up early to learn the playbook',
  'Takes charges like they’re personal',
  'Texts his old coach after every win',
  'Watches film with a notebook',
  'First to pick up a teammate after a bad miss',
  'Talks defense in his sleep',
  'Celebrates teammates louder than his own buckets',
  'Never met a scouting report he didn’t read',
];

const COMMON_RED_FLAGS: readonly string[] = [
  'Still chases every pump fake',
  'Free-throw routine is an adventure',
  'Will argue with a shot clock',
  'Loves a heat-check three too much',
  'Needs a nap after back-to-backs',
  'Refs know him by first name',
  'Celebrates before the ball goes in',
  'Locker room DJ with questionable taste',
  'Calls every coach “boss”',
  'Will try to dunk on five defenders',
  'Allergic to the rookie weight room',
  'Starts every story with “back home”',
  'Argues with the equipment manager',
  'Owns more headbands than suit jackets',
  'Sulks when the ball doesn’t swing his way',
  'Needs a map for the weak-side rotation',
  'Still learning how to spell “box out”',
  'Has a signature move and only one',
];

const ONE_AND_DONE_BIO_TEMPLATES: readonly string[] = [
  'A {height} {position} from {city} who bet on himself after one year at {origin}, bringing explosive tools and a jumper that is still arriving.',
  'Five-star hype out of {region} with {skill}, but the film says the reads and the wobble are real.',
  'One season at {origin} was enough to show {skill}; the rest of the scouting report is a bet on what comes next.',
  'A prep phenom turned one-and-done lottery bet, pairing {skill} with a first step that makes scouts forgive the rawness.',
];

const FOUR_YEAR_BIO_TEMPLATES: readonly string[] = [
  'Four years at {origin} turned a steady prospect into a {skill} problem who knows every late-clock answer.',
  'The anti-project: a {height} {position} from {city} who stayed four years, mastered the details, and will be ready the moment his number is called.',
  'A {origin} senior with {skill} and zero interest in highlight-reel shortcuts.',
  'Old-school polish from {city}: four years at {origin} sharpened the jumper, the feet, and the mouth that runs the defense.',
];

const OVERSEAS_BIO_TEMPLATES: readonly string[] = [
  'A pro since his teens in {origin}, a {height} {position} with {skill} and the calm of someone who has already played in front of hostile crowds.',
  'Came up in the {origin} academy system, where {skill} and reading the pick-and-roll are treated like a language.',
  'A {country} product forged in EuroLeague pressure, all angles and poise with a jumper that travels.',
  'Already a playoff veteran overseas, this {position} from {city} plays at a pace that makes everyone else look hurried.',
];

const PREP_BIO_TEMPLATES: readonly string[] = [
  'A {height} {position} who skipped the college route for {origin}, all limbs, bounce, and a highlight tape that makes scouts squint.',
  'The wildcard: prep-to-pro from {origin} with {skill}, a shaky jumper, and a ceiling that keeps talent evaluators up at night.',
  'An academy product from {city} whose {skill} screams lottery and whose rawness screams patience.',
  'A late-rising prep star out of {origin}, equal parts {skill} and mystery after a season of tape against uneven competition.',
];

const LATE_BLOOMER_BIO_TEMPLATES: readonly string[] = [
  'A former point guard who grew into a {height} {position}, keeping the handle and vision from his smaller days.',
  'A growth spurt turned this {city} sleeper into a {height} {position}; the chip on his shoulder came free of charge.',
  'Small-school standout from {origin} with {skill}, finally on the radar after a growth spurt nobody saw coming.',
  'A {height} {position} who learned the game as a guard before the height arrived — all craft, angles, and stubbornness.',
];

const BLOODLINE_BIO_TEMPLATES: readonly string[] = [
  'The {relation} of {parent}, carrying the family surname, the same {skill}, and every ounce of expectation that comes with it.',
  'A {height} {position} from {city} with {parent}’s {skill} and a name that will fill every gym he walks into.',
  'Bloodline story: {parent}’s {relation} shares the stance, the {skill}, and the pressure of a famous surname.',
  'Raised in a basketball family with {parent} in the gym every morning, this {position} inherited the {skill} and the spotlight.',
];

export const ORIGIN_PATH_DEFINITIONS: Readonly<Record<ProspectOriginPath, OriginPathDefinition>> = {
  'one-and-done': {
    id: 'one-and-done',
    label: 'One-and-Done Blue-Chip',
    ageRange: [18, 19],
    ratingDelta: {
      speed: 6,
      vertical: 8,
      strength: -3,
      insideScoring: 2,
      closeShot: 2,
      threePoint: -2,
      midrange: -4,
      freeThrow: -3,
      ballHandling: 3,
      passing: -1,
      offensiveIq: -6,
      defensiveIq: -6,
      perimeterDefense: -2,
      interiorDefense: -2,
      steal: 2,
      block: 1,
      offensiveRebound: -1,
      defensiveRebound: -1,
    },
    tendencyDelta: {
      usageRate: 3,
      driveRate: 4,
      transitionRate: 5,
      turnoverRate: 2,
      threePointRate: 1,
      freeThrowRate: 2,
      isolationRate: 2,
      pickAndRollBallHandlerRate: 1,
      passRate: -2,
      shortMidFrequency: -2,
      longMidFrequency: -2,
      cornerThreeFrequency: 1,
      aboveBreakThreeFrequency: 2,
      cutRate: 3,
      stealAttemptRate: 1,
      blockAttemptRate: 1,
      crashOffensiveGlassRate: -1,
      spotUpRate: -1,
    },
    floorSpread: [4, 8],
    ceilingSpread: [10, 18],
    arcWeights: {
      Prodigy: 24,
      Steady: 14,
      'Late Bloomer': 8,
      'Boom-or-Bust': 28,
      'Flash in the Pan': 16,
      'Ageless Ironman': 10,
    },
    motivationWeights: {
      'ring-chaser': 10,
      'bag-chaser': 30,
      'spotlight-seeker': 45,
      loyalist: 15,
    },
    weight: 26,
    bioTemplates: ONE_AND_DONE_BIO_TEMPLATES,
    greenFlags: ['Embraces the bright lights', 'Already texts pros for workout tips'],
    redFlags: [
      'Still growing into his frame and his jump shot',
      'One-and-done clock is already ticking',
    ],
  },
  'four-year-college': {
    id: 'four-year-college',
    label: '4-Year College Grinder',
    ageRange: [21, 23],
    ratingDelta: {
      offensiveIq: 6,
      defensiveIq: 5,
      threePoint: 4,
      midrange: 3,
      freeThrow: 4,
      closeShot: 2,
      passing: 3,
      ballHandling: 1,
      strength: 3,
      perimeterDefense: 4,
      interiorDefense: 2,
      steal: 2,
      block: 1,
      speed: -3,
      vertical: -3,
    },
    tendencyDelta: {
      passRate: 3,
      spotUpRate: 2,
      turnoverRate: -2,
      usageRate: -1,
      driveRate: -1,
      pickAndRollBallHandlerRate: 1,
      pickAndRollRollManRate: 1,
      postUpRate: 1,
      cutRate: 1,
      isolationRate: -1,
      transitionRate: -1,
      threePointRate: 2,
      cornerThreeFrequency: 1,
      aboveBreakThreeFrequency: 1,
      crashOffensiveGlassRate: 1,
    },
    floorSpread: [3, 5],
    ceilingSpread: [3, 8],
    arcWeights: {
      Prodigy: 6,
      Steady: 38,
      'Late Bloomer': 22,
      'Boom-or-Bust': 8,
      'Flash in the Pan': 6,
      'Ageless Ironman': 20,
    },
    motivationWeights: {
      'ring-chaser': 32,
      'bag-chaser': 18,
      'spotlight-seeker': 20,
      loyalist: 30,
    },
    weight: 28,
    bioTemplates: FOUR_YEAR_BIO_TEMPLATES,
    greenFlags: [
      'Knows the playbook better than some assistants',
      'Plays older than his birth certificate',
    ],
    redFlags: [
      'Low ceiling truthers will point at his age',
      'Has been “almost drafted” for two years',
    ],
  },
  'overseas-pro': {
    id: 'overseas-pro',
    label: 'Overseas Pro / EuroLeague Vet',
    ageRange: [20, 24],
    ratingDelta: {
      passing: 8,
      ballHandling: 4,
      offensiveIq: 7,
      defensiveIq: 4,
      midrange: 5,
      threePoint: 4,
      freeThrow: 5,
      closeShot: 1,
      insideScoring: -1,
      speed: -2,
      vertical: -4,
      perimeterDefense: 1,
      interiorDefense: 1,
      steal: 2,
      offensiveRebound: -1,
    },
    tendencyDelta: {
      passRate: 6,
      pickAndRollBallHandlerRate: 4,
      pickAndRollRollManRate: 1,
      spotUpRate: 2,
      isolationRate: -2,
      turnoverRate: -3,
      threePointRate: 2,
      shortMidFrequency: 1,
      longMidFrequency: 2,
      postUpRate: 1,
      driveRate: -1,
      foulRate: -0.4,
      cutRate: 1,
      transitionRate: -1,
      stealAttemptRate: 1,
    },
    floorSpread: [3, 6],
    ceilingSpread: [5, 11],
    arcWeights: {
      Prodigy: 10,
      Steady: 36,
      'Late Bloomer': 16,
      'Boom-or-Bust': 10,
      'Flash in the Pan': 8,
      'Ageless Ironman': 20,
    },
    motivationWeights: {
      'ring-chaser': 35,
      'bag-chaser': 25,
      'spotlight-seeker': 20,
      loyalist: 20,
    },
    weight: 22,
    bioTemplates: OVERSEAS_BIO_TEMPLATES,
    greenFlags: [
      'Speaks three languages and switches defenses like them',
      'Calls out coverages before the coach does',
    ],
    redFlags: [
      'European minutes already on the odometer',
      'Still adjusting to the longer NBA closeout',
    ],
  },
  'prep-academy': {
    id: 'prep-academy',
    label: 'Prep-to-Pro / Academy Wildcard',
    ageRange: [18, 19],
    ratingDelta: {
      speed: 5,
      vertical: 7,
      ballHandling: 4,
      strength: -6,
      offensiveIq: -8,
      defensiveIq: -8,
      freeThrow: -6,
      midrange: -5,
      threePoint: -3,
      closeShot: 2,
      insideScoring: 2,
      passing: -2,
      perimeterDefense: -2,
      interiorDefense: -2,
      steal: 1,
      block: 2,
    },
    tendencyDelta: {
      usageRate: 4,
      shotRate: 4,
      threePointRate: 2,
      driveRate: 5,
      transitionRate: 5,
      turnoverRate: 3,
      isolationRate: 3,
      foulRate: 0.5,
      freeThrowRate: 1,
      passRate: -3,
      spotUpRate: -1,
      cutRate: 2,
      stealAttemptRate: 1,
      blockAttemptRate: 1,
      crashOffensiveGlassRate: -2,
    },
    floorSpread: [6, 11],
    ceilingSpread: [12, 20],
    arcWeights: {
      Prodigy: 20,
      Steady: 6,
      'Late Bloomer': 14,
      'Boom-or-Bust': 36,
      'Flash in the Pan': 16,
      'Ageless Ironman': 8,
    },
    motivationWeights: {
      'ring-chaser': 8,
      'bag-chaser': 35,
      'spotlight-seeker': 42,
      loyalist: 15,
    },
    weight: 14,
    bioTemplates: PREP_BIO_TEMPLATES,
    greenFlags: [
      'Youngest player on the floor and loudest talker',
      'Treats every workout like a combine',
    ],
    redFlags: [
      'Highlights look better than the box score',
      'Has never had to guard a 30-year-old vet',
    ],
  },
  'late-bloomer': {
    id: 'late-bloomer',
    label: 'Late-Bloomer / Small-School Sleeper',
    ageRange: [19, 22],
    ratingDelta: {
      ballHandling: 4,
      passing: 4,
      threePoint: 3,
      defensiveIq: 3,
      strength: 4,
      vertical: 2,
      speed: 2,
      offensiveIq: -2,
      perimeterDefense: 1,
      block: 1,
      closeShot: 1,
      midrange: 1,
      freeThrow: 1,
    },
    tendencyDelta: {
      pickAndRollBallHandlerRate: 3,
      spotUpRate: 2,
      passRate: 2,
      driveRate: 2,
      cutRate: 2,
      crashOffensiveGlassRate: 2,
      turnoverRate: -1,
      threePointRate: 2,
      usageRate: 1,
      postUpRate: 1,
      isolationRate: -1,
    },
    floorSpread: [5, 8],
    ceilingSpread: [10, 16],
    arcWeights: {
      Prodigy: 6,
      Steady: 14,
      'Late Bloomer': 42,
      'Boom-or-Bust': 14,
      'Flash in the Pan': 6,
      'Ageless Ironman': 18,
    },
    motivationWeights: {
      'ring-chaser': 28,
      'bag-chaser': 20,
      'spotlight-seeker': 24,
      loyalist: 28,
    },
    weight: 10,
    bioTemplates: LATE_BLOOMER_BIO_TEMPLATES,
    greenFlags: [
      'Makes every coach look smart with his motor',
      'Turned a growth spurt into a daily habit',
    ],
    redFlags: [
      'Chip on his shoulder has its own zip code',
      'Still listed as “small-school” on half the boards',
    ],
  },
  bloodline: {
    id: 'bloodline',
    label: 'Second-Generation Bloodline',
    ageRange: [18, 21],
    ratingDelta: {},
    tendencyDelta: {},
    floorSpread: [4, 7],
    ceilingSpread: [8, 14],
    arcWeights: {
      Prodigy: 22,
      Steady: 26,
      'Late Bloomer': 14,
      'Boom-or-Bust': 14,
      'Flash in the Pan': 10,
      'Ageless Ironman': 14,
    },
    motivationWeights: {
      'ring-chaser': 30,
      'bag-chaser': 20,
      'spotlight-seeker': 30,
      loyalist: 20,
    },
    weight: 0,
    bioTemplates: BLOODLINE_BIO_TEMPLATES,
    greenFlags: ['Grew up around pro locker rooms', 'Knows exactly what the surname costs'],
    redFlags: [
      'Carries the surname like a backpack full of bricks',
      'Every gym brings out the “whose kid is that?” whispers',
    ],
  },
};

export const HIDDEN_ARCS: readonly ProspectHiddenArc[] = [
  'Prodigy',
  'Steady',
  'Late Bloomer',
  'Boom-or-Bust',
  'Flash in the Pan',
  'Ageless Ironman',
] as const;

export const BASE_REGION_WEIGHTS: Readonly<Record<ProspectRegion, number>> = {
  'us-south': 12,
  'us-east': 12,
  'us-midwest': 11,
  'us-west': 11,
  balkans: 7,
  france: 6,
  'west-africa': 7,
  'central-africa': 4,
  'spain-latam': 8,
  canada: 6,
  'australia-nz': 4,
  'baltic-nordic': 4,
  greece: 2,
  'east-asia': 2,
  'uk-europe': 4,
};

const BASE_POSITION_WEIGHTS: Readonly<Record<Position, number>> = {
  PG: 20,
  SG: 18,
  SF: 20,
  PF: 21,
  C: 21,
};

export const POSITIONS_ORDER: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

export interface ClassThemeDefinition {
  readonly id: ProspectClassTheme;
  readonly label: string;
  readonly weight: number;
  readonly strengthModifier: number;
  readonly strengthTier: ProspectClassStrengthTier;
  readonly unicornMultiplier: number;
  readonly bloodlineMultiplier: number;
  readonly positionWeights: Readonly<Record<Position, number>>;
  readonly regionWeights: Readonly<Record<ProspectRegion, number>>;
  readonly originMultipliers: Readonly<Partial<Record<ProspectOriginPath, number>>>;
  readonly heightBumpInches: number;
  readonly ratingDelta: Readonly<Partial<Record<RatingKey, number>>>;
  readonly tendencyDelta: Readonly<Partial<Record<TendencyKey, number>>>;
}

export const CLASS_THEME_DEFINITIONS: Readonly<Record<ProspectClassTheme, ClassThemeDefinition>> = {
  standard: {
    id: 'standard',
    label: 'Standard Class',
    weight: 34,
    strengthModifier: 0,
    strengthTier: 'average',
    unicornMultiplier: 1,
    bloodlineMultiplier: 1,
    positionWeights: BASE_POSITION_WEIGHTS,
    regionWeights: BASE_REGION_WEIGHTS,
    originMultipliers: {},
    heightBumpInches: 0,
    ratingDelta: {},
    tendencyDelta: {},
  },
  'golden-generation': {
    id: 'golden-generation',
    label: 'Golden Generation',
    weight: 10,
    strengthModifier: 4,
    strengthTier: 'strong',
    unicornMultiplier: 2.5,
    bloodlineMultiplier: 1.3,
    positionWeights: BASE_POSITION_WEIGHTS,
    regionWeights: BASE_REGION_WEIGHTS,
    originMultipliers: {},
    heightBumpInches: 0,
    ratingDelta: { threePoint: 2, offensiveIq: 2, defensiveIq: 1 },
    tendencyDelta: { passRate: 1, spotUpRate: 1 },
  },
  'land-of-the-giants': {
    id: 'land-of-the-giants',
    label: 'Land of the Giants',
    weight: 12,
    strengthModifier: 1,
    strengthTier: 'average',
    unicornMultiplier: 1.2,
    bloodlineMultiplier: 1,
    positionWeights: { PG: 13, SG: 14, SF: 20, PF: 25, C: 28 },
    regionWeights: BASE_REGION_WEIGHTS,
    originMultipliers: {},
    heightBumpInches: 2,
    ratingDelta: {
      strength: 3,
      interiorDefense: 2,
      block: 2,
      defensiveRebound: 2,
      speed: -1,
      ballHandling: -1,
      threePoint: -1,
    },
    tendencyDelta: {
      postUpRate: 3,
      rimFrequency: 3,
      crashOffensiveGlassRate: 3,
      threePointRate: -2,
    },
  },
  'international-wave': {
    id: 'international-wave',
    label: 'International Wave',
    weight: 13,
    strengthModifier: 2,
    strengthTier: 'average',
    unicornMultiplier: 1.2,
    bloodlineMultiplier: 1.1,
    positionWeights: BASE_POSITION_WEIGHTS,
    regionWeights: {
      'us-south': 7,
      'us-east': 7,
      'us-midwest': 6,
      'us-west': 6,
      balkans: 12,
      france: 10,
      'west-africa': 11,
      'central-africa': 7,
      'spain-latam': 12,
      canada: 5,
      'australia-nz': 6,
      'baltic-nordic': 7,
      greece: 4,
      'east-asia': 4,
      'uk-europe': 6,
    },
    originMultipliers: {
      'one-and-done': 0.8,
      'four-year-college': 0.9,
      'overseas-pro': 2.2,
      'prep-academy': 0.8,
      'late-bloomer': 0.9,
    },
    heightBumpInches: 0,
    ratingDelta: { passing: 1, offensiveIq: 1 },
    tendencyDelta: { passRate: 1 },
  },
  'guard-factory': {
    id: 'guard-factory',
    label: 'Guard Factory',
    weight: 12,
    strengthModifier: 1,
    strengthTier: 'average',
    unicornMultiplier: 1.1,
    bloodlineMultiplier: 1,
    positionWeights: { PG: 30, SG: 30, SF: 17, PF: 13, C: 10 },
    regionWeights: BASE_REGION_WEIGHTS,
    originMultipliers: { 'one-and-done': 1.2, 'prep-academy': 1.1 },
    heightBumpInches: 0,
    ratingDelta: { ballHandling: 3, passing: 2, threePoint: 2, speed: 2 },
    tendencyDelta: {
      driveRate: 3,
      pickAndRollBallHandlerRate: 3,
      threePointRate: 2,
      postUpRate: -2,
    },
  },
  'defensive-slugfest': {
    id: 'defensive-slugfest',
    label: 'Defensive Slugfest',
    weight: 8,
    strengthModifier: 0,
    strengthTier: 'average',
    unicornMultiplier: 0.8,
    bloodlineMultiplier: 1,
    positionWeights: BASE_POSITION_WEIGHTS,
    regionWeights: BASE_REGION_WEIGHTS,
    originMultipliers: { 'four-year-college': 1.3, 'prep-academy': 0.9 },
    heightBumpInches: 0,
    ratingDelta: {
      perimeterDefense: 4,
      interiorDefense: 4,
      defensiveIq: 4,
      steal: 3,
      block: 3,
      offensiveIq: -2,
      threePoint: -3,
      midrange: -2,
      freeThrow: -2,
      closeShot: -1,
    },
    tendencyDelta: {
      stealAttemptRate: 4,
      blockAttemptRate: 4,
      foulRate: 0.5,
      threePointRate: -3,
    },
  },
  'weak-raw-class': {
    id: 'weak-raw-class',
    label: 'Weak / Raw Class',
    weight: 11,
    strengthModifier: -5,
    strengthTier: 'raw',
    unicornMultiplier: 0.25,
    bloodlineMultiplier: 0.7,
    positionWeights: BASE_POSITION_WEIGHTS,
    regionWeights: BASE_REGION_WEIGHTS,
    originMultipliers: {
      'one-and-done': 1.3,
      'prep-academy': 1.5,
      'four-year-college': 0.8,
      'overseas-pro': 0.8,
    },
    heightBumpInches: 0,
    ratingDelta: { offensiveIq: -2, defensiveIq: -2, freeThrow: -2, midrange: -1 },
    tendencyDelta: { turnoverRate: 1 },
  },
};

export interface BloodlineTraitDefinition {
  readonly id: string;
  readonly label: string;
  readonly keywords: readonly string[];
  readonly ratingDelta: Readonly<Partial<Record<RatingKey, number>>>;
  readonly tendencyDelta: Readonly<Partial<Record<TendencyKey, number>>>;
  readonly bioSkillPhrase: string;
}

export const BLOODLINE_TRAITS: readonly BloodlineTraitDefinition[] = [
  {
    id: 'shooting',
    label: 'silky shooting touch',
    keywords: ['shoot', 'shot', 'sniper', 'touch', 'three', 'jumper'],
    ratingDelta: { threePoint: 9, midrange: 7, freeThrow: 7 },
    tendencyDelta: { threePointRate: 4, spotUpRate: 3 },
    bioSkillPhrase: 'silky shooting touch',
  },
  {
    id: 'passing',
    label: 'uncanny court vision',
    keywords: ['pass', 'vision', 'playmak', 'point', 'floor general'],
    ratingDelta: { passing: 10, ballHandling: 6, offensiveIq: 7 },
    tendencyDelta: { passRate: 6, pickAndRollBallHandlerRate: 4 },
    bioSkillPhrase: 'uncanny court vision',
  },
  {
    id: 'defense',
    label: 'junkyard defensive instincts',
    keywords: ['defen', 'stop', 'block', 'rim', 'steal', 'lockdown'],
    ratingDelta: {
      perimeterDefense: 7,
      interiorDefense: 7,
      defensiveIq: 8,
      steal: 5,
      block: 5,
    },
    tendencyDelta: { stealAttemptRate: 4, blockAttemptRate: 4 },
    bioSkillPhrase: 'junkyard defensive instincts',
  },
  {
    id: 'rebounding',
    label: 'relentless rebounding motor',
    keywords: ['rebound', 'glass', 'board', 'motor'],
    ratingDelta: { offensiveRebound: 9, defensiveRebound: 9, strength: 6 },
    tendencyDelta: { crashOffensiveGlassRate: 6 },
    bioSkillPhrase: 'relentless motor on the glass',
  },
  {
    id: 'athleticism',
    label: 'jaw-dropping open-floor burst',
    keywords: ['athlet', 'burst', 'leap', 'vertical', 'speed', 'runner', 'bounce'],
    ratingDelta: { speed: 8, vertical: 9, strength: 3 },
    tendencyDelta: { transitionRate: 6, driveRate: 4 },
    bioSkillPhrase: 'jaw-dropping open-floor burst',
  },
  {
    id: 'iq',
    label: 'preternatural basketball IQ',
    keywords: ['iq', 'instinct', 'feel', 'craft', 'poise', 'vision'],
    ratingDelta: { offensiveIq: 9, defensiveIq: 8, passing: 5 },
    tendencyDelta: { passRate: 3, turnoverRate: -3 },
    bioSkillPhrase: 'preternatural basketball IQ',
  },
];

export const COLLEGE_PROGRAMS: readonly string[] = [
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
  'Villanova',
  'Syracuse',
  'Memphis',
  'USC',
  'Oregon',
  'Alabama',
  'Virginia',
  'Michigan State',
  'Ohio State',
  'Georgia',
  'Illinois',
  'Marquette',
  'Creighton',
  'BYU',
  'NC State',
  'Wake Forest',
  'Miami',
  'Missouri',
  'Oklahoma',
  'Texas Tech',
  'TCU',
  'West Virginia',
  'Xavier',
  'Dayton',
  'San Diego State',
  'Saint Mary’s',
  'UAB',
];

export const OVERSEAS_CLUBS: readonly string[] = [
  'Real Madrid',
  'Barcelona',
  'Baskonia',
  'Valencia Basket',
  'Fenerbahçe',
  'Anadolu Efes',
  'Panathinaikos',
  'Olympiacos',
  'Crvena Zvezda',
  'Partizan',
  'ASVEL',
  'Monaco',
  'Bayern Munich',
  'Alba Berlin',
  'Žalgiris',
  'Rytas',
  'Virtus Bologna',
  'Olimpia Milano',
  'Maccabi Tel Aviv',
  'Sydney Kings',
  'Melbourne United',
  'Perth Wildcats',
  'New Zealand Breakers',
  'Gran Canaria',
  'SIG Strasbourg',
];

export const PREP_PROGRAMS: readonly string[] = [
  'Montverde Academy',
  'IMG Academy',
  'Link Academy',
  'Overtime Elite',
  'G League Ignite',
  'Wasatch Academy',
  'Sierra Canyon',
  'Prolific Prep',
  'La Lumiere',
  'Brewster Academy',
  'Sunrise Christian',
  'Dream City Christian',
  'Arizona Compass Prep',
  'Long Island Lutheran',
  'Paul VI',
];

export const SMALL_SCHOOLS: readonly string[] = [
  'Belmont',
  'Murray State',
  'Davidson',
  'Drake',
  'Northern Iowa',
  'Furman',
  'Chattanooga',
  'UC Santa Barbara',
  'Loyola Chicago',
  'Southern Illinois',
  'Buffalo',
  'Akron',
  'Kent State',
  'UNC Greensboro',
  'High Point',
  'Lipscomb',
  'Liberty',
  'Grand Canyon',
  'Oakland',
  'Wright State',
  'Vermont',
  'Colgate',
  'Towson',
  'UNC Wilmington',
  'Hofstra',
  'Iona',
  'Rider',
  'Fairfield',
  'Sam Houston',
  'Stephen F. Austin',
  'McNeese',
  'Jacksonville State',
];

export const MOCK_BLOODLINE_ARCHIVE: readonly BloodlineParent[] = [
  {
    parentId: 'legend-001',
    displayName: 'Andre Beaumont',
    surname: 'Beaumont',
    region: 'us-south',
    regionBucket: 'north-american',
    primaryPosition: 'SF',
    signatureTrait: 'silky shooting touch',
    eraLabel: '2010s',
    familyPoolTag: 'na-w-01',
    portraitId: null,
  },
  {
    parentId: 'legend-002',
    displayName: 'Kofi Mensah',
    surname: 'Mensah',
    region: 'west-africa',
    regionBucket: 'african',
    primaryPosition: 'PG',
    signatureTrait: 'uncanny court vision',
    eraLabel: '2010s',
    familyPoolTag: 'af-g-01',
    portraitId: null,
  },
  {
    parentId: 'legend-003',
    displayName: 'Nikola Radonjić',
    surname: 'Radonjić',
    region: 'balkans',
    regionBucket: 'mediterranean',
    primaryPosition: 'C',
    signatureTrait: 'relentless rebounding motor',
    eraLabel: '2000s',
    familyPoolTag: 'med-b-01',
    portraitId: null,
  },
  {
    parentId: 'legend-004',
    displayName: 'Émile Charlier',
    surname: 'Charlier',
    region: 'france',
    regionBucket: 'european',
    primaryPosition: 'SG',
    signatureTrait: 'silky shooting touch',
    eraLabel: '2010s',
    familyPoolTag: 'eu-g-01',
    portraitId: null,
  },
  {
    parentId: 'legend-005',
    displayName: 'Mateo Salazar',
    surname: 'Salazar',
    region: 'spain-latam',
    regionBucket: 'latino',
    primaryPosition: 'PF',
    signatureTrait: 'preternatural basketball IQ',
    eraLabel: '2000s',
    familyPoolTag: 'lat-w-01',
    portraitId: null,
  },
  {
    parentId: 'legend-006',
    displayName: 'Jalen Whitfield',
    surname: 'Whitfield',
    region: 'us-east',
    regionBucket: 'north-american',
    primaryPosition: 'PG',
    signatureTrait: 'jaw-dropping open-floor burst',
    eraLabel: '2010s',
    familyPoolTag: 'na-g-01',
    portraitId: null,
  },
  {
    parentId: 'legend-007',
    displayName: 'Dario Kovačić',
    surname: 'Kovačić',
    region: 'balkans',
    regionBucket: 'mediterranean',
    primaryPosition: 'PF',
    signatureTrait: 'junkyard defensive instincts',
    eraLabel: '2010s',
    familyPoolTag: 'med-w-01',
    portraitId: null,
  },
  {
    parentId: 'legend-008',
    displayName: 'Tunde Adebayo',
    surname: 'Adebayo',
    region: 'west-africa',
    regionBucket: 'african',
    primaryPosition: 'C',
    signatureTrait: 'junkyard defensive instincts',
    eraLabel: '2000s',
    familyPoolTag: 'af-b-01',
    portraitId: null,
  },
  {
    parentId: 'legend-009',
    displayName: 'Cameron Brooks',
    surname: 'Brooks',
    region: 'us-midwest',
    regionBucket: 'north-american',
    primaryPosition: 'SF',
    signatureTrait: 'junkyard defensive instincts',
    eraLabel: '2010s',
    familyPoolTag: 'na-w-01',
    portraitId: null,
  },
  {
    parentId: 'legend-010',
    displayName: 'Hiroshi Tanaka',
    surname: 'Tanaka',
    region: 'east-asia',
    regionBucket: 'east-asian',
    primaryPosition: 'PG',
    signatureTrait: 'silky shooting touch',
    eraLabel: '2010s',
    familyPoolTag: 'ea-g-01',
    portraitId: null,
  },
  {
    parentId: 'legend-011',
    displayName: 'Liam MacKenzie',
    surname: 'MacKenzie',
    region: 'canada',
    regionBucket: 'north-american',
    primaryPosition: 'SG',
    signatureTrait: 'uncanny court vision',
    eraLabel: '2010s',
    familyPoolTag: 'na-g-01',
    portraitId: null,
  },
  {
    parentId: 'legend-012',
    displayName: 'Tane Ngata',
    surname: 'Ngata',
    region: 'australia-nz',
    regionBucket: 'pacific-islander',
    primaryPosition: 'C',
    signatureTrait: 'jaw-dropping open-floor burst',
    eraLabel: '2010s',
    familyPoolTag: 'pi-b-01',
    portraitId: null,
  },
  {
    parentId: 'legend-013',
    displayName: 'Lukas Bergström',
    surname: 'Bergström',
    region: 'baltic-nordic',
    regionBucket: 'european',
    primaryPosition: 'SG',
    signatureTrait: 'silky shooting touch',
    eraLabel: '2000s',
    familyPoolTag: 'eu-g-01',
    portraitId: null,
  },
  {
    parentId: 'legend-014',
    displayName: 'Kostas Papadopoulos',
    surname: 'Papadopoulos',
    region: 'greece',
    regionBucket: 'mediterranean',
    primaryPosition: 'C',
    signatureTrait: 'preternatural basketball IQ',
    eraLabel: '2000s',
    familyPoolTag: 'med-b-01',
    portraitId: null,
  },
  {
    parentId: 'legend-015',
    displayName: 'Jean-Luc Mbala',
    surname: 'Mbala',
    region: 'central-africa',
    regionBucket: 'african',
    primaryPosition: 'SF',
    signatureTrait: 'relentless rebounding motor',
    eraLabel: '2010s',
    familyPoolTag: 'af-w-01',
    portraitId: null,
  },
  {
    parentId: 'legend-016',
    displayName: 'Jordan Mercer',
    surname: 'Mercer',
    region: 'us-west',
    regionBucket: 'north-american',
    primaryPosition: 'SG',
    signatureTrait: 'jaw-dropping open-floor burst',
    eraLabel: '2010s',
    familyPoolTag: 'na-g-01',
    portraitId: null,
  },
];

export function chooseClassTheme(rng: Rng): ProspectClassTheme {
  const weights = PROSPECT_CLASS_THEMES.map((theme) => CLASS_THEME_DEFINITIONS[theme].weight);
  return rng.weightedPick(PROSPECT_CLASS_THEMES, weights);
}

export function chooseRegion(rng: Rng, theme: ProspectClassTheme): ProspectRegion {
  const weights = PROSPECT_REGIONS.map(
    (region) => CLASS_THEME_DEFINITIONS[theme].regionWeights[region],
  );
  return rng.weightedPick(PROSPECT_REGIONS, weights);
}

export function choosePosition(rng: Rng, theme: ProspectClassTheme): Position {
  const weights = POSITIONS_ORDER.map(
    (position) => CLASS_THEME_DEFINITIONS[theme].positionWeights[position],
  );
  return rng.weightedPick(POSITIONS_ORDER, weights);
}

export function chooseOriginPath(rng: Rng, theme: ProspectClassTheme): ProspectOriginPath {
  const multipliers = CLASS_THEME_DEFINITIONS[theme].originMultipliers;
  const weights = ROLLABLE_ORIGIN_PATHS.map(
    (path) => ORIGIN_PATH_DEFINITIONS[path].weight * (multipliers[path] ?? 1),
  );
  return rng.weightedPick(ROLLABLE_ORIGIN_PATHS, weights);
}

export function chooseHiddenArc(
  rng: Rng,
  path: ProspectOriginPath,
  isUnicorn: boolean,
): ProspectHiddenArc {
  const weights = HIDDEN_ARCS.map((arc) => {
    const base = ORIGIN_PATH_DEFINITIONS[path].arcWeights[arc];
    if (isUnicorn) {
      if (arc === 'Prodigy') return base + 60;
      if (arc === 'Ageless Ironman') return base + 10;
      if (arc === 'Flash in the Pan' || arc === 'Boom-or-Bust') return base * 0.25;
    }
    return base;
  });
  return rng.weightedPick(HIDDEN_ARCS, weights);
}

export function chooseMotivation(rng: Rng, path: ProspectOriginPath): OffseasonMotivation {
  const weights = OFFSEASON_MOTIVATION_TAGS.map(
    (tag) => ORIGIN_PATH_DEFINITIONS[path].motivationWeights[tag],
  );
  return rng.weightedPick(OFFSEASON_MOTIVATION_TAGS, weights);
}

export function chooseGreenFlag(rng: Rng, path: ProspectOriginPath): string {
  const pool = [...COMMON_GREEN_FLAGS, ...ORIGIN_PATH_DEFINITIONS[path].greenFlags];
  return rng.pick(pool);
}

export function chooseRedFlag(rng: Rng, path: ProspectOriginPath): string {
  const pool = [...COMMON_RED_FLAGS, ...ORIGIN_PATH_DEFINITIONS[path].redFlags];
  return rng.pick(pool);
}

export function bloodlineTraitFor(signatureTrait: string): BloodlineTraitDefinition {
  const normalized = signatureTrait.toLowerCase();
  for (const trait of BLOODLINE_TRAITS) {
    if (trait.keywords.some((keyword) => normalized.includes(keyword))) {
      return trait;
    }
  }
  return BLOODLINE_TRAITS[BLOODLINE_TRAITS.length - 1] as BloodlineTraitDefinition;
}

export function chooseOriginDetail(input: {
  readonly rng: Rng;
  readonly path: ProspectOriginPath;
  readonly region: ProspectRegion;
  readonly city: string;
  readonly parentName?: string;
  readonly relationLabel?: string;
}): string {
  const { rng, path } = input;
  switch (path) {
    case 'one-and-done':
      return `One-and-Done · ${rng.pick(COLLEGE_PROGRAMS)}`;
    case 'four-year-college':
      return `Four-Year College · ${rng.pick(COLLEGE_PROGRAMS)}`;
    case 'overseas-pro':
      return `Overseas Pro · ${rng.pick(OVERSEAS_CLUBS)}`;
    case 'prep-academy':
      return `Prep Academy · ${rng.pick(PREP_PROGRAMS)}`;
    case 'late-bloomer': {
      const roll = rng.next();
      if (roll < 0.55) return `Small-School Sleeper · ${rng.pick(SMALL_SCHOOLS)}`;
      if (roll < 0.8) return `Growth Spurt · ${input.city}`;
      return `JuCo Late Bloomer · ${rng.pick(SMALL_SCHOOLS)}`;
    }
    case 'bloodline':
      return `Bloodline · ${input.parentName ?? 'Retired Star'} (${input.relationLabel ?? 'legacy'})`;
  }
}

export function relationLabel(relation: 'son' | 'nephew' | 'younger-brother' | 'cousin'): string {
  switch (relation) {
    case 'son':
      return 'son';
    case 'nephew':
      return 'nephew';
    case 'younger-brother':
      return 'younger brother';
    case 'cousin':
      return 'cousin';
  }
}

export const PRIMARY_SKILL_PHRASES: Readonly<Record<RatingKey, string>> = {
  insideScoring: 'soft touch around the rim',
  closeShot: 'crafty finishing package',
  midrange: 'stop-and-pop midrange game',
  threePoint: 'silky jump shot',
  freeThrow: 'automatic free-throw stroke',
  ballHandling: 'tight handle',
  passing: 'open-floor playmaking',
  offensiveIq: 'crafty footwork and feel',
  offensiveRebound: 'second-chance motor',
  defensiveRebound: 'clean hands on the glass',
  perimeterDefense: 'lockdown perimeter defense',
  interiorDefense: 'wall-like interior defense',
  steal: 'pest-like ball pressure',
  block: 'rim-protecting timing',
  defensiveIq: 'quarterbacking the defense',
  speed: 'blurring open-floor speed',
  strength: 'grown-man strength',
  vertical: 'explosive leaping',
};
