import lineageData from './data/lineage.json';

export interface LineageLogoCandidate {
  url: string;
  source: string;
  attribution?: string;
}

export interface LineageSegment {
  modernFranchiseId: string;
  historicalTeamId: string;
  validFromSeasonKey: string;
  validThroughSeasonKey?: string;
  displayName: string;
  city: string;
  abbreviation?: string;
  logoCandidates?: LineageLogoCandidate[];
}

export interface ModernSlot {
  franchiseId: string;
  displayName: string;
  teamExternalId: string;
}

export const MODERN_SLOTS = lineageData.modernSlots as ModernSlot[];

export const LINEAGE_SEGMENTS = lineageData.lineageSegments as LineageSegment[];

export function firstSupportedSeason(franchiseId: string): string | null {
  const first = LINEAGE_SEGMENTS.find((s) => s.modernFranchiseId === franchiseId);
  return first?.validFromSeasonKey ?? null;
}

export function resolveHistoricalIdentity(
  franchiseId: string,
  season: string,
): LineageSegment | null {
  const segments = LINEAGE_SEGMENTS.filter((s) => s.modernFranchiseId === franchiseId);
  for (const segment of segments) {
    if (
      season >= segment.validFromSeasonKey &&
      (segment.validThroughSeasonKey === undefined || season <= segment.validThroughSeasonKey)
    ) {
      return segment;
    }
  }
  return null;
}
