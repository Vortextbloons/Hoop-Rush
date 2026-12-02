import { readFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  MODERN_ROSTER_CONTRACT_METHOD_VERSION,
  MODERN_ROSTER_VERSION,
  RATINGS_VERSION,
  POSITION_NORMALIZATION_VERSION,
  modernRosterContractValueSchema,
  modernRosterSchema,
  playerIdSchema,
  franchiseIdSchema,
  simulationRatingsSchema,
  simulationTendenciesSchema,
  provenanceMapSchema,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { DEFAULT_SEASONS, NBA_ROOT, PUBLIC_DATA } from '../config.ts';
import { DATA_VERSION } from '../data-version.ts';
import { fileExists, sha256File } from '../json.ts';
import { MODERN_SLOTS } from '../lineage.ts';
import { positionOverrideFor } from '../positions/overrides.ts';
import { buildPlayerPositions } from '../pools/positions.ts';
import { applyHoopLegacyThreePointCalibration } from '../ratings/hoop-legacy-calibration.ts';

const rawPlayerSchema = z.looseObject({
  externalId: z.string().regex(/^\d{1,12}$/),
  teamExternalId: z.string().regex(/^\d{1,12}$/),
  firstName: z.string().min(1).max(64),
  lastName: z.string().min(1).max(64),
  position: z.string().min(1).max(16),
  secondaryPositions: z.array(z.string().min(1).max(16)),
  heightInches: z.number().int().min(60).max(96).nullable(),
  weightLbs: z.number().int().min(120).max(400).nullable(),
  age: z.number().int().min(18).max(60),
  birthDate: z.string(),
  ratings: simulationRatingsSchema,
  tendencies: simulationTendenciesSchema,
  summaryRatings: z.object({ overallRating: z.number().int().min(0).max(100) }),
  provenance: provenanceMapSchema,
  methods: z.record(
    z.string().min(1).max(64),
    z.enum(['observed', 'derived', 'estimated', 'reconstructed']),
  ),
  contract: modernRosterContractValueSchema,
  importMeta: z.object({
    snapshotSeason: z.string(),
    statsSource: z.enum(['nba_api', 'stints-derived']),
    lastUpdated: z.iso.datetime(),
  }),
});

function parseBirthDate(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const monthMatch = /^([A-Z]{3})\s+(\d{1,2}),\s*(\d{4})$/i.exec(trimmed);
  const months: Readonly<Record<string, string>> = {
    JAN: '01',
    FEB: '02',
    MAR: '03',
    APR: '04',
    MAY: '05',
    JUN: '06',
    JUL: '07',
    AUG: '08',
    SEP: '09',
    OCT: '10',
    NOV: '11',
    DEC: '12',
  };
  let normalized: string;
  if (isoMatch !== null) {
    normalized = trimmed;
  } else if (monthMatch !== null) {
    const month = months[(monthMatch[1] ?? '').toUpperCase()];
    if (month === undefined) throw new Error(`unsupported birth date: ${value}`);
    normalized = `${monthMatch[3] ?? ''}-${month}-${(monthMatch[2] ?? '').padStart(2, '0')}`;
  } else {
    throw new Error(`unsupported birth date: ${value}`);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized);
  if (match === null) throw new Error(`invalid birth date: ${value}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error(`invalid birth date: ${value}`);
  }
  return normalized;
}

function observedField(status: 'available' | 'unavailable', sourceField: string) {
  return {
    status,
    kind: 'observed' as const,
    sourceFields: status === 'available' ? [sourceField] : [],
  };
}

export function buildModernRoster(
  raw: unknown,
  seasonKey: string,
  rawRosterHash: string,
): ModernRoster {
  if (!Array.isArray(raw)) throw new Error('modern roster source must be an array');
  const rows = raw.map((row, index) => {
    const parsed = rawPlayerSchema.safeParse(row);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new Error(
        `modern roster row ${String(index)} fails validation: ${issue?.path.join('.') ?? '(root)'} ${issue?.message ?? 'invalid row'}`,
      );
    }
    return parsed.data;
  });
  if (rows.length === 0) throw new Error('modern roster source is empty');

  const source = rows[0]?.importMeta;
  if (source === undefined || source.snapshotSeason !== seasonKey) {
    throw new Error(`modern roster source metadata does not pin season ${seasonKey}`);
  }
  for (const row of rows) {
    if (
      row.importMeta.snapshotSeason !== source.snapshotSeason ||
      row.importMeta.statsSource !== source.statsSource ||
      row.importMeta.lastUpdated !== source.lastUpdated
    ) {
      throw new Error('modern roster source metadata differs between players');
    }
  }

  const slotByTeam = new Map(MODERN_SLOTS.map((slot) => [slot.teamExternalId, slot]));
  const playersByTeam = new Map(
    MODERN_SLOTS.map((slot) => [
      slot.teamExternalId,
      [] as ModernRoster['franchises'][number]['players'],
    ]),
  );
  const seenExternalIds = new Set<string>();
  const tendencyKeys = Object.keys(simulationTendenciesSchema.shape);
  const ratingKeys = Object.keys(simulationRatingsSchema.shape);

  for (const row of rows) {
    if (seenExternalIds.has(row.externalId)) {
      throw new Error(`duplicate active player external ID ${row.externalId}`);
    }
    seenExternalIds.add(row.externalId);
    const slot = slotByTeam.get(row.teamExternalId);
    if (slot === undefined) {
      throw new Error(`unknown active team external ID ${row.teamExternalId}`);
    }
    const output = playersByTeam.get(row.teamExternalId);
    if (output === undefined) throw new Error(`missing franchise roster for ${row.teamExternalId}`);

    const ratingProvenance = provenanceMapSchema.parse(row.provenance);
    for (const key of ratingKeys) {
      if (ratingProvenance[key] === undefined) {
        throw new Error(`player ${row.externalId} is missing ${key} rating provenance`);
      }
    }
    for (const key of tendencyKeys) {
      if (row.methods[key] === undefined) {
        throw new Error(`player ${row.externalId} is missing ${key} tendency provenance`);
      }
    }
    const tendencyProvenance = Object.fromEntries(
      tendencyKeys.map((key) => {
        const method = row.methods[key];
        if (method === undefined) {
          throw new Error(`player ${row.externalId} is missing ${key} tendency provenance`);
        }
        return [key, method];
      }),
    );

    const labels = [row.position, ...row.secondaryPositions];
    const positions = buildPlayerPositions({
      careerLabels: labels,
      peakPrimary: row.position,
      peakSecondary: row.secondaryPositions,
      override: positionOverrideFor(row.externalId),
    });
    if (positions.unknownLabels.length > 0) {
      throw new Error(
        `player ${row.externalId} has unknown position labels: ${positions.unknownLabels.join(', ')}`,
      );
    }
    const birthDate = parseBirthDate(row.birthDate);
    const contract = modernRosterContractValueSchema.parse(row.contract);
    output.push({
      playerId: playerIdSchema.parse(`p-${row.externalId}`),
      playerExternalId: row.externalId,
      franchiseId: franchiseIdSchema.parse(slot.franchiseId),
      firstName: row.firstName.trim(),
      lastName: row.lastName.trim(),
      displayName: `${row.firstName.trim()} ${row.lastName.trim()}`,
      positions: positions.record,
      ratings: simulationRatingsSchema.parse(row.ratings),
      tendencies: simulationTendenciesSchema.parse(row.tendencies),
      heightInches: row.heightInches,
      weightLbs: row.weightLbs,
      age: row.age,
      birthDate,
      contract: {
        status: 'estimated',
        value: contract,
        methodVersion: MODERN_ROSTER_CONTRACT_METHOD_VERSION,
        sourceFields: ['summaryRatings.overallRating', 'age'],
      },
      provenance: {
        rosterAssignment: { kind: 'observed', sourceFields: ['teamExternalId'] },
        positions: {
          status: 'available',
          kind: 'derived',
          sourceFields: ['position', 'secondaryPositions'],
        },
        ratings: ratingProvenance,
        tendencies: tendencyProvenance,
        heightInches: observedField(
          row.heightInches === null ? 'unavailable' : 'available',
          'heightInches',
        ),
        weightLbs: observedField(row.weightLbs === null ? 'unavailable' : 'available', 'weightLbs'),
        age: observedField('available', 'age'),
        birthDate: observedField(birthDate === null ? 'unavailable' : 'available', 'birthDate'),
        contract: {
          status: 'estimated',
          kind: 'estimated',
          sourceFields: ['summaryRatings.overallRating', 'age'],
        },
      },
    });
  }

  const franchises = MODERN_SLOTS.map((slot) => ({
    franchiseId: slot.franchiseId,
    displayName: slot.displayName,
    teamExternalId: slot.teamExternalId,
    players: (playersByTeam.get(slot.teamExternalId) ?? []).sort((a, b) =>
      a.playerExternalId.localeCompare(b.playerExternalId),
    ),
  }));
  return modernRosterSchema.parse({
    schemaVersion: 1,
    rosterVersion: MODERN_ROSTER_VERSION,
    dataVersion: DATA_VERSION,
    ratingsVersion: RATINGS_VERSION,
    positionNormalizationVersion: POSITION_NORMALIZATION_VERSION,
    source: {
      provider: source.statsSource,
      seasonKey,
      snapshotAt: source.lastUpdated,
      rawRosterHash,
    },
    franchises,
  });
}

export const MODERN_ROSTER_ASSET = 'modern-roster.json';

function sourcePath(season: string): string {
  return join(NBA_ROOT, season, 'roster.json');
}

function newestRatedRosterSeason(): string | null {
  for (const season of DEFAULT_SEASONS) {
    const path = sourcePath(season);
    if (!fileExists(path)) continue;
    const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    if (!Array.isArray(raw)) continue;
    const first: unknown = (raw as unknown[])[0];
    if (first === null || typeof first !== 'object') continue;
    const row = first as Record<string, unknown>;
    const meta = row.importMeta;
    if (
      row.ratings !== undefined &&
      row.tendencies !== undefined &&
      row.contract !== undefined &&
      meta !== null &&
      typeof meta === 'object' &&
      'snapshotSeason' in meta &&
      meta.snapshotSeason === season
    ) {
      return season;
    }
  }
  return null;
}

export function rebuildModernRoster(
  dataDir = PUBLIC_DATA,
  season = newestRatedRosterSeason(),
): { url: string; contentHash: string; seasonKey: string } | null {
  if (season === null) return null;
  const path = sourcePath(season);
  if (!fileExists(path)) throw new Error(`modern roster source not found: ${path}`);
  const rawText = readFileSync(path, 'utf8');
  const roster = buildModernRoster(JSON.parse(rawText) as unknown, season, sha256File(path));
  const calibrated = applyHoopLegacyThreePointCalibration(roster, { season });
  mkdirSync(dataDir, { recursive: true });
  const outputPath = join(dataDir, MODERN_ROSTER_ASSET);
  const temporaryPath = `${outputPath}.tmp-${String(process.pid)}`;
  writeFileSync(temporaryPath, `${JSON.stringify(calibrated.roster)}\n`, 'utf8');
  renameSync(temporaryPath, outputPath);
  console.log(
    `  [OK] hoop legacy three-point prior ${season}: ${String(calibrated.report.playersChanged)} changed / ${String(calibrated.report.playersEvaluated)} evaluated`,
  );
  return { url: MODERN_ROSTER_ASSET, contentHash: sha256File(outputPath), seasonKey: season };
}
