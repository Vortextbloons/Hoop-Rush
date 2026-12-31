import { seedFromString, seedSchema, type SeasonDraftCatalog, type Seed } from '@hoop-rush/data-contracts';
import { UsageError } from './args.ts';
import { buildTradeLeagueSnapshot, tradeProspectsFromDraftCatalog, tradeSeasonKey } from '@hoop-rush/engine';
import { createPackagedData, type PackagedData } from './commands/data-loader.ts';

export function parseLabSeedArg(raw: string | undefined, namespace: string): Seed {
  if (raw === undefined || raw.trim() === '') {
    return seedSchema.parse(seedFromString(`${namespace}:1`));
  }
  const trimmed = raw.trim();
  const direct = seedSchema.safeParse(trimmed);
  if (direct.success) return direct.data;
  if (/^\d+$/.test(trimmed)) {
    return seedSchema.parse(seedFromString(`${namespace}:${trimmed}`));
  }
  throw new UsageError(`--seed must be a nonnegative integer or a 16-64 char hex seed (got "${raw}")`);
}

export function latestCatalogSeason(catalog: SeasonDraftCatalog): number {
  let latest = 1960;
  for (const candidate of catalog.candidates) {
    const year = Number(candidate.seasonKey.slice(0, 4));
    if (Number.isInteger(year) && year > latest) latest = year;
  }
  return latest;
}

export function parseLabSeasonArg(raw: string | undefined, catalog: SeasonDraftCatalog): number {
  if (raw === undefined || raw.trim() === '') {
    return latestCatalogSeason(catalog);
  }
  const trimmed = raw.trim();
  if (!/^\d{4}$/.test(trimmed)) {
    throw new UsageError(`--season must be a four-digit starting year (got "${raw}")`);
  }
  const year = Number(trimmed);
  const latest = latestCatalogSeason(catalog);
  if (year < 2002 || year > latest) {
    throw new UsageError(`--season must be between 2002 and ${String(latest)} (got "${raw}")`);
  }
  return year;
}

export interface LabLeagueBase {
  readonly packaged: PackagedData;
  readonly catalog: SeasonDraftCatalog;
  readonly seasonYear: number;
  readonly seasonKey: string;
  readonly seed: Seed;
  readonly snapshot: ReturnType<typeof buildTradeLeagueSnapshot>;
}

export function buildLabLeagueBase(args: { season?: string; seed?: string }, seedNamespace: string): LabLeagueBase {
  const packaged = createPackagedData();
  const catalog = packaged.draftCatalog();
  const seasonYear = parseLabSeasonArg(args.season, catalog);
  const seed = parseLabSeedArg(args.seed, seedNamespace);
  const teams = packaged.manifest.modernFranchiseSlots.map((slot) => ({ teamId: slot.franchiseId, displayName: slot.displayName }));
  const snapshot = buildTradeLeagueSnapshot({ seasonYear, seed, teams, prospects: tradeProspectsFromDraftCatalog(catalog) });
  return { packaged, catalog, seasonYear, seasonKey: tradeSeasonKey(seasonYear), seed, snapshot };
}
