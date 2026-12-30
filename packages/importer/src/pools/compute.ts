import { join } from 'node:path';
import {
  COHORT_NORMALIZATION_VERSION,
  DERIVATION_METHOD_VERSION,
  LINEAGE_RULE_VERSION,
  POSITION_NORMALIZATION_VERSION,
  RATINGS_VERSION,
  REQUIRED_RATING_KEYS,
  SELECTION_SCORE_VERSION,
  SOURCE_VERSION,
  franchiseEraPoolSchema,
  minimumTeamGames,
  provenanceMapSchema,
  ratingProfileSchema,
  reconstructedThreePointProfileSchema,
  simulationAnchorsSchema,
  simulationRatingsSchema,
  simulationTendenciesSchema,
  summaryRatingsSchema,
  type ProvenanceMap,
  type SimulationRatings,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { DATA_VERSION } from '../data-version.ts';
export { DATA_VERSION };
import { canonicalPlayerName } from '../identity.ts';
import { readJsonLoose, safeInt } from '../json.ts';
import {
  LINEAGE_SEGMENTS,
  MODERN_SLOTS,
  firstSupportedSeason,
  resolveHistoricalIdentity,
} from '../lineage.ts';
import { refreshPlayersIndexInManifest } from '../manifest/index.ts';
import { positionOverrideFor } from '../positions/overrides.ts';
import { loadRatingsModelArtifact } from '../ratings/artifact.ts';
import { loadPostseasonEvidence } from '../ratings/overall-evidence.ts';
import {
  derivePlayoffPerformance,
  loadPlayoffAdjustments,
} from '../ratings/playoff-performance.ts';
import { buildPlayerPositions } from './positions.ts';
import { sortedJsonFiles } from '../shared/fs.ts';
import { loadManifest, type PoolManifest as Manifest } from '../shared/manifest.ts';
export { loadManifest, manifestPath } from '../shared/manifest.ts';
export type { PoolIndexEntry, PoolManifest as Manifest } from '../shared/manifest.ts';
export {
  POSITION_NORMALIZATION_VERSION,
  RATINGS_VERSION,
  SELECTION_SCORE_VERSION,
} from '@hoop-rush/data-contracts';
export { POSITION_LABEL_MAP, normalizePositionLabels } from '../positions/normalize.ts';
export { buildPlayerPositions } from './positions.ts';
import {
  buildCoverageSummary,
  legalLineupCovered,
  maxLowConfidenceShareFor,
  minutesUnobservedForPolicy,
  playerLowConfidenceShare,
  recordCoverageReport,
} from './coverage.ts';
import {
  assertPoolValid,
  defaultPoolWorkers,
  partitionPoolTargets,
  runPoolChunk,
  updateManifest,
  writePool,
  type TargetBuildResult,
} from './pool-io.ts';
import {
  CONFIDENCE_POLICY_VERSION,
  MAX_LOW_CONFIDENCE_PLAYER_SHARE,
  MIN_TEAM_GAMES,
  SCHEMA_VERSION,
  asNumberOrNull,
  failure,
  formatList,
  listSeasonKeys,
  numFrom,
  poolDir,
  rawAnchorsSchema,
  str,
  type Pool,
  type PoolBuildFailure,
  type PoolPlayer,
} from './pool-shared.ts';
import {
  buildStats,
  candidateKey,
  maxBy,
  normalizePoolOveralls,
  rawOverallScoreFor,
  sanitizeAnchors,
  selectionScore,
  type Candidate,
  type SummaryRatingsRaw,
} from './scoring.ts';
import {
  clearSeasonDataCache,
  loadBbrefIds,
  loadCareerPositionLabels,
  loadExistingAssetAltIds,
  loadFallbackRosterPlayers,
  loadSeasonData,
  refreshedFallbackPlayer,
} from './sources.ts';
export {
  CONFIDENCE_POLICY_VERSION,
  MAX_LOW_CONFIDENCE_PLAYER_SHARE,
  MAX_LOW_CONFIDENCE_SHARE,
  MIN_TEAM_GAMES,
  SCHEMA_VERSION,
  poolDir,
} from './pool-shared.ts';
export type { Pool, PoolBuildFailure, PoolPlayer, SeasonData } from './pool-shared.ts';
export {
  MINUTES_FLOOR_OVERALL,
  MINUTES_FLOOR_SAMPLE,
  buildStats,
  candidateKey,
  compareSelectionKeys,
  minutesFloorOverall,
  normalizePoolOveralls,
  overallBandForPercentile,
  rawOverallScoreFor,
  sanitizeAnchors,
  selectionScore,
} from './scoring.ts';
export type {
  Candidate,
  PoolOverallDiagnostics,
  PoolOverallRow,
  PoolStats,
  SummaryRatingsRaw,
} from './scoring.ts';
export {
  buildCoverageSummary,
  classifyUnattempted,
  coverageBandForSeasons,
  coverageReportPath,
  legalLineupCovered,
  loadCoverageReport,
  maxLowConfidenceShareFor,
  recordCoverageReport,
} from './coverage.ts';
export type { CoverageReportEntry } from './coverage.ts';
export {
  loadBbrefIds,
  loadCareerPositionLabels,
  loadExistingAssetAltIds,
  loadSeasonData,
} from './sources.ts';
export {
  allPoolTargets,
  assertPoolValid,
  defaultPoolWorkers,
  parsePoolTargets,
  partitionPoolTargets,
  updateManifest,
  writePool,
} from './pool-io.ts';
export type { PoolWorkerData, PoolWorkerResult, TargetBuildResult } from './pool-io.ts';
export type { Confidence } from '@hoop-rush/data-contracts';

export function computePool(
  franchiseId: string,
  eraId: string,
  manifest: Manifest,
  bbrefIds?: Record<string, string>,
  withAssets = true,
  careerLabels?: Map<string, Set<string>> | null,
  keepSeasonCache = false,
): Pool | PoolBuildFailure {
  if (bbrefIds === undefined) {
    bbrefIds = loadBbrefIds();
  }
  const slot = MODERN_SLOTS.find((s) => s.franchiseId === franchiseId);
  if (slot === undefined) {
    return failure('identity-failed', `unknown franchiseId ${franchiseId}`);
  }
  const era = manifest.eras.find((e) => e.eraId === eraId);
  if (era === undefined) {
    return failure('identity-failed', `unknown eraId ${eraId}`);
  }
  const eraHasLineage = LINEAGE_SEGMENTS.some(
    (segment) =>
      segment.modernFranchiseId === franchiseId &&
      segment.validFromSeasonKey <= era.toSeasonKey &&
      (segment.validThroughSeasonKey === undefined ||
        segment.validThroughSeasonKey >= era.fromSeasonKey),
  );
  if (!eraHasLineage) {
    const first = firstSupportedSeason(franchiseId);
    return failure(
      'no-franchise-history',
      `no NBA history for ${franchiseId} between ${era.fromSeasonKey} and ${era.toSeasonKey}`,
      first ?? undefined,
    );
  }
  const teamExternalId = slot.teamExternalId;
  const seasons = listSeasonKeys().filter(
    (season) => era.fromSeasonKey <= season && season <= era.toSeasonKey,
  );
  if (seasons.length === 0) {
    return failure('source-incomplete', `no packaged seasons for era ${eraId}`);
  }
  console.log(`[${franchiseId} ${eraId}] scanning ${String(seasons.length)} seasons`);
  const careerLabelsMap = careerLabels ?? loadCareerPositionLabels();
  const existingAssetAltIds = loadExistingAssetAltIds(franchiseId, eraId);
  const eligible = new Map<string, Candidate[]>();
  const missingStints: string[] = [];
  for (const season of seasons) {
    const { rosterByExtId, stintsByTeam, statsByPlayer } = loadSeasonData(season);
    const identity = resolveHistoricalIdentity(franchiseId, season);
    const stints = identity === null ? [] : (stintsByTeam[teamExternalId] ?? []);
    if (
      identity !== null &&
      stints.length === 0 &&
      Object.values(rosterByExtId).some((p) => p.teamExternalId === teamExternalId)
    ) {
      missingStints.push(season);
    }
    for (const stint of stints) {
      const games = Math.trunc(numFrom(stint.gamesPlayed));
      if (games < minimumTeamGames(season)) {
        continue;
      }
      const pid = str(stint.playerExternalId);
      const sourcePlayer = rosterByExtId[pid] ?? loadFallbackRosterPlayers().get(pid);
      if (sourcePlayer === undefined) {
        continue;
      }
      const stats = statsByPlayer[pid];
      if (stats === undefined || Math.trunc(numFrom(stats.gamesPlayed)) === 0) {
        continue;
      }
      const player =
        rosterByExtId[pid] !== undefined
          ? sourcePlayer
          : refreshedFallbackPlayer(sourcePlayer, season, stats, pid);
      const summaryParsed = summaryRatingsSchema.safeParse(player.summaryRatings);
      const summary = summaryParsed.success ? summaryParsed.data : undefined;
      if (summary === undefined) {
        console.log(`  ! ${pid} missing summaryRatings in ${season}; re-run compute_ratings`);
        continue;
      }
      const ratingsRaw = player.ratings;
      const tendenciesRaw = player.tendencies;
      const anchorsRaw = player.anchors;
      if (ratingsRaw === undefined || tendenciesRaw === undefined || anchorsRaw === undefined) {
        console.log(`  ! ${pid} incomplete engine inputs in ${season}; re-run compute_ratings`);
        continue;
      }
      let candidates = eligible.get(pid);
      if (!candidates) {
        candidates = [];
        eligible.set(pid, candidates);
      }
      candidates.push({ season, player, stint, stats });
    }
  }
  if (!keepSeasonCache) {
    clearSeasonDataCache();
  }
  if (missingStints.length > 0) {
    console.log(`  [WARN] no stints for ${franchiseId} in: ${missingStints.join(', ')}`);
  }
  const playersOut: PoolPlayer[] = [];
  const identityFailures: string[] = [];
  for (const pid of [...eligible.keys()].sort()) {
    const failureStart = identityFailures.length;
    const candidates = eligible.get(pid);
    if (!candidates) {
      continue;
    }
    const best = maxBy(candidates, candidateKey);
    const player = best.player;
    const stint = best.stint;
    const stats = best.stats;
    const summaryParsed = summaryRatingsSchema.safeParse(player.summaryRatings);
    const summary: SummaryRatingsRaw | undefined = summaryParsed.success
      ? summaryParsed.data
      : undefined;
    const peakPrimary = str(player.position);
    const peakSecondary = Array.isArray(player.secondaryPositions)
      ? player.secondaryPositions.filter(
          (secondary): secondary is string => typeof secondary === 'string' && secondary !== '',
        )
      : [];
    const override = positionOverrideFor(pid);
    const career = careerLabelsMap.get(pid);
    const labels =
      career !== undefined && career.size > 0 ? career : new Set([peakPrimary, ...peakSecondary]);
    const { record, unknownLabels } = buildPlayerPositions({
      careerLabels: labels,
      peakPrimary,
      peakSecondary,
      override,
    });
    if (unknownLabels.length > 0) {
      console.log(
        `  [WARN] ${str(player.firstName)} ${str(player.lastName)} (${pid}) unknown position labels: ${formatList(unknownLabels)}`,
      );
    }
    const identity = resolveHistoricalIdentity(franchiseId, best.season);
    if (identity === null) {
      identityFailures.push(`${pid} ${best.season}`);
      continue;
    }
    const teamGames = Math.trunc(numFrom(stint.gamesPlayed));
    const teamMinutes = Math.trunc(numFrom(stint.minutes));
    const ratingsPartial = simulationRatingsSchema.partial().safeParse(player.ratings ?? {});
    const ratingsRaw = ratingsPartial.success ? ratingsPartial.data : {};
    const tendenciesPartial = simulationTendenciesSchema
      .partial()
      .safeParse(player.tendencies ?? {});
    const tendenciesRaw = tendenciesPartial.success ? tendenciesPartial.data : {};
    const detailedRatingsPartial: Partial<SimulationRatings> = {};
    for (const key of REQUIRED_RATING_KEYS) {
      const value = ratingsRaw[key];
      if (typeof value === 'number') {
        detailedRatingsPartial[key] = Math.trunc(value);
      }
    }
    const requiredTendencyKeys: Array<keyof SimulationTendencies> = [
      'usageRate',
      'passRate',
      'shotRate',
      'driveRate',
      'postUpRate',
      'rimFrequency',
      'shortMidFrequency',
      'longMidFrequency',
      'cornerThreeFrequency',
      'aboveBreakThreeFrequency',
      'threePointRate',
      'freeThrowRate',
      'turnoverRate',
      'isolationRate',
      'pickAndRollBallHandlerRate',
      'pickAndRollRollManRate',
      'spotUpRate',
      'transitionRate',
      'cutRate',
      'foulRate',
      'stealAttemptRate',
      'blockAttemptRate',
      'crashOffensiveGlassRate',
    ];
    for (const key of REQUIRED_RATING_KEYS) {
      if (!(key in detailedRatingsPartial)) {
        identityFailures.push(`${pid} missing rating ${key} in ${best.season}`);
      }
    }
    const tendenciesOutPartial: Partial<SimulationTendencies> = {};
    for (const key of requiredTendencyKeys) {
      const value = tendenciesRaw[key];
      const n = Number(value);
      if (typeof value === 'undefined' || Number.isNaN(n)) {
        identityFailures.push(`${pid} missing tendency ${key} in ${best.season}`);
      } else {
        tendenciesOutPartial[key] = n;
      }
    }
    const anchorsParsed = rawAnchorsSchema.safeParse(player.anchors);
    const anchorsSanitized = sanitizeAnchors(anchorsParsed.success ? anchorsParsed.data : {});
    const anchorsOut = simulationAnchorsSchema.parse(anchorsSanitized);
    const provenanceParsed = provenanceMapSchema.safeParse(player.provenance ?? {});
    const provenanceOut: ProvenanceMap = provenanceParsed.success ? provenanceParsed.data : {};
    if (identityFailures.length > failureStart) {
      continue;
    }
    const detailedRatings = simulationRatingsSchema.parse(detailedRatingsPartial);
    const tendenciesOut = simulationTendenciesSchema.parse(tendenciesOutPartial);
    const [firstName, lastName] = canonicalPlayerName(
      pid,
      str(player.firstName),
      str(player.lastName),
    );
    const altIds: NonNullable<PoolPlayer['altIds']> = {};
    if (Object.hasOwn(bbrefIds, pid)) {
      altIds.bbref = bbrefIds[pid];
    }
    const previous = existingAssetAltIds.get(pid);
    if (previous !== undefined) {
      if (typeof previous.nbaHeadshotAvailable === 'boolean') {
        altIds.nbaHeadshotAvailable = previous.nbaHeadshotAvailable;
      }
      if (previous.photoUrl !== undefined) {
        altIds.photoUrl = previous.photoUrl;
      }
    }
    const postseason = loadPostseasonEvidence(best.season);
    const playoffPerformance = derivePlayoffPerformance(
      best.season,
      stats,
      postseason.available && !postseason.missingPlayers.has(pid)
        ? postseason.players.get(pid)
        : undefined,
      loadPlayoffAdjustments(best.season).get(pid),
    );
    playersOut.push({
      schemaVersion: SCHEMA_VERSION,
      playerId: `p-${pid}`,
      franchiseId,
      eraId,
      seasonKey: best.season,
      ...(playoffPerformance ? { playoffPerformance } : {}),
      firstName,
      lastName,
      displayName: `${firstName} ${lastName}`.trim(),
      playerExternalId: pid,
      altIds: Object.keys(altIds).length > 0 ? altIds : null,
      positions: {
        primary: record.primary,
        secondary: record.secondary,
        playable: record.playable,
        sourceLabels: record.sourceLabels,
        normalizationVersion: POSITION_NORMALIZATION_VERSION,
      },
      heightInches: asNumberOrNull(player.heightInches),
      weightLbs: asNumberOrNull(player.weightLbs),
      eligibility: {
        minimumTeamGames: minimumTeamGames(best.season),
        teamGames,
        teamMinutes,
      },
      selectionScore: selectionScore(rawOverallScoreFor(player, summary)),
      selectionScoreVersion: SELECTION_SCORE_VERSION,
      stats: buildStats(stats),
      historicalTeamIdentity: {
        teamId: identity.historicalTeamId,
        displayName: identity.displayName,
        city: identity.city,
        abbreviation: identity.abbreviation ?? null,
        seasonKey: best.season,
        lineageRuleVersion: LINEAGE_RULE_VERSION,
      },
      summaryRatings: {
        overallRating: safeInt(summary?.overallRating),
        offenseRating: safeInt(summary?.offenseRating),
        defenseRating: safeInt(summary?.defenseRating),
      },
      ...(player.ratingProfile != null &&
      ratingProfileSchema.safeParse(player.ratingProfile).success
        ? {
            ratingProfile: ratingProfileSchema.parse(player.ratingProfile),
          }
        : {}),
      detailedRatings,
      tendencies: tendenciesOut,
      anchors: anchorsOut,
      ...(player.reconstructedThreePoint != null &&
      reconstructedThreePointProfileSchema.safeParse(player.reconstructedThreePoint).success
        ? {
            reconstructedThreePoint: reconstructedThreePointProfileSchema.parse(
              player.reconstructedThreePoint,
            ),
          }
        : {}),
      provenance: provenanceOut,
      source: {
        dataVersion: DATA_VERSION,
        ratingsVersion: RATINGS_VERSION,
        selectionScoreVersion: SELECTION_SCORE_VERSION,
        sourceVersion: SOURCE_VERSION,
        derivationMethodVersion: DERIVATION_METHOD_VERSION,
        lineageRuleVersion: LINEAGE_RULE_VERSION,
      },
    });
  }
  if (playersOut.length === 0) {
    const detail =
      identityFailures.length > 0
        ? `all candidates incomplete: ${identityFailures.slice(0, 5).join(', ')}`
        : `no eligible players (no packaged stints for team ${teamExternalId} in era seasons)`;
    return failure('insufficient-players', detail);
  }
  if (!legalLineupCovered(playersOut)) {
    return failure(
      'position-coverage-failed',
      `cannot form G,G,F,F,C from ${String(playersOut.length)} players`,
    );
  }
  const coverageSummary = buildCoverageSummary(playersOut, seasons);
  const tripThreshold = maxLowConfidenceShareFor(coverageSummary.coverageBand);
  const policyFailures = playersOut.filter(
    (p) => !minutesUnobservedForPolicy(p) && playerLowConfidenceShare(p) > tripThreshold,
  );
  const policyDenominator = playersOut.filter((p) => !minutesUnobservedForPolicy(p)).length;
  if (policyDenominator === 0 && coverageSummary.coverageBand !== 'reconstructed') {
    return failure(
      'confidence-failed',
      `no observed minutes for any player under ${CONFIDENCE_POLICY_VERSION}`,
    );
  }
  if (policyDenominator === 0) {
    console.log(
      `  [WARN] ${franchiseId} ${eraId}: no observed minutes; ratings are shrunk priors, pool kept for era completeness`,
    );
  }
  const policyFailureShare = policyDenominator > 0 ? policyFailures.length / policyDenominator : 0;
  if (policyFailureShare > MAX_LOW_CONFIDENCE_PLAYER_SHARE) {
    return failure(
      'confidence-failed',
      `${String(policyFailures.length)} of ${String(playersOut.length)} players exceed the low-confidence share under ${CONFIDENCE_POLICY_VERSION}`,
    );
  }
  if (withAssets) {
    console.log(
      '  [WARN] headshot/photo asset annotation stays in scripts/annotate-markers.mjs; skipping',
    );
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    dataVersion: DATA_VERSION,
    franchiseId,
    eraId,
    eligibility: { minimumTeamGames: MIN_TEAM_GAMES },
    coverageSummary,
    players: playersOut,
  };
}
export function buildPoolForTarget(
  franchiseId: string,
  eraId: string,
  manifest: Manifest,
  bbrefIds: Record<string, string>,
  withAssets: boolean,
  careerLabels: Map<string, Set<string>> | null,
  keepSeasonCache = false,
): TargetBuildResult {
  const pool = computePool(
    franchiseId,
    eraId,
    manifest,
    bbrefIds,
    withAssets,
    careerLabels,
    keepSeasonCache,
  );
  if ('reason' in pool) {
    console.log(`  [UNAVAILABLE] ${franchiseId} ${eraId}: ${pool.reason} (${pool.detail})`);
    return {
      entry: null,
      coverage: {
        franchiseId,
        eraId,
        status: 'unavailable',
        reason: pool.reason,
        detail: pool.detail,
        ...(pool.firstSupportedSeason !== undefined
          ? { firstSupportedSeason: pool.firstSupportedSeason }
          : {}),
      },
    };
  }
  assertPoolValid(pool);
  const digest = writePool(pool);
  return {
    entry: {
      franchiseId,
      eraId,
      url: `pools/${franchiseId}-${eraId}.json`,
      contentHash: digest,
    },
    coverage: {
      franchiseId,
      eraId,
      status: 'available',
      playerCount: pool.players.length,
      coverageSummary: pool.coverageSummary,
    },
  };
}
function applyOverallCohortNormalization(): Array<{
  franchiseId: string;
  eraId: string;
  url: string;
  contentHash: string;
}> {
  const pools: Pool[] = [];
  for (const name of sortedJsonFiles(poolDir())) {
    const [franchiseId, eraId] = name.slice(0, -5).split('-', 2);
    if (franchiseId === undefined || eraId === undefined) continue;
    try {
      const raw = readJsonLoose(join(poolDir(), name));
      const parsed = franchiseEraPoolSchema.safeParse(raw);
      if (!parsed.success) continue;
      const pool = parsed.data;
      if (!Array.isArray(pool.players) || pool.players.length === 0) continue;
      pools.push({
        ...pool,
        players: pool.players.map((player) => ({
          ...player,
          altIds: player.altIds ?? null,
        })),
      });
    } catch {}
  }
  const diagnostics = normalizePoolOveralls(
    pools.flatMap((pool) => pool.players),
    loadRatingsModelArtifact().overallScale,
  );
  const rewritten: Array<{
    franchiseId: string;
    eraId: string;
    url: string;
    contentHash: string;
  }> = [];
  for (const pool of pools) {
    const digest = writePool(pool);
    rewritten.push({
      franchiseId: pool.franchiseId,
      eraId: pool.eraId,
      url: `pools/${pool.franchiseId}-${pool.eraId}.json`,
      contentHash: digest,
    });
  }
  if (diagnostics.totalRowCount > 0) {
    console.log(
      `  [OK] overall cohort normalization (${COHORT_NORMALIZATION_VERSION}): ${String(diagnostics.totalRowCount)} rows across ${String(rewritten.length)} pools (${String(diagnostics.rowsWithoutRawOverall)} without rawOverallScore)`,
    );
  }
  return rewritten;
}
export async function run(
  targets: Array<[string, string]> | null = null,
  withAssets = true,
  workers?: number,
): Promise<void> {
  if (targets === null) {
    targets = [['lakers', '1990s']];
  }
  clearSeasonDataCache();
  const manifest = loadManifest();
  const bbrefIds = loadBbrefIds();
  const careerLabels = loadCareerPositionLabels();
  const workerCount =
    workers === undefined ? defaultPoolWorkers() : Math.max(1, Math.trunc(workers));
  let results: TargetBuildResult[];
  if (workerCount <= 1 || targets.length <= 1) {
    results = [];
    for (const [franchiseId, eraId] of targets) {
      results.push(
        buildPoolForTarget(franchiseId, eraId, manifest, bbrefIds, withAssets, careerLabels, true),
      );
    }
  } else {
    const chunks = partitionPoolTargets(targets, workerCount);
    const workerResults = await Promise.all(
      chunks.map((chunk) => runPoolChunk(chunk, manifest, bbrefIds, careerLabels, withAssets)),
    );
    results = workerResults.flatMap((chunkResult) => chunkResult.results);
  }
  const entries = results
    .map((result) => result.entry)
    .filter(
      (
        entry,
      ): entry is {
        franchiseId: string;
        eraId: string;
        url: string;
        contentHash: string;
      } => entry !== null,
    );
  const normalizedEntries = applyOverallCohortNormalization();
  const entriesByKey = new Map<string, (typeof entries)[number]>();
  for (const entry of [...entries, ...normalizedEntries]) {
    entriesByKey.set(`${entry.franchiseId}/${entry.eraId}`, entry);
  }
  updateManifest([...entriesByKey.values()]);
  recordCoverageReport(results.map((result) => result.coverage));
  refreshPlayersIndexInManifest();
}
