import {
  APPEARANCE_BODY_IDS,
  APPEARANCE_EAR_IDS,
  APPEARANCE_EYE_IDS,
  APPEARANCE_EYEBROW_IDS,
  APPEARANCE_HAIR_COLORS,
  APPEARANCE_HAIR_IDS,
  APPEARANCE_HEAD_IDS,
  APPEARANCE_JERSEY_IDS,
  APPEARANCE_MISC_LINE_IDS,
  APPEARANCE_MOUTH_IDS,
  APPEARANCE_NOSE_IDS,
  APPEARANCE_SKIN_TONE_PALETTES,
  APPEARANCE_SKIN_WEIGHTS_BY_HERITAGE,
  NEUTRAL_JERSEY_COLORS,
  appearanceCompatibilityIssues,
  appearanceSimilarity,
  isSameAppearance,
  playerAppearanceConfigSchema,
  type AppearanceAccessoryId,
  type AppearanceBodyId,
  type AppearanceFacialHairId,
  type AppearanceGlassesId,
  type AppearanceHairColorKey,
  type AppearanceHairId,
  type AppearanceHeadId,
  type AppearanceMiscLineId,
  type AppearanceMouthId,
  type AppearanceNoseId,
  type AppearanceSkinToneBucket,
  type PlayerAppearanceConfig,
  type Position,
  type PortraitBuildVibe,
  type PortraitRegionBucket,
} from '@hoop-rush/data-contracts';
import { createRng, type Rng } from '../sim/rng.ts';
import { buildTagFor, seededRngSeed } from './util.ts';

/**
 * Deterministic Faces.js appearance generation for generated players.
 * Faces.js's own `generate()` uses `Math.random`; this generator owns
 * the seed instead, drawing from curated basketball pools weighted by
 * heritage, age, and build so every face is natural-looking, unique
 * enough to recognize at thumbnail size, and reproducible from the
 * run seed. The emitted config is the permanent saved identity.
 */

export const APPEARANCE_SIMILARITY_THRESHOLDS = {
  /** Same incoming draft class: reroll lookalikes aggressively. */
  draftClass: 0.85,
  /** Initial league construction. */
  initialRoster: 0.8,
  /** Anywhere else in the active league. Identical faces always reroll. */
  league: 0.95,
} as const;

export interface AppearanceHints {
  skinColor?: string;
  hairId?: AppearanceHairId;
  hairColor?: string;
  facialHairId?: AppearanceFacialHairId;
  headId?: AppearanceHeadId;
  glassesId?: AppearanceGlassesId;
  accessoriesId?: AppearanceAccessoryId;
}

export interface GeneratePlayerAppearanceInput {
  readonly seed: string;
  readonly age?: number;
  readonly heritageBucket?: PortraitRegionBucket;
  readonly heightInches?: number | null;
  readonly primaryPosition?: Position;
  readonly buildVibe?: PortraitBuildVibe;
  readonly teamColors?: readonly [string, string, string];
  readonly hints?: AppearanceHints;
}

const HAIR_WEIGHTS: Readonly<Partial<Record<AppearanceHairId, number>>> = {
  'short-fade': 16,
  'crop-fade': 10,
  'crop-fade2': 6,
  crop: 8,
  short: 10,
  short2: 6,
  short3: 8,
  curlyFade1: 8,
  curlyFade2: 6,
  curly: 6,
  curly2: 4,
  curly3: 3,
  afro: 3,
  afro2: 2,
  bald: 5,
  'short-bald': 4,
  cornrows: 3,
  dreads: 3,
  blowoutFade: 4,
  'tall-fade': 3,
  'fauxhawk-fade': 3,
  'faux-hawk': 2,
  'messy-short': 4,
  messy: 3,
  parted: 4,
  'middle-part': 2,
  hair: 3,
  high: 2,
  juice: 2,
  spike: 2,
  spike2: 1,
  spike3: 1,
  spike4: 1,
  longHair: 1,
  shaggy1: 1,
  shaggy2: 1,
  shortBangs: 1,
  'short-fade-2': 5,
};

const HAIR_HERITAGE_MULTIPLIERS: Readonly<Record<PortraitRegionBucket, Readonly<Partial<Record<AppearanceHairId, number>>>>> = {
  'north-american': {},
  african: { afro: 3, afro2: 2.5, dreads: 3, cornrows: 3, curlyFade1: 2, curlyFade2: 2, blowoutFade: 2, bald: 1.5, curly: 1.5 },
  european: { parted: 2, 'messy-short': 2, afro: 0.2, afro2: 0.2, dreads: 0.2, cornrows: 0.3, 'tall-fade': 0.5 },
  mediterranean: { curly: 1.5, curly2: 1.5, short3: 1.5, parted: 1.3 },
  latino: { curlyFade1: 2, curlyFade2: 1.8, blowoutFade: 2, 'short-fade': 1.3 },
  'east-asian': { crop: 2, short: 1.5, 'messy-short': 1.4, curly: 0.4, curly2: 0.4, dreads: 0.2, afro: 0.3 },
  'pacific-islander': { curly: 2, curly2: 1.6, dreads: 2, longHair: 2, afro: 1.4 },
};

function hairColorKeyFor(rng: Rng, skinBucket: AppearanceSkinToneBucket, age: number): AppearanceHairColorKey {
  const entries: [AppearanceHairColorKey, number][] = [
    ['black', 42],
    ['dark-brown', 26],
    ['brown', 16],
    ['dirty-blonde', 7],
    ['blonde', 4],
    ['red', 2],
  ];
  const adjust = (key: AppearanceHairColorKey, factor: number) => {
    const entry = entries.find(([candidate]) => candidate === key);
    if (entry !== undefined) entry[1] *= factor;
  };
  if (skinBucket === 'light') {
    adjust('blonde', 2.1);
    adjust('dirty-blonde', 1.6);
    adjust('red', 1.6);
  } else if (skinBucket === 'medium') {
    adjust('blonde', 1.2);
    adjust('dirty-blonde', 1.3);
  } else if (skinBucket === 'tan') {
    adjust('blonde', 0.55);
    adjust('brown', 1.2);
  } else if (skinBucket === 'brown') {
    adjust('blonde', 0.3);
    adjust('dirty-blonde', 0.5);
    adjust('red', 0.5);
    adjust('black', 1.25);
  } else {
    adjust('blonde', 0.12);
    adjust('dirty-blonde', 0.25);
    adjust('red', 0.3);
    adjust('black', 1.4);
  }
  if (age >= 36) entries.push(['gray', 13], ['white', 3]);
  else if (age >= 30) entries.push(['gray', 5], ['white', 0.8]);
  else if (age >= 27) entries.push(['gray', 1.6]);
  return rng.weightedPick(
    entries.map(([key]) => key),
    entries.map(([, weight]) => weight),
  );
}

function facialHairForAge(rng: Rng, age: number): AppearanceFacialHairId {
  const table: readonly [AppearanceFacialHairId, number][] =
    age <= 19
      ? [
          ['none', 62],
          ['mustache-thin', 12],
          ['mustache1', 8],
          ['goatee-thin', 10],
          ['logan', 8],
        ]
      : age <= 23
        ? [
            ['none', 40],
            ['chin-strap', 8],
            ['goatee-thin', 10],
            ['goatee1', 10],
            ['logan', 10],
            ['soul', 6],
            ['mustache1', 8],
            ['beard1', 8],
          ]
        : age <= 28
          ? [
              ['none', 26],
              ['chin-strap', 10],
              ['goatee1', 12],
              ['beard1', 12],
              ['beard2', 8],
              ['logan', 10],
              ['fullgoatee', 8],
              ['soul-stache', 5],
              ['muttonGoatee1', 5],
              ['sideburns1', 4],
            ]
          : [
              ['none', 18],
              ['beard1', 12],
              ['beard2', 10],
              ['beard-point', 8],
              ['fullgoatee', 10],
              ['chin-strap', 10],
              ['goatee1', 8],
              ['mutton', 6],
              ['neckbeard', 3],
              ['beard3', 5],
              ['wilt', 2],
              ['logan', 8],
            ];
  return rng.weightedPick(
    table.map(([id]) => id),
    table.map(([, weight]) => weight),
  );
}

function weightedFromWeights<T extends string>(rng: Rng, weights: Readonly<Partial<Record<T, number>>>, fallback: readonly T[]): T {
  const ids = (Object.keys(weights) as T[]).filter((id) => (weights[id] ?? 0) > 0);
  if (ids.length === 0) return rng.pick(fallback);
  return rng.weightedPick(
    ids,
    ids.map((id) => weights[id] ?? 0),
  );
}

function hexToRgba(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}

function repairCompatibility(config: PlayerAppearanceConfig): PlayerAppearanceConfig {
  let repaired = config;
  for (let pass = 0; pass < 3; pass += 1) {
    const issues = appearanceCompatibilityIssues(repaired);
    if (issues.length === 0) return repaired;
    repaired = { ...repaired, accessories: { id: 'none' }, hairBg: { id: 'none' } };
  }
  return repaired;
}

export function generatePlayerAppearance(input: GeneratePlayerAppearanceInput): PlayerAppearanceConfig {
  const rng = createRng(seededRngSeed(input.seed, 'appearance'));
  const age = input.age ?? 24;
  const heritage = input.heritageBucket ?? 'north-american';
  const heightInches = input.heightInches ?? 78;
  const buildVibe: PortraitBuildVibe =
    input.buildVibe ??
    (input.primaryPosition !== undefined
      ? buildTagFor(input.primaryPosition, heightInches)
      : heightInches >= 82
        ? 'big'
        : heightInches >= 76
          ? 'wing'
          : 'guard');
  const hints = input.hints ?? {};

  const skinWeights = APPEARANCE_SKIN_WEIGHTS_BY_HERITAGE[heritage];
  const skinBucket = weightedFromWeights<AppearanceSkinToneBucket>(rng, skinWeights, ['medium']);
  const skinColor = hints.skinColor ?? rng.pick(APPEARANCE_SKIN_TONE_PALETTES[skinBucket]);

  const hairWeights: Partial<Record<AppearanceHairId, number>> = { ...HAIR_WEIGHTS };
  const multipliers = HAIR_HERITAGE_MULTIPLIERS[heritage];
  for (const id of Object.keys(multipliers) as AppearanceHairId[]) {
    hairWeights[id] = (hairWeights[id] ?? 1) * (multipliers[id] ?? 1);
  }
  const hairId: AppearanceHairId = hints.hairId ?? weightedFromWeights(rng, hairWeights, APPEARANCE_HAIR_IDS);
  const hairColorKey = hairColorKeyFor(rng, skinBucket, age);
  const hairColor = hints.hairColor ?? APPEARANCE_HAIR_COLORS[hairColorKey];

  const facialHairId = hints.facialHairId ?? facialHairForAge(rng, age);

  const bodyWeights: Partial<Record<AppearanceBodyId, number>> =
    buildVibe === 'big'
      ? { body3: 3, body4: 4, body5: 3, body2: 2, body: 1 }
      : buildVibe === 'wing'
        ? { body2: 4, body3: 4, body: 2, body4: 2, body5: 1 }
        : { body: 4, body2: 4, body3: 2, body4: 1, body5: 0.5 };
  const bodyId = weightedFromWeights(rng, bodyWeights, APPEARANCE_BODY_IDS);
  const fatness =
    buildVibe === 'big' ? rng.nextInt(50, 85) / 100 : buildVibe === 'wing' ? rng.nextInt(40, 70) / 100 : rng.nextInt(30, 60) / 100;
  const bodySize = Math.round(Math.min(1.14, Math.max(0.78, 0.86 + (heightInches - 72) * 0.008 + rng.nextInt(-6, 6) / 100)) * 100) / 100;

  const mouthWeights: Partial<Record<AppearanceMouthId, number>> = {
    mouth: 14,
    mouth2: 10,
    mouth3: 10,
    mouth4: 8,
    mouth5: 8,
    mouth6: 8,
    mouth7: 6,
    mouth8: 6,
    closed: 10,
    straight: 8,
    'smile-closed': 6,
    side: 5,
    smile: 3,
    smile2: 2,
    smile3: 1,
    smile4: 1,
    angry: 0.5,
  };
  const noseWeights: Partial<Record<AppearanceNoseId, number>> = Object.fromEntries(
    APPEARANCE_NOSE_IDS.map((id) => [id, id === 'pinocchio' ? 0.3 : id === 'honker' ? 0.6 : 1]),
  );

  const glassesId: AppearanceGlassesId =
    hints.glassesId ??
    rng.weightedPick<AppearanceGlassesId>(
      ['none', 'glasses1-primary', 'glasses2-black', 'glasses1-secondary', 'glasses2-primary', 'glasses2-secondary'],
      [93, 2, 2, 1, 1, 1],
    );

  const accessoryWeights: Partial<Record<AppearanceAccessoryId, number>> = {
    none: 80,
    headband: 8,
    'headband-high': 5,
    'eye-black': buildVibe === 'big' ? 1 : 4,
  };
  const accessoriesId: AppearanceAccessoryId = hints.accessoriesId ?? weightedFromWeights(rng, accessoryWeights, ['none']);

  const hairBgId =
    hairId === 'dreads' || hairId === 'longHair'
      ? rng.chance(0.6)
        ? 'longHair'
        : 'none'
      : hairId === 'shaggy1' || hairId === 'shaggy2' || hairId === 'messy' || hairId === 'emo'
        ? rng.chance(0.4)
          ? 'shaggy'
          : 'none'
        : 'none';

  const shave =
    hairId === 'bald' || hairId === 'short-bald'
      ? hexToRgba(hairColor, 0.35)
      : hairId.includes('fade') || hairId === 'crop' || hairId === 'crop-fade2'
        ? hexToRgba(hairColor, 0.18)
        : 'rgba(0,0,0,0)';

  const youngLight = age <= 24 && (skinBucket === 'light' || skinBucket === 'medium');
  const miscWeights: Partial<Record<AppearanceMiscLineId, number>> = {
    none: 55,
    forehead1: 10,
    chin1: 8,
    chin2: 6,
    forehead2: 4,
    forehead3: 3,
    freckles1: youngLight ? 16 : 8,
    freckles2: youngLight ? 5 : 2,
    blush: youngLight ? 4 : 1,
  };

  const config: PlayerAppearanceConfig = {
    fatness,
    teamColors: [...(input.teamColors ?? NEUTRAL_JERSEY_COLORS)] as [string, string, string],
    hairBg: { id: hairBgId },
    body: { id: bodyId, color: skinColor, size: bodySize },
    jersey: { id: weightedFromWeights(rng, { jersey: 30, jersey2: 22, jersey3: 20, jersey4: 16, jersey5: 12 }, APPEARANCE_JERSEY_IDS) },
    ear: { id: weightedFromWeights(rng, { ear1: 4, ear2: 4, ear3: 2 }, APPEARANCE_EAR_IDS), size: rng.nextInt(70, 118) / 100 },
    head: { id: hints.headId ?? rng.pick(APPEARANCE_HEAD_IDS), shave },
    eyeLine: {
      id: rng.weightedPick(
        ['none', 'line1', 'line2', 'line3', 'line4', 'line5', 'line6'] as const,
        age >= 30 ? [45, 10, 10, 10, 10, 8, 7] : [62, 7, 7, 7, 7, 5, 5],
      ),
    },
    smileLine: {
      id: rng.weightedPick(['none', 'line1', 'line2', 'line3', 'line4'] as const, age >= 28 ? [45, 18, 15, 12, 10] : [70, 10, 8, 6, 6]),
      size: rng.nextInt(75, 115) / 100,
    },
    miscLine: { id: weightedFromWeights(rng, miscWeights, APPEARANCE_MISC_LINE_IDS) },
    facialHair: { id: facialHairId },
    eye: { id: rng.pick(APPEARANCE_EYE_IDS), angle: rng.nextInt(-9, 9) },
    eyebrow: { id: rng.pick(APPEARANCE_EYEBROW_IDS), angle: rng.pick([-16, -12, -8, -4, 0, 4] as const) },
    hair: { id: hairId, color: hairColor, flip: rng.chance(0.12) },
    mouth: { id: weightedFromWeights(rng, mouthWeights, APPEARANCE_MOUTH_IDS), flip: rng.chance(0.18) },
    nose: { id: weightedFromWeights(rng, noseWeights, APPEARANCE_NOSE_IDS), flip: rng.chance(0.12), size: rng.nextInt(82, 124) / 100 },
    glasses: { id: glassesId },
    accessories: { id: accessoriesId },
  };
  return playerAppearanceConfigSchema.parse(repairCompatibility(config));
}

export interface AppearanceExistingGroup {
  readonly appearances: readonly PlayerAppearanceConfig[];
  readonly threshold: number;
}

export interface GenerateUniquePlayerAppearanceInput extends GeneratePlayerAppearanceInput {
  readonly existingGroups?: readonly AppearanceExistingGroup[];
  readonly maxAttempts?: number;
}

export interface GenerateUniquePlayerAppearanceResult {
  readonly appearance: PlayerAppearanceConfig;
  /** 1-based attempts consumed (1 = accepted immediately). */
  readonly attempts: number;
  readonly rerolls: number;
  /** Closest existing appearance seen across all attempts, 0 when none. */
  readonly maxSimilarity: number;
}

/**
 * Generate an appearance that clears the similarity thresholds against
 * each existing group (identical faces always reroll). Attempts are
 * bounded: after `maxAttempts` the least-similar candidate seen wins,
 * so generation can never hang on a crowded league.
 */
export function generateUniquePlayerAppearance(input: GenerateUniquePlayerAppearanceInput): GenerateUniquePlayerAppearanceResult {
  const groups = input.existingGroups ?? [];
  const maxAttempts = Math.max(1, input.maxAttempts ?? 14);
  let best: { appearance: PlayerAppearanceConfig; worstSimilarity: number } | null = null;
  let observedMax = 0;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const appearance = generatePlayerAppearance({ ...input, seed: attempt === 0 ? input.seed : `${input.seed}:reroll:${attempt}` });
    let worstSimilarity = 0;
    let rejected = false;
    for (const group of groups) {
      for (const existing of group.appearances) {
        if (isSameAppearance(appearance, existing)) {
          rejected = true;
          worstSimilarity = 1;
          observedMax = 1;
          continue;
        }
        const similarity = appearanceSimilarity(appearance, existing);
        if (similarity > observedMax) observedMax = similarity;
        if (similarity > worstSimilarity) worstSimilarity = similarity;
        if (similarity >= group.threshold) rejected = true;
      }
    }
    if (!rejected) {
      return { appearance, attempts: attempt + 1, rerolls: attempt, maxSimilarity: observedMax };
    }
    if (best === null || worstSimilarity < best.worstSimilarity) {
      best = { appearance, worstSimilarity };
    }
  }
  return {
    appearance: best?.appearance ?? generatePlayerAppearance(input),
    attempts: maxAttempts,
    rerolls: maxAttempts - 1,
    maxSimilarity: observedMax,
  };
}
