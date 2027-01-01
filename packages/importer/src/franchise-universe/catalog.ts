import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NBA_ROOT, PUBLIC_DATA } from '../config.ts';
import { fileExists, readJson, sha256File, sha256Hex, writeJsonCompact } from '../json.ts';
import { asArray, asRecord, eraIdOf, numberOf, playerCandidateBaseOf, stringOf, type JsonRecord } from '../shared/catalog-records.ts';

function seasonKeyForStartYear(startYear: number): string {
  return `${String(startYear)}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

/** Every raw season packaged in `raw-data/nba`, oldest first. */
export const UNIVERSE_HISTORICAL_SEASONS: readonly string[] = Array.from({ length: 67 }, (_, index) => seasonKeyForStartYear(1960 + index));

export interface UniverseHistoricalCatalogOptions {
  readonly publicDataDir?: string;
  readonly nbaRoot?: string;
}

export interface UniverseHistoricalSeasonProvenance {
  readonly seasonKey: string;
  readonly priorSeasonKey: string;
  readonly rosterSha256: string;
  readonly teamsSha256: string;
  /** Null only for the earliest packaged season, which has no prior raw roster. */
  readonly priorRosterSha256: string | null;
}

export interface UniverseHistoricalProvenance {
  readonly dataVersion: string;
  readonly manifestSha256: string;
  readonly draftCatalogSha256: string;
  readonly seasons: readonly UniverseHistoricalSeasonProvenance[];
}

export interface UniverseHistoricalSeasonSourcePaths {
  readonly seasonKey: string;
  readonly priorSeasonKey: string;
  readonly rosterPath: string;
  readonly teamsPath: string;
  readonly priorRosterPath: string;
}

export interface UniverseHistoricalSourcePaths {
  readonly manifestPath: string;
  readonly draftCatalogPath: string;
  readonly seasons: readonly UniverseHistoricalSeasonSourcePaths[];
}

export function priorSeasonKeyOf(seasonKey: string): string {
  const startYear = Number(seasonKey.slice(0, 4));
  return `${String(startYear - 1)}-${String(startYear % 100).padStart(2, '0')}`;
}

export function universeHistoricalSourcePaths(options: UniverseHistoricalCatalogOptions = {}): UniverseHistoricalSourcePaths {
  const publicDataDir = options.publicDataDir ?? PUBLIC_DATA;
  const nbaRoot = options.nbaRoot ?? NBA_ROOT;
  return {
    manifestPath: join(publicDataDir, 'manifest.json'),
    draftCatalogPath: join(publicDataDir, 'draft-catalog.json'),
    seasons: UNIVERSE_HISTORICAL_SEASONS.map((seasonKey) => {
      const priorSeasonKey = priorSeasonKeyOf(seasonKey);
      return {
        seasonKey,
        priorSeasonKey,
        rosterPath: join(nbaRoot, seasonKey, 'roster.json'),
        teamsPath: join(nbaRoot, seasonKey, 'teams.json'),
        priorRosterPath: join(nbaRoot, priorSeasonKey, 'roster.json'),
      };
    }),
  };
}

export function missingUniverseHistoricalSources(options: UniverseHistoricalCatalogOptions = {}): string[] {
  const paths = universeHistoricalSourcePaths(options);
  const required = [
    paths.manifestPath,
    paths.draftCatalogPath,
    ...paths.seasons.flatMap((season) => [season.rosterPath, season.teamsPath]),
    // The oldest season has no prior-season raw roster; rookies there use the
    // age/roster-continuity fallback instead of prior-roster comparison.
    ...paths.seasons.map((season) => season.priorRosterPath).filter((path) => !/1959-60[\\/]roster\.json$/.test(path)),
  ];
  return [...new Set(required)].filter((path) => !fileExists(path));
}

const HISTORICAL_TEAM_NAMES: Readonly<Record<string, Readonly<Record<string, { displayName: string; abbreviation: string }>>>> = {
  '2012-13': {
    pelicans: { displayName: 'New Orleans Hornets', abbreviation: 'NOH' },
    hornets: { displayName: 'Charlotte Bobcats', abbreviation: 'CHA' },
  },
  '2013-14': { hornets: { displayName: 'Charlotte Bobcats', abbreviation: 'CHA' } },
  '2014-15': {},
};

interface RawPlayer {
  readonly externalId: string;
  readonly teamExternalId: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly position: string;
  readonly secondaryPositions: readonly string[];
  readonly heightInches: number | null;
  readonly weightLbs: number | null;
  readonly age: number;
  readonly draftYear: number;
  readonly draftPick: number;
  readonly ratings: JsonRecord;
  readonly tendencies: JsonRecord;
  readonly anchors: JsonRecord;
  readonly summaryRatings: { overallRating: number; offenseRating: number; defenseRating: number };
}

const LATE_DEBUT_DRAFT_OVERRIDES: Readonly<Record<string, { readonly draftYear: number; readonly draftPick: number }>> = {
  '203457': { draftYear: 2013, draftPick: 6 },
  '1627732': { draftYear: 2016, draftPick: 1 },
  '203954': { draftYear: 2014, draftPick: 3 },
};

function rawPlayerOf(value: unknown): RawPlayer {
  const player = asRecord(value);
  const externalId = stringOf(player.externalId);
  const lateDebut = Math.round(numberOf(player.draftYear, 0)) === 0 ? LATE_DEBUT_DRAFT_OVERRIDES[externalId] : undefined;
  const draftYear = lateDebut?.draftYear ?? Math.round(numberOf(player.draftYear, 0));
  return {
    externalId: stringOf(player.externalId),
    teamExternalId: stringOf(player.teamExternalId),
    firstName: stringOf(player.firstName),
    lastName: stringOf(player.lastName),
    position: stringOf(player.position, 'F'),
    secondaryPositions: asArray(player.secondaryPositions).map(String),
    heightInches: typeof player.heightInches === 'number' ? player.heightInches : null,
    weightLbs: typeof player.weightLbs === 'number' ? player.weightLbs : null,
    age: Math.round(numberOf(player.age, 25)),
    draftYear,
    draftPick: lateDebut?.draftPick ?? Math.round(numberOf(player.draftPick, 0)),
    ratings: asRecord(player.ratings),
    tendencies: asRecord(player.tendencies),
    anchors: asRecord(player.anchors),
    summaryRatings: {
      overallRating: Math.round(numberOf(asRecord(player.summaryRatings).overallRating, 70)),
      offenseRating: Math.round(numberOf(asRecord(player.summaryRatings).offenseRating, 68)),
      defenseRating: Math.round(numberOf(asRecord(player.summaryRatings).defenseRating, 68)),
    },
  };
}

function playerCandidateOf(input: {
  readonly player: RawPlayer;
  readonly franchiseId: string;
  readonly eraId: string;
  readonly seasonKey: string;
  readonly draftCatalogByVersion: ReadonlyMap<string, JsonRecord>;
  readonly priorRosterIds: ReadonlySet<string>;
}): JsonRecord {
  return {
    ...playerCandidateBaseOf(input),
    draftYear: input.player.draftYear > 0 ? input.player.draftYear : null,
    draftPick: input.player.draftPick > 0 ? input.player.draftPick : null,
  };
}
/**
 * Raw draft years are absent before 1999-00 (every row carries draftYear 0).
 * For that era, every player's first catalog appearance (after the earliest
 * packaged season) is treated as his entry season: this gives older
 * historical saves real future draft-class members instead of completely
 * synthetic classes, without touching modern undrafted players. Picks stay
 * null because pre-1999 pick data is not in the raw feed.
 */
function inferPre1999DraftYears(seasons: readonly JsonRecord[]): void {
  interface Earliest {
    readonly seasonYear: number;
    readonly player: JsonRecord;
  }
  const earliest = new Map<string, Earliest>();
  const rowsByPlayer = new Map<string, JsonRecord[]>();
  for (const season of seasons) {
    const seasonYear = numberOf(season.seasonYear);
    for (const team of asArray(season.teams).map(asRecord)) {
      for (const player of asArray(team.roster).map(asRecord)) {
        const externalId = stringOf(player.playerExternalId);
        if (externalId === '') continue;
        const rows = rowsByPlayer.get(externalId) ?? [];
        rows.push(player);
        rowsByPlayer.set(externalId, rows);
        const existing = earliest.get(externalId);
        if (existing === undefined || seasonYear < existing.seasonYear) earliest.set(externalId, { seasonYear, player });
      }
    }
  }
  for (const [externalId, { seasonYear, player }] of earliest) {
    if (seasonYear <= 1960 || seasonYear >= 1999) continue;
    const draftYear = player.draftYear;
    const hasDraftYear = typeof draftYear === 'number' && draftYear > 0;
    if (hasDraftYear) continue;
    for (const row of rowsByPlayer.get(externalId) ?? []) row.draftYear = seasonYear;
  }
}

export interface UniverseHistoricalCatalogBuildResult {
  readonly catalog: JsonRecord;
  readonly seasonCount: number;
  readonly playerCount: number;
  readonly provenance: UniverseHistoricalProvenance;
}

export function buildUniverseHistoricalCatalog(options: UniverseHistoricalCatalogOptions = {}): UniverseHistoricalCatalogBuildResult {
  const sourcePaths = universeHistoricalSourcePaths(options);
  const missing = missingUniverseHistoricalSources(options);
  if (missing.length > 0) {
    throw new Error(
      `Hot Seat historical catalog regeneration needs every source file; missing ${String(missing.length)}: ${missing.join(', ')}. ` +
        'Set HOOP_RUSH_PUBLIC_DATA / HOOP_RUSH_NBA_ROOT if the sources live elsewhere.',
    );
  }
  const manifest = asRecord(readJson(sourcePaths.manifestPath));
  const dataVersion = stringOf(manifest.dataVersion);
  if (dataVersion === '') {
    throw new Error(`Hot Seat historical catalog: packaged manifest at ${sourcePaths.manifestPath} has no dataVersion`);
  }
  const modernSlots = asArray(manifest.modernFranchiseSlots).map(asRecord);
  if (modernSlots.length === 0) {
    throw new Error(`Hot Seat historical catalog: packaged manifest at ${sourcePaths.manifestPath} has no modernFranchiseSlots`);
  }
  const franchiseByExternalId = new Map<string, string>();
  const modernNameByFranchise = new Map<string, string>();
  for (const slot of modernSlots) {
    const externalId = stringOf(slot.teamExternalId);
    const franchiseId = stringOf(slot.franchiseId);
    if (externalId === '' || franchiseId === '') continue;
    franchiseByExternalId.set(externalId, franchiseId);
    modernNameByFranchise.set(franchiseId, stringOf(slot.displayName, franchiseId));
  }
  interface LineageName {
    readonly displayName: string;
    readonly abbreviation: string;
    readonly validFromSeasonKey: string;
    readonly validThroughSeasonKey: string | null;
  }
  const lineageByFranchise = new Map<string, LineageName[]>();
  for (const rawEntry of asArray(manifest.franchiseLineage).map(asRecord)) {
    const franchiseId = stringOf(rawEntry.modernFranchiseId);
    const displayName = stringOf(rawEntry.displayName);
    const validFromSeasonKey = stringOf(rawEntry.validFromSeasonKey);
    if (franchiseId === '' || displayName === '' || validFromSeasonKey === '') continue;
    const validThrough = rawEntry.validThroughSeasonKey;
    const entry: LineageName = {
      displayName,
      abbreviation: stringOf(rawEntry.abbreviation, franchiseId.slice(0, 3).toUpperCase()),
      validFromSeasonKey,
      validThroughSeasonKey: typeof validThrough === 'string' && validThrough !== '' ? validThrough : null,
    };
    const list = lineageByFranchise.get(franchiseId) ?? [];
    list.push(entry);
    lineageByFranchise.set(franchiseId, list);
  }
  const lineageNameFor = (franchiseId: string, seasonKey: string): LineageName | undefined =>
    lineageByFranchise
      .get(franchiseId)
      ?.find(
        (entry) =>
          entry.validFromSeasonKey <= seasonKey && (entry.validThroughSeasonKey === null || seasonKey <= entry.validThroughSeasonKey),
      );

  const draftCatalog = asRecord(readJson(sourcePaths.draftCatalogPath));
  const draftCatalogByVersion = new Map(
    asArray(draftCatalog.candidates)
      .map(asRecord)
      .filter((candidate) => typeof candidate.playerVersionId === 'string')
      .map((candidate) => [candidate.playerVersionId as string, candidate]),
  );

  let playerCount = 0;
  const builtSeasons = sourcePaths.seasons.map((source) => {
    const { seasonKey } = source;
    const rosterRaw = asArray(readJson(source.rosterPath));
    const teamsRaw = asArray(readJson(source.teamsPath)).map(asRecord);
    const startYear = Number(seasonKey.slice(0, 4));
    const hasPriorRoster = fileExists(source.priorRosterPath);
    const priorRosterIds = new Set(
      hasPriorRoster
        ? asArray(readJson(source.priorRosterPath))
            .map(rawPlayerOf)
            .map((player) => player.externalId)
        : [],
    );
    const dedupedPlayers = new Map<string, RawPlayer>();
    for (const rawPlayer of rosterRaw.map(rawPlayerOf)) {
      const existing = dedupedPlayers.get(rawPlayer.externalId);
      if (existing === undefined || numberOf(rawPlayer.anchors.minutesPerGame) > numberOf(existing.anchors.minutesPerGame)) {
        dedupedPlayers.set(rawPlayer.externalId, rawPlayer);
      }
    }
    const players = [...dedupedPlayers.values()];
    const eraId = eraIdOf(seasonKey);
    const teamMetaByExternalId = new Map<string, JsonRecord>(teamsRaw.map((team) => [stringOf(team.externalId), team]));
    const teamExternalIds = [...new Set(players.map((player) => player.teamExternalId))].sort();
    const teams = teamExternalIds.map((externalId) => {
      const franchiseId = franchiseByExternalId.get(externalId);
      if (franchiseId === undefined) {
        throw new Error(`Hot Seat historical: unknown franchise for external id ${externalId}`);
      }
      const meta = teamMetaByExternalId.get(externalId) ?? {};
      const historical = HISTORICAL_TEAM_NAMES[seasonKey]?.[franchiseId];
      const lineage = lineageNameFor(franchiseId, seasonKey);
      const displayName =
        historical?.displayName ?? lineage?.displayName ?? modernNameByFranchise.get(franchiseId) ?? stringOf(meta.name, franchiseId);
      const abbreviation =
        historical?.abbreviation ?? lineage?.abbreviation ?? stringOf(meta.abbreviation, franchiseId.slice(0, 3).toUpperCase());
      const conference = stringOf(meta.conference, 'East').toLowerCase() === 'west' ? 'west' : 'east';
      const roster = players
        .filter((player) => player.teamExternalId === externalId)
        .sort(
          (left, right) =>
            numberOf(right.anchors.minutesPerGame) - numberOf(left.anchors.minutesPerGame) ||
            numberOf(right.anchors.pointsPerGame) - numberOf(left.anchors.pointsPerGame) ||
            left.externalId.localeCompare(right.externalId),
        )
        .map((player) => {
          playerCount += 1;
          return playerCandidateOf({ player, franchiseId, eraId, seasonKey, draftCatalogByVersion, priorRosterIds });
        });
      return { teamId: franchiseId, displayName, abbreviation, conference, roster };
    });
    return {
      season: { seasonKey, seasonYear: startYear, teams },
      provenance: {
        seasonKey,
        priorSeasonKey: source.priorSeasonKey,
        rosterSha256: sha256File(source.rosterPath),
        teamsSha256: sha256File(source.teamsPath),
        priorRosterSha256: hasPriorRoster ? sha256File(source.priorRosterPath) : null,
      },
    };
  });

  const seasons = builtSeasons.map((built) => built.season);
  inferPre1999DraftYears(seasons);
  const catalog = { schemaVersion: 1, catalogVersion: 'franchise-universe-historical-v2', dataVersion, seasons };
  return {
    catalog,
    seasonCount: seasons.length,
    playerCount,
    provenance: {
      dataVersion,
      manifestSha256: sha256File(sourcePaths.manifestPath),
      draftCatalogSha256: sha256File(sourcePaths.draftCatalogPath),
      seasons: builtSeasons.map((built) => built.provenance),
    },
  };
}

export interface WriteUniverseHistoricalCatalogResult {
  readonly path: string;
  readonly seasonCount: number;
  readonly playerCount: number;
  readonly contentHash: string;
  readonly bytes: number;
  readonly changed: boolean;
  readonly provenance: UniverseHistoricalProvenance;
}

export function writeUniverseHistoricalCatalog(
  options: UniverseHistoricalCatalogOptions & { readonly outputPath?: string } = {},
): WriteUniverseHistoricalCatalogResult {
  const { catalog, seasonCount, playerCount, provenance } = buildUniverseHistoricalCatalog(options);
  const path = options.outputPath ?? join(options.publicDataDir ?? PUBLIC_DATA, 'franchise-universe', 'catalog.json');
  const text = `${JSON.stringify(catalog)}\n`;
  const changed = !fileExists(path) || readFileSync(path, 'utf8') !== text;
  if (changed) writeJsonCompact(path, catalog);
  return { path, seasonCount, playerCount, contentHash: sha256Hex(text), bytes: Buffer.byteLength(text, 'utf8'), changed, provenance };
}

if (import.meta.main) {
  const result = writeUniverseHistoricalCatalog();
  console.log(`Franchise Universe historical catalog: ${result.changed ? 'wrote' : 'unchanged'} ${result.path}`);
  console.log(
    `${String(result.seasonCount)} seasons, ${String(result.playerCount)} players, ${String(result.bytes)} bytes, sha256 ${result.contentHash}`,
  );
  console.log(
    `provenance: dataVersion ${result.provenance.dataVersion}, manifest sha256 ${result.provenance.manifestSha256}, draft catalog sha256 ${result.provenance.draftCatalogSha256}, ${String(result.provenance.seasons.length)} raw seasons hashed`,
  );
}
