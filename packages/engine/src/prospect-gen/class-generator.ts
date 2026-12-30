import {
  prospectDraftClassSchema,
  type BloodlineParent,
  type PortraitDeckManifest,
  type ProspectBloodlineRelation,
  type ProspectClassTheme,
  type ProspectDraftClass,
  type ProspectHypeTag,
  type ProspectProfile,
} from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import {
  CLASS_THEME_DEFINITIONS,
  MOCK_BLOODLINE_ARCHIVE,
  ORIGIN_PATH_DEFINITIONS,
  POSITIONS_ORDER,
  chooseClassTheme,
  chooseOriginPath,
  choosePosition,
  chooseRegion,
} from './backgrounds.ts';
import { createMockPortraitDeckManifest } from './mock-deck.ts';
import { generateHypeNickname, normalizeNameKey } from './names.ts';
import {
  createPortraitDeckState,
  dealClassPortraits,
  lotteryPickCountFor,
  type PortraitDeckState,
} from './portrait-deck.ts';
import { generateProspectCore, retireAgeForArc, type ProspectCore } from './profiles.ts';
import { clamp, seededRngSeed } from './util.ts';

const DIVISION_COUNT = 6;

export interface GenerateProspectDraftClassInput {
  readonly seed: string;
  readonly classYear: number;
  readonly classSize?: number;
  readonly theme?: ProspectClassTheme;
  readonly cooldownYears?: number;
  readonly deckManifest?: PortraitDeckManifest;
  readonly deckState?: PortraitDeckState;
  readonly bloodlineArchive?: readonly BloodlineParent[];
  readonly recentNames?: readonly string[];
  readonly recentNicknames?: readonly string[];
}

export interface GenerateProspectDraftClassResult {
  readonly draftClass: ProspectDraftClass;
  readonly nextDeckState: PortraitDeckState;
  readonly retireAges: ReadonlyMap<string, number>;
  readonly heroDeals: number;
  readonly bloodlineLookalikeMatches: number;
  readonly buildVibeFallbacks: number;
  readonly regionBucketFallbacks: number;
  readonly ageLookFallbacks: number;
  readonly exhaustionFallbacks: number;
  readonly cooldownRelaxedDeals: number;
  readonly activeCollisionForcedDeals: number;
  readonly fallbackCounts: ReturnType<typeof dealClassPortraits>['fallbackCounts'];
  readonly fallbackEvents: ReturnType<typeof dealClassPortraits>['fallbackEvents'];
}

interface DraftedCore {
  readonly core: ProspectCore;
  readonly retireAge: number;
  readonly bloodlineParentFamily: string | null;
}

function hypeTagFor(rank: number, classSize: number, core: ProspectCore): ProspectHypeTag {
  if (core.isGenerationalUnicorn) return 'Generational Unicorn';
  if (core.bloodline !== null) return 'Draft-Night Darling';
  const relative = rank / classSize;
  const international =
    core.originPath === 'overseas-pro' ||
    !['us-south', 'us-east', 'us-midwest', 'us-west', 'canada'].includes(core.region);
  if (rank <= 3) {
    return core.originPath === 'one-and-done' || core.originPath === 'prep-academy'
      ? 'Blue-Chip Phenom'
      : 'Top-Three Lock';
  }
  // Lottery/boom/raw checks must precede the international label, or most
  // of every class collapses into "International Intrigue".
  if (rank <= Math.max(5, Math.ceil(classSize * 0.25))) return 'Lottery Lock';
  if (core.trueCeilingOverall - core.trueOverall >= 12) return 'Boom-or-Bust Swing';
  if (core.originPath === 'prep-academy') return 'Raw Project';
  if (international) return 'International Intrigue';
  if (core.originPath === 'late-bloomer' && relative >= 0.42) return 'Hometown Hero';
  if (core.originPath === 'four-year-college' && relative < 0.75) return 'Ready-Made Rotation';
  if (relative >= 0.7 && core.trueCeilingOverall - core.trueOverall >= 7) return 'Sleeper Special';
  if (relative >= 0.85) return 'Cult Hero';
  if (core.originPath === 'four-year-college') return 'Ready-Made Rotation';
  if (relative >= 0.55) return 'Sleeper Special';
  return 'Draft-Night Darling';
}

function chooseBloodlineRelation(rng: ReturnType<typeof createRng>): ProspectBloodlineRelation {
  return rng.weightedPick(['son', 'nephew', 'younger-brother', 'cousin'], [0.55, 0.2, 0.15, 0.1]);
}

export function generateProspectDraftClass(
  input: GenerateProspectDraftClassInput,
): GenerateProspectDraftClassResult {
  if (!Number.isInteger(input.classYear) || input.classYear < 1990 || input.classYear > 2049) {
    throw new Error(
      `prospect class year must be an integer in 1990..2049 (got ${String(input.classYear)})`,
    );
  }
  const classSize = input.classSize ?? 60;
  if (!Number.isInteger(classSize) || classSize < 1 || classSize > 80) {
    throw new Error(`prospect class size must be an integer in 1..80 (got ${String(classSize)})`);
  }
  const cooldownYears = input.cooldownYears ?? input.deckState?.cooldownYears ?? 22;
  if (!Number.isInteger(cooldownYears) || cooldownYears < 20 || cooldownYears > 25) {
    throw new Error(
      `portrait dealer cooldownYears must be an integer in 20..25 (got ${String(cooldownYears)})`,
    );
  }
  const manifest = input.deckManifest ?? createMockPortraitDeckManifest();
  const state = input.deckState ?? createPortraitDeckState(cooldownYears);
  const archive = input.bloodlineArchive ?? MOCK_BLOODLINE_ARCHIVE;

  const themeRng = createRng(seededRngSeed(input.seed, 'class', input.classYear, 'theme'));
  const theme = input.theme ?? chooseClassTheme(themeRng);
  const themeDef = CLASS_THEME_DEFINITIONS[theme];

  const unicornRng = createRng(seededRngSeed(input.seed, 'class', input.classYear, 'unicorn'));
  const unicornIndices = new Set<number>();
  if (unicornRng.chance(0.09 * themeDef.unicornMultiplier)) {
    unicornIndices.add(0);
    if (classSize > 30 && unicornRng.chance(0.25 * themeDef.unicornMultiplier)) {
      unicornIndices.add(1);
    }
  }

  const bloodlinePlan = new Map<
    number,
    { readonly parent: BloodlineParent; readonly relation: ProspectBloodlineRelation }
  >();
  const bloodlineRng = createRng(seededRngSeed(input.seed, 'class', input.classYear, 'bloodline'));
  if (archive.length > 0 && bloodlineRng.chance(0.18 * themeDef.bloodlineMultiplier)) {
    const maxBloodlines = classSize > 30 ? 2 : 1;
    const usedParents = new Set<string>();
    for (let count = 0; count < maxBloodlines; count += 1) {
      if (count > 0 && !bloodlineRng.chance(0.35)) break;
      const parentPool = archive.filter((parent) => !usedParents.has(parent.parentId));
      if (parentPool.length === 0) break;
      const parent = bloodlineRng.pick(parentPool);
      usedParents.add(parent.parentId);
      const slotPool = Array.from({ length: classSize }, (_, index) => index).filter(
        (index) => !unicornIndices.has(index) && !bloodlinePlan.has(index),
      );
      if (slotPool.length === 0) break;
      const slot = bloodlineRng.pick(slotPool);
      bloodlinePlan.set(slot, { parent, relation: chooseBloodlineRelation(bloodlineRng) });
    }
  }

  const usedNameKeys = new Set<string>(
    [...(input.recentNames ?? []), ...archive.map((parent) => parent.displayName)].map((name) =>
      normalizeNameKey(name),
    ),
  );
  const usedNicknames = new Set<string>(
    (input.recentNicknames ?? []).map((name) => normalizeNameKey(name)),
  );
  const classSurnames = new Map<string, number>();

  const baseTop = clamp(85 + themeDef.strengthModifier, 72, 91);
  const baseBottom = clamp(55 + themeDef.strengthModifier * 0.6, 45, 66);
  const unicornBase = clamp(93 + Math.round(themeDef.strengthModifier / 3), 91, 96);

  const drafted: DraftedCore[] = [];
  for (let index = 0; index < classSize; index += 1) {
    const slotRng = createRng(seededRngSeed(input.seed, 'slot', input.classYear, index));
    const bloodline = bloodlinePlan.get(index);
    const isUnicorn = unicornIndices.has(index);
    let region = chooseRegion(slotRng, theme);
    let primaryPosition = choosePosition(slotRng, theme);
    let originPath = chooseOriginPath(slotRng, theme);
    let age = 0;
    if (bloodline !== undefined) {
      region = bloodline.parent.region;
      originPath = 'bloodline';
      primaryPosition = slotRng.chance(0.68)
        ? bloodline.parent.primaryPosition
        : slotRng.pick(POSITIONS_ORDER);
      age = slotRng.nextInt(18, 21);
    } else {
      const pathDef = ORIGIN_PATH_DEFINITIONS[originPath];
      age = slotRng.nextInt(pathDef.ageRange[0], pathDef.ageRange[1]);
      if (isUnicorn) age = clamp(age, 19, 22);
    }

    const targetRng = createRng(seededRngSeed(input.seed, 'target', input.classYear, index));
    const linear =
      baseTop +
      (baseBottom - baseTop) * (classSize === 1 ? 0 : index / (classSize - 1)) +
      targetRng.nextInt(-2, 2);
    let targetOverall: number;
    if (isUnicorn) {
      targetOverall = clamp(unicornBase + targetRng.nextInt(0, 2) - (index > 0 ? 1 : 0), 90, 97);
    } else {
      targetOverall = Math.round(linear);
      if (unicornIndices.size > 0) targetOverall = Math.min(targetOverall, 89);
    }

    const core = generateProspectCore({
      seed: input.seed,
      classYear: input.classYear,
      index,
      theme,
      region,
      primaryPosition,
      originPath,
      age,
      targetOverall,
      isUnicorn,
      usedNameKeys,
      classSurnames,
      ...(bloodline === undefined ? {} : { bloodline }),
    });
    const retireRng = createRng(seededRngSeed(input.seed, 'retire', input.classYear, index));
    drafted.push({
      core,
      retireAge: retireAgeForArc(core.hiddenArc, retireRng),
      bloodlineParentFamily: bloodline?.parent.familyPoolTag ?? null,
    });
  }

  drafted.sort(
    (left, right) =>
      right.core.trueOverall - left.core.trueOverall ||
      right.core.trueCeilingOverall - left.core.trueCeilingOverall ||
      (left.core.displayName < right.core.displayName
        ? -1
        : left.core.displayName > right.core.displayName
          ? 1
          : 0),
  );

  const profileDrafts: Array<{
    readonly profile: Omit<ProspectProfile, 'portrait'>;
    readonly draftedCore: DraftedCore;
  }> = [];
  drafted.forEach((draftedCore, sortedIndex) => {
    const rank = sortedIndex + 1;
    const { core } = draftedCore;
    const prospectId = `pg-${String(input.classYear)}-${String(rank).padStart(3, '0')}`;
    const nickRng = createRng(seededRngSeed(input.seed, 'nickname', input.classYear, prospectId));
    const baseNicknameChance =
      rank <= 3 ? 0.92 : rank <= 6 ? 0.55 : rank <= Math.min(14, classSize) ? 0.28 : 0.12;
    const wantsNickname = core.isGenerationalUnicorn
      ? true
      : core.bloodline !== null || rank <= 3
        ? nickRng.chance(core.bloodline !== null ? 0.72 : 0.92)
        : nickRng.chance(baseNicknameChance);
    const nickname = wantsNickname
      ? generateHypeNickname({
          rng: nickRng,
          region: core.region,
          primaryPosition: core.primaryPosition,
          usedNicknames,
        })
      : null;
    if (nickname !== null) usedNicknames.add(normalizeNameKey(nickname));
    const hypeTag = hypeTagFor(rank, classSize, core);
    profileDrafts.push({
      profile: {
        prospectId,
        ...core,
        nickname,
        hypeTag,
      },
      draftedCore,
    });
  });

  const lotteryPickCount = lotteryPickCountFor(classSize);
  const candidates = profileDrafts.map(({ profile, draftedCore }, index) => {
    const rank = index + 1;
    return {
      prospectId: profile.prospectId,
      pickRank: rank,
      classYear: input.classYear,
      lotteryPick: rank <= lotteryPickCount,
      age: profile.age,
      primaryPosition: profile.primaryPosition,
      heightInches: profile.heightInches,
      heritageBucket: profile.heritageBucket,
      isUnicorn: profile.isGenerationalUnicorn,
      division: `div-${String((rank - 1) % DIVISION_COUNT)}`,
      projectedStarter: rank <= Math.min(5, classSize),
      retireAge: draftedCore.retireAge,
      bloodlineParentFamily: draftedCore.bloodlineParentFamily,
      compArchetype: profile.compArchetype,
      tendencies: profile.tendencies,
    };
  });
  const dealt = dealClassPortraits({
    seed: input.seed,
    manifest,
    state,
    candidates,
    cooldownYears,
  });
  const retireAges = new Map<string, number>();
  const profiles = profileDrafts.map(({ profile, draftedCore }) => {
    retireAges.set(profile.prospectId, draftedCore.retireAge);
    const portrait = dealt.descriptors.get(profile.prospectId);
    if (portrait === undefined) {
      throw new Error(`portrait dealer did not return a descriptor for ${profile.prospectId}`);
    }
    return { ...profile, portrait };
  });
  const unicornCount = profiles.filter((profile) => profile.isGenerationalUnicorn).length;
  const strengthTier = unicornCount > 0 ? 'generational' : themeDef.strengthTier;
  const draftClass = prospectDraftClassSchema.parse({
    classYear: input.classYear,
    seed: input.seed,
    theme,
    strengthTier,
    unicornCount,
    prospects: profiles,
  });

  return {
    draftClass,
    nextDeckState: dealt.nextState,
    retireAges,
    heroDeals: dealt.heroDeals,
    bloodlineLookalikeMatches: dealt.bloodlineLookalikeMatches,
    buildVibeFallbacks: dealt.buildVibeFallbacks,
    regionBucketFallbacks: dealt.regionBucketFallbacks,
    ageLookFallbacks: dealt.ageLookFallbacks,
    exhaustionFallbacks: dealt.exhaustionFallbacks,
    cooldownRelaxedDeals: dealt.cooldownRelaxedDeals,
    activeCollisionForcedDeals: dealt.activeCollisionForcedDeals,
    fallbackCounts: dealt.fallbackCounts,
    fallbackEvents: dealt.fallbackEvents,
  };
}

export function classThemeLabel(theme: ProspectClassTheme): string {
  return CLASS_THEME_DEFINITIONS[theme].label;
}
