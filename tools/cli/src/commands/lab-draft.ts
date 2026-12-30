import {
  draftNightResultSchema,
  franchiseIdSchema,
  scoutingLevelSchema,
  type DraftNightInput,
  type DraftNightResult,
  type DraftProspect,
  type DraftTeam,
  type GmPersonality,
  type Position,
  type ScoutingLevel,
  type SeasonDraftCandidate,
} from '@hoop-rush/data-contracts';
import { archetypeLabelFor, fnv1a32, simulateDraftNight } from '@hoop-rush/engine';
import { z } from 'zod';
import { UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { createPackagedData } from './data-loader.ts';

export const LAB_DRAFT_ASSUMPTIONS: readonly string[] = [
  'Class year YYYY maps to the packaged YYYY-(YY+1) season pool in draft-catalog.json.',
  "Hidden true ratings use each player's packaged peak-season overall as a potential proxy (the dataset has no draft-age or rookie rows).",
  'Prospect ages (19-23) are synthesized deterministically from the player id because the dataset carries no birth or draft-age field.',
  'The top-4 draw uses sequential weighted sampling from the flattened odds table; picks 5-14 follow inverse record.',
  'Fog widths by level: unscouted is widest, basic narrower, full-workout narrowest — but never a pinpoint.',
];

const GM_LABELS: Record<GmPersonality, string> = {
  'win-now': 'Win Now',
  'youth-movement': 'Youth Movement',
  balanced: 'Balanced',
  chaos: 'Chaos GM',
};

export function classSeasonKey(classYear: number): string {
  return `${String(classYear)}-${String((classYear + 1) % 100).padStart(2, '0')}`;
}

export function parseClassYear(raw: string | undefined): number {
  if (raw === undefined) return 2021;
  if (!/^\d{4}$/.test(raw)) {
    throw new UsageError(`--class must be a four-digit draft year (got "${raw}")`);
  }
  const year = Number(raw);
  if (year < 1960 || year > 2026) {
    throw new UsageError(`--class must be between 1960 and 2026 (got "${raw}")`);
  }
  return year;
}

export function parseScoutingLevel(raw: string | undefined): ScoutingLevel {
  if (raw === undefined) return 'basic';
  const parsed = scoutingLevelSchema.safeParse(raw);
  if (!parsed.success) {
    throw new UsageError(
      `--scouting-level must be unscouted, basic, or full-workout (got "${raw}")`,
    );
  }
  return parsed.data;
}

export function normalizeLabSeed(raw: string | undefined): string {
  if (raw === undefined) return 'draft-lab-1';
  if (/^\d+$/.test(raw)) return `draft-lab-${raw}`;
  if (/^[0-9a-f]{16,64}$/.test(raw)) return raw;
  throw new UsageError(
    `--seed must be a nonnegative integer or a 16-64 char hex seed (got "${raw}")`,
  );
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

interface CatalogCandidateShape {
  playerId: string;
  displayName: string;
  seasonKey: string;
  positions: SeasonDraftCandidate['positions'];
  summaryRatings: SeasonDraftCandidate['summaryRatings'];
  detailedRatings: SeasonDraftCandidate['detailedRatings'];
  tendencies?: SeasonDraftCandidate['tendencies'];
}

/**
 * Resolves broad group-collapsed catalog primaries (PG for PG/SG guards, SF
 * for PF/SF forwards) into true basketball primaries using passing/handling
 * vs off-ball shooting for guards, and rebounding/interior/post vs perimeter
 * skills for forwards.
 */
export function resolveRealisticPrimaryPosition(candidate: CatalogCandidateShape): Position {
  const primary = candidate.positions.primary;
  const playable = new Set(candidate.positions.playable);
  const r = candidate.detailedRatings;
  const t = candidate.tendencies;

  if (primary === 'PG' && playable.has('SG')) {
    const pgScore =
      r.passing * 1.4 +
      r.ballHandling * 0.9 +
      r.offensiveIq * 0.5 +
      (t !== undefined ? t.passRate * 2.1 + t.pickAndRollBallHandlerRate * 1.2 : 0);
    const sgScore =
      r.threePoint * 1.0 +
      r.midrange * 0.6 +
      r.perimeterDefense * 0.5 +
      r.vertical * 0.4 +
      (t !== undefined ? t.spotUpRate * 1.6 + t.threePointRate * 0.9 : 0) +
      (t !== undefined ? 0 : 12);
    if (sgScore > pgScore) return 'SG';
  }
  if (primary === 'SF' && playable.has('PF')) {
    const pfScore =
      r.defensiveRebound * 1.15 +
      r.offensiveRebound * 0.8 +
      r.interiorDefense * 1.1 +
      r.strength * 0.9 +
      r.block * 0.65 +
      (t !== undefined
        ? t.postUpRate * 2.0 + t.pickAndRollRollManRate * 1.6 + t.rimFrequency * 0.4
        : 0);
    const sfScore =
      r.threePoint * 1.0 +
      r.ballHandling * 0.8 +
      r.speed * 0.9 +
      r.perimeterDefense * 0.95 +
      r.passing * 0.6 +
      (t !== undefined ? t.spotUpRate * 0.9 + t.driveRate * 1.0 + t.threePointRate * 0.6 : 0);
    if (pfScore > sfScore) return 'PF';
  }
  return primary;
}

/**
 * Builds lab prospects from one packaged season: one row per player (the
 * highest-rated peak row wins), ranked by true overall, capped at the
 * 72-deep pool a two-round lab draft draws from.
 */
export function draftProspectsFromCatalog(
  candidates: readonly CatalogCandidateShape[],
  seasonKey: string,
  limit = 72,
): DraftProspect[] {
  const bestByPlayer = new Map<string, CatalogCandidateShape>();
  for (const candidate of candidates) {
    if (candidate.seasonKey !== seasonKey) continue;
    const existing = bestByPlayer.get(candidate.playerId);
    if (
      existing === undefined ||
      candidate.summaryRatings.overallRating > existing.summaryRatings.overallRating
    ) {
      bestByPlayer.set(candidate.playerId, candidate);
    }
  }
  const ranked = [...bestByPlayer.values()].sort((a, b) => {
    if (b.summaryRatings.overallRating !== a.summaryRatings.overallRating) {
      return b.summaryRatings.overallRating - a.summaryRatings.overallRating;
    }
    if (a.displayName < b.displayName) return -1;
    if (a.displayName > b.displayName) return 1;
    return 0;
  });

  return ranked.slice(0, limit).map((candidate) => {
    const hash = fnv1a32(candidate.playerId) >>> 0;
    const ratings = candidate.detailedRatings;
    const skills = {
      shooting: clampInt(
        ratings.threePoint * 0.45 + ratings.midrange * 0.3 + ratings.freeThrow * 0.25,
        0,
        100,
      ),
      creation: clampInt(
        ratings.ballHandling * 0.4 + ratings.passing * 0.35 + ratings.offensiveIq * 0.25,
        0,
        100,
      ),
      defense: clampInt(
        (ratings.perimeterDefense + ratings.interiorDefense + ratings.defensiveIq) / 3,
        0,
        100,
      ),
      rebounding: clampInt((ratings.offensiveRebound + ratings.defensiveRebound) / 2, 0, 100),
      athleticism: clampInt((ratings.speed + ratings.strength + ratings.vertical) / 3, 0, 100),
    };
    const trueOverall = clampInt(candidate.summaryRatings.overallRating, 45, 99);
    const floorSpread = 3 + (hash % 8);
    const ceilingSpread = 3 + ((hash >>> 3) % 10);
    const primary = resolveRealisticPrimaryPosition(candidate);
    const playable = [...new Set([primary, ...candidate.positions.playable])].sort();
    return {
      prospectId: candidate.playerId,
      displayName: candidate.displayName,
      primaryPosition: primary,
      playablePositions: playable,
      age: 19 + (hash % 5),
      trueOverall,
      trueFloorOverall: clampInt(trueOverall - floorSpread, 40, 99),
      trueCeilingOverall: clampInt(trueOverall + ceilingSpread, 40, 99),
      skills,
      compArchetype: archetypeLabelFor(primary, skills),
    };
  });
}

export interface LabFranchise {
  franchiseId: string;
  displayName: string;
}

const ROSTER_PATTERNS: readonly Position[][] = [
  ['PG', 'SG', 'SF', 'PF'],
  ['PG', 'SG', 'SF', 'PF', 'C'],
  ['SG', 'SF', 'C'],
];

const GM_CYCLE: readonly GmPersonality[] = ['youth-movement', 'win-now', 'balanced', 'chaos'];

/**
 * Deterministic lab scenario over the 30 modern franchises: the first 14
 * (alphabetical franchise id) form the lottery field, the next 16 hold
 * picks 15-30, and four illustrative obligations exercise every
 * protection/swap path.
 */
export function buildLabDraftNightInput(args: {
  prospects: readonly DraftProspect[];
  franchises: readonly LabFranchise[];
  seed: string;
  scoutingLevel: ScoutingLevel;
}): DraftNightInput {
  const franchises = [...args.franchises].sort((a, b) => {
    if (a.franchiseId < b.franchiseId) return -1;
    if (a.franchiseId > b.franchiseId) return 1;
    return 0;
  });
  if (franchises.length < 30) {
    throw new UsageError(`lab draft needs 30 franchises (got ${String(franchises.length)})`);
  }
  const lotteryFranchises = franchises.slice(0, 14);
  const playoffFranchises = franchises.slice(14, 30);
  const at = (index: number): LabFranchise => {
    const franchise = franchises[index];
    if (franchise === undefined)
      throw new Error(`lab draft: missing franchise at ${String(index)}`);
    return franchise;
  };
  const seedOffset = (fnv1a32(args.seed) >>> 0) % 3;

  const lotteryEntries = lotteryFranchises.map((franchise, index) => ({
    teamId: franchiseIdSchema.parse(franchise.franchiseId),
    displayName: franchise.displayName,
    preLotterySlot: index + 1,
    wins: 13 + (index + 1),
  }));
  const pickObligations = [
    {
      pickId: 'lab-worst-top3',
      originalTeamId: franchiseIdSchema.parse(at(0).franchiseId),
      currentHolderTeamId: franchiseIdSchema.parse(at(14).franchiseId),
      currentHolderDisplayName: at(14).displayName,
      protection: 'top-3' as const,
    },
    {
      pickId: 'lab-slot5-unprotected',
      originalTeamId: franchiseIdSchema.parse(at(4).franchiseId),
      currentHolderTeamId: franchiseIdSchema.parse(at(13).franchiseId),
      currentHolderDisplayName: at(13).displayName,
      protection: 'unprotected' as const,
    },
    {
      pickId: 'lab-lottery-protected',
      originalTeamId: franchiseIdSchema.parse(at(6).franchiseId),
      currentHolderTeamId: franchiseIdSchema.parse(at(15).franchiseId),
      currentHolderDisplayName: at(15).displayName,
      protection: 'lottery' as const,
    },
    {
      pickId: 'lab-swap',
      originalTeamId: franchiseIdSchema.parse(at(10).franchiseId),
      currentHolderTeamId: franchiseIdSchema.parse(at(10).franchiseId),
      currentHolderDisplayName: at(10).displayName,
      protection: 'unprotected' as const,
      swapCounterpartyTeamId: franchiseIdSchema.parse(at(12).franchiseId),
    },
  ];
  const teams: DraftTeam[] = franchises.slice(0, 30).map((franchise, index) => {
    const pattern = ROSTER_PATTERNS[index % ROSTER_PATTERNS.length] ?? [
      'PG',
      'SG',
      'SF',
      'PF',
      'C',
    ];
    const personality = GM_CYCLE[(index + seedOffset) % GM_CYCLE.length] ?? 'balanced';
    return {
      teamId: franchiseIdSchema.parse(franchise.franchiseId),
      displayName: franchise.displayName,
      gmPersonality: personality,
      rosterPositions: [...pattern],
      hasFranchiseCenter: index % ROSTER_PATTERNS.length === 1 && index % 2 === 0,
    };
  });

  return {
    seed: args.seed,
    scoutingLevel: args.scoutingLevel,
    lotteryEntries,
    pickObligations,
    playoffTeamIds: playoffFranchises.map((franchise) =>
      franchiseIdSchema.parse(franchise.franchiseId),
    ),
    teams,
    prospects: [...args.prospects],
  };
}

function movementLabel(movement: number): string {
  if (movement > 0) return `▲${String(movement)}`;
  if (movement < 0) return `▼${String(-movement)}`;
  return '—';
}

export interface LabDraftFormatMeta {
  classYear: number;
  seasonKey: string;
  seedLabel: string;
  scoutingLevel: ScoutingLevel;
  trueProspects: readonly DraftProspect[];
}

export function formatLabDraftLines(result: DraftNightResult, meta: LabDraftFormatMeta): string[] {
  const lines: string[] = [];
  lines.push(
    `Draft Lottery — ${String(meta.classYear)} class (${meta.seasonKey} pool) · seed ${meta.seedLabel} · scouting ${meta.scoutingLevel}`,
  );
  lines.push('Pre-lottery slot -> final pick (▲ jumped up, ▼ dropped):');
  for (const entry of result.lottery.reveal) {
    lines.push(
      `  #${String(entry.finalPick).padStart(2)} ${entry.displayName.padEnd(18)} pre #${String(entry.preLotterySlot).padStart(2)} ${movementLabel(entry.movement)}  odds ${entry.oddsPct.toFixed(1)}%`,
    );
  }
  lines.push('Pick protections & swaps:');
  if (result.lottery.conveyances.length === 0) {
    lines.push('  (none)');
  }
  for (const conveyance of result.lottery.conveyances) {
    lines.push(`  - ${conveyance.note}`);
  }

  const trueById = new Map(meta.trueProspects.map((prospect) => [prospect.prospectId, prospect]));
  lines.push('');
  lines.push(
    `Scouting Board (${meta.scoutingLevel}) — what you see vs hidden truth (top 15 by scouted score):`,
  );
  for (const prospect of result.scoutedBoard.slice(0, 15)) {
    const truth = trueById.get(prospect.prospectId);
    const tiers = `S${prospect.skillTiers.shooting} C${prospect.skillTiers.creation} D${prospect.skillTiers.defense}`;
    lines.push(
      `  ${prospect.displayName.padEnd(22)} ${prospect.primaryPosition} age ${String(prospect.age)} | scouted ${String(prospect.floorOverall)}-${String(prospect.ceilingOverall)} (est ${String(prospect.scoutedOverall)}) ${tiers} | Shades of ${prospect.compArchetype} | TRUE ${truth === undefined ? '?' : String(truth.trueOverall)} (${truth === undefined ? '?' : `${String(truth.trueFloorOverall)}-${String(truth.trueCeilingOverall)}`})`,
    );
    lines.push(`    "${prospect.blurb}"`);
  }

  lines.push('');
  lines.push('Round 1 — AI draft results:');
  for (const pick of result.draftPicks.filter((entry) => entry.round === 1)) {
    lines.push(
      `  #${String(pick.pickNumber).padStart(2)} ${pick.displayName.padEnd(18)} (${GM_LABELS[pick.gmPersonality]}) — ${pick.prospectName}, ${pick.primaryPosition} · "${pick.reasoning}"`,
    );
  }
  lines.push('Round 2 (compact):');
  for (const pick of result.draftPicks.filter((entry) => entry.round === 2)) {
    lines.push(
      `  #${String(pick.pickNumber).padStart(2)} ${pick.displayName.padEnd(18)} — ${pick.prospectName}, ${pick.primaryPosition}`,
    );
  }

  lines.push('');
  lines.push('Biggest reaches (drafted well above true rank):');
  if (result.grading.reaches.length === 0) lines.push('  (none)');
  for (const entry of result.grading.reaches.slice(0, 3)) {
    lines.push(
      `  - #${String(entry.pickNumber)} ${entry.displayName} (true rank #${String(entry.trueRank)}, ${String(entry.delta)} spots early)`,
    );
  }
  lines.push('Biggest steals (true rank well below draft slot):');
  if (result.grading.steals.length === 0) lines.push('  (none)');
  for (const entry of result.grading.steals.slice(0, 3)) {
    lines.push(
      `  - #${String(entry.pickNumber)} ${entry.displayName} (true rank #${String(entry.trueRank)}, landed ${String(entry.delta)} spots late)`,
    );
  }
  lines.push('');
  lines.push('Lab assumptions:');
  for (const assumption of LAB_DRAFT_ASSUMPTIONS) {
    lines.push(`  - ${assumption}`);
  }
  return lines;
}

const labDraftPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('lab draft'),
  classYear: z.number(),
  seasonKey: z.string(),
  seed: z.string(),
  scoutingLevel: scoutingLevelSchema,
  prospectPool: z.number(),
  result: draftNightResultSchema,
  assumptions: z.array(z.string()),
});

export function labDraft(args: {
  class?: string;
  seed?: string;
  'scouting-level'?: string;
}): CliReport {
  const classYear = parseClassYear(args.class);
  const seasonKey = classSeasonKey(classYear);
  const scoutingLevel = parseScoutingLevel(args['scouting-level']);
  const seed = normalizeLabSeed(args.seed);

  const packaged = createPackagedData();
  const catalog = packaged.draftCatalog();
  const prospects = draftProspectsFromCatalog(catalog.candidates, seasonKey);
  if (prospects.length < 60) {
    throw new UsageError(
      `draft catalog season ${seasonKey} has only ${String(prospects.length)} prospects; a two-round lab draft needs at least 60`,
    );
  }
  const franchises = packaged.manifest.modernFranchiseSlots.map((slot) => ({
    franchiseId: slot.franchiseId,
    displayName: slot.displayName,
  }));

  const input = buildLabDraftNightInput({ prospects, franchises, seed, scoutingLevel });
  const result = draftNightResultSchema.parse(simulateDraftNight(input));
  const details = formatLabDraftLines(result, {
    classYear,
    seasonKey,
    seedLabel: seed,
    scoutingLevel,
    trueProspects: prospects,
  });
  const payload = labDraftPayloadSchema.parse({
    schemaVersion: 1,
    command: 'lab draft',
    classYear,
    seasonKey,
    seed,
    scoutingLevel,
    prospectPool: prospects.length,
    result,
    assumptions: [...LAB_DRAFT_ASSUMPTIONS],
  });

  return makeReport(
    'lab draft',
    { classYear, seasonKey, seed, scoutingLevel, prospectPool: prospects.length },
    { details, payload },
  );
}
