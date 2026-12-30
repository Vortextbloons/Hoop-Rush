import {
  CLASS_THEME_DEFINITIONS,
  ORIGIN_PATH_DEFINITIONS,
  REGION_NAME_POOLS,
  buildPortraitGenerationBlueprint,
  classThemeLabel,
  countPortraitDeckTags,
  createMockPortraitDeckManifest,
  fillPortraitPromptTemplate,
  simulateProspectDynasty,
} from '@hoop-rush/engine';
import {
  PORTRAIT_FACE_GEAR_TAGS,
  PORTRAIT_REGION_BUCKETS,
  PORTRAIT_SOURCE_KINDS,
  PORTRAIT_STYLE_TAGS,
  PROSPECT_REGIONS,
  portraitGenerationBlueprintSchema,
  type PortraitDeckManifest,
} from '@hoop-rush/data-contracts';
import { z } from 'zod';
import { UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import {
  auditSchema,
  loadDeckManifest,
  normalizeProspectSeed,
  parseIntegerOption,
} from './lab-prospect-gen.ts';

const DEFAULT_CLASSES = 25;
const DEFAULT_CLASS_SIZE = 12;
const DEFAULT_START_YEAR = 2025;
const DEFAULT_COOLDOWN_YEARS = 22;

function sortedCounts(record: Readonly<Record<string, number>>): string {
  return Object.entries(record)
    .filter(([, count]) => count > 0)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([key, count]) => `${key.replaceAll('-', ' ')} ${String(count)}`)
    .join(' · ');
}

const deckTagCountsSchema = z.object({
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
});

const heroShelfSlotSchema = z.object({
  portraitId: z.string(),
  buildVibe: z.string(),
  regionBucket: z.string(),
  ageLook: z.string(),
  styleTag: z.string().nullable(),
  supportsFaceGear: z.boolean(),
  compatibleFaceGear: z.array(z.string()),
});

const labPortraitDeckPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('lab portrait-deck'),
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
    tagCounts: deckTagCountsSchema,
  }),
  heroShelf: z.array(heroShelfSlotSchema),
  audit: auditSchema,
  blueprint: portraitGenerationBlueprintSchema,
  determinism: z.object({ ok: z.boolean(), digest: z.string() }),
});

function formatCustomizationSeam(manifest: PortraitDeckManifest): string[] {
  const lines: string[] = [];
  const heroSlots = manifest.slots.filter((slot) => slot.tier === 'hero');
  const standardSlots = manifest.slots.filter((slot) => slot.tier === 'standard');
  const blockedStandard = standardSlots.filter(
    (slot) => !slot.supportsFaceGear && slot.compatibleFaceGear.length === 0,
  );
  lines.push('');
  lines.push('── Customization-Ready Hero Shelf (future MyPlayer / locker seam) ──');
  lines.push(
    `Hero shelf: ${String(heroSlots.length)} slots · supportsFaceGear ${String(heroSlots.filter((slot) => slot.supportsFaceGear).length)} · style tags ${sortedCounts(Object.fromEntries(PORTRAIT_STYLE_TAGS.map((tag) => [tag, heroSlots.filter((slot) => slot.styleTag === tag).length])))}`,
  );
  lines.push(
    `Face gear options: ${PORTRAIT_FACE_GEAR_TAGS.join(', ')} · source variants: ${PORTRAIT_SOURCE_KINDS.join(', ')}`,
  );
  lines.push(
    `${blockedStandard.length === standardSlots.length ? 'PASS' : 'FAIL'} Non-Hero face-gear overlay block: ${String(blockedStandard.length)}/${String(standardSlots.length)} standard slots have supportsFaceGear=false and no compatibleFaceGear`,
  );
  for (const slot of heroSlots.slice(0, 6)) {
    lines.push(
      `  ${slot.portraitId} — ${slot.buildVibe}/${slot.regionBucket}/${slot.ageLook} · style ${slot.styleTag ?? 'none'} · faceGear ${slot.compatibleFaceGear.length} option(s) · family ${slot.familyPoolTag}`,
    );
  }
  if (heroSlots.length > 6) lines.push(`  … and ${String(heroSlots.length - 6)} more hero slots`);
  return lines;
}

function formatBlueprint(blueprint: ReturnType<typeof buildPortraitGenerationBlueprint>): string[] {
  const lines: string[] = [];
  lines.push('');
  lines.push('── Offline Portrait Generation Blueprint ──');
  lines.push(
    `Recommended pack: ${String(blueprint.totalRecommendedBase)} base headshots + ${String(blueprint.totalRecommendedHero)} hero headshots across ${String(blueprint.buckets.length)} active buckets (${String(blueprint.safetyHeadroomPct)}% safety headroom).`,
  );
  lines.push(`Style spec: ${blueprint.styleSpec}`);
  lines.push(`Hero framing: ${blueprint.heroFramingSpec}`);
  const topBuckets = [...blueprint.buckets]
    .sort(
      (left, right) =>
        right.demandCount - left.demandCount ||
        right.recommendedCount - left.recommendedCount ||
        left.tier.localeCompare(right.tier) ||
        left.buildVibe.localeCompare(right.buildVibe) ||
        left.regionBucket.localeCompare(right.regionBucket) ||
        left.ageLook.localeCompare(right.ageLook),
    )
    .slice(0, 15);
  lines.push('Top demand buckets (draw demand / assigned / recommended):');
  for (const bucket of topBuckets) {
    lines.push(
      `  ${bucket.tier} ${bucket.buildVibe} · ${bucket.regionBucket} · ${bucket.ageLook} — ${String(bucket.demandCount)} demand / ${String(bucket.assignedCount)} assigned → ${String(bucket.recommendedCount)} headshots (${bucket.promptTemplateId})`,
    );
  }
  if (blueprint.buckets.length > topBuckets.length) {
    lines.push(
      `  … and ${String(blueprint.buckets.length - topBuckets.length)} more buckets in JSON payload`,
    );
  }
  lines.push('Base prompt template:');
  lines.push(`  ${blueprint.basePromptTemplate}`);
  lines.push('Hero prompt template:');
  lines.push(`  ${blueprint.heroPromptTemplate}`);
  const exampleBucket = blueprint.buckets[0];
  if (exampleBucket !== undefined) {
    lines.push('Example filled prompt:');
    lines.push(`  ${fillPortraitPromptTemplate(blueprint.basePromptTemplate, exampleBucket)}`);
  }
  return lines;
}

function formatScorecard(
  result: ReturnType<typeof simulateProspectDynasty>,
  blueprint: ReturnType<typeof buildPortraitGenerationBlueprint>,
): string[] {
  const audit = result.audit;
  const lines: string[] = [];
  lines.push('');
  lines.push(`── ${String(audit.classesSimulated)}-Year Anti-Clone & Deck Audit ──`);
  lines.push(
    `${audit.duplicateNameSameClassCount === 0 && audit.duplicateNameRecentWindowCount === 0 ? 'PASS' : 'FAIL'} Duplicate names: ${String(audit.duplicateNameSameClassCount)} same-class · ${String(audit.duplicateNameRecentWindowCount)} within 10-year window`,
  );
  lines.push(
    `${audit.activePortraitCollisionCount === 0 ? 'PASS' : 'FAIL'} Active portrait collisions: ${String(audit.activePortraitCollisionCount)}`,
  );
  lines.push(
    `${audit.cooldownViolationCount === 0 ? 'PASS' : 'FAIL'} Retirement cooldown violations (${String(audit.deckStats.cooldownYears)}y): ${String(audit.cooldownViolationCount)}`,
  );
  lines.push(
    `${audit.sameClassLotteryRepeatCount === 0 ? 'PASS' : 'FAIL'} Same-class lottery lookalike repeats: ${String(audit.sameClassLotteryRepeatCount)}`,
  );
  lines.push(
    `${audit.sameDivisionStarterTwinCount === 0 ? 'PASS' : 'FAIL'} Same-division starter twins: ${String(audit.sameDivisionStarterTwinCount)}`,
  );
  const deck = audit.deckStats;
  lines.push(
    `Deck usage: ${String(deck.uniqueStandardPortraitsUsed)}/${String(deck.standardSlots)} base slots used (${String(deck.standardDeals)} deals) · ${String(deck.uniqueHeroPortraitsUsed)}/${String(deck.heroSlots)} hero slots used (${String(deck.heroDeals)} deals) · ${String(deck.freeStandardSlotsAtEnd)} free base slots · peak active ${String(deck.peakActivePlayers)} · active at end ${String(deck.activeAtEnd)} · retired ${String(deck.retiredAtEnd)}`,
  );
  const fallbacks = audit.portraitTagFallbacks;
  const fallbackSummary = Object.entries(audit.portraitFallbackCounts)
    .filter(([, count]) => count > 0)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([reason, count]) => `${reason} ${String(count)}`)
    .join(' · ');
  lines.push(
    `Bucket exhaustion warnings: ${String(fallbacks.exhaustion)} fallback deals · ${String(fallbacks.buildVibe)} build-vibe · ${String(fallbacks.regionBucket)} region-bucket · ${String(fallbacks.ageLook)} age-look · lookalike-guard ${String(fallbacks.lookalikeGuardRelaxed)} · cooldown-relaxed ${String(fallbacks.cooldownRelaxed)} · active-collision-forced ${String(fallbacks.activeCollisionForced)}${fallbackSummary === '' ? '' : ` (${fallbackSummary})`}`,
  );
  lines.push(
    `Bloodlines: ${String(audit.bloodlineCount)} · Bloodline lookalike pairings: ${String(audit.bloodlineLookalikeMatches)} · Unicorns: ${String(audit.unicornCount)} · Nicknames: ${String(audit.nicknameCount)} · Weird builds: ${String(audit.weirdBuildCount)}`,
  );
  if (audit.bloodlineNames.length > 0) {
    lines.push('Bloodline names:');
    for (const name of audit.bloodlineNames.slice(0, 12)) lines.push(`  ${name}`);
    if (audit.bloodlineNames.length > 12) {
      lines.push(`  … and ${String(audit.bloodlineNames.length - 12)} more`);
    }
  }
  lines.push(
    `Region mix: ${sortedCounts(
      Object.fromEntries(
        PROSPECT_REGIONS.map((region) => [
          REGION_NAME_POOLS[region].label,
          audit.regionCounts[region],
        ]),
      ),
    )}`,
  );
  lines.push(
    `Origin mix: ${sortedCounts(
      Object.fromEntries(
        Object.keys(ORIGIN_PATH_DEFINITIONS).map((key) => [
          ORIGIN_PATH_DEFINITIONS[key as keyof typeof ORIGIN_PATH_DEFINITIONS].label,
          audit.originCounts[key as keyof typeof audit.originCounts],
        ]),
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
    `Blueprint coverage: ${String(blueprint.totalRecommendedBase)} recommended base + ${String(blueprint.totalRecommendedHero)} hero headshots for ${String(audit.totalProspects)} prospects`,
  );
  return lines;
}

export interface LabPortraitDeckArgs {
  classes?: string;
  'class-size'?: string;
  'start-year'?: string;
  cooldown?: string;
  seed?: string;
  'deck-manifest'?: string;
}

export function labPortraitDeck(args: LabPortraitDeckArgs): CliReport {
  const classesRequested = parseIntegerOption(args.classes, '--classes', DEFAULT_CLASSES, 1, 40);
  const classSize = parseIntegerOption(
    args['class-size'],
    '--class-size',
    DEFAULT_CLASS_SIZE,
    1,
    80,
  );
  const startYear = parseIntegerOption(
    args['start-year'],
    '--start-year',
    DEFAULT_START_YEAR,
    1990,
    2049,
  );
  const cooldownYears = parseIntegerOption(
    args.cooldown,
    '--cooldown',
    DEFAULT_COOLDOWN_YEARS,
    20,
    25,
  );
  if (startYear + classesRequested - 1 > 2049) {
    throw new UsageError(
      `--start-year + --classes must stay within 2049 (got ${String(startYear)} + ${String(classesRequested)} classes)`,
    );
  }
  const seed = normalizeProspectSeed(args.seed);
  const manifest = loadDeckManifest(args['deck-manifest']);
  const tagCounts = countPortraitDeckTags(manifest);

  let first: ReturnType<typeof simulateProspectDynasty>;
  try {
    first = simulateProspectDynasty({
      seed,
      classes: classesRequested,
      startYear,
      classSize,
      cooldownYears,
      deckManifest: manifest,
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  const second = simulateProspectDynasty({
    seed,
    classes: classesRequested,
    startYear,
    classSize,
    cooldownYears,
    deckManifest: manifest,
  });
  const determinismOk = first.audit.determinismDigest === second.audit.determinismDigest;
  const blueprint = buildPortraitGenerationBlueprint({ classes: first.classes });

  const failures: string[] = [];
  const audit = first.audit;
  if (audit.duplicateNameSameClassCount > 0) {
    failures.push(`${String(audit.duplicateNameSameClassCount)} duplicate names within a class`);
  }
  if (audit.duplicateNameRecentWindowCount > 0) {
    failures.push(
      `${String(audit.duplicateNameRecentWindowCount)} duplicate names within the 10-year window`,
    );
  }
  if (audit.activePortraitCollisionCount > 0) {
    failures.push(`${String(audit.activePortraitCollisionCount)} active portrait collisions`);
  }
  if (audit.cooldownViolationCount > 0) {
    failures.push(`${String(audit.cooldownViolationCount)} portrait cooldown violations`);
  }
  if (audit.sameClassLotteryRepeatCount > 0) {
    failures.push(
      `${String(audit.sameClassLotteryRepeatCount)} same-class lottery lookalike repeats`,
    );
  }
  if (audit.sameDivisionStarterTwinCount > 0) {
    failures.push(`${String(audit.sameDivisionStarterTwinCount)} same-division starter twins`);
  }
  if (!determinismOk) failures.push('determinism check failed: repeated runs diverged');

  const details: string[] = [];
  details.push(
    `Portrait Deck Lab — ${String(classesRequested)} classes × ${String(classSize)} prospects (${String(startYear)}-${String(startYear + classesRequested - 1)}) · seed ${seed} · cooldown ${String(cooldownYears)}y`,
  );
  details.push(
    `Deck: ${manifest.manifestVersion} · ${String(manifest.standardCount)} base / ${String(manifest.heroCount)} hero headshots · ${manifest.styleSpec}`,
  );
  details.push(
    `Deck tags: builds ${sortedCounts(tagCounts.byBuildVibe)} · ages ${sortedCounts(tagCounts.byAgeLook)} · regions ${sortedCounts(tagCounts.byRegionBucket)} · symmetrical ${String(tagCounts.symmetricalSlots)} · hero face-gear slots ${String(tagCounts.supportsFaceGearSlots)} · style tags ${sortedCounts(tagCounts.byStyleTag)} · sources ${sortedCounts(tagCounts.bySourceKind)}`,
  );
  details.push(...formatScorecard(first, blueprint));
  details.push(...formatCustomizationSeam(manifest));
  details.push(...formatBlueprint(blueprint));
  details.push(
    `${determinismOk ? 'PASS' : 'FAIL'} Determinism: ${determinismOk ? 'identical across 2 runs' : 'MISMATCH'} · digest ${audit.determinismDigest}`,
  );

  const heroShelf = manifest.slots
    .filter((slot) => slot.tier === 'hero')
    .map((slot) => ({
      portraitId: slot.portraitId,
      buildVibe: slot.buildVibe,
      regionBucket: slot.regionBucket,
      ageLook: slot.ageLook,
      styleTag: slot.styleTag,
      supportsFaceGear: slot.supportsFaceGear,
      compatibleFaceGear: [...slot.compatibleFaceGear],
    }));

  const payload = labPortraitDeckPayloadSchema.parse({
    schemaVersion: 1,
    command: 'lab portrait-deck',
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
    heroShelf,
    audit,
    blueprint,
    determinism: { ok: determinismOk, digest: audit.determinismDigest },
  });

  return makeReport(
    'lab portrait-deck',
    {
      classes: classesRequested,
      classSize,
      startYear,
      cooldownYears,
      seed,
      manifestVersion: manifest.manifestVersion,
      portraitRegionBuckets: [...PORTRAIT_REGION_BUCKETS],
      styleTags: [...PORTRAIT_STYLE_TAGS],
      faceGearTags: [...PORTRAIT_FACE_GEAR_TAGS],
    },
    { details, failures, payload },
  );
}
