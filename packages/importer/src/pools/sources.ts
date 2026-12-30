import { basename, join } from 'node:path';
import { z } from 'zod';
import type { PeakPlayerSeason } from '@hoop-rush/data-contracts';
import { NBA_ROOT, RAW_CACHE } from '../config.ts';
import { fileExists, readJsonLoose, writeJson } from '../json.ts';
import { loadRatingsModelArtifact } from '../ratings/artifact.ts';
import { getEra } from '../ratings/era.ts';
import {
  loadOverallEvidence,
  loadTeamRecords,
  observedTeamRecord,
} from '../ratings/overall-evidence.ts';
import { derivePlayerRecord } from '../ratings/v2.ts';
import { primaryPositionForSource } from '../positions/normalize.ts';
import { sortedJsonFiles } from '../shared/fs.ts';
import {
  listSeasonKeys,
  poolDir,
  rosterInputSchema,
  seasonStatsInputSchema,
  stintInputSchema,
  str,
  type RosterInput,
  type SeasonData,
  type SeasonStatsInput,
  type StintInput,
} from './pool-shared.ts';

export function loadCareerPositionLabels(): Map<string, Set<string>> {
  const cachePath = join(RAW_CACHE, 'career-position-labels-v6.json');
  if (fileExists(cachePath)) {
    const raw = readJsonLoose(cachePath);
    const parsed = careerLabelsSchema.safeParse(raw);
    if (parsed.success) {
      return new Map(Object.entries(parsed.data).map(([pid, labels]) => [pid, new Set(labels)]));
    }
    return new Map();
  }
  const labelsByPlayer = new Map<string, Set<string>>();
  for (const seasonDir of listSeasonKeys()) {
    const rosterPath = join(NBA_ROOT, seasonDir, 'roster.json');
    if (!fileExists(rosterPath)) {
      continue;
    }
    const rosterRaw = readJsonLoose(rosterPath);
    const rosterParsed = z.array(careerRosterRowSchema).safeParse(rosterRaw);
    for (const player of rosterParsed.success ? rosterParsed.data : []) {
      const pid = str(player.externalId);
      if (!pid) {
        continue;
      }
      let labels = labelsByPlayer.get(pid);
      if (!labels) {
        labels = new Set();
        labelsByPlayer.set(pid, labels);
      }
      labels.add(str(player.position));
      if (Array.isArray(player.secondaryPositions)) {
        for (const secondary of player.secondaryPositions) {
          if (typeof secondary === 'string' && secondary !== '') {
            labels.add(secondary);
          }
        }
      }
    }
  }
  const cacheObject = Object.fromEntries(
    [...labelsByPlayer.entries()].map(([pid, labels]) => [pid, [...labels].sort()]),
  );
  writeJson(cachePath, cacheObject);
  console.log(`  [OK] career position labels for ${String(labelsByPlayer.size)} players (cached)`);
  return labelsByPlayer;
}
const careerLabelsSchema = z.record(z.string(), z.array(z.string()));
const bbrefIdsSchema = z.record(z.string(), z.string());
const seasonDataCache = new Map<string, SeasonData>();
let fallbackRosterCache: Map<string, RosterInput> | null = null;
let ratingsModelArtifactCache: ReturnType<typeof loadRatingsModelArtifact> | null = null;
function currentRatingsModelArtifact(): ReturnType<typeof loadRatingsModelArtifact> {
  ratingsModelArtifactCache ??= loadRatingsModelArtifact();
  return ratingsModelArtifactCache;
}
const fallbackPoolPlayerSchema = z.looseObject({
  playerExternalId: z.unknown().optional(),
  firstName: z.unknown().optional(),
  lastName: z.unknown().optional(),
  positions: z.unknown().optional(),
  heightInches: z.unknown().optional(),
  weightLbs: z.unknown().optional(),
  detailedRatings: z.unknown().optional(),
  tendencies: z.unknown().optional(),
  summaryRatings: z.unknown().optional(),
  anchors: z.unknown().optional(),
  provenance: z.unknown().optional(),
  selectionScore: z.unknown().optional(),
});
const fallbackPoolFileSchema = z.looseObject({
  players: z.array(fallbackPoolPlayerSchema).optional(),
});
const careerRosterRowSchema = z.looseObject({
  externalId: z.unknown().optional(),
  position: z.unknown().optional(),
  secondaryPositions: z.unknown().optional(),
});
export function refreshedFallbackPlayer(
  player: RosterInput,
  season: string,
  stats: SeasonStatsInput,
  playerExternalId: string,
): RosterInput {
  const position = primaryPositionForSource(str(player.position) || 'SF');
  const height = player.heightInches;
  const heightInches =
    typeof height === 'number' && Number.isFinite(height) ? Math.trunc(height) : 78;
  const derived = derivePlayerRecord({
    season,
    teamWinPct: observedTeamRecord(stats, player.teamExternalId, loadTeamRecords(season)),
    position,
    heightInches,
    stats: {
      ...stats,
      ...loadOverallEvidence(season, currentRatingsModelArtifact().schemaVersion === 4).get(
        playerExternalId,
      ),
    },
    playerId: `p-${playerExternalId}`,
    era: getEra(season),
    artifact: currentRatingsModelArtifact(),
  });
  return {
    ...player,
    ratings: derived.ratings,
    tendencies: derived.tendencies,
    summaryRatings: derived.summaryRatings,
    anchors: derived.anchors,
    provenance: derived.provenance,
    ratingProfile: derived.ratingProfile,
  };
}
export function loadSeasonData(season: string): SeasonData {
  const cached = seasonDataCache.get(season);
  if (cached !== undefined) return cached;
  const seasonDir = join(NBA_ROOT, season);
  const rosterByExtId: Record<string, RosterInput> = {};
  const rosterPath = join(seasonDir, 'roster.json');
  if (fileExists(rosterPath)) {
    const rosterRaw = readJsonLoose(rosterPath);
    const rosterParsed = z.array(rosterInputSchema).safeParse(rosterRaw);
    for (const player of rosterParsed.success ? rosterParsed.data : []) {
      rosterByExtId[str(player.externalId)] = player;
    }
  }
  const stintsByTeam: Record<string, StintInput[]> = {};
  const stintsPath = join(seasonDir, 'stints.json');
  if (fileExists(stintsPath)) {
    const stintsRaw = readJsonLoose(stintsPath);
    const stintsParsed = z.array(stintInputSchema).safeParse(stintsRaw);
    for (const stint of stintsParsed.success ? stintsParsed.data : []) {
      const teamId = str(stint.teamExternalId);
      let stints = stintsByTeam[teamId];
      if (!stints) {
        stints = [];
        stintsByTeam[teamId] = stints;
      }
      stints.push(stint);
    }
  }
  const statsByPlayer: Record<string, SeasonStatsInput> = {};
  const statsPath = join(seasonDir, 'season-stats.json');
  if (fileExists(statsPath)) {
    const statsRaw = readJsonLoose(statsPath);
    const statsParsed = z.array(seasonStatsInputSchema).safeParse(statsRaw);
    for (const row of statsParsed.success ? statsParsed.data : []) {
      statsByPlayer[str(row.playerExternalId)] = row;
    }
  }
  const data: SeasonData = { rosterByExtId, stintsByTeam, statsByPlayer };
  seasonDataCache.set(season, data);
  return data;
}
export function loadFallbackRosterPlayers(): Map<string, RosterInput> {
  if (fallbackRosterCache !== null) return fallbackRosterCache;
  const byPlayer = new Map<string, RosterInput>();
  for (const file of sortedJsonFiles(poolDir())) {
    try {
      const raw = readJsonLoose(join(poolDir(), file));
      const parsed = fallbackPoolFileSchema.safeParse(raw);
      if (!parsed.success || !Array.isArray(parsed.data.players)) continue;
      for (const value of parsed.data.players) {
        const playerExternalId = str(value.playerExternalId);
        if (!playerExternalId) continue;
        const positionsParsed = z
          .looseObject({
            primary: z.unknown().optional(),
            secondary: z.unknown().optional(),
          })
          .safeParse(value.positions);
        const positionsRaw = positionsParsed.success ? positionsParsed.data : undefined;
        const primary = typeof positionsRaw?.primary === 'string' ? positionsRaw.primary : 'F';
        const secondaryPositions = Array.isArray(positionsRaw?.secondary)
          ? positionsRaw.secondary.filter(
              (secondary): secondary is string => typeof secondary === 'string' && secondary !== '',
            )
          : [];
        const candidate: RosterInput = {
          externalId: playerExternalId,
          firstName: value.firstName,
          lastName: value.lastName,
          position: primary,
          secondaryPositions,
          heightInches: value.heightInches,
          weightLbs: value.weightLbs,
          ratings: value.detailedRatings,
          tendencies: value.tendencies,
          summaryRatings: value.summaryRatings,
          anchors: value.anchors,
          provenance: value.provenance,
          selectionScore: value.selectionScore,
        };
        const previous = byPlayer.get(playerExternalId);
        if (
          previous === undefined ||
          Number(value.selectionScore ?? 0) > Number(previous.selectionScore ?? 0)
        ) {
          byPlayer.set(playerExternalId, candidate);
        }
      }
    } catch {}
  }
  fallbackRosterCache = byPlayer;
  return byPlayer;
}
export function loadBbrefIds(): Record<string, string> {
  const path = join(RAW_CACHE, 'bbref_ids.json');
  if (!fileExists(path)) {
    console.log('  [WARN] bbref_ids.json missing; run fetch_bbref_ids or run_all (no altIds)');
    return {};
  }
  const raw = readJsonLoose(path);
  const parsed = bbrefIdsSchema.safeParse(raw);
  return parsed.success ? parsed.data : {};
}
export function loadExistingAssetAltIds(
  franchiseId: string,
  eraId: string,
): Map<string, NonNullable<PeakPlayerSeason['altIds']>> {
  const path = join(poolDir(), `${franchiseId}-${eraId}.json`);
  if (!fileExists(path)) {
    return new Map();
  }
  try {
    const raw = readJsonLoose(path);
    const previousPoolPlayerSchema = z.looseObject({
      playerExternalId: z.string(),
      altIds: z.unknown().optional(),
    });
    const previousPoolFileSchema = z.looseObject({
      players: z.array(previousPoolPlayerSchema).optional(),
    });
    const previousAltIdsSchema = z.looseObject({
      nbaHeadshotAvailable: z.boolean().optional(),
      photoUrl: z.union([z.string(), z.null()]).optional(),
    });
    const parsed = previousPoolFileSchema.safeParse(raw);
    if (!parsed.success || !Array.isArray(parsed.data.players)) return new Map();
    const byExternalId = new Map<string, NonNullable<PeakPlayerSeason['altIds']>>();
    for (const player of parsed.data.players) {
      const altIdsParsed = previousAltIdsSchema.safeParse(player.altIds);
      if (!altIdsParsed.success) continue;
      const data = altIdsParsed.data;
      if (data.nbaHeadshotAvailable === undefined && data.photoUrl === undefined) continue;
      const out: NonNullable<PeakPlayerSeason['altIds']> = {};
      if (data.nbaHeadshotAvailable !== undefined) {
        out.nbaHeadshotAvailable = data.nbaHeadshotAvailable;
      }
      if (data.photoUrl !== undefined) {
        out.photoUrl = data.photoUrl;
      }
      byExternalId.set(player.playerExternalId, out);
    }
    return byExternalId;
  } catch (error) {
    console.log(
      `  [WARN] cannot read previous pool ${basename(path)}: ${(error as Error).message}`,
    );
    return new Map();
  }
}
export function clearSeasonDataCache(): void {
  seasonDataCache.clear();
}
