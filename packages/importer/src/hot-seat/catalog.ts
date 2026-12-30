import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SEASON_DURABILITY_VERSION,
  SEASON_STAMINA_VERSION,
  playerVersionId,
  type Position,
} from '@hoop-rush/data-contracts';
import { NBA_ROOT, PUBLIC_DATA } from '../config.ts';
import { fileExists, readJson, sha256File, sha256Hex, writeJsonCompact } from '../json.ts';
import { canonicalPlayerName } from '../identity.ts';
import { normalizePositionLabels, primaryPositionForSource } from '../positions/normalize.ts';
import { positionOverrideFor } from '../positions/overrides.ts';

type JsonRecord = Record<string, unknown>;

export const HOT_SEAT_HISTORICAL_SEASONS = [
  '2012-13',
  '2013-14',
  '2014-15',
  '2015-16',
  '2016-17',
  '2017-18',
  '2018-19',
  '2019-20',
  '2020-21',
  '2021-22',
  '2022-23',
  '2023-24',
  '2024-25',
  '2025-26',
  '2026-27',
] as const;

export interface HotSeatHistoricalCatalogOptions {
  readonly publicDataDir?: string;
  readonly nbaRoot?: string;
}

export interface HotSeatHistoricalSeasonProvenance {
  readonly seasonKey: string;
  readonly priorSeasonKey: string;
  readonly rosterSha256: string;
  readonly teamsSha256: string;
  readonly priorRosterSha256: string;
}

export interface HotSeatHistoricalProvenance {
  readonly dataVersion: string;
  readonly manifestSha256: string;
  readonly draftCatalogSha256: string;
  readonly seasons: readonly HotSeatHistoricalSeasonProvenance[];
}

export interface HotSeatHistoricalSeasonSourcePaths {
  readonly seasonKey: string;
  readonly priorSeasonKey: string;
  readonly rosterPath: string;
  readonly teamsPath: string;
  readonly priorRosterPath: string;
}

export interface HotSeatHistoricalSourcePaths {
  readonly manifestPath: string;
  readonly draftCatalogPath: string;
  readonly seasons: readonly HotSeatHistoricalSeasonSourcePaths[];
}

export function priorSeasonKeyOf(seasonKey: string): string {
  const startYear = Number(seasonKey.slice(0, 4));
  return `${String(startYear - 1)}-${String(startYear % 100).padStart(2, '0')}`;
}

export function hotSeatHistoricalSourcePaths(
  options: HotSeatHistoricalCatalogOptions = {},
): HotSeatHistoricalSourcePaths {
  const publicDataDir = options.publicDataDir ?? PUBLIC_DATA;
  const nbaRoot = options.nbaRoot ?? NBA_ROOT;
  return {
    manifestPath: join(publicDataDir, 'manifest.json'),
    draftCatalogPath: join(publicDataDir, 'draft-catalog.json'),
    seasons: HOT_SEAT_HISTORICAL_SEASONS.map((seasonKey) => {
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

export function missingHotSeatHistoricalSources(
  options: HotSeatHistoricalCatalogOptions = {},
): string[] {
  const paths = hotSeatHistoricalSourcePaths(options);
  const required = [
    paths.manifestPath,
    paths.draftCatalogPath,
    ...paths.seasons.flatMap((season) => [
      season.rosterPath,
      season.teamsPath,
      season.priorRosterPath,
    ]),
  ];
  return [...new Set(required)].filter((path) => !fileExists(path));
}

const HISTORICAL_TEAM_NAMES: Readonly<
  Record<string, Readonly<Record<string, { displayName: string; abbreviation: string }>>>
> = {
  '2012-13': {
    pelicans: { displayName: 'New Orleans Hornets', abbreviation: 'NOH' },
    hornets: { displayName: 'Charlotte Bobcats', abbreviation: 'CHA' },
  },
  '2013-14': {
    hornets: { displayName: 'Charlotte Bobcats', abbreviation: 'CHA' },
  },
  '2014-15': {},
};

function eraIdOf(seasonKey: string): string {
  const start = Number(seasonKey.slice(0, 4));
  return `${String(Math.floor(start / 10) * 10)}s`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function asRecord(value: unknown): JsonRecord {
  return typeof value === 'object' && value !== null ? (value as JsonRecord) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function numberOf(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function stringOf(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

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
  readonly contractYearsRemaining: number | null;
  readonly contractOption: 'none' | 'team' | 'player' | null;
}

const LATE_DEBUT_DRAFT_OVERRIDES: Readonly<
  Record<string, { readonly draftYear: number; readonly draftPick: number }>
> = {
  '203457': { draftYear: 2013, draftPick: 6 },
  '1627732': { draftYear: 2016, draftPick: 1 },
  '203954': { draftYear: 2014, draftPick: 3 },
};

function rawPlayerOf(value: unknown): RawPlayer {
  const player = asRecord(value);
  const contract = asRecord(player.contract);
  const optionRaw = stringOf(contract.option, 'none');
  const externalId = stringOf(player.externalId);
  const lateDebut =
    Math.round(numberOf(player.draftYear, 0)) === 0
      ? LATE_DEBUT_DRAFT_OVERRIDES[externalId]
      : undefined;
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
    contractYearsRemaining:
      typeof contract.yearsRemaining === 'number'
        ? clamp(Math.round(contract.yearsRemaining), 1, 5)
        : null,
    contractOption:
      optionRaw === 'team' || optionRaw === 'player' || optionRaw === 'none' ? optionRaw : null,
  };
}

function summaryAnchors(anchors: JsonRecord): JsonRecord {
  return {
    gamesPlayed: Math.round(numberOf(anchors.gamesPlayed)),
    minutesPerGame: numberOf(anchors.minutesPerGame),
    pointsPerGame: numberOf(anchors.pointsPerGame),
    fieldGoalAttemptsPerGame: numberOf(anchors.fieldGoalAttemptsPerGame),
    reboundsPerGame: numberOf(anchors.reboundsPerGame),
    offensiveReboundsPerGame: numberOf(anchors.offensiveReboundsPerGame),
    defensiveReboundsPerGame: numberOf(anchors.defensiveReboundsPerGame),
    assistsPerGame: numberOf(anchors.assistsPerGame),
    stealsPerGame: numberOf(anchors.stealsPerGame),
    blocksPerGame: numberOf(anchors.blocksPerGame),
    turnoversPerGame: numberOf(anchors.turnoversPerGame),
    fieldGoalPct: numberOf(anchors.fieldGoalPct),
    threePointPct: typeof anchors.threePointPct === 'number' ? anchors.threePointPct : null,
    freeThrowPct: numberOf(anchors.freeThrowPct),
    threePointAttemptRate:
      typeof anchors.threePointAttemptRate === 'number' ? anchors.threePointAttemptRate : null,
    freeThrowAttemptRate: numberOf(anchors.freeThrowAttemptRate),
    threePointPctShrunk:
      typeof anchors.threePointPctShrunk === 'number' ? anchors.threePointPctShrunk : null,
    freeThrowPctShrunk:
      typeof anchors.freeThrowPctShrunk === 'number' ? anchors.freeThrowPctShrunk : null,
    threePointPctPrior:
      typeof anchors.threePointPctPrior === 'number' ? anchors.threePointPctPrior : null,
    freeThrowPctPrior:
      typeof anchors.freeThrowPctPrior === 'number' ? anchors.freeThrowPctPrior : null,
    rateShrinkAttempts: Math.round(numberOf(anchors.rateShrinkAttempts, 0)),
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
  const { player, franchiseId, eraId, seasonKey } = input;
  const playerId = `p-${player.externalId}`;
  const versionId = playerVersionId(playerId, franchiseId, eraId, seasonKey);
  const labels = normalizePositionLabels([player.position, ...player.secondaryPositions]);
  const override = positionOverrideFor(player.externalId);
  const playable: Position[] = [
    ...new Set<Position>([
      ...(labels.detailed.length > 0 ? labels.detailed : ['SF' as Position]),
      ...(override !== null ? [override.primary, ...override.secondary] : []),
    ]),
  ].sort();
  const primary =
    override?.primary ??
    (playable.includes(primaryPositionForSource(player.position))
      ? primaryPositionForSource(player.position)
      : (playable[0] ?? 'SF'));
  const secondary = playable.filter((position) => position !== primary);
  const [canonicalFirstName, canonicalLastName] = canonicalPlayerName(
    player.externalId,
    player.firstName,
    player.lastName,
  );
  const minutesPerGame = numberOf(player.anchors.minutesPerGame, 0);
  const gamesPlayed = Math.round(numberOf(player.anchors.gamesPlayed, 0));
  const existing = input.draftCatalogByVersion.get(versionId);
  const stamina =
    existing !== undefined && typeof existing.stamina === 'object' && existing.stamina !== null
      ? (existing.stamina as JsonRecord)
      : {
          rating: Math.round(
            clamp(
              45 +
                (Math.min(minutesPerGame, 36) / 36) * 28 +
                (player.age <= 27 ? 8 : player.age <= 31 ? 4 : 0),
              45,
              95,
            ),
          ),
          historicalMpg: minutesPerGame,
          derivationVersion: SEASON_STAMINA_VERSION,
        };
  const durability =
    existing !== undefined &&
    typeof existing.durability === 'object' &&
    existing.durability !== null
      ? (existing.durability as JsonRecord)
      : {
          rating: Math.round(
            clamp(
              55 + (Math.min(gamesPlayed, 82) / 82) * 35 - Math.max(0, player.age - 30) * 1.5,
              45,
              95,
            ),
          ),
          derivationVersion: SEASON_DURABILITY_VERSION,
        };
  const seasonStartYear = Number(seasonKey.slice(0, 4));
  return {
    playerVersionId: versionId,
    playerId,
    franchiseId,
    eraId,
    seasonKey,
    displayName: `${canonicalFirstName} ${canonicalLastName}`.trim(),
    playerExternalId: player.externalId,
    positions: { primary, secondary, playable, normalizationVersion: 'position-v5' },
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
    summaryRatings: player.summaryRatings,
    detailedRatings: player.ratings,
    tendencies: player.tendencies,
    stamina,
    durability,
    anchors: summaryAnchors(player.anchors),
    age: clamp(player.age, 18, 45),
    isRookie:
      player.draftYear > 0
        ? player.draftYear === seasonStartYear
        : player.age <= 23 && !input.priorRosterIds.has(player.externalId),
    draftYear: player.draftYear > 0 ? player.draftYear : null,
    draftPick: player.draftPick > 0 ? player.draftPick : null,
    contractYearsRemaining: player.contractYearsRemaining,
    contractOption: player.contractOption,
  };
}

export interface HotSeatHistoricalCatalogBuildResult {
  readonly catalog: JsonRecord;
  readonly seasonCount: number;
  readonly playerCount: number;
  readonly provenance: HotSeatHistoricalProvenance;
}

export function buildHotSeatHistoricalCatalog(
  options: HotSeatHistoricalCatalogOptions = {},
): HotSeatHistoricalCatalogBuildResult {
  const sourcePaths = hotSeatHistoricalSourcePaths(options);
  const missing = missingHotSeatHistoricalSources(options);
  if (missing.length > 0) {
    throw new Error(
      `Hot Seat historical catalog regeneration needs every source file; missing ${String(missing.length)}: ${missing.join(', ')}. ` +
        'Set HOOP_RUSH_PUBLIC_DATA / HOOP_RUSH_NBA_ROOT if the sources live elsewhere.',
    );
  }
  const manifest = asRecord(readJson(sourcePaths.manifestPath));
  const dataVersion = stringOf(manifest.dataVersion);
  if (dataVersion === '') {
    throw new Error(
      `Hot Seat historical catalog: packaged manifest at ${sourcePaths.manifestPath} has no dataVersion`,
    );
  }
  const modernSlots = asArray(manifest.modernFranchiseSlots).map(asRecord);
  if (modernSlots.length === 0) {
    throw new Error(
      `Hot Seat historical catalog: packaged manifest at ${sourcePaths.manifestPath} has no modernFranchiseSlots`,
    );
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
    const priorRosterIds = new Set(
      asArray(readJson(source.priorRosterPath))
        .map(rawPlayerOf)
        .map((player) => player.externalId),
    );
    const dedupedPlayers = new Map<string, RawPlayer>();
    for (const rawPlayer of rosterRaw.map(rawPlayerOf)) {
      const existing = dedupedPlayers.get(rawPlayer.externalId);
      if (
        existing === undefined ||
        numberOf(rawPlayer.anchors.minutesPerGame) > numberOf(existing.anchors.minutesPerGame)
      ) {
        dedupedPlayers.set(rawPlayer.externalId, rawPlayer);
      }
    }
    const players = [...dedupedPlayers.values()];
    const eraId = eraIdOf(seasonKey);
    const teamMetaByExternalId = new Map<string, JsonRecord>(
      teamsRaw.map((team) => [stringOf(team.externalId), team]),
    );
    const teamExternalIds = [...new Set(players.map((player) => player.teamExternalId))].sort();
    const teams = teamExternalIds.map((externalId) => {
      const franchiseId = franchiseByExternalId.get(externalId);
      if (franchiseId === undefined) {
        throw new Error(`Hot Seat historical: unknown franchise for external id ${externalId}`);
      }
      const meta = teamMetaByExternalId.get(externalId) ?? {};
      const historical = HISTORICAL_TEAM_NAMES[seasonKey]?.[franchiseId];
      const displayName =
        historical?.displayName ??
        modernNameByFranchise.get(franchiseId) ??
        stringOf(meta.name, franchiseId);
      const abbreviation =
        historical?.abbreviation ??
        stringOf(meta.abbreviation, franchiseId.slice(0, 3).toUpperCase());
      const conference =
        stringOf(meta.conference, 'East').toLowerCase() === 'west' ? 'west' : 'east';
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
          return playerCandidateOf({
            player,
            franchiseId,
            eraId,
            seasonKey,
            draftCatalogByVersion,
            priorRosterIds,
          });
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
        priorRosterSha256: sha256File(source.priorRosterPath),
      },
    };
  });

  const seasons = builtSeasons.map((built) => built.season);
  const catalog = {
    schemaVersion: 1,
    catalogVersion: 'hot-seat-historical-v1',
    dataVersion,
    seasons,
  };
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

export interface WriteHotSeatHistoricalCatalogResult {
  readonly path: string;
  readonly seasonCount: number;
  readonly playerCount: number;
  readonly contentHash: string;
  readonly bytes: number;
  readonly changed: boolean;
  readonly provenance: HotSeatHistoricalProvenance;
}

export function writeHotSeatHistoricalCatalog(
  options: HotSeatHistoricalCatalogOptions & { readonly outputPath?: string } = {},
): WriteHotSeatHistoricalCatalogResult {
  const { catalog, seasonCount, playerCount, provenance } = buildHotSeatHistoricalCatalog(options);
  const path =
    options.outputPath ?? join(options.publicDataDir ?? PUBLIC_DATA, 'hot-seat', 'catalog.json');
  const text = `${JSON.stringify(catalog)}\n`;
  const changed = !fileExists(path) || readFileSync(path, 'utf8') !== text;
  if (changed) writeJsonCompact(path, catalog);
  return {
    path,
    seasonCount,
    playerCount,
    contentHash: sha256Hex(text),
    bytes: Buffer.byteLength(text, 'utf8'),
    changed,
    provenance,
  };
}

if (import.meta.main) {
  const result = writeHotSeatHistoricalCatalog();
  console.log(
    `Hot Seat historical catalog: ${result.changed ? 'wrote' : 'unchanged'} ${result.path}`,
  );
  console.log(
    `${String(result.seasonCount)} seasons, ${String(result.playerCount)} players, ${String(result.bytes)} bytes, sha256 ${result.contentHash}`,
  );
  console.log(
    `provenance: dataVersion ${result.provenance.dataVersion}, manifest sha256 ${result.provenance.manifestSha256}, draft catalog sha256 ${result.provenance.draftCatalogSha256}, ${String(result.provenance.seasons.length)} raw seasons hashed`,
  );
}
