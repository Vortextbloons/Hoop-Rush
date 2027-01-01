import { z } from 'zod';
import { fnv1a32 } from './season-hash.ts';
import { addIssue } from './validation-issue.ts';
import type { PortraitRegionBucket, ProspectPortraitDescriptor } from './prospect-portrait.ts';

/**
 * Persistent generated-player appearance: a Faces.js 5 `FaceConfig`
 * reduced to the male-compatible basketball pool. This record is the
 * player's permanent visual identity — it is generated once (engine
 * `generatePlayerAppearance`), saved on the player, and rendered
 * verbatim everywhere (web `GeneratedPortrait` via Faces.js `display()`).
 * Trades, reloads, and season progression never mutate the face fields;
 * only `teamColors` may be re-stamped by renderers to the current club.
 *
 * The same schema is the future character creator's data model:
 * feature ids are the customization catalog, `appearanceCompatibilityIssues`
 * is its validation, and a serialized config is an importable preset.
 * Rostered players wear franchise colors; unsigned prospects/free
 * agents render the neutral kit (`NEUTRAL_JERSEY_COLORS`).
 */

export const PLAYER_APPEARANCE_VERSION = 1 as const;

const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .max(7);

export const APPEARANCE_ACCESSORY_IDS = ['eye-black', 'hat', 'hat2', 'hat3', 'headband-high', 'headband', 'none', 'santa-hat'] as const;
export const appearanceAccessoryIdSchema = z.enum(APPEARANCE_ACCESSORY_IDS);
export type AppearanceAccessoryId = z.infer<typeof appearanceAccessoryIdSchema>;

export const APPEARANCE_BODY_IDS = ['body', 'body2', 'body3', 'body4', 'body5'] as const;
export const appearanceBodyIdSchema = z.enum(APPEARANCE_BODY_IDS);
export type AppearanceBodyId = z.infer<typeof appearanceBodyIdSchema>;

export const APPEARANCE_EAR_IDS = ['ear1', 'ear2', 'ear3'] as const;
export const appearanceEarIdSchema = z.enum(APPEARANCE_EAR_IDS);
export type AppearanceEarId = z.infer<typeof appearanceEarIdSchema>;

export const APPEARANCE_EYE_IDS = [
  'eye1',
  'eye2',
  'eye3',
  'eye4',
  'eye5',
  'eye6',
  'eye7',
  'eye8',
  'eye9',
  'eye10',
  'eye11',
  'eye12',
  'eye13',
  'eye14',
  'eye15',
  'eye16',
  'eye17',
  'eye18',
  'eye19',
] as const;
export const appearanceEyeIdSchema = z.enum(APPEARANCE_EYE_IDS);
export type AppearanceEyeId = z.infer<typeof appearanceEyeIdSchema>;

export const APPEARANCE_EYE_LINE_IDS = ['line1', 'line2', 'line3', 'line4', 'line5', 'line6', 'none'] as const;
export const appearanceEyeLineIdSchema = z.enum(APPEARANCE_EYE_LINE_IDS);
export type AppearanceEyeLineId = z.infer<typeof appearanceEyeLineIdSchema>;

export const APPEARANCE_EYEBROW_IDS = [
  'eyebrow1',
  'eyebrow2',
  'eyebrow3',
  'eyebrow4',
  'eyebrow5',
  'eyebrow6',
  'eyebrow7',
  'eyebrow8',
  'eyebrow9',
  'eyebrow10',
  'eyebrow11',
  'eyebrow12',
  'eyebrow13',
  'eyebrow14',
  'eyebrow15',
  'eyebrow16',
  'eyebrow17',
  'eyebrow18',
  'eyebrow19',
  'eyebrow20',
] as const;
export const appearanceEyebrowIdSchema = z.enum(APPEARANCE_EYEBROW_IDS);
export type AppearanceEyebrowId = z.infer<typeof appearanceEyebrowIdSchema>;

export const APPEARANCE_FACIAL_HAIR_IDS = [
  'beard-point',
  'beard1',
  'beard2',
  'beard3',
  'beard4',
  'beard5',
  'beard6',
  'chin-strap',
  'chin-strapStache',
  'fullgoatee',
  'fullgoatee2',
  'fullgoatee3',
  'fullgoatee4',
  'fullgoatee5',
  'fullgoatee6',
  'goatee-thin-stache',
  'goatee-thin',
  'goatee1-stache',
  'goatee1',
  'goatee10',
  'goatee11',
  'goatee12',
  'goatee15',
  'goatee16',
  'goatee17',
  'goatee18',
  'goatee19',
  'goatee2',
  'goatee3',
  'goatee4-stache',
  'goatee4',
  'goatee5',
  'goatee6',
  'goatee7',
  'goatee8',
  'goatee9',
  'harley1-sb-1',
  'harley1-sb-2',
  'harley1',
  'harley2-sb-1',
  'harley2-sb-2',
  'harley2',
  'harly3-sb-1',
  'harly3-sb-2',
  'harly3',
  'honest-abe-stache',
  'honest-abe',
  'logan',
  'loganGoatee2',
  'loganGoatee2Stache',
  'loganGoatee3',
  'loganGoatee3soul',
  'loganGoatee3soulStache',
  'loganSoul',
  'mustache-thin',
  'mustache1',
  'mustache1SB1',
  'mustache1SB2',
  'mutton',
  'muttonGoatee1',
  'muttonGoatee1Stache',
  'muttonGoatee2',
  'muttonGoatee2Stache',
  'muttonGoatee5',
  'muttonGoatee5Stache',
  'muttonSoul',
  'muttonStache',
  'muttonStacheSoul',
  'neckbeard',
  'neckbeard2',
  'neckbeard2SB1',
  'neckbeard2SB2',
  'neckbeardSB1',
  'neckbeardSB2',
  'none',
  'sideburns1',
  'sideburns2',
  'sideburns3',
  'soul-stache',
  'soul',
  'wilt-sideburns-long',
  'wilt-sideburns-short',
  'wilt',
] as const;
export const appearanceFacialHairIdSchema = z.enum(APPEARANCE_FACIAL_HAIR_IDS);
export type AppearanceFacialHairId = z.infer<typeof appearanceFacialHairIdSchema>;

export const APPEARANCE_GLASSES_IDS = [
  'facemask',
  'glasses1-primary',
  'glasses1-secondary',
  'glasses2-black',
  'glasses2-primary',
  'glasses2-secondary',
  'none',
] as const;
export const appearanceGlassesIdSchema = z.enum(APPEARANCE_GLASSES_IDS);
export type AppearanceGlassesId = z.infer<typeof appearanceGlassesIdSchema>;

export const APPEARANCE_HAIR_IDS = [
  'afro',
  'afro2',
  'bald',
  'blowoutFade',
  'cornrows',
  'crop-fade',
  'crop-fade2',
  'crop',
  'curly',
  'curly2',
  'curly3',
  'curlyFade1',
  'curlyFade2',
  'dreads',
  'emo',
  'faux-hawk',
  'fauxhawk-fade',
  'hair',
  'high',
  'juice',
  'longHair',
  'messy-short',
  'messy',
  'middle-part',
  'parted',
  'shaggy1',
  'shaggy2',
  'short-bald',
  'short-fade-2',
  'short-fade',
  'short',
  'short2',
  'short3',
  'shortBangs',
  'spike',
  'spike2',
  'spike3',
  'spike4',
  'tall-fade',
] as const;
export const appearanceHairIdSchema = z.enum(APPEARANCE_HAIR_IDS);
export type AppearanceHairId = z.infer<typeof appearanceHairIdSchema>;

export const APPEARANCE_HAIR_BG_IDS = ['longHair', 'none', 'shaggy'] as const;
export const appearanceHairBgIdSchema = z.enum(APPEARANCE_HAIR_BG_IDS);
export type AppearanceHairBgId = z.infer<typeof appearanceHairBgIdSchema>;

export const APPEARANCE_HEAD_IDS = [
  'head1',
  'head2',
  'head3',
  'head4',
  'head5',
  'head6',
  'head7',
  'head8',
  'head9',
  'head10',
  'head11',
  'head12',
  'head13',
  'head14',
  'head15',
  'head16',
  'head17',
  'head18',
] as const;
export const appearanceHeadIdSchema = z.enum(APPEARANCE_HEAD_IDS);
export type AppearanceHeadId = z.infer<typeof appearanceHeadIdSchema>;

/** Basketball jerseys only; the other Faces.js sports kits never generate. */
export const APPEARANCE_JERSEY_IDS = ['jersey', 'jersey2', 'jersey3', 'jersey4', 'jersey5'] as const;
export const appearanceJerseyIdSchema = z.enum(APPEARANCE_JERSEY_IDS);
export type AppearanceJerseyId = z.infer<typeof appearanceJerseyIdSchema>;

export const APPEARANCE_MISC_LINE_IDS = [
  'blush',
  'chin1',
  'chin2',
  'forehead1',
  'forehead2',
  'forehead3',
  'forehead4',
  'forehead5',
  'freckles1',
  'freckles2',
  'none',
] as const;
export const appearanceMiscLineIdSchema = z.enum(APPEARANCE_MISC_LINE_IDS);
export type AppearanceMiscLineId = z.infer<typeof appearanceMiscLineIdSchema>;

export const APPEARANCE_MOUTH_IDS = [
  'angry',
  'closed',
  'mouth',
  'mouth2',
  'mouth3',
  'mouth4',
  'mouth5',
  'mouth6',
  'mouth7',
  'mouth8',
  'side',
  'smile-closed',
  'smile',
  'smile2',
  'smile3',
  'smile4',
  'straight',
] as const;
export const appearanceMouthIdSchema = z.enum(APPEARANCE_MOUTH_IDS);
export type AppearanceMouthId = z.infer<typeof appearanceMouthIdSchema>;

export const APPEARANCE_NOSE_IDS = [
  'honker',
  'nose1',
  'nose2',
  'nose3',
  'nose4',
  'nose5',
  'nose6',
  'nose7',
  'nose8',
  'nose9',
  'nose10',
  'nose11',
  'nose12',
  'nose13',
  'nose14',
  'pinocchio',
  'small',
] as const;
export const appearanceNoseIdSchema = z.enum(APPEARANCE_NOSE_IDS);
export type AppearanceNoseId = z.infer<typeof appearanceNoseIdSchema>;

export const APPEARANCE_SMILE_LINE_IDS = ['line1', 'line2', 'line3', 'line4', 'none'] as const;
export const appearanceSmileLineIdSchema = z.enum(APPEARANCE_SMILE_LINE_IDS);
export type AppearanceSmileLineId = z.infer<typeof appearanceSmileLineIdSchema>;

/** Kit colors for unsigned prospects and free agents (no club). */
export const NEUTRAL_JERSEY_COLORS: readonly [string, string, string] = ['#3a4152', '#232936', '#8b93a5'] as const;

const proportionSchema = (min: number, max: number) => z.number().min(min).max(max);

export const playerAppearanceConfigSchema = z
  .object({
    fatness: proportionSchema(0, 1),
    teamColors: z.tuple([hexColorSchema, hexColorSchema, hexColorSchema]),
    hairBg: z.object({ id: appearanceHairBgIdSchema }).strict(),
    body: z.object({ id: appearanceBodyIdSchema, color: hexColorSchema, size: proportionSchema(0.6, 1.3) }).strict(),
    jersey: z.object({ id: appearanceJerseyIdSchema }).strict(),
    ear: z.object({ id: appearanceEarIdSchema, size: proportionSchema(0.4, 1.4) }).strict(),
    head: z.object({ id: appearanceHeadIdSchema, shave: z.string().min(1).max(40) }).strict(),
    eyeLine: z.object({ id: appearanceEyeLineIdSchema }).strict(),
    smileLine: z.object({ id: appearanceSmileLineIdSchema, size: proportionSchema(0.5, 1.4) }).strict(),
    miscLine: z.object({ id: appearanceMiscLineIdSchema }).strict(),
    facialHair: z.object({ id: appearanceFacialHairIdSchema }).strict(),
    eye: z.object({ id: appearanceEyeIdSchema, angle: proportionSchema(-30, 30) }).strict(),
    eyebrow: z.object({ id: appearanceEyebrowIdSchema, angle: proportionSchema(-30, 30) }).strict(),
    hair: z.object({ id: appearanceHairIdSchema, color: hexColorSchema, flip: z.boolean() }).strict(),
    mouth: z.object({ id: appearanceMouthIdSchema, flip: z.boolean() }).strict(),
    nose: z.object({ id: appearanceNoseIdSchema, flip: z.boolean(), size: proportionSchema(0.6, 1.5) }).strict(),
    glasses: z.object({ id: appearanceGlassesIdSchema }).strict(),
    accessories: z.object({ id: appearanceAccessoryIdSchema }).strict(),
  })
  .strict()
  .superRefine((config, ctx) => {
    for (const issue of appearanceCompatibilityIssues(config)) {
      addIssue(ctx, [], issue);
    }
  });
export type PlayerAppearanceConfig = z.infer<typeof playerAppearanceConfigSchema>;

const HAT_ACCESSORIES: ReadonlySet<string> = new Set(['hat', 'hat2', 'hat3', 'santa-hat']);
const VOLUME_HAIR: ReadonlySet<string> = new Set(['afro', 'afro2', 'dreads', 'high', 'tall-fade', 'juice', 'longHair']);
const LONG_BACK_HAIR: ReadonlySet<string> = new Set(['longHair', 'dreads']);
const SHAGGY_BACK_HAIR: ReadonlySet<string> = new Set(['shaggy1', 'shaggy2', 'messy', 'emo']);

/**
 * Structural incompatibilities a renderer cannot draw coherently.
 * The schema enforces them on save; the character creator will surface
 * them as disabled combinations. Keep this list to combinations that
 * visibly break (a hat swallowing a tall hairstyle, background hair
 * floating behind a haircut that has no back volume).
 */
export function appearanceCompatibilityIssues(config: Pick<PlayerAppearanceConfig, 'hair' | 'hairBg' | 'accessories'>): string[] {
  const issues: string[] = [];
  if (HAT_ACCESSORIES.has(config.accessories.id) && VOLUME_HAIR.has(config.hair.id)) {
    issues.push(`a hat cannot sit over ${config.hair.id} hair`);
  }
  if (config.hairBg.id === 'longHair' && !LONG_BACK_HAIR.has(config.hair.id)) {
    issues.push('long background hair requires longHair or dreads');
  }
  if (config.hairBg.id === 'shaggy' && !SHAGGY_BACK_HAIR.has(config.hair.id)) {
    issues.push('shaggy background hair requires shaggy or messy hair');
  }
  return issues;
}

/* ------------------------------------------------------------------ */
/* Natural palettes (shared by the generator and legacy migration)     */
/* ------------------------------------------------------------------ */

export const APPEARANCE_SKIN_TONE_PALETTES = {
  light: ['#f6d7b8', '#f1c9a5', '#ecc39c', '#e8b98d'],
  medium: ['#e0ac82', '#d69a6d', '#c98a5e', '#d29b74'],
  tan: ['#b87b57', '#a96b4a', '#bd8463'],
  brown: ['#8d5a3b', '#7c4b2d', '#96613f'],
  deep: ['#5f3a26', '#4e2e1e', '#6e4530', '#3f2718'],
} as const;
export type AppearanceSkinToneBucket = keyof typeof APPEARANCE_SKIN_TONE_PALETTES;

/** Weighted skin-bucket draw per heritage family; weights sum-agnostic. */
export const APPEARANCE_SKIN_WEIGHTS_BY_HERITAGE: Readonly<
  Record<PortraitRegionBucket, Readonly<Partial<Record<AppearanceSkinToneBucket, number>>>>
> = {
  'north-american': { light: 18, medium: 30, tan: 16, brown: 20, deep: 16 },
  african: { medium: 8, tan: 14, brown: 36, deep: 42 },
  european: { light: 62, medium: 32, tan: 6 },
  mediterranean: { light: 22, medium: 40, tan: 30, brown: 8 },
  latino: { light: 8, medium: 34, tan: 34, brown: 20, deep: 4 },
  'east-asian': { light: 58, medium: 40, tan: 2 },
  'pacific-islander': { medium: 14, tan: 34, brown: 34, deep: 18 },
};

export const APPEARANCE_HAIR_COLORS = {
  black: '#211d1a',
  'dark-brown': '#3a2a1e',
  brown: '#6e4525',
  'dirty-blonde': '#a97e4f',
  blonde: '#cfa75f',
  red: '#8a3f22',
  gray: '#98958f',
  white: '#d8d5cc',
} as const;
export type AppearanceHairColorKey = keyof typeof APPEARANCE_HAIR_COLORS;

/* ------------------------------------------------------------------ */
/* Similarity (anti-duplicate rerolls)                                 */
/* ------------------------------------------------------------------ */

function hexToRgb(hex: string): readonly [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function colorSimilarity(a: string, b: string, falloff: number): number {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const distance = Math.sqrt((ar - br) ** 2 + (ag - bg) ** 2 + (ab - bb) ** 2);
  return Math.max(0, 1 - distance / falloff);
}

/**
 * Recognizable-feature similarity in [0, 1] using the Phase-1 weights:
 * hairstyle 25%, head shape 20%, facial hair 20%, skin tone 15%,
 * eyes+eyebrows 10%, nose+mouth 5%, hair color 5%. Skin/hair colors
 * score by RGB distance so near shades count as near-duplicates.
 */
export function appearanceSimilarity(a: PlayerAppearanceConfig, b: PlayerAppearanceConfig): number {
  const categorical = (left: string, right: string) => (left === right ? 1 : 0);
  return (
    0.25 * categorical(a.hair.id, b.hair.id) +
    0.2 * categorical(a.head.id, b.head.id) +
    0.2 * categorical(a.facialHair.id, b.facialHair.id) +
    0.15 * colorSimilarity(a.body.color, b.body.color, 260) +
    0.05 * categorical(a.eye.id, b.eye.id) +
    0.05 * categorical(a.eyebrow.id, b.eyebrow.id) +
    0.025 * categorical(a.nose.id, b.nose.id) +
    0.025 * categorical(a.mouth.id, b.mouth.id) +
    0.05 * colorSimilarity(a.hair.color, b.hair.color, 220)
  );
}

/** Core-field identity: every recognizable feature matches exactly. */
export function isSameAppearance(a: PlayerAppearanceConfig, b: PlayerAppearanceConfig): boolean {
  return (
    a.hair.id === b.hair.id &&
    a.head.id === b.head.id &&
    a.facialHair.id === b.facialHair.id &&
    a.body.color === b.body.color &&
    a.eye.id === b.eye.id &&
    a.eyebrow.id === b.eyebrow.id &&
    a.nose.id === b.nose.id &&
    a.mouth.id === b.mouth.id &&
    a.hair.color === b.hair.color
  );
}

/* ------------------------------------------------------------------ */
/* Legacy desk-portrait migration                                      */
/* ------------------------------------------------------------------ */

interface MiniRng {
  nextInt(min: number, max: number): number;
  chance(probability: number): boolean;
  pick<T>(items: readonly T[]): T;
}

function createMiniRng(seedKey: string): MiniRng {
  let state = fnv1a32(seedKey) | 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng: MiniRng = {
    nextInt: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (probability) => next() < probability,
    pick: (items) => items[Math.min(items.length - 1, Math.floor(next() * items.length))] as (typeof items)[number],
  };
  return rng;
}

const LEGACY_HAIR_BY_STYLE: Readonly<Record<string, readonly AppearanceHairId[]>> = {
  'short-fade': ['short-fade', 'crop-fade'],
  'buzz-cut': ['crop', 'short-bald'],
  locs: ['dreads'],
  braids: ['cornrows'],
  curls: ['curly', 'curly2', 'curlyFade1'],
  afro: ['afro', 'afro2'],
  'swept-back': ['parted', 'messy-short'],
  bald: ['bald'],
  waves: ['short3', 'short-fade-2'],
};

const LEGACY_NOSE_BY_SHAPE: Readonly<Record<string, readonly AppearanceNoseId[]>> = {
  small: ['small', 'nose7'],
  button: ['nose4', 'nose11'],
  straight: ['nose3', 'nose5'],
  wide: ['nose1', 'nose2'],
  long: ['honker', 'nose8'],
};

const LEGACY_GEAR_TO_FACE: Readonly<
  Record<string, { readonly accessories?: AppearanceAccessoryId; readonly glasses?: AppearanceGlassesId }>
> = {
  'terry-headband': { accessories: 'headband' },
  'ninja-headband': { accessories: 'headband-high' },
  'rec-spec-goggles': { glasses: 'glasses1-primary' },
  'tinted-shades': { glasses: 'glasses2-black' },
  'clear-mask': { glasses: 'facemask' },
  'black-mask': { glasses: 'facemask' },
};

const LEGACY_FACIAL_HAIR_BY_AGE_LOOK: Readonly<Record<string, readonly AppearanceFacialHairId[]>> = {
  rookie: ['none', 'none', 'mustache-thin', 'goatee-thin', 'logan'],
  prime: ['none', 'chin-strap', 'goatee1', 'beard1', 'logan'],
  vet: ['chin-strap', 'beard2', 'fullgoatee', 'beard-point'],
};

const LEGACY_HAIR_COLOR_HEX: Readonly<Record<string, string>> = {
  black: APPEARANCE_HAIR_COLORS.black,
  'dark-brown': APPEARANCE_HAIR_COLORS['dark-brown'],
  brown: APPEARANCE_HAIR_COLORS.brown,
  blonde: APPEARANCE_HAIR_COLORS.blonde,
  red: APPEARANCE_HAIR_COLORS.red,
  gray: APPEARANCE_HAIR_COLORS.gray,
};

/**
 * Derive a permanent Faces.js appearance from a dealt legacy portrait
 * descriptor, preserving its recognizable traits (skin-tone family,
 * haircut, hair color, nose shape, face gear, region, age look) as far
 * as the new feature library allows. Deterministic in
 * `seedKey` (callers pass the player id) so repeated migrations of the
 * same save always converge on the same face.
 */
export function appearanceFromLegacyPortrait(descriptor: ProspectPortraitDescriptor, seedKey: string): PlayerAppearanceConfig {
  const rng = createMiniRng(`appearance-legacy|${seedKey}|${descriptor.portraitId}`);
  const traits = descriptor.appearance;
  const skinBucket: AppearanceSkinToneBucket = traits?.skinTone ?? 'medium';
  const skinColor = rng.pick(APPEARANCE_SKIN_TONE_PALETTES[skinBucket]);
  const styleIds = descriptor.styleTag === null ? undefined : LEGACY_HAIR_BY_STYLE[descriptor.styleTag];
  const hairId = styleIds !== undefined ? rng.pick(styleIds) : rng.pick(['short-fade', 'crop-fade', 'curly', 'crop'] as const);
  const hairColor =
    traits !== undefined && traits.hairColor !== null
      ? (LEGACY_HAIR_COLOR_HEX[traits.hairColor] ?? APPEARANCE_HAIR_COLORS.black)
      : skinBucket === 'light' && rng.chance(0.3)
        ? APPEARANCE_HAIR_COLORS.blonde
        : APPEARANCE_HAIR_COLORS.black;
  const noseIds = LEGACY_NOSE_BY_SHAPE[traits?.noseShape ?? 'straight'] ?? LEGACY_NOSE_BY_SHAPE['straight']!;
  const gear = LEGACY_GEAR_TO_FACE[descriptor.recipe.faceGear] ?? {};
  const facialPool = LEGACY_FACIAL_HAIR_BY_AGE_LOOK[descriptor.ageLook] ?? LEGACY_FACIAL_HAIR_BY_AGE_LOOK['prime']!;
  return playerAppearanceConfigSchema.parse({
    fatness: 0.45 + rng.nextInt(0, 30) / 100,
    teamColors: [...NEUTRAL_JERSEY_COLORS],
    hairBg: { id: hairId === 'dreads' ? 'longHair' : 'none' },
    body: { id: rng.pick(APPEARANCE_BODY_IDS), color: skinColor, size: 0.9 + rng.nextInt(0, 20) / 100 },
    jersey: { id: rng.pick(APPEARANCE_JERSEY_IDS) },
    ear: { id: rng.pick(APPEARANCE_EAR_IDS), size: 0.85 + rng.nextInt(0, 25) / 100 },
    head: { id: rng.pick(APPEARANCE_HEAD_IDS), shave: 'rgba(0,0,0,0)' },
    eyeLine: { id: 'none' },
    smileLine: { id: rng.chance(0.25) ? rng.pick(['line1', 'line2'] as const) : 'none', size: 0.9 },
    miscLine: { id: rng.chance(0.35) ? rng.pick(['freckles1', 'forehead1'] as const) : 'none' },
    facialHair: { id: rng.pick(facialPool) },
    eye: { id: rng.pick(APPEARANCE_EYE_IDS), angle: rng.nextInt(-8, 8) },
    eyebrow: { id: rng.pick(APPEARANCE_EYEBROW_IDS), angle: rng.nextInt(-12, 4) },
    hair: { id: hairId, color: hairColor, flip: rng.chance(0.15) },
    mouth: { id: rng.pick(['mouth', 'smile2', 'closed', 'mouth3'] as const), flip: rng.chance(0.15) },
    nose: { id: rng.pick(noseIds), flip: rng.chance(0.15), size: 0.9 + rng.nextInt(0, 25) / 100 },
    glasses: { id: gear.glasses ?? 'none' },
    accessories: { id: gear.accessories ?? 'none' },
  });
}

/**
 * Appearance for a generated player whose save predates portraits
 * entirely (no descriptor to preserve). Deterministic from the player
 * id plus the age/height the record already carries.
 */
export function appearanceFromSeed(
  seedKey: string,
  opts: { readonly age?: number | null; readonly heightInches?: number | null } = {},
): PlayerAppearanceConfig {
  const ageLook = (opts.age ?? 24) >= 29 ? 'vet' : (opts.age ?? 24) <= 21 ? 'rookie' : 'prime';
  return appearanceFromLegacyPortrait(
    {
      portraitId: 'pp-std-001',
      tier: 'standard',
      buildVibe: (opts.heightInches ?? 78) >= 82 ? 'big' : (opts.heightInches ?? 78) >= 76 ? 'wing' : 'guard',
      ageLook,
      regionBucket: 'north-american',
      symmetrical: false,
      supportsFaceGear: false,
      styleTag: null,
      familyPoolTag: 'legacy',
      recipe: {
        mirror: false,
        cropVariant: 'standard',
        collarVibe: 'tank',
        lightingMood: 'team-glow',
        eraFilter: '2020s',
        faceGear: 'none',
        rimTintTeamId: null,
      },
      bloodlinePoolTag: null,
      source: { kind: 'deck', deckId: 'legacy' },
    },
    seedKey,
  );
}
