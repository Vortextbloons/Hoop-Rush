import { join } from 'node:path';
import { RATINGS_VERSION, type ModernRoster } from '@hoop-rush/data-contracts';
import { NBA_ROOT } from '../config.ts';
import { fileExists, readJsonLoose } from '../json.ts';
import { getEra } from './era.ts';
import {
  applyHoopLegacyThreePointCandidate,
  HOOP_LEGACY_THREE_POINT_CANDIDATE_VERSION,
  type HoopLegacyThreePointCandidateReport,
  type ThreePointPriorSample,
} from './hoop-legacy-three-point.ts';
import { createCareerThreePointPriorReader } from './hoop-legacy-three-point-prior.ts';
import type { StatsRow } from './stats.ts';

/**
 * Revision pin for the Hoop Legacy-only three-point prior calibration. It is
 * recorded in the generated roster's `ratingsVersion` so a packaged roster can
 * be tied back to the exact candidate that produced it.
 */
export const HOOP_LEGACY_RATINGS_VERSION = `${RATINGS_VERSION}+${HOOP_LEGACY_THREE_POINT_CANDIDATE_VERSION}`;

export interface HoopLegacyThreePointCalibrationOptions {
  season?: string;
  nbaRoot?: string;
  era?: { pace: number; league3PARate: number };
  statsFor?: (playerExternalId: string) => StatsRow | undefined;
  priorFor?: (playerExternalId: string) => ThreePointPriorSample | undefined;
}

function createSeasonStatsReader(season: string, nbaRoot: string) {
  let index: Map<string, StatsRow> | null = null;
  return (playerExternalId: string): StatsRow | undefined => {
    if (index === null) {
      const path = join(nbaRoot, season, 'season-stats.json');
      if (!fileExists(path)) {
        throw new Error(`Hoop Legacy three-point calibration source stats not found: ${path}`);
      }
      const raw = readJsonLoose(path);
      if (!Array.isArray(raw)) {
        throw new Error(`Hoop Legacy three-point calibration stats must be an array: ${path}`);
      }
      const built = new Map<string, StatsRow>();
      for (const value of raw) {
        if (value === null || typeof value !== 'object') continue;
        const row = value as StatsRow;
        const id = row['playerExternalId'];
        if (typeof id === 'string' && id !== '') built.set(id, row);
      }
      index = built;
    }
    return index.get(playerExternalId);
  };
}

/**
 * Applies the Hoop Legacy-only three-point prior calibration to one packaged
 * roster. This is the production seam: the roster artifact builders call it
 * after the normal rating derivation, so the shared pool/card path is never
 * touched.
 */
export function applyHoopLegacyThreePointCalibration(
  roster: ModernRoster,
  options: HoopLegacyThreePointCalibrationOptions = {},
): { roster: ModernRoster; report: HoopLegacyThreePointCandidateReport } {
  const season = options.season ?? roster.source.seasonKey;
  const nbaRoot = options.nbaRoot ?? NBA_ROOT;
  const result = applyHoopLegacyThreePointCandidate(roster, {
    season,
    era: options.era ?? getEra(season),
    statsFor: options.statsFor ?? createSeasonStatsReader(season, nbaRoot),
    priorFor: options.priorFor ?? createCareerThreePointPriorReader({ season, nbaRoot }),
  });
  return {
    roster: { ...result.roster, ratingsVersion: HOOP_LEGACY_RATINGS_VERSION },
    report: result.report,
  };
}
