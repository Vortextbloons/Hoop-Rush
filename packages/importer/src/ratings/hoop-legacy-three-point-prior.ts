import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SEASONS, NBA_ROOT } from '../config.ts';
import type { ThreePointPriorSample } from './hoop-legacy-three-point.ts';

export interface CareerThreePointPriorReaderOptions {
  season: string;
  nbaRoot?: string;
  seasons?: readonly string[];
}

const EMPTY_SAMPLE: ThreePointPriorSample = { attempts: 0, makes: 0, seasons: 0 };

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Reads strictly earlier seasons for one target season. The target season and
 * any later season are never opened, so candidate ratings cannot leak the
 * outcome they are being scored against.
 */
export function createCareerThreePointPriorReader(
  options: CareerThreePointPriorReaderOptions,
): (playerExternalId: string) => ThreePointPriorSample {
  const nbaRoot = options.nbaRoot ?? NBA_ROOT;
  const priorSeasons = (options.seasons ?? DEFAULT_SEASONS)
    .filter((season) => season >= '1979-80' && season < options.season)
    .sort();
  let index: Map<string, ThreePointPriorSample> | null = null;

  const buildIndex = (): Map<string, ThreePointPriorSample> => {
    const aggregate = new Map<string, ThreePointPriorSample>();
    for (const season of priorSeasons) {
      const path = join(nbaRoot, season, 'season-stats.json');
      if (!existsSync(path)) continue;
      const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
      if (!Array.isArray(raw)) continue;
      for (const value of raw) {
        if (value === null || typeof value !== 'object') continue;
        const row = value as Record<string, unknown>;
        const playerExternalId = row['playerExternalId'];
        if (typeof playerExternalId !== 'string' || playerExternalId === '') continue;
        const attempts = numberOrZero(row['tpa']);
        if (attempts <= 0) continue;
        const makes = Math.min(numberOrZero(row['tpm']), attempts);
        const current = aggregate.get(playerExternalId) ?? { attempts: 0, makes: 0, seasons: 0 };
        current.attempts += attempts;
        current.makes += makes;
        current.seasons += 1;
        aggregate.set(playerExternalId, current);
      }
    }
    return aggregate;
  };

  return (playerExternalId: string): ThreePointPriorSample => {
    index ??= buildIndex();
    return (
      index.get(playerExternalId) ?? {
        attempts: EMPTY_SAMPLE.attempts,
        makes: EMPTY_SAMPLE.makes,
        seasons: EMPTY_SAMPLE.seasons,
      }
    );
  };
}
