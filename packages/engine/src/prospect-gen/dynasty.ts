import {
  PORTRAIT_FALLBACK_REASONS,
  PROSPECT_CLASS_THEMES,
  PROSPECT_HIDDEN_ARCS,
  PROSPECT_ORIGIN_PATHS,
  canonicalJson,
  seasonDigestHex,
  type BloodlineParent,
  type PortraitDeckManifest,
  type PortraitFallbackReason,
  type Position,
  type ProspectClassTheme,
  type ProspectDraftClass,
  type ProspectHiddenArc,
  type ProspectOriginPath,
  type ProspectProfile,
  type ProspectRegion,
} from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import { MOCK_BLOODLINE_ARCHIVE } from './backgrounds.ts';
import { generateProspectDraftClass } from './class-generator.ts';
import { createMockPortraitDeckManifest } from './mock-deck.ts';
import {
  createPortraitDeckState,
  retirePortraitDealsBeforeYear,
  type PortraitDealRecord,
  type PortraitDeckState,
} from './portrait-deck.ts';
import { retireAgeForArc } from './profiles.ts';
import { formatHeight, positionLabel, seededRngSeed } from './util.ts';

const RECENT_ERA_WINDOW = 10;

export interface WeirdBuildEntry {
  readonly prospectId: string;
  readonly displayName: string;
  readonly classYear: number;
  readonly heightInches: number;
  readonly primaryPosition: Position;
  readonly overall: number;
  readonly isUnicorn: boolean;
  readonly note: string;
}

export interface ProspectDynastyAudit {
  readonly classesSimulated: number;
  readonly totalProspects: number;
  readonly duplicateNameSameClassCount: number;
  readonly duplicateNameRecentWindowCount: number;
  readonly activePortraitCollisionCount: number;
  readonly cooldownViolationCount: number;
  readonly sameClassLotteryRepeatCount: number;
  readonly sameDivisionStarterTwinCount: number;
  readonly regionCounts: Readonly<Record<ProspectRegion, number>>;
  readonly originCounts: Readonly<Record<ProspectOriginPath, number>>;
  readonly themeCounts: Readonly<Record<ProspectClassTheme, number>>;
  readonly arcCounts: Readonly<Record<ProspectHiddenArc, number>>;
  readonly unicornCount: number;
  readonly bloodlineCount: number;
  readonly nicknameCount: number;
  readonly weirdBuildCount: number;
  readonly weirdBuilds: readonly WeirdBuildEntry[];
  readonly bloodlineNames: readonly string[];
  readonly deckStats: {
    readonly standardSlots: number;
    readonly heroSlots: number;
    readonly standardDeals: number;
    readonly heroDeals: number;
    readonly uniqueStandardPortraitsUsed: number;
    readonly uniqueHeroPortraitsUsed: number;
    readonly freeStandardSlotsAtEnd: number;
    readonly peakActivePlayers: number;
    readonly activeAtEnd: number;
    readonly retiredAtEnd: number;
    readonly cooldownYears: number;
  };
  readonly portraitTagFallbacks: {
    readonly buildVibe: number;
    readonly regionBucket: number;
    readonly ageLook: number;
    readonly exhaustion: number;
    readonly lookalikeGuardRelaxed: number;
    readonly cooldownRelaxed: number;
    readonly activeCollisionForced: number;
  };
  readonly portraitFallbackCounts: Readonly<Record<PortraitFallbackReason, number>>;
  readonly bloodlineLookalikeMatches: number;
  readonly determinismDigest: string;
}

export interface SimulateProspectDynastyInput {
  readonly seed: string;
  readonly classes: number;
  readonly startYear?: number;
  readonly classSize?: number;
  readonly cooldownYears?: number;
  readonly deckManifest?: PortraitDeckManifest;
  readonly bloodlineArchive?: readonly BloodlineParent[];
}

export interface SimulateProspectDynastyResult {
  readonly classes: readonly ProspectDraftClass[];
  readonly audit: ProspectDynastyAudit;
  readonly deckState: PortraitDeckState;
  readonly spotlightYears: readonly number[];
}

export function prospectDynastyDigest(classes: readonly ProspectDraftClass[]): string {
  return seasonDigestHex(canonicalJson({ classes }));
}

function signatureTraitFor(profile: ProspectProfile): string {
  const ratings = profile.ratings;
  const scoring = (ratings.threePoint + ratings.midrange + ratings.freeThrow) / 3;
  const inside = (ratings.insideScoring + ratings.closeShot) / 2;
  const creation = (ratings.passing + ratings.ballHandling + ratings.offensiveIq) / 3;
  const defense = (ratings.perimeterDefense + ratings.interiorDefense + ratings.defensiveIq) / 3;
  const rebounding = (ratings.offensiveRebound + ratings.defensiveRebound) / 2;
  const athleticism = (ratings.speed + ratings.strength + ratings.vertical) / 3;
  const entries: Array<[number, string]> = [
    [scoring, 'silky shooting touch'],
    [inside, 'soft touch around the rim'],
    [creation, 'uncanny court vision'],
    [defense, 'junkyard defensive instincts'],
    [rebounding, 'relentless rebounding motor'],
    [athleticism, 'jaw-dropping open-floor burst'],
  ];
  entries.sort((left, right) => right[0] - left[0]);
  return entries[0]?.[1] ?? 'preternatural basketball IQ';
}

function weirdBuildFor(profile: ProspectProfile): WeirdBuildEntry | null {
  if (profile.isGenerationalUnicorn) {
    return {
      prospectId: profile.prospectId,
      displayName: profile.displayName,
      classYear: profile.classYear,
      heightInches: profile.heightInches,
      primaryPosition: profile.primaryPosition,
      overall: profile.trueOverall,
      isUnicorn: true,
      note: `Generational unicorn: ${formatHeight(profile.heightInches)} ${positionLabel(profile.primaryPosition)} with guard skill and rim protection`,
    };
  }
  const isBig = profile.primaryPosition === 'PF' || profile.primaryPosition === 'C';
  if (
    profile.originPath === 'late-bloomer' &&
    ((isBig && profile.ratings.ballHandling >= 72) || (!isBig && profile.heightInches >= 79))
  ) {
    return {
      prospectId: profile.prospectId,
      displayName: profile.displayName,
      classYear: profile.classYear,
      heightInches: profile.heightInches,
      primaryPosition: profile.primaryPosition,
      overall: profile.trueOverall,
      isUnicorn: false,
      note: `${formatHeight(profile.heightInches)} ${positionLabel(profile.primaryPosition)} who kept the handle (${String(profile.ratings.ballHandling)} handle, ${String(profile.ratings.passing)} passing)`,
    };
  }
  if (
    profile.primaryPosition === 'C' &&
    (profile.heightInches >= 88 || (profile.heightInches >= 86 && profile.ratings.threePoint >= 72))
  ) {
    return {
      prospectId: profile.prospectId,
      displayName: profile.displayName,
      classYear: profile.classYear,
      heightInches: profile.heightInches,
      primaryPosition: profile.primaryPosition,
      overall: profile.trueOverall,
      isUnicorn: false,
      note: `${formatHeight(profile.heightInches)} center with a ${String(profile.ratings.threePoint)} three-ball`,
    };
  }
  if (profile.primaryPosition === 'PG' && profile.heightInches >= 80) {
    return {
      prospectId: profile.prospectId,
      displayName: profile.displayName,
      classYear: profile.classYear,
      heightInches: profile.heightInches,
      primaryPosition: profile.primaryPosition,
      overall: profile.trueOverall,
      isUnicorn: false,
      note: `Jumbo initiator: ${formatHeight(profile.heightInches)} point guard`,
    };
  }
  return null;
}

function pickSpotlightYears(classes: readonly ProspectDraftClass[]): number[] {
  if (classes.length <= 3) return classes.map((entry) => entry.classYear);
  const selected: ProspectDraftClass[] = [];
  const take = (candidate: ProspectDraftClass | undefined): void => {
    if (candidate === undefined) return;
    if (selected.some((entry) => entry.classYear === candidate.classYear)) return;
    selected.push(candidate);
  };

  const headliner = [...classes].sort((left, right) => {
    const leftTop = left.prospects[0]?.trueOverall ?? 0;
    const rightTop = right.prospects[0]?.trueOverall ?? 0;
    const leftUnicorn = left.unicornCount > 0 ? 1 : 0;
    const rightUnicorn = right.unicornCount > 0 ? 1 : 0;
    return rightUnicorn - leftUnicorn || rightTop - leftTop || left.classYear - right.classYear;
  })[0];
  take(headliner);

  const internationalScore = (draftClass: ProspectDraftClass): number =>
    draftClass.prospects.filter(
      (prospect) =>
        !['us-south', 'us-east', 'us-midwest', 'us-west', 'canada'].includes(prospect.region),
    ).length +
    (draftClass.theme === 'international-wave' ? 4 : 0) +
    (draftClass.theme === 'land-of-the-giants' ? 1 : 0);
  const international = [...classes]
    .filter((entry) => !selected.some((picked) => picked.classYear === entry.classYear))
    .sort(
      (left, right) =>
        internationalScore(right) - internationalScore(left) || left.classYear - right.classYear,
    )[0];
  take(international);

  const quirkyScore = (draftClass: ProspectDraftClass): number =>
    draftClass.prospects.filter((prospect) => prospect.bloodline !== null).length * 4 +
    draftClass.prospects.filter((prospect) => prospect.originPath === 'late-bloomer').length * 2 +
    draftClass.prospects.filter((prospect) => weirdBuildFor(prospect) !== null).length * 3 +
    (draftClass.theme === 'weak-raw-class' ? 2 : 0);
  const quirky = [...classes]
    .filter((entry) => !selected.some((picked) => picked.classYear === entry.classYear))
    .sort(
      (left, right) =>
        quirkyScore(right) - quirkyScore(left) ||
        (left.theme !== headliner?.theme ? 1 : 0) - (right.theme !== headliner?.theme ? 1 : 0) ||
        left.classYear - right.classYear,
    )[0];
  take(quirky);

  if (selected.length < 3) {
    const remaining = classes.find(
      (entry) => !selected.some((picked) => picked.classYear === entry.classYear),
    );
    take(remaining);
  }
  return selected.map((entry) => entry.classYear).sort((left, right) => left - right);
}

export interface ClassSpotlight {
  readonly classYear: number;
  readonly theme: ProspectClassTheme;
  readonly strengthTier: ProspectDraftClass['strengthTier'];
  readonly unicornCount: number;
  readonly lotteryPicks: readonly ProspectProfile[];
  readonly lateSleepers: readonly ProspectProfile[];
  readonly bloodlines: readonly ProspectProfile[];
}

export function spotlightForClass(draftClass: ProspectDraftClass): ClassSpotlight {
  const prospects = draftClass.prospects;
  const lotteryPicks = prospects.slice(0, 3);
  const sleepersStart = Math.max(3, Math.floor(prospects.length * 0.62));
  const lateSleepers = prospects
    .slice(sleepersStart)
    .sort(
      (left, right) =>
        right.trueCeilingOverall -
          right.trueOverall -
          (left.trueCeilingOverall - left.trueOverall) || right.trueOverall - left.trueOverall,
    )
    .slice(0, 2);
  const bloodlines = prospects.filter((prospect) => prospect.bloodline !== null);
  return {
    classYear: draftClass.classYear,
    theme: draftClass.theme,
    strengthTier: draftClass.strengthTier,
    unicornCount: draftClass.unicornCount,
    lotteryPicks,
    lateSleepers,
    bloodlines,
  };
}

function countMap<K extends string>(keys: readonly K[]): Record<K, number> {
  const record = {} as Record<K, number>;
  for (const key of keys) record[key] = 0;
  return record;
}

export function simulateProspectDynasty(
  input: SimulateProspectDynastyInput,
): SimulateProspectDynastyResult {
  if (!Number.isInteger(input.classes) || input.classes < 1 || input.classes > 40) {
    throw new Error(`class count must be an integer in 1..40 (got ${String(input.classes)})`);
  }
  const startYear = input.startYear ?? 2027;
  if (!Number.isInteger(startYear) || startYear < 1990 || startYear + input.classes - 1 > 2049) {
    throw new Error(
      `start year must keep every class within 1990..2049 (got ${String(startYear)} + ${String(input.classes)} classes)`,
    );
  }
  const classSize = input.classSize ?? 15;
  if (!Number.isInteger(classSize) || classSize < 1 || classSize > 80) {
    throw new Error(`class size must be an integer in 1..80 (got ${String(classSize)})`);
  }
  const cooldownYears = input.cooldownYears ?? 22;
  if (!Number.isInteger(cooldownYears) || cooldownYears < 20 || cooldownYears > 25) {
    throw new Error(`cooldown years must be an integer in 20..25 (got ${String(cooldownYears)})`);
  }
  const manifest = input.deckManifest ?? createMockPortraitDeckManifest();
  let deckState = createPortraitDeckState(cooldownYears);
  const archive: BloodlineParent[] = [...(input.bloodlineArchive ?? MOCK_BLOODLINE_ARCHIVE)];
  const archivedIds = new Set(archive.map((parent) => parent.parentId));
  const classes: ProspectDraftClass[] = [];
  const profileById = new Map<string, ProspectProfile>();
  const recentClasses: ProspectDraftClass[] = [];
  let buildVibeFallbacks = 0;
  let regionBucketFallbacks = 0;
  let ageLookFallbacks = 0;
  let exhaustionFallbacks = 0;
  let lookalikeGuardRelaxed = 0;
  let cooldownRelaxed = 0;
  let activeCollisionForced = 0;
  let bloodlineLookalikeMatches = 0;
  const fallbackCounts = {} as Record<PortraitFallbackReason, number>;
  for (const reason of PORTRAIT_FALLBACK_REASONS) fallbackCounts[reason] = 0;

  for (let offset = 0; offset < input.classes; offset += 1) {
    const classYear = startYear + offset;
    deckState = retirePortraitDealsBeforeYear(deckState, classYear);

    for (const deal of deckState.deals) {
      if (deal.retireAtYear > classYear || archivedIds.has(deal.prospectId)) continue;
      const profile = profileById.get(deal.prospectId);
      if (profile === undefined) continue;
      archivedIds.add(profile.prospectId);
      archive.push({
        parentId: profile.prospectId,
        displayName: profile.displayName,
        surname: profile.lastName,
        region: profile.region,
        regionBucket: profile.portrait.regionBucket,
        primaryPosition: profile.primaryPosition,
        signatureTrait: signatureTraitFor(profile),
        eraLabel: `${String(Math.floor(profile.classYear / 10) * 10)}s`,
        familyPoolTag: profile.portrait.familyPoolTag,
        portraitId: profile.portrait.portraitId,
      });
    }

    while (
      recentClasses.length > 0 &&
      classYear - (recentClasses[0]?.classYear ?? classYear) >= RECENT_ERA_WINDOW
    ) {
      recentClasses.shift();
    }
    const recentNames = recentClasses.flatMap((entry) =>
      entry.prospects.map((prospect) => prospect.displayName),
    );
    const recentNicknames = recentClasses.flatMap((entry) =>
      entry.prospects
        .map((prospect) => prospect.nickname)
        .filter((nickname): nickname is string => nickname !== null),
    );
    const generated = generateProspectDraftClass({
      seed: input.seed,
      classYear,
      classSize,
      cooldownYears,
      deckManifest: manifest,
      deckState,
      bloodlineArchive: archive,
      recentNames,
      recentNicknames,
    });
    deckState = generated.nextDeckState;
    buildVibeFallbacks += generated.buildVibeFallbacks;
    regionBucketFallbacks += generated.regionBucketFallbacks;
    ageLookFallbacks += generated.ageLookFallbacks;
    exhaustionFallbacks += generated.exhaustionFallbacks;
    cooldownRelaxed += generated.cooldownRelaxedDeals;
    activeCollisionForced += generated.activeCollisionForcedDeals;
    bloodlineLookalikeMatches += generated.bloodlineLookalikeMatches;
    for (const reason of PORTRAIT_FALLBACK_REASONS) {
      fallbackCounts[reason] += generated.fallbackCounts[reason];
    }
    lookalikeGuardRelaxed += generated.fallbackCounts['lookalike-guard-relaxed'];
    classes.push(generated.draftClass);
    recentClasses.push(generated.draftClass);
    for (const prospect of generated.draftClass.prospects) {
      profileById.set(prospect.prospectId, prospect);
    }
  }

  const regionCounts = countMap<ProspectRegion>([
    'us-south',
    'us-east',
    'us-midwest',
    'us-west',
    'balkans',
    'france',
    'west-africa',
    'central-africa',
    'spain-latam',
    'canada',
    'australia-nz',
    'baltic-nordic',
    'greece',
    'east-asia',
    'uk-europe',
  ]);
  const originCounts = countMap<ProspectOriginPath>(PROSPECT_ORIGIN_PATHS);
  const themeCounts = countMap<ProspectClassTheme>(PROSPECT_CLASS_THEMES);
  const arcCounts = countMap<ProspectHiddenArc>(PROSPECT_HIDDEN_ARCS);
  const weirdBuilds: WeirdBuildEntry[] = [];
  const bloodlineNames: string[] = [];
  let unicornCount = 0;
  let bloodlineCount = 0;
  let nicknameCount = 0;
  let totalProspects = 0;

  for (const draftClass of classes) {
    themeCounts[draftClass.theme] += 1;
    for (const prospect of draftClass.prospects) {
      totalProspects += 1;
      regionCounts[prospect.region] += 1;
      originCounts[prospect.originPath] += 1;
      arcCounts[prospect.hiddenArc] += 1;
      if (prospect.isGenerationalUnicorn) unicornCount += 1;
      if (prospect.bloodline !== null) {
        bloodlineCount += 1;
        bloodlineNames.push(
          `${prospect.displayName} (${prospect.bloodline.relation} of ${prospect.bloodline.parentName}, ${String(prospect.classYear)})`,
        );
      }
      if (prospect.nickname !== null) nicknameCount += 1;
      const weird = weirdBuildFor(prospect);
      if (weird !== null) weirdBuilds.push(weird);
    }
  }

  let duplicateNameSameClassCount = 0;
  let duplicateNameRecentWindowCount = 0;
  for (const draftClass of classes) {
    const seen = new Set<string>();
    for (const prospect of draftClass.prospects) {
      if (seen.has(prospect.displayName)) duplicateNameSameClassCount += 1;
      seen.add(prospect.displayName);
    }
  }
  for (let i = 0; i < classes.length; i += 1) {
    for (let j = i + 1; j < classes.length; j += 1) {
      const left = classes[i];
      const right = classes[j];
      if (left === undefined || right === undefined) continue;
      if (right.classYear - left.classYear >= RECENT_ERA_WINDOW) continue;
      const leftNames = new Set(left.prospects.map((prospect) => prospect.displayName));
      for (const prospect of right.prospects) {
        if (leftNames.has(prospect.displayName)) duplicateNameRecentWindowCount += 1;
      }
    }
  }

  const deals = deckState.deals;
  const dealsByPortrait = new Map<string, PortraitDealRecord[]>();
  for (const deal of deals) {
    const existing = dealsByPortrait.get(deal.portraitId) ?? [];
    existing.push(deal);
    dealsByPortrait.set(deal.portraitId, existing);
  }
  let activePortraitCollisionCount = 0;
  let cooldownViolationCount = 0;
  for (const history of dealsByPortrait.values()) {
    const sorted = [...history].sort((left, right) => left.classYear - right.classYear);
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const prior = sorted[i];
        const later = sorted[j];
        if (prior === undefined || later === undefined) continue;
        const priorEnd = prior.retiredYear ?? prior.retireAtYear;
        if (priorEnd > later.classYear) {
          activePortraitCollisionCount += 1;
        } else if (later.classYear - priorEnd < cooldownYears) {
          cooldownViolationCount += 1;
        }
      }
    }
  }

  let sameClassLotteryRepeatCount = 0;
  const lotteryDealsByClass = new Map<number, PortraitDealRecord[]>();
  for (const deal of deals) {
    if (!deal.lotteryPick) continue;
    const list = lotteryDealsByClass.get(deal.classYear) ?? [];
    list.push(deal);
    lotteryDealsByClass.set(deal.classYear, list);
  }
  for (const lotteryDeals of lotteryDealsByClass.values()) {
    const seenFamilies = new Set<string>();
    const seenPortraits = new Set<string>();
    for (const deal of lotteryDeals) {
      if (seenFamilies.has(deal.familyPoolTag) || seenPortraits.has(deal.portraitId)) {
        sameClassLotteryRepeatCount += 1;
      }
      seenFamilies.add(deal.familyPoolTag);
      seenPortraits.add(deal.portraitId);
    }
  }

  let sameDivisionStarterTwinCount = 0;
  for (let i = 0; i < deals.length; i += 1) {
    const left = deals[i];
    if (left === undefined || !left.projectedStarter) continue;
    for (let j = i + 1; j < deals.length; j += 1) {
      const right = deals[j];
      if (right === undefined || !right.projectedStarter) continue;
      if (left.division !== right.division) continue;
      const leftEnd = left.retiredYear ?? left.retireAtYear;
      const rightEnd = right.retiredYear ?? right.retireAtYear;
      const overlap = Math.max(left.classYear, right.classYear) < Math.min(leftEnd, rightEnd);
      if (!overlap) continue;
      if (left.familyPoolTag === right.familyPoolTag || left.portraitId === right.portraitId) {
        sameDivisionStarterTwinCount += 1;
      }
    }
  }

  const lastYear = startYear + input.classes - 1;
  let peakActivePlayers = 0;
  let activeAtEnd = 0;
  let retiredAtEnd = 0;
  for (let offset = 0; offset < input.classes; offset += 1) {
    const year = startYear + offset;
    const active = deals.filter(
      (deal) => deal.classYear <= year && (deal.retiredYear ?? deal.retireAtYear) > year,
    ).length;
    peakActivePlayers = Math.max(peakActivePlayers, active);
  }
  for (const deal of deals) {
    const endYear = deal.retiredYear ?? deal.retireAtYear;
    if (deal.classYear <= lastYear && endYear > lastYear) activeAtEnd += 1;
    else retiredAtEnd += 1;
  }
  const standardDealList = deals.filter((deal) => deal.portraitId.startsWith('pp-std-'));
  const heroDealList = deals.filter((deal) => deal.portraitId.startsWith('pp-hero-'));
  const uniqueStandardPortraitsUsed = new Set(standardDealList.map((deal) => deal.portraitId)).size;
  const uniqueHeroPortraitsUsed = new Set(heroDealList.map((deal) => deal.portraitId)).size;

  const digest = prospectDynastyDigest(classes);
  const audit: ProspectDynastyAudit = {
    classesSimulated: classes.length,
    totalProspects,
    duplicateNameSameClassCount,
    duplicateNameRecentWindowCount,
    activePortraitCollisionCount,
    cooldownViolationCount,
    sameClassLotteryRepeatCount,
    sameDivisionStarterTwinCount,
    regionCounts,
    originCounts,
    themeCounts,
    arcCounts,
    unicornCount,
    bloodlineCount,
    nicknameCount,
    weirdBuildCount: weirdBuilds.length,
    weirdBuilds,
    bloodlineNames,
    deckStats: {
      standardSlots: manifest.standardCount,
      heroSlots: manifest.heroCount,
      standardDeals: standardDealList.length,
      heroDeals: heroDealList.length,
      uniqueStandardPortraitsUsed,
      uniqueHeroPortraitsUsed,
      freeStandardSlotsAtEnd: manifest.standardCount - uniqueStandardPortraitsUsed,
      peakActivePlayers,
      activeAtEnd,
      retiredAtEnd,
      cooldownYears,
    },
    portraitTagFallbacks: {
      buildVibe: buildVibeFallbacks,
      regionBucket: regionBucketFallbacks,
      ageLook: ageLookFallbacks,
      exhaustion: exhaustionFallbacks,
      lookalikeGuardRelaxed,
      cooldownRelaxed,
      activeCollisionForced,
    },
    portraitFallbackCounts: fallbackCounts,
    bloodlineLookalikeMatches,
    determinismDigest: digest,
  };

  return {
    classes,
    audit,
    deckState,
    spotlightYears: pickSpotlightYears(classes),
  };
}

export function retirementAgeForProspect(
  seed: string,
  classYear: number,
  prospect: ProspectProfile,
): number {
  const rng = createRng(seededRngSeed(seed, 'retire', classYear, prospect.prospectId));
  return retireAgeForArc(prospect.hiddenArc, rng);
}
