import { join } from 'node:path';
import { z } from 'zod';
import {
  CORE_RATING_KEYS,
  coverageSummarySchema,
  playableSlotGroups,
  unavailabilityReasonSchema,
  type CoverageSummary,
} from '@hoop-rush/data-contracts';
import { PUBLIC_DATA } from '../config.ts';
import { fileExists, readJsonLoose, writeJsonRetry } from '../json.ts';
import { LINEAGE_SEGMENTS, firstSupportedSeason } from '../lineage.ts';
import type { PoolManifest as Manifest } from '../shared/manifest.ts';
import {
  CONFIDENCE_POLICY_VERSION,
  MAX_LOW_CONFIDENCE_SHARE,
  failure,
  listSeasonKeys,
  type PoolBuildFailure,
  type PoolPlayer,
} from './pool-shared.ts';

export function maxLowConfidenceShareFor(coverageBand: CoverageSummary['coverageBand']): number {
  if (coverageBand === 'reconstructed') return 0.65;
  if (coverageBand === 'late-historical') return 0.5;
  return MAX_LOW_CONFIDENCE_SHARE;
}
export function coverageBandForSeasons(seasons: readonly string[]): CoverageSummary['coverageBand'] {
  const earliest = seasons.reduce((a, b) => (a < b ? a : b));
  if (earliest >= '1996-97') return 'advanced-supported';
  if (earliest >= '1979-80') return 'complete-box-derived';
  if (earliest >= '1973-74') return 'late-historical';
  return 'reconstructed';
}
export function legalLineupCovered(players: readonly PoolPlayer[]): boolean {
  const slotGroupsOf = (player: PoolPlayer): readonly string[] => playableSlotGroups(player.positions.playable);
  const guards = players.filter((p) => slotGroupsOf(p).includes('G'));
  const forwards = players.filter((p) => slotGroupsOf(p).includes('F'));
  const centers = players.filter((p) => slotGroupsOf(p).includes('C'));
  if (guards.length < 2 || forwards.length < 2 || centers.length < 1) return false;
  return true;
}
export function buildCoverageSummary(players: readonly PoolPlayer[], seasons: readonly string[]): CoverageSummary {
  // Confidence policy measures core evidence quality only. Extended splits
  // are derived from that same evidence, so counting them as independent
  // fields would double-count one uncertainty source and flip historical
  // pools unavailable without any new information about the player.
  const policyFields = (player: PoolPlayer): string[] => [
    ...CORE_RATING_KEYS,
    ...Object.keys(player.tendencies),
    ...Object.keys(player.anchors),
  ];
  const requiredFields = players.flatMap((player) => policyFields(player));
  let lowConfidence = 0;
  const observedFamilies = new Set<string>();
  const derivedFamilies = new Set<string>();
  const estimatedFamilies = new Set<string>();
  const reconstructedFamilies = new Set<string>();
  const missingCategories = new Set<string>();
  for (const player of players) {
    for (const [field, provenance] of Object.entries(player.provenance)) {
      if (provenance.kind === 'observed') observedFamilies.add(fieldFamily(field));
      else if (provenance.kind === 'derived') derivedFamilies.add(fieldFamily(field));
      else if (provenance.kind === 'reconstructed') reconstructedFamilies.add(fieldFamily(field));
      else estimatedFamilies.add(fieldFamily(field));
      if (provenance.sourceStatus === 'not-applicable') {
        missingCategories.add(fieldFamily(field));
      }
    }
    if (player.provenance['threePoint']?.sourceStatus === 'not-applicable') {
      missingCategories.add('three-point');
    }
  }
  for (const field of requiredFields) {
    const provenance = players[0]?.provenance[field];
    if (provenance !== undefined && provenance.confidence === 'low') lowConfidence += 1;
  }
  const lowConfidenceShare = requiredFields.length > 0 ? lowConfidence / requiredFields.length : 0;
  return {
    coverageBand: coverageBandForSeasons(seasons),
    observedFamilies: [...observedFamilies].sort(),
    derivedFamilies: [...derivedFamilies].sort(),
    estimatedFamilies: [...estimatedFamilies].sort(),
    ...(reconstructedFamilies.size > 0 ? { reconstructedFamilies: [...reconstructedFamilies].sort() } : {}),
    missingCategories: [...missingCategories].sort(),
    lowConfidenceShare: Math.round(lowConfidenceShare * 1000) / 1000,
    policyVersion: CONFIDENCE_POLICY_VERSION,
  };
}
function fieldFamily(field: string): string {
  const tendency = field.startsWith('tendency:') ? field.slice('tendency:'.length) : field;
  if (tendency === 'usageRate' || tendency === 'passRate' || tendency === 'shotRate') return 'usage';
  if (tendency.includes('Frequency') || tendency === 'threePointRate') return 'shot-mix';
  if (tendency === 'freeThrowRate') return 'fouls';
  if (tendency === 'turnoverRate') return 'turnovers';
  if (tendency.includes('Rebound')) return 'rebounding';
  if (tendency.includes('AttemptRate')) return 'defensive-events';
  if (tendency.includes('Rate')) return 'usage';
  if (field === 'threePoint' || field === 'midrange' || field === 'closeShot') return 'shooting';
  if (field === 'insideScoring') return 'shooting';
  if (field === 'freeThrow') return 'fouls';
  if (field === 'passing' || field === 'ballHandling' || field === 'offensiveIq') return 'creation';
  if (field.includes('Rebound')) return 'rebounding';
  if (field.includes('Defense') || field === 'defensiveIq' || field === 'steal' || field === 'block') {
    return 'defense';
  }
  if (field === 'speed' || field === 'strength' || field === 'vertical') return 'athleticism';
  if (field === 'pointsPerGame') return 'scoring';
  if (field === 'assistsPerGame') return 'playmaking';
  if (field === 'stealsPerGame' || field === 'blocksPerGame') return 'defensive-events';
  if (field === 'turnoversPerGame') return 'turnovers';
  if (field.includes('Rebound')) return 'rebounding';
  if (field === 'fieldGoalPct' || field === 'threePointPct' || field === 'freeThrowPct') return 'shooting';
  if (field.includes('AttemptRate')) return 'shot-mix';
  return tendency;
}
export function minutesUnobservedForPolicy(player: PoolPlayer): boolean {
  return player.stats.minutes <= 0 && player.stats.gamesPlayed > 0;
}
export function playerLowConfidenceShare(player: PoolPlayer): number {
  // Core fields only; see buildCoverageSummary.
  const fields = [...CORE_RATING_KEYS, ...Object.keys(player.tendencies), ...Object.keys(player.anchors)];
  let low = 0;
  for (const field of fields) {
    if (player.provenance[field]?.confidence === 'low') low += 1;
  }
  return fields.length > 0 ? low / fields.length : 0;
}
export function coverageReportPath(): string {
  return join(PUBLIC_DATA, 'coverage-report.json');
}
const coverageReportEntrySchema = z.object({
  franchiseId: z.string(),
  eraId: z.string(),
  status: z.enum(['available', 'unavailable']),
  reason: unavailabilityReasonSchema.optional(),
  detail: z.string().optional(),
  firstSupportedSeason: z.string().optional(),
  playerCount: z.number().optional(),
  coverageSummary: coverageSummarySchema.optional(),
});
export type CoverageReportEntry = z.infer<typeof coverageReportEntrySchema>;
export function loadCoverageReport(): CoverageReportEntry[] {
  if (!fileExists(coverageReportPath())) return [];
  const raw = readJsonLoose(coverageReportPath());
  const parsed = z.array(coverageReportEntrySchema).safeParse(raw);
  if (!parsed.success) return [];
  return parsed.data;
}
export function recordCoverageReport(entries: CoverageReportEntry[]): void {
  const existing = new Map(loadCoverageReport().map((entry) => [`${entry.franchiseId}/${entry.eraId}`, entry]));
  for (const entry of entries) {
    existing.set(`${entry.franchiseId}/${entry.eraId}`, entry);
  }
  const merged = [...existing.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, entry]) => entry);
  writeJsonRetry(coverageReportPath(), merged);
  console.log(
    `  [OK] coverage report updated: ${String(merged.filter((e) => e.status === 'available').length)} available, ${String(merged.filter((e) => e.status === 'unavailable').length)} unavailable`,
  );
}
export function classifyUnattempted(franchiseId: string, eraId: string, manifest: Manifest): PoolBuildFailure {
  const era = manifest.eras.find((e) => e.eraId === eraId);
  const eraHasLineage =
    era === undefined
      ? false
      : LINEAGE_SEGMENTS.some(
          (segment) =>
            segment.modernFranchiseId === franchiseId &&
            segment.validFromSeasonKey <= era.toSeasonKey &&
            (segment.validThroughSeasonKey === undefined || segment.validThroughSeasonKey >= era.fromSeasonKey),
        );
  if (!eraHasLineage) {
    const first = firstSupportedSeason(franchiseId);
    return failure(
      'no-franchise-history',
      `no NBA history for ${franchiseId} between ${era?.fromSeasonKey ?? '?'} and ${era?.toSeasonKey ?? '?'}`,
      first ?? undefined,
    );
  }
  const hasSeasons = listSeasonKeys().some((season) => era !== undefined && era.fromSeasonKey <= season && season <= era.toSeasonKey);
  if (!hasSeasons) {
    return failure('source-incomplete', `no packaged seasons for era ${eraId}`);
  }
  return failure('insufficient-players', 'not attempted in the last coverage build');
}
