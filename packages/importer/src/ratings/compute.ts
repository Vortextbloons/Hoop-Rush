import { readFileSync } from 'node:fs';
import { z } from 'zod';
import {
  provenanceMapSchema,
  ratingProfileSchema,
  simulationAnchorsSchema,
  simulationRatingsSchema,
  simulationTendenciesSchema,
  summaryRatingsSchema,
} from '@hoop-rush/data-contracts';
import { DEFAULT_SEASONS, NBA_ROOT, ensureOutputDir } from '../config.ts';
import { fileExists, parseJsonLoose, readJson, readJsonLoose, safeFloat, writeJsonRetry } from '../json.ts';
import { chunkList, defaultWorkerCount, runWorker } from '../shared/worker-pool.ts';
import { join } from 'node:path';
import { deriveRatingProfile } from './v3.ts';
import { deriveTraits } from './traits.ts';
import { deriveContract } from './contracts.ts';
import { derivePlayerRecord, fieldPublished, type SeasonContext } from './v2.ts';
import { getEra } from './era.ts';
import { canonicalPlayerName } from '../identity.ts';
import { positionOverrideFor } from '../positions/overrides.ts';
import { primaryPositionForSource } from '../positions/normalize.ts';
import { loadRatingsModelArtifact } from './artifact.ts';
import {
  loadOverallEvidence,
  loadOverallTracking,
  loadPostseasonEvidence,
  loadTeamRecords,
  observedTeamRecord,
} from './overall-evidence.ts';
import { loadThreePointReconstructionArtifact } from '../reconstruction/artifact.ts';
import { loadHistoricalSplitsArtifact } from '../reconstruction/historical-artifact.ts';
import { seasonStatsEvidenceSchema, shotZoneSchema } from './season-evidence.ts';
const rosterPlayerSchema = z.looseObject({
  externalId: z.string().nullable().optional(),
  position: z.string().nullable().optional(),
  id: z.string().nullable().optional(),
  teamInternalId: z.string().nullable().optional(),
  teamExternalId: z.string().nullable().optional(),
  firstName: z.string().nullable().optional(),
  lastName: z.string().nullable().optional(),
  height: z.unknown().optional(),
  heightInches: z.unknown().optional(),
  weight: z.unknown().optional(),
  weightLbs: z.unknown().optional(),
  secondaryPositions: z.unknown().optional(),
  age: z.unknown().optional(),
  ratings: simulationRatingsSchema.optional(),
  tendencies: simulationTendenciesSchema.optional(),
  summaryRatings: summaryRatingsSchema.optional(),
  ratingProfile: ratingProfileSchema.optional(),
  anchors: simulationAnchorsSchema.optional(),
  provenance: provenanceMapSchema.optional(),
  unclamped: z.record(z.string(), z.number()).optional(),
  traits: z.record(z.string(), z.number()).optional(),
  contract: z.unknown().optional(),
  methods: z.record(z.string(), z.string()).optional(),
  reconstructedThreePoint: z.unknown().optional(),
  importMeta: z.object({ snapshotSeason: z.string(), statsSource: z.string(), lastUpdated: z.string() }).optional(),
});
export type RosterPlayer = z.infer<typeof rosterPlayerSchema>;
const ratingsStatsRowSchema = z.looseObject({
  ...seasonStatsEvidenceSchema.shape,
  playerExternalId: z.unknown().optional(),
  teamExternalId: z.unknown().optional(),
  minutes: z.unknown().optional(),
  gamesPlayed: z.unknown().optional(),
  points: z.unknown().optional(),
  rebounds: z.unknown().optional(),
  offensiveRebounds: z.unknown().optional(),
  defensiveRebounds: z.unknown().optional(),
  assists: z.unknown().optional(),
  steals: z.unknown().optional(),
  blocks: z.unknown().optional(),
  turnovers: z.unknown().optional(),
  fouls: z.unknown().optional(),
  fgm: z.unknown().optional(),
  fga: z.unknown().optional(),
  tpm: z.unknown().optional(),
  tpa: z.unknown().optional(),
  ftm: z.unknown().optional(),
  fta: z.unknown().optional(),
  boxPlusMinus: z.unknown().optional(),
  per: z.unknown().optional(),
  usageRate: z.unknown().optional(),
  tsPct: z.unknown().optional(),
  efgPct: z.unknown().optional(),
  age: z.unknown().optional(),
  statsSource: z.unknown().optional(),
});
type RatingsStatsRow = z.infer<typeof ratingsStatsRowSchema>;
export { parseJsonLoose, readJsonLoose };
function safeHeight(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.trunc(value);
}
const league2pCache = new Map<string, number | undefined>();
export function league2pPctForSeason(season: string): number | undefined {
  if (league2pCache.has(season)) return league2pCache.get(season);
  let result: number | undefined;
  try {
    const rows = z
      .array(
        z.looseObject({
          fgm: z.unknown().optional(),
          tpm: z.unknown().optional(),
          fga: z.unknown().optional(),
          tpa: z.unknown().optional(),
        }),
      )
      .parse(readJson(join(NBA_ROOT, season, 'season-stats.json')));
    let made2 = 0;
    let attempted2 = 0;
    for (const row of rows) {
      const fgm = safeFloat(row.fgm);
      const tpm = safeFloat(row.tpm);
      const fga = safeFloat(row.fga);
      const tpa = safeFloat(row.tpa);
      made2 += Math.max(0, Math.min(fgm - tpm, fga - tpa));
      attempted2 += Math.max(0, fga - tpa);
    }
    if (attempted2 > 0) result = made2 / attempted2;
  } catch {
    result = undefined;
  }
  league2pCache.set(season, result);
  return result;
}
export function seasonContext(season: string): SeasonContext {
  const era = getEra(season);
  return { leaguePpg: era.leaguePpg, league3PARate: era.league3PARate, pace: era.pace, league2pPct: league2pPctForSeason(season) };
}
export function loadEvidenceMap(outDir: string): Map<string, Record<string, unknown>> {
  const path = join(outDir, 'evidence.json');
  const data = fileExists(path) ? z.record(z.string().min(1), seasonStatsEvidenceSchema).parse(readJson(path)) : {};
  const rows = new Map<string, Record<string, unknown>>(Object.entries(data));
  const zonePath = join(outDir, 'shot-zones.json');
  if (fileExists(zonePath)) {
    const zones = z.record(z.string().min(1), z.object({ shotZones: shotZoneSchema })).parse(readJson(zonePath));
    for (const [id, { shotZones }] of Object.entries(zones)) {
      rows.set(id, { ...rows.get(id), shotZones });
    }
  }
  // Optional bulk shot-archive aggregates (corner threes, dunks, driving
  // layups per player-season); merged only when the acquisition ran.
  const shotTypesPath = join(outDir, 'shot-types.json');
  if (fileExists(shotTypesPath)) {
    const shotTypes = z
      .record(
        z.string().min(1),
        z.object({
          cornerThreeAtt: z.number().nonnegative().nullable().optional(),
          cornerThreeMade: z.number().nonnegative().nullable().optional(),
          dunkAtt: z.number().nonnegative().nullable().optional(),
          dunkMade: z.number().nonnegative().nullable().optional(),
          drivingLayupAtt: z.number().nonnegative().nullable().optional(),
          drivingLayupMade: z.number().nonnegative().nullable().optional(),
        }),
      )
      .parse(readJson(shotTypesPath));
    for (const [id, aggregates] of Object.entries(shotTypes)) {
      rows.set(id, { ...rows.get(id), ...aggregates });
    }
  }
  return rows;
}
export function computeForSeason(season: string, force = false, overallOnly = false): void {
  const out = ensureOutputDir(season);
  const rosterPath = `${out}/roster.json`;
  const statsPath = `${out}/season-stats.json`;
  if (!fileExists(rosterPath)) {
    console.log(`  ! ${season}: no roster.json, skipping`);
    return;
  }
  if (!fileExists(statsPath)) {
    console.log(`  ! ${season}: no season-stats.json, skipping`);
    return;
  }
  const rosterText = readFileSync(rosterPath, 'utf8');
  if (!force && (rosterText.includes('"statsSource": "nba_api"') || rosterText.includes('"statsSource": "stints-derived"'))) {
    console.log(`  [SKIP] ${season}: ratings already computed (use --force to recompute)`);
    return;
  }
  const rosterRaw = parseJsonLoose(rosterText);
  const rosterParsed = z.array(force ? rosterPlayerSchema.omit({ ratingProfile: true }) : rosterPlayerSchema).safeParse(rosterRaw);
  if (!rosterParsed.success) throw new Error(`invalid ${season} roster: ${rosterParsed.error.message}`);
  const statsRaw = readJson(statsPath);
  const statsParsed = z.array(ratingsStatsRowSchema).safeParse(statsRaw);
  const roster = overallOnly ? (rosterRaw as RosterPlayer[]) : (rosterParsed.data as RosterPlayer[]);
  if (!statsParsed.success) throw new Error(`invalid ${season} stats: ${statsParsed.error.message}`);
  const statsList = statsParsed.data.map((row) => seasonStatsEvidenceSchema.parse(row));
  if (roster.length === 0) {
    console.log(`  ! ${season}: empty roster, skipping`);
    return;
  }
  if (!force) {
    const meta = roster[0]?.importMeta;
    if (meta?.statsSource === 'nba_api' || meta?.statsSource === 'stints-derived') {
      console.log(`  [SKIP] ${season}: ratings already computed (use --force to recompute)`);
      return;
    }
  }
  const statsById = new Map<string, RatingsStatsRow>();
  for (const s of statsList) {
    const pid = s.playerExternalId;
    if (typeof pid === 'string' && pid !== '') {
      statsById.set(pid, s);
    }
  }
  if (overallOnly) {
    const teamRecords = loadTeamRecords(season);
    const artifact = loadRatingsModelArtifact();
    if (!artifact.overallScale) throw new Error('Overall rebuild requires calibrate overall');
    const era = seasonContext(season);
    const overallEvidence = loadOverallEvidence(season, artifact.schemaVersion === 4);
    const overallTracking = loadOverallTracking(season);
    const postseason = loadPostseasonEvidence(season);
    for (const player of roster) {
      const ratings = simulationRatingsSchema.parse(player.ratings);
      const tendencies = simulationTendenciesSchema.parse(player.tendencies);
      const stats = {
        ...statsById.get(player.externalId ?? ''),
        ...overallTracking.get(player.externalId ?? ''),
        ...overallEvidence.get(player.externalId ?? ''),
      };
      const derived = deriveRatingProfile({
        season,
        ratings,
        tendencies,
        abilityProvenance: player.provenance,
        stats,
        teamWinPct: observedTeamRecord(stats, player.teamExternalId, teamRecords),
        position: positionOverrideFor(player.externalId ?? '')?.primary ?? primaryPositionForSource(player.position ?? 'SF'),
        heightInches: safeHeight(player.heightInches),
        playerId: player.externalId ? `p-${player.externalId}` : (player.id ?? undefined),
        careerPriorScore: artifact.careerPriors?.[`${player.externalId ? `p-${player.externalId}` : (player.id ?? '')}|${season}`] ?? null,
        artifact,
        eraPace: era.pace,
        eraThreeRate: era.league3PARate,
        eraLeaguePpg: era.leaguePpg,
        postseason: postseason.players.get(player.externalId ?? ''),
        postseasonEvidenceAvailable: postseason.available && !postseason.missingPlayers.has(player.externalId ?? ''),
      });
      player.ratingProfile = ratingProfileSchema.parse(derived.profile);
      player.summaryRatings = derived.summaryRatings;
      player.contract = deriveContract(derived.summaryRatings.overallRating, Math.trunc(safeFloat(stats.age ?? player.age, 25)));
    }
    writeJsonRetry(rosterPath, roster);
    console.log(`  [OK] rebuilt overall for ${String(roster.length)} players in ${season}`);
    return;
  }
  const evidenceById = loadEvidenceMap(out);
  const context = seasonContext(season);
  const artifact = loadRatingsModelArtifact();
  if (!artifact.overallScale) throw new Error('Rating generation requires calibrate overall');
  const threePointReconstruction = loadThreePointReconstructionArtifact();
  const historicalSplits = loadHistoricalSplitsArtifact();
  const teamRecords = loadTeamRecords(season);
  const overallEvidence = loadOverallEvidence(season, artifact.schemaVersion === 4);
  const overallTracking = loadOverallTracking(season);
  const postseason = loadPostseasonEvidence(season);
  let computed = 0;
  for (const player of roster) {
    const extId = player.externalId ?? '';
    const [canonicalFirstName, canonicalLastName] = canonicalPlayerName(extId, player.firstName ?? '', player.lastName ?? '');
    player.firstName = canonicalFirstName;
    player.lastName = canonicalLastName;
    const override = positionOverrideFor(extId);
    const pos = override !== null ? override.primary : primaryPositionForSource(player.position ?? 'SF');
    if (override !== null) {
      player.secondaryPositions = [...override.secondary];
    } else if (player.secondaryPositions === undefined || player.secondaryPositions === null) {
      player.secondaryPositions = [];
    }
    if (player.id === undefined || player.id === null || player.id === '') {
      const teamAbbr = (player.teamInternalId ?? 'unk').replace('team-', '');
      const first = player.firstName ?? '?';
      const last = player.lastName ?? '?';
      player.id = `p-${teamAbbr}-${first[0] ?? '?'}${last[0] ?? '?'}-${extId}`;
    }
    const heightStr = player.height;
    if (typeof heightStr === 'string' && heightStr.includes('-')) {
      const parts = heightStr.split('-');
      player.heightInches = Number(parts[0]) * 12 + Number(parts[1]);
    } else if (typeof heightStr === 'number') {
      player.heightInches = Math.trunc(heightStr);
    } else if (player.heightInches === undefined || player.heightInches === null) {
      player.heightInches = 78;
    }
    if (safeFloat(player.weightLbs) === 0) {
      const weightStr = player.weight;
      if (typeof weightStr === 'string' && weightStr.trim() !== '' && /^\d+$/.test(weightStr.trim())) {
        player.weightLbs = Number(weightStr.trim());
      } else if (typeof weightStr === 'number' && weightStr > 0) {
        player.weightLbs = Math.trunc(weightStr);
      }
    }
    if (player.secondaryPositions === undefined || player.secondaryPositions === null) {
      player.secondaryPositions = [];
    }
    const baseStats: RatingsStatsRow = statsById.get(extId) ?? {};
    const evidence = extId !== '' ? (evidenceById.get(extId) ?? {}) : {};
    const stats: RatingsStatsRow = { ...baseStats, ...evidence, ...overallTracking.get(extId), ...overallEvidence.get(extId) };
    const teamWinPct = observedTeamRecord(stats, player.teamExternalId, teamRecords);
    const derived = derivePlayerRecord({
      season,
      playerId: extId !== '' ? `p-${extId}` : (player.id ?? undefined),
      careerPriorScore: artifact.careerPriors?.[`${extId !== '' ? `p-${extId}` : (player.id ?? '')}|${season}`] ?? null,
      position: pos,
      heightInches: safeHeight(player.heightInches),
      weightLbs: safeFloat(player.weightLbs),
      age: safeFloat(stats.age ?? player.age, 25) || 25,
      stats,
      era: context,
      artifact,
      threePointReconstruction,
      historicalSplits,
      teamWinPct,
      postseason: postseason.players.get(extId),
      postseasonEvidenceAvailable: postseason.available && !postseason.missingPlayers.has(extId),
    });
    player.ratings = derived.ratings;
    player.tendencies = derived.tendencies;
    player.summaryRatings = derived.summaryRatings;
    player.anchors = derived.anchors;
    player.reconstructedThreePoint = derived.reconstructedThreePoint;
    player.provenance = derived.provenance;
    player.unclamped = derived.unclamped;
    player.methods = derived.methods;
    player.ratingProfile = derived.ratingProfile;
    player.traits = deriveTraits(player.ratings, stats, pos);
    const age = safeFloat(stats.age ?? player.age, 25) || 25;
    player.contract = deriveContract(player.summaryRatings.overallRating, Math.trunc(age));
    player.importMeta = {
      snapshotSeason: season,
      statsSource: stats.statsSource === 'stints-derived' ? 'stints-derived' : 'nba_api',
      lastUpdated: '2026-10-12T00:00:00Z',
    };
    computed += 1;
  }
  writeJsonRetry(rosterPath, roster);
  console.log(`  [OK] computed ratings for ${String(computed)} players in ${season}`);
}
export function defaultRatingsWorkers(): number {
  return defaultWorkerCount(8);
}
function runRatingsChunk(seasons: readonly string[], force: boolean, overallOnly: boolean): Promise<void> {
  return runWorker<undefined>(new URL('./ratings-worker.ts', import.meta.url), { seasons: [...seasons], force, overallOnly });
}
export async function run(seasons?: string[], force = false, workers?: number, overallOnly = false): Promise<void> {
  const target = seasons ?? DEFAULT_SEASONS;
  console.log('[ratings] deriving ratings from real stats');
  const workerCount = workers === undefined ? defaultRatingsWorkers() : Math.max(1, Math.trunc(workers));
  if (workerCount <= 1 || target.length <= 1) {
    for (const season of target) {
      computeForSeason(season, force || overallOnly, overallOnly);
    }
    return;
  }
  await Promise.all(chunkList(target, workerCount).map((chunk) => runRatingsChunk(chunk, force || overallOnly, overallOnly)));
}
export { fieldPublished };
