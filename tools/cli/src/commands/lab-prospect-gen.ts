import {
  CLASS_THEME_DEFINITIONS,
  ORIGIN_PATH_DEFINITIONS,
  REGION_NAME_POOLS,
  classThemeLabel,
  countPortraitDeckTags,
  createMockPortraitDeckManifest,
  formatHeight,
  simulateProspectDynasty,
  spotlightForClass,
} from '@hoop-rush/engine';
import {
  PORTRAIT_REGION_BUCKETS,
  PROSPECT_REGIONS,
  portraitDeckManifestSchema,
  prospectClassThemeSchema,
  prospectDraftClassSchema,
  type OffseasonMotivation,
  type PortraitDeckManifest,
  type ProspectDraftClass,
  type ProspectProfile,
} from '@hoop-rush/data-contracts';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';

const DEFAULT_CLASSES = 20;
const DEFAULT_CLASS_SIZE = 15;
const DEFAULT_START_YEAR = 2027;
const DEFAULT_COOLDOWN_YEARS = 22;

const MOTIVATION_LABELS: Record<OffseasonMotivation, string> = {
  'ring-chaser': 'Ring Chaser',
  'bag-chaser': 'Bag Chaser',
  'spotlight-seeker': 'Spotlight Seeker',
  loyalist: 'Loyalist',
};

const ORIGIN_LABELS: Record<string, string> = {
  'one-and-done': ORIGIN_PATH_DEFINITIONS['one-and-done'].label,
  'four-year-college': ORIGIN_PATH_DEFINITIONS['four-year-college'].label,
  'overseas-pro': ORIGIN_PATH_DEFINITIONS['overseas-pro'].label,
  'prep-academy': ORIGIN_PATH_DEFINITIONS['prep-academy'].label,
  'late-bloomer': ORIGIN_PATH_DEFINITIONS['late-bloomer'].label,
  bloodline: ORIGIN_PATH_DEFINITIONS.bloodline.label,
};

export function parseIntegerOption(raw: string | undefined, option: string, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  if (!/^-?\d+$/.test(raw)) {
    throw new UsageError(`${option} must be an integer (got "${raw}")`);
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new UsageError(`${option} must be an integer between ${String(min)} and ${String(max)} (got "${raw}")`);
  }
  return value;
}

export function normalizeProspectSeed(raw: string | undefined): string {
  if (raw === undefined) return 'prospect-gen-1';
  if (/^\d+$/.test(raw)) return `prospect-gen-${raw}`;
  if (/^[0-9a-f]{16,64}$/.test(raw)) return raw;
  throw new UsageError(`--seed must be a nonnegative integer or a 16-64 char hex seed (got "${raw}")`);
}

export function loadDeckManifest(path: string | undefined): PortraitDeckManifest {
  if (path === undefined) return createMockPortraitDeckManifest();
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new UsageError(`--deck-manifest could not be read as JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const parsed = portraitDeckManifestSchema.safeParse(raw);
  if (!parsed.success) {
    throw new UsageError(`--deck-manifest failed schema validation: ${parsed.error.message}`);
  }
  return parsed.data;
}

function keyTendencies(prospect: ProspectProfile): string {
  const t = prospect.tendencies;
  return `usage ${t.usageRate.toFixed(1)} · 3PT rate ${t.threePointRate.toFixed(1)} · pass ${t.passRate.toFixed(1)} · PnR ${t.pickAndRollBallHandlerRate.toFixed(1)}`;
}

function recipeLine(prospect: ProspectProfile): string {
  const { portrait } = prospect;
  const recipe = portrait.recipe;
  const parts = [
    `mirror ${recipe.mirror ? 'yes' : 'no'}`,
    `crop ${recipe.cropVariant}`,
    `collar ${recipe.collarVibe}`,
    `light ${recipe.lightingMood}`,
    `era ${recipe.eraFilter}`,
    `faceGear ${recipe.faceGear}`,
    `rimTint ${recipe.rimTintTeamId ?? 'none'}`,
  ];
  return `${portrait.portraitId} [${portrait.tier} · ${portrait.buildVibe}/${portrait.ageLook}/${portrait.regionBucket} · style ${portrait.styleTag ?? 'none'} · family ${portrait.familyPoolTag} · source ${portrait.source.kind} · sym ${portrait.symmetrical ? 'yes' : 'no'} · faceGear ${portrait.supportsFaceGear ? 'ready' : 'off'}] ${parts.join(' · ')}${portrait.bloodlinePoolTag === null ? '' : ` · ${portrait.bloodlinePoolTag}`}`;
}

function formatProspectBlock(label: string, prospect: ProspectProfile): string[] {
  const nickname = prospect.nickname === null ? '' : ` "${prospect.nickname}"`;
  const unicorn = prospect.isGenerationalUnicorn ? ' · GENERATIONAL UNICORN' : '';
  const bloodline =
    prospect.bloodline === null
      ? ''
      : ` · Bloodline: ${prospect.bloodline.relation} of ${prospect.bloodline.parentName} (${prospect.bloodline.inheritedTrait})`;
  return [
    `  ${label} ${prospect.displayName}${nickname}${unicorn} — ${String(prospect.age)}y ${prospect.primaryPosition} (${prospect.playablePositions.join('/')}) · ${formatHeight(prospect.heightInches)} ${String(prospect.weightLbs)} lb · ${prospect.hometown}, ${prospect.country}`,
    `      Hype: ${prospect.hypeTag} · Origin: ${ORIGIN_LABELS[prospect.originPath] ?? prospect.originPath} (${prospect.originDetail}) · Motivation: ${MOTIVATION_LABELS[prospect.motivation]}`,
    `      Bio: "${prospect.scoutingBio}"`,
    `      Shades of: ${prospect.shadesOf.join(', ')} · True ${String(prospect.trueOverall)} (${String(prospect.trueFloorOverall)}-${String(prospect.trueCeilingOverall)}) · Flags: + ${prospect.greenFlag} / - ${prospect.redFlag}`,
    `      Key tendencies: ${keyTendencies(prospect)}`,
    `      Hidden arc: ${prospect.hiddenArc} · Portrait: ${recipeLine(prospect)}${bloodline}`,
  ];
}

export function sortedCounts(record: Readonly<Record<string, number>>): string {
  return Object.entries(record)
    .filter(([, count]) => count > 0)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([key, count]) => `${key.replaceAll('-', ' ')} ${String(count)}`)
    .join(' · ');
}

function formatScorecard(result: ReturnType<typeof simulateProspectDynasty>): string[] {
  const audit = result.audit;
  const lines: string[] = [];
  lines.push('');
  lines.push('── 20-Year Variety & Anti-Clone Scorecard ──');
  lines.push(
    `${audit.duplicateNameSameClassCount === 0 && audit.duplicateNameRecentWindowCount === 0 ? 'PASS' : 'FAIL'} Duplicate names: ${String(audit.duplicateNameSameClassCount)} same-class · ${String(audit.duplicateNameRecentWindowCount)} within 10-year window`,
  );
  lines.push(
    `${audit.activePortraitCollisionCount === 0 ? 'PASS' : 'FAIL'} Active portrait collisions: ${String(audit.activePortraitCollisionCount)}`,
  );
  lines.push(
    `${audit.cooldownViolationCount === 0 ? 'PASS' : 'FAIL'} Cooldown violations (${String(audit.deckStats.cooldownYears)}y): ${String(audit.cooldownViolationCount)}`,
  );
  lines.push(
    `${audit.sameClassLotteryRepeatCount === 0 ? 'PASS' : 'FAIL'} Same-class lottery lookalikes: ${String(audit.sameClassLotteryRepeatCount)}`,
  );
  lines.push(
    `${audit.sameDivisionStarterTwinCount === 0 ? 'PASS' : 'FAIL'} Same-division starter twins: ${String(audit.sameDivisionStarterTwinCount)}`,
  );
  const deck = audit.deckStats;
  lines.push(
    `Deck usage: ${String(deck.uniqueStandardPortraitsUsed)}/${String(deck.standardSlots)} standard slots used (${String(deck.standardDeals)} deals) · ${String(deck.uniqueHeroPortraitsUsed)}/${String(deck.heroSlots)} hero slots used (${String(deck.heroDeals)} deals) · ${String(deck.freeStandardSlotsAtEnd)} free standard slots · peak active ${String(deck.peakActivePlayers)} · active at end ${String(deck.activeAtEnd)} · retired ${String(deck.retiredAtEnd)}`,
  );
  const totalProspects = Math.max(1, audit.totalProspects);
  const matches = totalProspects - audit.portraitTagFallbacks.buildVibe;
  lines.push(
    `Portrait tag fit: ${String(matches)}/${String(totalProspects)} exact build (${((100 * matches) / totalProspects).toFixed(1)}%) · ${String(audit.portraitTagFallbacks.buildVibe)} build-vibe fallbacks · ${String(audit.portraitTagFallbacks.regionBucket)} region fallbacks · ${String(audit.portraitTagFallbacks.ageLook)} age-look fallbacks · ${String(audit.portraitTagFallbacks.exhaustion)} exhaustion fallbacks`,
  );
  lines.push(
    `Portrait fallback diagnostics: lookalike-guard ${String(audit.portraitTagFallbacks.lookalikeGuardRelaxed)} · cooldown-relaxed ${String(audit.portraitTagFallbacks.cooldownRelaxed)} · active-collision-forced ${String(audit.portraitTagFallbacks.activeCollisionForced)} · Bloodline lookalike matches ${String(audit.bloodlineLookalikeMatches)}`,
  );
  lines.push(
    `Region mix: ${sortedCounts(
      Object.fromEntries(PROSPECT_REGIONS.map((region) => [REGION_NAME_POOLS[region].label, audit.regionCounts[region]])),
    )}`,
  );
  lines.push(
    `Origin mix: ${sortedCounts(
      Object.fromEntries(
        Object.entries(ORIGIN_LABELS).map(([key, label]) => [label, audit.originCounts[key as keyof typeof audit.originCounts]]),
      ),
    )}`,
  );
  lines.push(
    `Class themes: ${sortedCounts(
      Object.fromEntries(
        Object.keys(CLASS_THEME_DEFINITIONS).map((theme) => [
          classThemeLabel(theme as keyof typeof CLASS_THEME_DEFINITIONS),
          audit.themeCounts[theme as keyof typeof audit.themeCounts],
        ]),
      ),
    )}`,
  );
  lines.push(`Hidden arcs: ${sortedCounts(audit.arcCounts)}`);
  lines.push(
    `Nicknames minted: ${String(audit.nicknameCount)} · Unicorns: ${String(audit.unicornCount)} · Bloodlines: ${String(audit.bloodlineCount)} · Weird builds: ${String(audit.weirdBuildCount)}`,
  );
  if (audit.weirdBuilds.length > 0) {
    for (const weird of audit.weirdBuilds.slice(0, 12)) {
      lines.push(`  ${String(weird.classYear)} ${weird.displayName} — ${weird.note}${weird.isUnicorn ? ' [HERO]' : ''}`);
    }
    if (audit.weirdBuilds.length > 12) {
      lines.push(`  … and ${String(audit.weirdBuilds.length - 12)} more weird builds`);
    }
  }
  if (audit.bloodlineNames.length > 0) {
    lines.push('Bloodlines:');
    for (const name of audit.bloodlineNames) lines.push(`  ${name}`);
  }
  return lines;
}

function formatSpotlights(result: ReturnType<typeof simulateProspectDynasty>): string[] {
  const lines: string[] = [];
  for (const year of result.spotlightYears) {
    const draftClass = result.classes.find((entry) => entry.classYear === year);
    if (draftClass === undefined) continue;
    const spotlight = spotlightForClass(draftClass);
    lines.push('');
    lines.push(
      `=== Class Spotlight: ${String(year)} · ${classThemeLabel(draftClass.theme)} · ${draftClass.strengthTier} class · ${String(draftClass.unicornCount)} unicorn(s) ===`,
    );
    lines.push('  Lottery picks:');
    spotlight.lotteryPicks.forEach((prospect, index) => {
      lines.push(...formatProspectBlock(`#${String(index + 1)}`, prospect));
    });
    if (spotlight.lateSleepers.length > 0) {
      lines.push('  Late-round sleepers:');
      spotlight.lateSleepers.forEach((prospect) => {
        const rank = draftClass.prospects.findIndex((entry) => entry.prospectId === prospect.prospectId) + 1;
        lines.push(...formatProspectBlock(`#${String(rank)}`, prospect));
      });
    }
    if (spotlight.bloodlines.length > 0) {
      lines.push('  Bloodlines:');
      const shown = new Set([
        ...spotlight.lotteryPicks.map((prospect) => prospect.prospectId),
        ...spotlight.lateSleepers.map((prospect) => prospect.prospectId),
      ]);
      for (const prospect of spotlight.bloodlines) {
        if (shown.has(prospect.prospectId)) continue;
        const rank = draftClass.prospects.findIndex((entry) => entry.prospectId === prospect.prospectId) + 1;
        lines.push(...formatProspectBlock(`#${String(rank)}`, prospect));
      }
    }
  }
  return lines;
}

export const auditSchema = z.object({
  classesSimulated: z.number().int(),
  totalProspects: z.number().int(),
  duplicateNameSameClassCount: z.number().int(),
  duplicateNameRecentWindowCount: z.number().int(),
  activePortraitCollisionCount: z.number().int(),
  cooldownViolationCount: z.number().int(),
  sameClassLotteryRepeatCount: z.number().int(),
  sameDivisionStarterTwinCount: z.number().int(),
  regionCounts: z.record(z.string(), z.number()),
  originCounts: z.record(z.string(), z.number()),
  themeCounts: z.record(z.string(), z.number()),
  arcCounts: z.record(z.string(), z.number()),
  unicornCount: z.number().int(),
  bloodlineCount: z.number().int(),
  nicknameCount: z.number().int(),
  weirdBuildCount: z.number().int(),
  weirdBuilds: z.array(
    z.object({
      prospectId: z.string(),
      displayName: z.string(),
      classYear: z.number().int(),
      heightInches: z.number().int(),
      primaryPosition: z.string(),
      overall: z.number().int(),
      isUnicorn: z.boolean(),
      note: z.string(),
    }),
  ),
  bloodlineNames: z.array(z.string()),
  deckStats: z.object({
    standardSlots: z.number().int(),
    heroSlots: z.number().int(),
    standardDeals: z.number().int(),
    heroDeals: z.number().int(),
    uniqueStandardPortraitsUsed: z.number().int(),
    uniqueHeroPortraitsUsed: z.number().int(),
    freeStandardSlotsAtEnd: z.number().int(),
    peakActivePlayers: z.number().int(),
    activeAtEnd: z.number().int(),
    retiredAtEnd: z.number().int(),
    cooldownYears: z.number().int(),
  }),
  portraitTagFallbacks: z.object({
    buildVibe: z.number().int(),
    regionBucket: z.number().int(),
    ageLook: z.number().int(),
    exhaustion: z.number().int(),
    lookalikeGuardRelaxed: z.number().int(),
    cooldownRelaxed: z.number().int(),
    activeCollisionForced: z.number().int(),
  }),
  portraitFallbackCounts: z.record(z.string(), z.number().int()),
  bloodlineLookalikeMatches: z.number().int(),
  determinismDigest: z.string(),
});

const labProspectGenPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('lab prospect-gen'),
  seed: z.string(),
  classesRequested: z.number().int(),
  classSize: z.number().int(),
  startYear: z.number().int(),
  cooldownYears: z.number().int(),
  deck: z.object({
    schemaVersion: z.literal(2),
    manifestVersion: z.string(),
    styleSpec: z.string(),
    heroFramingSpec: z.string(),
    standardCount: z.number().int(),
    heroCount: z.number().int(),
    tagCounts: z.object({
      standard: z.number().int(),
      hero: z.number().int(),
      byBuildVibe: z.record(z.string(), z.number()),
      byAgeLook: z.record(z.string(), z.number()),
      byRegionBucket: z.record(z.string(), z.number()),
      byStyleTag: z.record(z.string(), z.number()),
      bySourceKind: z.record(z.string(), z.number()),
      symmetricalSlots: z.number().int(),
      supportsFaceGearSlots: z.number().int(),
      compatibleFaceGearSlots: z.number().int(),
      familyPoolTags: z.number().int(),
    }),
  }),
  spotlightYears: z.array(z.number().int()),
  classes: z.array(prospectDraftClassSchema),
  audit: auditSchema,
  determinism: z.object({ ok: z.boolean(), digest: z.string() }),
});

export interface LabProspectGenArgs {
  classes?: string;
  'class-size'?: string;
  'start-year'?: string;
  cooldown?: string;
  seed?: string;
  'deck-manifest'?: string;
}

export function runProspectLab(
  args: LabProspectGenArgs,
  defaults: { readonly classes: number; readonly classSize: number; readonly startYear: number; readonly cooldownYears: number },
) {
  const classesRequested = parseIntegerOption(args.classes, '--classes', defaults.classes, 1, 40);
  const classSize = parseIntegerOption(args['class-size'], '--class-size', defaults.classSize, 1, 80);
  const startYear = parseIntegerOption(args['start-year'], '--start-year', defaults.startYear, 1990, 2049);
  const cooldownYears = parseIntegerOption(args.cooldown, '--cooldown', defaults.cooldownYears, 20, 25);
  if (startYear + classesRequested - 1 > 2049) {
    throw new UsageError(`--start-year + --classes must stay within 2049 (got ${String(startYear)} + ${String(classesRequested)} classes)`);
  }
  const seed = normalizeProspectSeed(args.seed);
  const manifest = loadDeckManifest(args['deck-manifest']);
  const tagCounts = countPortraitDeckTags(manifest);

  let first: ReturnType<typeof simulateProspectDynasty>;
  try {
    first = simulateProspectDynasty({ seed, classes: classesRequested, startYear, classSize, cooldownYears, deckManifest: manifest });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  const second = simulateProspectDynasty({ seed, classes: classesRequested, startYear, classSize, cooldownYears, deckManifest: manifest });
  const determinismOk = first.audit.determinismDigest === second.audit.determinismDigest;

  const failures: string[] = [];
  const audit = first.audit;
  if (audit.duplicateNameSameClassCount > 0) {
    failures.push(`${String(audit.duplicateNameSameClassCount)} duplicate names within a class`);
  }
  if (audit.duplicateNameRecentWindowCount > 0) {
    failures.push(`${String(audit.duplicateNameRecentWindowCount)} duplicate names within the 10-year window`);
  }
  if (audit.activePortraitCollisionCount > 0) {
    failures.push(`${String(audit.activePortraitCollisionCount)} active portrait collisions`);
  }
  if (audit.cooldownViolationCount > 0) {
    failures.push(`${String(audit.cooldownViolationCount)} portrait cooldown violations`);
  }
  if (audit.sameClassLotteryRepeatCount > 0) {
    failures.push(`${String(audit.sameClassLotteryRepeatCount)} same-class lottery lookalike repeats`);
  }
  if (audit.sameDivisionStarterTwinCount > 0) {
    failures.push(`${String(audit.sameDivisionStarterTwinCount)} same-division starter twins`);
  }
  if (!determinismOk) failures.push('determinism check failed: repeated runs diverged');
  return { classesRequested, classSize, startYear, cooldownYears, seed, manifest, tagCounts, first, audit, determinismOk, failures };
}

export function labProspectGen(args: LabProspectGenArgs): CliReport {
  const { classesRequested, classSize, startYear, cooldownYears, seed, manifest, tagCounts, first, audit, determinismOk, failures } =
    runProspectLab(args, {
      classes: DEFAULT_CLASSES,
      classSize: DEFAULT_CLASS_SIZE,
      startYear: DEFAULT_START_YEAR,
      cooldownYears: DEFAULT_COOLDOWN_YEARS,
    });

  const details: string[] = [];
  details.push(
    `Prospect & Portrait Lab — ${String(classesRequested)} classes × ${String(classSize)} prospects (${String(startYear)}-${String(startYear + classesRequested - 1)}) · seed ${seed} · cooldown ${String(cooldownYears)}y`,
  );
  details.push(
    `Deck: ${manifest.manifestVersion} · ${String(manifest.standardCount)} standard / ${String(manifest.heroCount)} hero slots · ${manifest.styleSpec}`,
  );
  details.push(
    `Deck tags: builds ${sortedCounts(tagCounts.byBuildVibe)} · ages ${sortedCounts(tagCounts.byAgeLook)} · regions ${sortedCounts(tagCounts.byRegionBucket)} · symmetrical ${String(tagCounts.symmetricalSlots)} · hero face-gear slots ${String(tagCounts.supportsFaceGearSlots)} · style tags ${sortedCounts(tagCounts.byStyleTag)} · family pools ${String(tagCounts.familyPoolTags)}`,
  );
  details.push(...formatSpotlights(first));
  details.push(...formatScorecard(first));
  details.push(
    `${determinismOk ? 'PASS' : 'FAIL'} Determinism: ${determinismOk ? 'identical across 2 runs' : 'MISMATCH'} · digest ${audit.determinismDigest}`,
  );

  const payload = labProspectGenPayloadSchema.parse({
    schemaVersion: 1,
    command: 'lab prospect-gen',
    seed,
    classesRequested,
    classSize,
    startYear,
    cooldownYears,
    deck: {
      schemaVersion: manifest.schemaVersion,
      manifestVersion: manifest.manifestVersion,
      styleSpec: manifest.styleSpec,
      heroFramingSpec: manifest.heroFramingSpec,
      standardCount: manifest.standardCount,
      heroCount: manifest.heroCount,
      tagCounts: {
        standard: tagCounts.standard,
        hero: tagCounts.hero,
        byBuildVibe: tagCounts.byBuildVibe,
        byAgeLook: tagCounts.byAgeLook,
        byRegionBucket: tagCounts.byRegionBucket,
        byStyleTag: tagCounts.byStyleTag,
        bySourceKind: tagCounts.bySourceKind,
        symmetricalSlots: tagCounts.symmetricalSlots,
        supportsFaceGearSlots: tagCounts.supportsFaceGearSlots,
        compatibleFaceGearSlots: tagCounts.compatibleFaceGearSlots,
        familyPoolTags: tagCounts.familyPoolTags,
      },
    },
    spotlightYears: [...first.spotlightYears],
    classes: first.classes as ProspectDraftClass[],
    audit,
    determinism: { ok: determinismOk, digest: audit.determinismDigest },
  });

  return makeReport(
    'lab prospect-gen',
    {
      classes: classesRequested,
      classSize,
      startYear,
      cooldownYears,
      seed,
      manifestVersion: manifest.manifestVersion,
      portraitRegionBuckets: [...PORTRAIT_REGION_BUCKETS],
      themes: prospectClassThemeSchema.options,
    },
    { details, failures, payload },
  );
}
