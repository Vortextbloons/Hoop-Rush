import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { HISTORICAL_SPLITS_VERSION, historicalSplitsArtifactSchema, type HistoricalSplitsArtifact } from '@hoop-rush/data-contracts';
import { PUBLIC_DATA } from '../config.ts';
import { fileExists } from '../json.ts';

export const HISTORICAL_SPLITS_ARTIFACT_FILE = `${HISTORICAL_SPLITS_VERSION}.json`;
export const HISTORICAL_SPLITS_NOTES_CODE = 'historical-splits-model-v2';
export const HISTORICAL_SPLITS_EVIDENCE_NOTES_CODE = 'historical-splits-evidence-v1';

let cached: HistoricalSplitsArtifact | null | undefined;

/**
 * Fail-soft artifact load: unlike the three-point reconstruction (whose
 * absence is a hard error mid-import), the splits model is an enhancement
 * over the incumbent estimators, so a missing or invalid artifact simply
 * leaves the incumbent formulas in charge.
 */
export function loadHistoricalSplitsArtifact(
  path: string = join(PUBLIC_DATA, HISTORICAL_SPLITS_ARTIFACT_FILE),
): HistoricalSplitsArtifact | null {
  if (cached !== undefined) return cached;
  cached = loadHistoricalSplitsArtifactUncached(path);
  return cached;
}

function loadHistoricalSplitsArtifactUncached(path: string): HistoricalSplitsArtifact | null {
  try {
    if (!fileExists(path)) return null;
    const parsed = historicalSplitsArtifactSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')) as unknown);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
