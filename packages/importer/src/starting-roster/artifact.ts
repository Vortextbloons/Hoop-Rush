import { join } from 'node:path';
import { z } from 'zod';
import {
  contentHashSchema,
  eraIdSchema,
  modernRosterSchema,
  seasonKeySchema,
  type EraId,
  type ModernRoster,
  type ModernRosterFranchiseProvenance,
  type ModernRosterPlayer,
  type SeasonKey,
} from '@hoop-rush/data-contracts';
import { DEFAULT_SEASONS, NBA_ROOT, PUBLIC_DATA } from '../config.ts';
import {
  fileExists,
  readJsonLoose,
  safeFloat,
  safeInt,
  sha256File,
  writeJsonCompact,
} from '../json.ts';
import { resolveHistoricalIdentity } from '../lineage.ts';
import { buildPlayerPositions } from '../pools/positions.ts';
import { positionOverrideFor } from '../positions/overrides.ts';
import { deriveContract } from '../ratings/contracts.ts';
import { getEra } from '../ratings/era.ts';
import { applyHoopLegacyThreePointCalibration } from '../ratings/hoop-legacy-calibration.ts';
import { loadRatingsModelArtifact } from '../ratings/artifact.ts';
import {
  loadOverallEvidence,
  loadTeamRecords,
  observedTeamRecord,
} from '../ratings/overall-evidence.ts';
import { derivePlayerRecord } from '../ratings/v2.ts';
import { loadThreePointReconstructionArtifact } from '../reconstruction/artifact.ts';
import { buildModernRoster } from '../modern-roster/artifact.ts';

export interface StartingRosterEra {
  readonly eraId: EraId;
  readonly seasonKey: SeasonKey;
  readonly supplemental?: boolean;
}

/** Late-decade snapshots with a legal 30-slot field in the packaged source. */
export const STARTING_ROSTER_ERAS: readonly StartingRosterEra[] = [
  {
    eraId: eraIdSchema.parse('1990s'),
    seasonKey: seasonKeySchema.parse('1999-00'),
    supplemental: true,
  },
  { eraId: eraIdSchema.parse('2000s'), seasonKey: seasonKeySchema.parse('2009-10') },
  { eraId: eraIdSchema.parse('2010s'), seasonKey: seasonKeySchema.parse('2018-19') },
];

const SUPPLEMENTAL_FRANCHISE_ID = 'pelicans';
const SUPPLEMENTAL_TEAM_EXTERNAL_ID = '1610612740';
const SUPPLEMENTAL_DISPLAY_NAME = '1999-00 Supplemental';
const SUPPLEMENTAL_TARGET_PLAYERS = 13;

const seasonStatsRowSchema = z.looseObject({
  playerExternalId: z.string().regex(/^\d{1,12}$/),
  teamExternalId: z
    .string()
    .regex(/^\d{1,12}$/)
    .optional(),
  gamesPlayed: z.number().optional(),
  minutes: z.number().optional(),
});

const identityRowSchema = z.looseObject({
  externalId: z.string().regex(/^\d{1,12}$/),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  position: z.string().min(1),
  secondaryPositions: z.array(z.string()).optional(),
  heightInches: z.number().int().nullable().optional(),
  weightLbs: z.number().int().nullable().optional(),
  age: z.number().int().min(18).max(60),
  birthDate: z.string().optional(),
});

interface IdentityRow {
  readonly seasonKey: string;
  readonly row: z.infer<typeof identityRowSchema>;
}

interface SupplementalSource {
  readonly playerExternalId: string;
  readonly statsSeasonKey: string;
  readonly sourceSeasonKey: string;
  readonly sourceTeamExternalId: string;
}

interface SupplementalCandidate extends SupplementalSource {
  readonly stats: Record<string, unknown>;
  readonly identity: IdentityRow;
  readonly age: number;
  readonly playable: readonly string[];
}

interface SupplementalPlan {
  readonly franchiseId: string;
  readonly displayName: string;
  readonly provenance: ModernRosterFranchiseProvenance;
  readonly players: readonly SupplementalSource[];
}

let identityIndex: Map<string, IdentityRow[]> | null = null;

function seasonStart(seasonKey: string): number {
  return Number(seasonKey.slice(0, 4));
}

function loadIdentityIndex(): Map<string, IdentityRow[]> {
  if (identityIndex !== null) return identityIndex;
  const index = new Map<string, IdentityRow[]>();
  for (const seasonKey of DEFAULT_SEASONS) {
    const path = join(NBA_ROOT, seasonKey, 'roster.json');
    if (!fileExists(path)) continue;
    const raw = readJsonLoose(path);
    if (!Array.isArray(raw)) continue;
    for (const value of raw as unknown[]) {
      const parsed = identityRowSchema.safeParse(value);
      if (!parsed.success) continue;
      const entries = index.get(parsed.data.externalId) ?? [];
      entries.push({ seasonKey, row: parsed.data });
      index.set(parsed.data.externalId, entries);
    }
  }
  identityIndex = index;
  return index;
}

function nearestIdentity(playerExternalId: string, seasonKey: string): IdentityRow | null {
  const rows = loadIdentityIndex().get(playerExternalId);
  if (rows === undefined || rows.length === 0) return null;
  const target = seasonStart(seasonKey);
  let best: IdentityRow | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of rows) {
    const distance = Math.abs(seasonStart(candidate.seasonKey) - target);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

function normalizedPositions(row: z.infer<typeof identityRowSchema>) {
  const secondary = row.secondaryPositions ?? [];
  return buildPlayerPositions({
    careerLabels: [row.position, ...secondary],
    peakPrimary: row.position,
    peakSecondary: secondary,
    override: positionOverrideFor(row.externalId),
  });
}

function fillsRotation(playable: readonly (readonly string[])[]): boolean {
  const required = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  const ordered = [...playable].sort((a, b) => a.length - b.length);
  const assign = (index: number, used: Set<number>): boolean => {
    if (index === required.length) return true;
    const position = required[index];
    if (position === undefined) return false;
    for (const [playerIndex, positions] of ordered.entries()) {
      if (used.has(playerIndex) || !positions.includes(position)) continue;
      used.add(playerIndex);
      if (assign(index + 1, used)) return true;
      used.delete(playerIndex);
    }
    return false;
  };
  return assign(0, new Set());
}

function supplementalCandidates(
  seasonKey: string,
  rawRoster: readonly unknown[],
): SupplementalCandidate[] {
  const rostered = new Set<string>();
  for (const value of rawRoster) {
    const record = value as Record<string, unknown>;
    if (typeof record['externalId'] === 'string') rostered.add(record['externalId']);
  }
  const statsPath = join(NBA_ROOT, seasonKey, 'season-stats.json');
  if (!fileExists(statsPath))
    throw new Error(`starting roster source stats not found: ${statsPath}`);
  const statsRaw = readJsonLoose(statsPath);
  if (!Array.isArray(statsRaw)) throw new Error('starting roster season stats must be an array');
  const candidates: SupplementalCandidate[] = [];
  for (const value of statsRaw as unknown[]) {
    const parsed = seasonStatsRowSchema.safeParse(value);
    if (!parsed.success) continue;
    const stats = parsed.data;
    if (rostered.has(stats.playerExternalId)) continue;
    if (safeInt(stats.gamesPlayed) < 20 || safeFloat(stats.minutes) <= 0) continue;
    if (stats.teamExternalId === undefined) continue;
    const identity = nearestIdentity(stats.playerExternalId, seasonKey);
    if (identity === null) continue;
    const positions = normalizedPositions(identity.row);
    if (positions.unknownLabels.length > 0) continue;
    const age = identity.row.age + (seasonStart(seasonKey) - seasonStart(identity.seasonKey));
    if (age < 18 || age > 60) continue;
    candidates.push({
      playerExternalId: stats.playerExternalId,
      statsSeasonKey: seasonKey,
      sourceSeasonKey: identity.seasonKey,
      sourceTeamExternalId: stats.teamExternalId,
      stats: value as Record<string, unknown>,
      identity,
      age,
      playable: positions.record.playable,
    });
  }
  return candidates.sort((a, b) => {
    const minutes = safeFloat(b.stats['minutes']) - safeFloat(a.stats['minutes']);
    if (minutes !== 0) return minutes;
    const games = safeInt(b.stats['gamesPlayed']) - safeInt(a.stats['gamesPlayed']);
    if (games !== 0) return games;
    return a.playerExternalId.localeCompare(b.playerExternalId);
  });
}

function selectSupplementalCandidates(
  seasonKey: string,
  rawRoster: readonly unknown[],
): SupplementalCandidate[] {
  const candidates = supplementalCandidates(seasonKey, rawRoster);
  const selected: SupplementalCandidate[] = [];
  for (const candidate of candidates) {
    selected.push(candidate);
    if (
      selected.length >= SUPPLEMENTAL_TARGET_PLAYERS &&
      fillsRotation(selected.map((p) => p.playable))
    ) {
      return selected;
    }
  }
  throw new Error(
    `starting roster ${seasonKey}: could not select ${String(SUPPLEMENTAL_TARGET_PLAYERS)} supplemental players with a legal rotation`,
  );
}

function supplementalRawRows(
  seasonKey: string,
  rawRoster: readonly unknown[],
): { rows: Record<string, unknown>[]; sources: SupplementalSource[] } {
  const selected = selectSupplementalCandidates(seasonKey, rawRoster);
  const first = rawRoster[0] as Record<string, unknown> | undefined;
  const importMeta = first?.['importMeta'];
  if (importMeta === null || typeof importMeta !== 'object') {
    throw new Error(`starting roster ${seasonKey}: source rows are missing import metadata`);
  }
  const artifact = loadRatingsModelArtifact();
  const reconstruction = loadThreePointReconstructionArtifact();
  const teamRecords = loadTeamRecords(seasonKey);
  const overallEvidence = loadOverallEvidence(seasonKey, artifact.schemaVersion === 4);
  const rows: Record<string, unknown>[] = [];
  const sources: SupplementalSource[] = [];
  for (const candidate of selected) {
    const identity = candidate.identity.row;
    const positions = normalizedPositions(identity);
    const evidence = overallEvidence.get(candidate.playerExternalId);
    const derived = derivePlayerRecord({
      season: seasonKey,
      playerId: `p-${candidate.playerExternalId}`,
      position: positions.record.primary,
      heightInches: identity.heightInches ?? null,
      weightLbs: identity.weightLbs ?? null,
      age: candidate.age,
      stats: evidence === undefined ? candidate.stats : { ...candidate.stats, ...evidence },
      era: getEra(seasonKey),
      artifact,
      threePointReconstruction: reconstruction,
      teamWinPct: observedTeamRecord(candidate.stats, candidate.sourceTeamExternalId, teamRecords),
    });
    rows.push({
      externalId: candidate.playerExternalId,
      position: identity.position,
      id: `p-${candidate.playerExternalId}`,
      teamExternalId: SUPPLEMENTAL_TEAM_EXTERNAL_ID,
      firstName: identity.firstName,
      lastName: identity.lastName,
      heightInches: identity.heightInches ?? null,
      weightLbs: identity.weightLbs ?? null,
      secondaryPositions: identity.secondaryPositions ?? [],
      age: candidate.age,
      ratings: derived.ratings,
      tendencies: derived.tendencies,
      summaryRatings: derived.summaryRatings,
      anchors: derived.anchors,
      provenance: derived.provenance,
      methods: derived.methods,
      contract: deriveContract(derived.summaryRatings.overallRating, candidate.age),
      importMeta,
      birthDate: identity.birthDate ?? '',
    });
    sources.push({
      playerExternalId: candidate.playerExternalId,
      statsSeasonKey: candidate.statsSeasonKey,
      sourceSeasonKey: candidate.sourceSeasonKey,
      sourceTeamExternalId: candidate.sourceTeamExternalId,
    });
  }
  return { rows, sources };
}

function supplementalPlan(
  seasonKey: string,
  sources: readonly SupplementalSource[],
): SupplementalPlan | null {
  if (sources.length === 0) return null;
  return {
    franchiseId: SUPPLEMENTAL_FRANCHISE_ID,
    displayName: SUPPLEMENTAL_DISPLAY_NAME,
    provenance: {
      kind: 'supplemental',
      note: `League-format supplement for ${seasonKey}: real ${seasonKey} players outside the 29 packaged opening-night rosters. Assignments are supplemental and do not represent a historical club. Ratings are derived from ${seasonKey} season stats; physicals, positions, and age use the nearest validated roster snapshot.`,
      sourceFields: ['season-stats.json', 'roster.json', 'lineage.ts'],
    },
    players: sources,
  };
}

function markSupplemental(
  player: ModernRosterPlayer,
  source: SupplementalSource,
): ModernRosterPlayer {
  const sourceSeason = source.sourceSeasonKey;
  return {
    ...player,
    provenance: {
      ...player.provenance,
      rosterAssignment: {
        kind: 'supplemental',
        sourceFields: [
          `season-stats@${source.statsSeasonKey}`,
          `identity@${sourceSeason}`,
          `stint-team:${source.sourceTeamExternalId}`,
        ],
        sourceTeamExternalId: source.sourceTeamExternalId,
      },
      positions: {
        status: 'available',
        kind: 'estimated',
        sourceFields: [`position@${sourceSeason}`],
      },
      heightInches: {
        status: player.heightInches === null ? 'unavailable' : 'available',
        kind: 'estimated',
        sourceFields: player.heightInches === null ? [] : [`heightInches@${sourceSeason}`],
      },
      weightLbs: {
        status: player.weightLbs === null ? 'unavailable' : 'available',
        kind: 'estimated',
        sourceFields: player.weightLbs === null ? [] : [`weightLbs@${sourceSeason}`],
      },
      age: {
        status: 'available',
        kind: 'estimated',
        sourceFields: [`age@${sourceSeason}`],
      },
      birthDate: {
        status: player.birthDate === null ? 'unavailable' : 'available',
        kind: 'observed',
        sourceFields: player.birthDate === null ? [] : [`birthDate@${sourceSeason}`],
      },
    },
  };
}

function franchiseDisplayName(franchiseId: string, seasonKey: string): string {
  const identity = resolveHistoricalIdentity(franchiseId, seasonKey);
  if (identity === null) {
    throw new Error(
      `starting roster ${seasonKey}: franchise ${franchiseId} has no historical identity for the season`,
    );
  }
  return identity.displayName;
}

export function buildStartingRoster(
  raw: unknown,
  seasonKey: string,
  rawRosterHash: string,
  eraId: string,
): ModernRoster {
  if (!Array.isArray(raw)) throw new Error('starting roster source must be an array');
  const season = seasonKeySchema.parse(seasonKey);
  const era = eraIdSchema.parse(eraId);
  const eraConfig = STARTING_ROSTER_ERAS.find((candidate) => candidate.eraId === era);
  if (eraConfig === undefined || eraConfig.seasonKey !== season) {
    throw new Error(`starting roster: ${season} is not the packaged season for era ${era}`);
  }
  const supplemental = eraConfig.supplemental === true;
  const rawRows = raw as readonly unknown[];
  const supplement = supplemental
    ? supplementalRawRows(season, rawRows)
    : { rows: [] as Record<string, unknown>[], sources: [] as SupplementalSource[] };
  const plan = supplementalPlan(season, supplement.sources);
  const roster = buildModernRoster(
    [...rawRows, ...supplement.rows],
    season,
    contentHashSchema.parse(rawRosterHash),
  );
  const sourceByPlayer = new Map(
    (plan?.players ?? []).map((player) => [player.playerExternalId, player]),
  );
  return modernRosterSchema.parse({
    ...roster,
    source: { ...roster.source, startingEraId: era },
    franchises: roster.franchises.map((franchise) => {
      if (plan !== null && franchise.franchiseId === plan.franchiseId) {
        return {
          ...franchise,
          displayName: plan.displayName,
          provenance: plan.provenance,
          players: franchise.players.map((player) => {
            const source = sourceByPlayer.get(player.playerExternalId);
            if (source === undefined) {
              throw new Error(
                `starting roster ${season}: supplemental player ${player.playerExternalId} is missing its source`,
              );
            }
            return markSupplemental(player, source);
          }),
        };
      }
      return {
        ...franchise,
        displayName: franchiseDisplayName(franchise.franchiseId, season),
      };
    }),
  });
}

const STARTING_ROSTERS_DIR = 'starting-rosters';

function sourcePath(seasonKey: string): string {
  return join(NBA_ROOT, seasonKey, 'roster.json');
}

export function rebuildStartingRosters(dataDir = PUBLIC_DATA): {
  eraId: EraId;
  seasonKey: SeasonKey;
  url: string;
  contentHash: string;
}[] {
  const outputDir = join(dataDir, STARTING_ROSTERS_DIR);
  const entries: {
    eraId: EraId;
    seasonKey: SeasonKey;
    url: string;
    contentHash: string;
  }[] = [];
  for (const era of STARTING_ROSTER_ERAS) {
    const path = sourcePath(era.seasonKey);
    if (!fileExists(path)) throw new Error(`starting roster source not found: ${path}`);
    const roster = buildStartingRoster(
      readJsonLoose(path),
      era.seasonKey,
      sha256File(path),
      era.eraId,
    );
    const calibrated = applyHoopLegacyThreePointCalibration(roster, { season: era.seasonKey });
    const outputPath = join(outputDir, `${era.eraId}.json`);
    writeJsonCompact(outputPath, calibrated.roster);
    console.log(
      `  [OK] hoop legacy three-point prior ${era.seasonKey}: ${String(calibrated.report.playersChanged)} changed / ${String(calibrated.report.playersEvaluated)} evaluated`,
    );
    entries.push({
      eraId: era.eraId,
      seasonKey: era.seasonKey,
      url: `${STARTING_ROSTERS_DIR}/${era.eraId}.json`,
      contentHash: sha256File(outputPath),
    });
  }
  return entries;
}
