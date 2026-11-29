import { capRushValidateLeagueField } from '@hoop-rush/engine';
import { readFile, stat } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { validateBracketContent, scheduleInvariants } from '@hoop-rush/engine';
import {
  pools,
  fullCourtHealth,
  startingRoster,
  resolveHistoricalIdentity,
} from '@hoop-rush/importer';
import {
  eraSimulationProfileSchema,
  franchiseEraPoolSchema,
  hoopRushManifestSchema,
  opponentBracketSchema,
  playersIndexSchema,
  rosterDetailsSchema,
  seasonDraftCatalogSchema,
  seasonPlayoffProfilesSchema,
  seasonDraftCatalogIdentityHash,
  applySeasonPlayoffProfiles,
  REQUIRED_RATING_KEYS,
  SELECTION_SCORE_VERSION,
  COLLECTION_CATALOG_VERSION,
  COLLECTION_OVERLAY_VERSION,
  COLLECTION_SPECIALS_VERSION,
  canonicalJson,
  capRushRosterMetadataSchema,
  modernRosterSchema,
  collectionCatalogSchema,
  collectionIndexSchema,
  unavailabilityReasonSchema,
  POSITIONS,
  POSITION_NORMALIZATION_VERSION,
  playableSlotGroups,
  type HoopRushManifest,
  type OpponentIndexEntry,
} from '@hoop-rush/data-contracts';
import { makeReport, EXIT_USAGE_OR_DATA_ERROR, type CliReport } from '../report.ts';
import { sha256Hex } from '../io.ts';
import {
  COLLECTION_SPECIALS,
  COLLECTION_SPECIALS_VERSION as AUTHORED_SPECIALS_VERSION,
} from '../collection-specials.ts';
interface AuditResult {
  ok: boolean;
  details: string[];
  failures: string[];
}
function auditLineage(manifest: HoopRushManifest): AuditResult {
  const failures: string[] = [];
  const details: string[] = [];
  const slotIds = new Set(manifest.modernFranchiseSlots.map((s) => s.franchiseId));
  if (manifest.modernFranchiseSlots.length !== 30) {
    failures.push(
      `lineage: exactly 30 modern slots required (got ${String(manifest.modernFranchiseSlots.length)})`,
    );
  }
  if (slotIds.size !== manifest.modernFranchiseSlots.length) {
    failures.push('lineage: duplicate modern slot ids');
  }
  const bySlot = new Map<string, typeof manifest.franchiseLineage>();
  for (const segment of manifest.franchiseLineage) {
    if (!slotIds.has(segment.modernFranchiseId)) {
      failures.push(
        `lineage: segment ${segment.historicalTeamId} references unknown slot ${segment.modernFranchiseId}`,
      );
    }
    if (!segment.sourceIdentityIds.includes(segment.historicalTeamId)) {
      failures.push(`lineage: ${segment.historicalTeamId} missing from sourceIdentityIds`);
    }
    const list = bySlot.get(segment.modernFranchiseId) ?? [];
    list.push(segment);
    bySlot.set(segment.modernFranchiseId, list);
  }
  for (const [franchiseId, segments] of bySlot) {
    const sorted = [...segments].sort((a, b) =>
      a.validFromSeasonKey.localeCompare(b.validFromSeasonKey),
    );
    for (const [i, current] of sorted.entries()) {
      if (
        current.validThroughSeasonKey !== undefined &&
        current.validThroughSeasonKey < current.validFromSeasonKey
      ) {
        failures.push(`lineage: ${franchiseId} inverted range ${current.validFromSeasonKey}`);
      }
      const next = sorted[i + 1];
      if (
        next &&
        current.validThroughSeasonKey !== undefined &&
        next.validFromSeasonKey <= current.validThroughSeasonKey
      ) {
        failures.push(
          `lineage: ${franchiseId} overlapping ranges ${current.validThroughSeasonKey} vs ${next.validFromSeasonKey}`,
        );
      }
    }
  }
  details.push(
    `lineage: ${String(manifest.modernFranchiseSlots.length)} slots · ${String(manifest.franchiseLineage.length)} segments`,
  );
  return { ok: failures.length === 0, details, failures };
}
function auditEras(manifest: HoopRushManifest): AuditResult {
  const failures: string[] = [];
  const details: string[] = [];
  const ids = new Set<string>();
  const sorted = [...manifest.eras].sort((a, b) => a.fromSeasonKey.localeCompare(b.fromSeasonKey));
  for (const era of manifest.eras) {
    if (ids.has(era.eraId)) failures.push(`eras: duplicate eraId ${era.eraId}`);
    ids.add(era.eraId);
    if (era.fromSeasonKey > era.toSeasonKey) {
      failures.push(
        `eras: ${era.eraId} range inverted (${era.fromSeasonKey} > ${era.toSeasonKey})`,
      );
    }
  }
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (prev === undefined || curr === undefined) break;
    if (curr.fromSeasonKey <= prev.toSeasonKey) {
      failures.push(
        `eras: ranges overlap (${prev.eraId} ends ${prev.toSeasonKey}, ${curr.eraId} starts ${curr.fromSeasonKey})`,
      );
    }
  }
  details.push(`eras: ${String(manifest.eras.length)} decades`);
  return { ok: failures.length === 0, details, failures };
}
function auditAvailability(manifest: HoopRushManifest): AuditResult {
  const failures: string[] = [];
  const details: string[] = [];
  const seen = new Set<string>();
  const poolByKey = new Map(manifest.pools.map((p) => [`${p.franchiseId}/${p.eraId}`, p]));
  for (const entry of manifest.availability) {
    const key = `${entry.franchiseId}/${entry.eraId}`;
    if (seen.has(key)) {
      failures.push(`availability: duplicate entry ${key}`);
    }
    seen.add(key);
    if (entry.status === 'available') {
      const pool = poolByKey.get(key);
      if (!pool) {
        failures.push(`availability: ${key} available without a pools index entry`);
      } else if (pool.url !== entry.url || pool.contentHash !== entry.contentHash) {
        failures.push(`availability: ${key} index/hash mismatch`);
      }
      if (entry.playerCount <= 0) {
        failures.push(`availability: ${key} playerCount must be positive`);
      }
    } else {
      if (!unavailabilityReasonSchema.safeParse(entry.reason).success) {
        failures.push(`availability: ${key} invalid reason`);
      }
      if (entry.reason === 'no-franchise-history' && !entry.firstSupportedSeason) {
        failures.push(`availability: ${key} no-franchise-history without firstSupportedSeason`);
      }
    }
  }
  const expected = manifest.modernFranchiseSlots.length * manifest.eras.length;
  const found = new Set(
    [...seen].map((key) => {
      const slash = key.indexOf('/');
      return `${key.slice(0, slash)}/${key.slice(slash + 1)}`;
    }),
  );
  for (const slot of manifest.modernFranchiseSlots) {
    for (const era of manifest.eras) {
      if (!found.has(`${slot.franchiseId}/${era.eraId}`)) {
        failures.push(`availability: missing entry ${slot.franchiseId}/${era.eraId}`);
      }
    }
  }
  details.push(
    `availability: ${String(manifest.availability.length)}/${String(expected)} matrix entries`,
  );
  return { ok: failures.length === 0, details, failures };
}
async function loadUnavailablePools(manifestDir: string): Promise<Map<string, string>> {
  const unavailable = new Map<string, string>();
  try {
    const raw = JSON.parse(
      (await readFile(resolve(manifestDir, 'coverage-report.json'))).toString('utf8'),
    ) as unknown;
    if (!Array.isArray(raw)) return unavailable;
    for (const entry of raw) {
      const record = entry as Record<string, unknown>;
      if (record['status'] !== 'unavailable') continue;
      if (typeof record['franchiseId'] !== 'string' || typeof record['eraId'] !== 'string')
        continue;
      const poolKey = `${record['franchiseId']}/${record['eraId']}`;
      const reason = record['reason'];
      unavailable.set(poolKey, typeof reason === 'string' ? reason : 'unavailable');
    }
  } catch {
    return unavailable;
  }
  return unavailable;
}
async function auditPools(
  manifest: HoopRushManifest,
  manifestDir: string,
  verbose: boolean,
): Promise<AuditResult> {
  const failures: string[] = [];
  const details: string[] = [];
  const unavailable = await loadUnavailablePools(manifestDir);
  const keys = new Set<string>();
  const slotIds = new Set(manifest.modernFranchiseSlots.map((s) => s.franchiseId));
  const eraIds = new Set(manifest.eras.map((e) => e.eraId));
  const playerSeasons = new Map<string, string>();
  for (const pool of manifest.pools) {
    const key = `${pool.franchiseId}/${pool.eraId}`;
    if (keys.has(key)) {
      failures.push(`pools: duplicate entry ${key}`);
    }
    keys.add(key);
    if (!slotIds.has(pool.franchiseId)) {
      failures.push(`pools: unknown franchiseId ${pool.franchiseId}`);
    }
    if (!eraIds.has(pool.eraId)) {
      failures.push(`pools: unknown eraId ${pool.eraId}`);
    }
    const assetPath = isAbsolute(pool.url) ? pool.url : resolve(manifestDir, pool.url);
    try {
      const info = await stat(assetPath);
      if (!info.isFile()) {
        failures.push(`pools: ${key} asset is not a file (${assetPath})`);
        continue;
      }
      const content = await readFile(assetPath);
      const actualHash = sha256Hex(content);
      if (actualHash !== pool.contentHash) {
        failures.push(`pools: ${key} content hash mismatch (${assetPath})`);
      } else if (verbose) {
        details.push(`pools: ${key} hash verified (${assetPath})`);
      }
      auditPoolContent(
        content,
        pool,
        manifest,
        failures,
        details,
        playerSeasons,
        unavailable.get(key) ?? null,
      );
    } catch {
      failures.push(`pools: ${key} asset missing (${assetPath})`);
    }
  }
  details.push(`pools: ${String(manifest.pools.length)} franchise-era pools`);
  return { ok: failures.length === 0, details, failures };
}
export interface CountedSeasonStats {
  gamesPlayed?: unknown;
  minutes?: unknown;
  points?: unknown;
  rebounds?: unknown;
  assists?: unknown;
  fouls?: unknown;
  fieldGoalsMade?: unknown;
  fieldGoalsAttempted?: unknown;
  freeThrowsMade?: unknown;
  freeThrowsAttempted?: unknown;
  threesMade?: unknown;
  threesAttempted?: unknown;
}
export function auditPlayerStatSanity(
  counted: CountedSeasonStats,
  key: string,
  displayName: string,
): string[] {
  const failures: string[] = [];
  const finite = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value);
  if (
    (finite(counted.fieldGoalsMade) &&
      finite(counted.fieldGoalsAttempted) &&
      counted.fieldGoalsMade > counted.fieldGoalsAttempted) ||
    (finite(counted.freeThrowsMade) &&
      finite(counted.freeThrowsAttempted) &&
      counted.freeThrowsMade > counted.freeThrowsAttempted) ||
    (finite(counted.threesMade) &&
      finite(counted.threesAttempted) &&
      counted.threesMade > counted.threesAttempted)
  ) {
    failures.push(`pools: ${key} ${displayName} makes exceed attempts`);
  }
  if (
    finite(counted.gamesPlayed) &&
    finite(counted.minutes) &&
    counted.gamesPlayed >= 20 &&
    counted.minutes > 0 &&
    finite(counted.points) &&
    counted.points / counted.minutes > 1.5
  ) {
    failures.push(
      `pools: ${key} ${displayName} impossible scoring rate (${String(counted.points)} pts / ${String(counted.minutes)} min)`,
    );
  }
  return failures;
}
function auditPoolContent(
  content: Buffer,
  index: HoopRushManifest['pools'][number],
  manifest: HoopRushManifest,
  failures: string[],
  details: string[],
  playerSeasons: Map<string, string>,
  unavailableReason: string | null = null,
): void {
  const key = `${index.franchiseId}/${index.eraId}`;
  const era = manifest.eras.find((e) => e.eraId === index.eraId);
  let raw: unknown = null;
  try {
    raw = JSON.parse(content.toString('utf8')) as unknown;
  } catch {}
  const parsed = franchiseEraPoolSchema.safeParse(raw);
  if (!parsed.success) {
    failures.push(
      `pools: ${key} asset fails the pool schema: ${parsed.error.issues[0]?.path.join('.') ?? '(root)'} ${parsed.error.issues[0]?.message ?? ''}`,
    );
    return;
  }
  const pool = parsed.data;
  if (pool.dataVersion !== manifest.dataVersion) {
    failures.push(
      `pools: ${key} dataVersion ${pool.dataVersion} does not match the manifest ${manifest.dataVersion}`,
    );
  }
  if (pool.franchiseId !== index.franchiseId || pool.eraId !== index.eraId) {
    failures.push(`pools: ${key} asset declares ${pool.franchiseId}/${pool.eraId}`);
  }
  const seen = new Set<string>();
  let poolSanitySkipped = 0;
  for (const player of pool.players) {
    if (seen.has(player.playerId)) {
      failures.push(`pools: ${key} duplicate playerId ${player.playerId}`);
    }
    seen.add(player.playerId);
    if (
      era !== undefined &&
      (player.seasonKey < era.fromSeasonKey || player.seasonKey > era.toSeasonKey)
    ) {
      failures.push(
        `pools: ${key} ${player.displayName} season ${player.seasonKey} outside era ${era.fromSeasonKey}-${era.toSeasonKey}`,
      );
    }
    if (player.eligibility.teamGames < player.eligibility.minimumTeamGames) {
      failures.push(
        `pools: ${key} ${player.displayName} has ${String(player.eligibility.teamGames)} team games (min ${String(player.eligibility.minimumTeamGames)})`,
      );
    }
    const { overallRating, offenseRating, defenseRating } = player.summaryRatings;
    if (
      overallRating < 0 ||
      overallRating > 100 ||
      offenseRating < 0 ||
      offenseRating > 100 ||
      defenseRating < 0 ||
      defenseRating > 100
    ) {
      failures.push(`pools: ${key} ${player.displayName} summary rating out of range`);
    }
    for (const ratingKey of REQUIRED_RATING_KEYS) {
      if (!(ratingKey in player.detailedRatings)) {
        failures.push(`pools: ${key} ${player.displayName} missing rating ${ratingKey}`);
      }
    }
    if (
      player.historicalTeamIdentity.seasonKey !== player.seasonKey ||
      !player.historicalTeamIdentity.lineageRuleVersion
    ) {
      failures.push(`pools: ${key} ${player.displayName} missing historical team identity`);
    }
    const engineFields = [
      ...Object.keys(player.detailedRatings),
      ...Object.keys(player.tendencies),
    ];
    for (const field of engineFields) {
      if (!(field in player.provenance)) {
        failures.push(`pools: ${key} ${player.displayName} missing provenance for ${field}`);
      }
    }
    if (player.seasonKey < '1979-80') {
      if (player.stats.threesAttempted !== null || player.stats.threesMade !== null) {
        failures.push(
          `pools: ${key} ${player.displayName} pre-1979 season with three-point observations`,
        );
      }
    }
    const counted = player.stats;
    const sanity = auditPlayerStatSanity(counted, key, player.displayName);
    if (unavailableReason !== null) {
      if (sanity.length > 0) {
        poolSanitySkipped += sanity.length;
      }
    } else {
      failures.push(...sanity);
    }
    const psKey = `${player.franchiseId}/${player.playerExternalId}/${player.seasonKey}`;
    const owner = playerSeasons.get(psKey);
    if (owner !== undefined && owner !== key) {
      failures.push(`pools: ${key} player-season ${psKey} also packaged in ${owner}`);
    }
    playerSeasons.set(psKey, key);
  }
  const guards = pool.players.filter((p) => playableSlotGroups(p.positions.playable).includes('G'));
  const forwards = pool.players.filter((p) =>
    playableSlotGroups(p.positions.playable).includes('F'),
  );
  const centers = pool.players.filter((p) =>
    playableSlotGroups(p.positions.playable).includes('C'),
  );
  if (guards.length < 2 || forwards.length < 2 || centers.length < 1) {
    failures.push(
      `pools: ${key} cannot form G,G,F,F,C (G ${String(guards.length)}, F ${String(forwards.length)}, C ${String(centers.length)})`,
    );
  }
  for (const player of pool.players) {
    const { primary, secondary, playable, sourceLabels, normalizationVersion } = player.positions;
    if (!POSITIONS.includes(primary)) {
      failures.push(`pools: ${key} ${player.displayName} invalid primary position ${primary}`);
    }
    if (!playable.includes(primary)) {
      failures.push(`pools: ${key} ${player.displayName} primary ${primary} missing from playable`);
    }
    for (const position of secondary) {
      if (!playable.includes(position)) {
        failures.push(
          `pools: ${key} ${player.displayName} secondary ${position} missing from playable`,
        );
      }
      if (position === primary) {
        failures.push(
          `pools: ${key} ${player.displayName} secondary ${position} equals primary ${primary}`,
        );
      }
    }
    if (playable.length === 0) {
      failures.push(`pools: ${key} ${player.displayName} empty playable positions`);
    }
    if (sourceLabels.length === 0) {
      failures.push(`pools: ${key} ${player.displayName} empty sourceLabels`);
    }
    if (normalizationVersion !== POSITION_NORMALIZATION_VERSION) {
      failures.push(
        `pools: ${key} ${player.displayName} position normalization ${normalizationVersion} != ${POSITION_NORMALIZATION_VERSION}`,
      );
    }
    if (playableSlotGroups(playable).length < 1) {
      failures.push(`pools: ${key} ${player.displayName} playable positions map to no slot groups`);
    }
  }
  let poolVersionNoted = false;
  for (const player of pool.players) {
    const rawOverall = pools.rawOverallScoreFor(player, player.summaryRatings);
    const recomputed = pools.selectionScore(
      rawOverall,
      player.summaryRatings.offenseRating,
      player.summaryRatings.defenseRating,
      player.stats.usageRate,
      player.eligibility.teamMinutes,
      player.eligibility.teamGames,
    );
    if (Math.abs(recomputed - player.selectionScore) > 1e-9) {
      failures.push(
        `pools: ${key} ${player.displayName} selectionScore not reproducible (packaged ${String(player.selectionScore)}, recomputed ${String(recomputed)})`,
      );
    }
    if (player.selectionScoreVersion !== SELECTION_SCORE_VERSION) {
      if (unavailableReason !== null) {
        if (!poolVersionNoted) {
          details.push(
            `pools: ${key} skips version-currency checks (coverage: ${unavailableReason})`,
          );
          poolVersionNoted = true;
        }
      } else {
        failures.push(
          `pools: ${key} ${player.displayName} selectionScoreVersion ${player.selectionScoreVersion} != ${SELECTION_SCORE_VERSION}`,
        );
      }
    }
  }
  const withFallback = pool.players.filter(
    (p) => p.altIds?.bbref != null || p.altIds?.photoUrl != null,
  ).length;
  details.push(
    `pools: ${key} fallback coverage ${String(withFallback)}/${String(pool.players.length)} · band ${pool.coverageSummary.coverageBand} · lowConfidence ${String(pool.coverageSummary.lowConfidenceShare)}`,
  );
  if (manifest.assets.headshotUrlTemplate) {
    const missingMarker = pool.players.filter((p) => p.altIds?.nbaHeadshotAvailable == null);
    if (missingMarker.length > 0) {
      failures.push(
        `pools: ${key} ${String(missingMarker.length)} players lack nbaHeadshotAvailable while a primary headshot template is configured`,
      );
    }
  }
  if (poolSanitySkipped > 0 && unavailableReason !== null) {
    details.push(
      `pools: ${key} skips ${String(poolSanitySkipped)} stat-sanity findings on stale rows (coverage: ${unavailableReason})`,
    );
  }
  details.push(`pools: ${key} ${String(pool.players.length)} players audited`);
}
async function auditEraSimulationProfiles(
  manifest: HoopRushManifest,
  manifestDir: string,
  verbose: boolean,
): Promise<AuditResult> {
  const failures: string[] = [];
  const details: string[] = [];
  const eraIds = new Set(manifest.eras.map((e) => e.eraId));
  for (const entry of manifest.eraSimulationProfiles) {
    if (!eraIds.has(entry.eraId)) {
      failures.push(`era-sim: unknown eraId ${entry.eraId}`);
    }
    const assetPath = isAbsolute(entry.url) ? entry.url : resolve(manifestDir, entry.url);
    try {
      const info = await stat(assetPath);
      if (!info.isFile()) {
        failures.push(`era-sim: ${entry.eraId} asset is not a file (${assetPath})`);
        continue;
      }
      const content = await readFile(assetPath);
      const actualHash = sha256Hex(content);
      if (actualHash !== entry.contentHash) {
        failures.push(`era-sim: ${entry.eraId} content hash mismatch (${assetPath})`);
      } else if (verbose) {
        details.push(`era-sim: ${entry.eraId} hash verified (${assetPath})`);
      }
      const parsed = eraSimulationProfileSchema.safeParse(
        JSON.parse(content.toString('utf8')) as unknown,
      );
      if (!parsed.success) {
        failures.push(`era-sim: ${entry.eraId} fails the profile schema`);
      } else if (parsed.data.eraId !== entry.eraId) {
        failures.push(`era-sim: ${entry.eraId} asset declares ${parsed.data.eraId}`);
      } else {
        details.push(
          `era-sim: ${entry.eraId} profile ${parsed.data.profileVersion} (${parsed.data.parameters.source})`,
        );
      }
    } catch {
      failures.push(`era-sim: ${entry.eraId} asset missing (${assetPath})`);
    }
  }
  details.push(`era-sim: ${String(manifest.eraSimulationProfiles.length)} profiles`);
  return { ok: failures.length === 0, details, failures };
}
async function auditBracket(
  manifest: HoopRushManifest,
  manifestDir: string,
  verbose: boolean,
): Promise<AuditResult> {
  const failures: string[] = [];
  const details: string[] = [];
  const entries: Array<{ label: string; entry: OpponentIndexEntry }> = [];
  if (manifest.bracket) entries.push({ label: 'bracket', entry: manifest.bracket });
  if (manifest.capRushBracket) entries.push({ label: 'cap-rush', entry: manifest.capRushBracket });
  if (entries.length === 0) {
    details.push('bracket: none packaged');
    return { ok: true, details, failures };
  }
  for (const { label, entry } of entries) {
    const assetPath = isAbsolute(entry.url) ? entry.url : resolve(manifestDir, entry.url);
    try {
      const info = await stat(assetPath);
      if (!info.isFile()) {
        failures.push(`${label}: asset is not a file (${assetPath})`);
        return { ok: false, details, failures };
      }
      const content = await readFile(assetPath);
      const actualHash = sha256Hex(content);
      if (actualHash !== entry.contentHash) {
        failures.push(`${label}: content hash mismatch (${assetPath})`);
      } else if (verbose) {
        details.push(`${label}: hash verified (${assetPath})`);
      }
      const parsed = opponentBracketSchema.safeParse(
        JSON.parse(content.toString('utf8')) as unknown,
      );
      if (!parsed.success) {
        failures.push(
          `${label}: artifact fails the bracket schema: ${parsed.error.issues[0]?.message ?? 'unknown'}`,
        );
        return { ok: failures.length === 0, details, failures };
      }
      const bracket = parsed.data;
      if (label === 'cap-rush') {
        try {
          capRushValidateLeagueField(bracket.opponents);
          const metadataEntry = manifest.capRushRosterMetadata;
          if (metadataEntry === undefined) throw new Error('missing roster metadata');
          const metadataBytes = await readFile(resolve(manifestDir, metadataEntry.url));
          if (sha256Hex(metadataBytes) !== metadataEntry.contentHash)
            throw new Error('roster metadata hash mismatch');
          const metadata = capRushRosterMetadataSchema.parse(
            JSON.parse(metadataBytes.toString('utf8')),
          );
          if (metadata.fieldHash !== entry.contentHash)
            throw new Error('roster metadata belongs to another field');
          const seen = new Set<string>();
          for (const row of metadata.players) {
            const key = `${row.teamId}/${row.playerId}`;
            if (seen.has(key)) throw new Error(`duplicate roster metadata ${key}`);
            seen.add(key);
            const opponent = bracket.opponents.find((team) => team.teamId === row.teamId);
            const player = opponent?.players.find((player) => player.playerId === row.playerId);
            if (
              opponent?.seasonKey !== row.seasonKey ||
              player === undefined ||
              canonicalJson(player.ratings) !== canonicalJson(row.ratings) ||
              canonicalJson(player.tendencies) !== canonicalJson(row.tendencies)
            )
              throw new Error(`roster metadata does not match frozen player ${key}`);
          }
        } catch (error) {
          failures.push(`cap-rush: ${String(error)}`);
        }
      }
      failures.push(
        ...validateBracketContent(bracket).map((f) => `${label}: ${f}`),
        ...scheduleInvariants(bracket.schedule).map((f) => `${label}: ${f}`),
      );
      const percentiles = bracket.opponents.map((o) => o.strength.percentile);
      const sorted = [...percentiles].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
      details.push(
        `${label}: ${String(bracket.opponents.length)} opponents · ${String(bracket.schedule.length)} games · median pct ${median.toFixed(3)} · version ${bracket.bracketVersion}`,
      );
    } catch {
      failures.push(`${label}: asset missing (${assetPath})`);
    }
  }
  return { ok: failures.length === 0, details, failures };
}
function auditAssets(manifest: HoopRushManifest): AuditResult {
  const failures: string[] = [];
  const details: string[] = [];
  if (
    manifest.assets.headshotUrlTemplate &&
    !manifest.assets.headshotUrlTemplate.includes('{playerExternalId}')
  ) {
    failures.push('assets: headshotUrlTemplate lacks {playerExternalId} placeholder');
  }
  if (
    manifest.assets.headshotUrlTemplateSecondary &&
    !manifest.assets.headshotUrlTemplateSecondary.includes('{altIds.bbref}')
  ) {
    failures.push('assets: headshotUrlTemplateSecondary lacks {altIds.bbref} placeholder');
  }
  if (
    manifest.assets.logoUrlTemplate &&
    !manifest.assets.logoUrlTemplate.includes('{teamExternalId}')
  ) {
    failures.push('assets: logoUrlTemplate lacks {teamExternalId} placeholder');
  }
  if (
    manifest.assets.logoUrlTemplateSecondary &&
    !manifest.assets.logoUrlTemplateSecondary.includes('{teamAbbreviation}')
  ) {
    failures.push('assets: logoUrlTemplateSecondary lacks {teamAbbreviation} placeholder');
  }
  details.push(
    `assets: source "${manifest.assets.source}", cacheVersion ${manifest.assets.cacheVersion}`,
  );
  return { ok: failures.length === 0, details, failures };
}
async function auditGlobalAssets(
  manifest: HoopRushManifest,
  manifestDir: string,
  verbose: boolean,
): Promise<AuditResult> {
  const failures: string[] = [];
  const details: string[] = [];
  if (
    manifest.playersIndex === undefined &&
    manifest.rosterDetails === undefined &&
    manifest.playoffProfiles === undefined
  ) {
    return { ok: true, details, failures };
  }
  const loadAsset = async (
    entry:
      | {
          url: string;
          contentHash: string;
        }
      | undefined,
    label: string,
  ): Promise<{
    keys: Set<string>;
    parsed: unknown;
  } | null> => {
    if (entry === undefined) {
      failures.push(`${label}: manifest has no entry`);
      return null;
    }
    const assetPath = isAbsolute(entry.url) ? entry.url : resolve(manifestDir, entry.url);
    let content: Buffer;
    try {
      content = await readFile(assetPath);
    } catch {
      failures.push(`${label}: asset missing (${assetPath})`);
      return null;
    }
    const actualHash = sha256Hex(content);
    if (actualHash !== entry.contentHash) {
      failures.push(`${label}: content hash mismatch (${assetPath})`);
      return null;
    }
    if (verbose) details.push(`${label}: hash verified (${assetPath})`);
    let raw: unknown;
    try {
      raw = JSON.parse(content.toString('utf8')) as unknown;
    } catch {
      failures.push(`${label}: asset is not valid JSON (${assetPath})`);
      return null;
    }
    return { keys: new Set<string>(), parsed: raw };
  };
  const keyOf = (player: {
    playerId: string;
    franchiseId: string;
    eraId: string;
    seasonKey: string;
  }) => `${player.playerId}/${player.franchiseId}/${player.eraId}/${player.seasonKey}`;
  const indexAsset = await loadAsset(manifest.playersIndex, 'playersIndex');
  if (indexAsset !== null) {
    const parsed = playersIndexSchema.safeParse(indexAsset.parsed);
    if (!parsed.success) {
      failures.push(
        `playersIndex: asset fails the schema: ${parsed.error.issues[0]?.path.join('.') ?? '(root)'} ${parsed.error.issues[0]?.message ?? ''}`,
      );
    } else {
      for (const player of parsed.data.players) {
        const key = keyOf(player);
        if (indexAsset.keys.has(key)) {
          failures.push(`playersIndex: duplicate row ${key}`);
        }
        indexAsset.keys.add(key);
      }
      if (parsed.data.dataVersion !== manifest.dataVersion) {
        failures.push(
          `playersIndex: dataVersion ${parsed.data.dataVersion} does not match the manifest ${manifest.dataVersion}`,
        );
      }
      details.push(`playersIndex: ${String(parsed.data.players.length)} draft rows`);
    }
  }
  const detailsAsset = await loadAsset(manifest.rosterDetails, 'rosterDetails');
  if (detailsAsset !== null) {
    const parsed = rosterDetailsSchema.safeParse(detailsAsset.parsed);
    if (!parsed.success) {
      failures.push(
        `rosterDetails: asset fails the schema: ${parsed.error.issues[0]?.path.join('.') ?? '(root)'} ${parsed.error.issues[0]?.message ?? ''}`,
      );
    } else {
      for (const player of parsed.data.players) {
        const key = keyOf(player);
        if (detailsAsset.keys.has(key)) {
          failures.push(`rosterDetails: duplicate entry ${key}`);
        }
        detailsAsset.keys.add(key);
      }
      if (parsed.data.dataVersion !== manifest.dataVersion) {
        failures.push(
          `rosterDetails: dataVersion ${parsed.data.dataVersion} does not match the manifest ${manifest.dataVersion}`,
        );
      }
      details.push(`rosterDetails: ${String(parsed.data.players.length)} detail entries`);
    }
  }
  if (indexAsset !== null && detailsAsset !== null) {
    for (const key of indexAsset.keys) {
      if (!detailsAsset.keys.has(key)) {
        failures.push(`rosterDetails: missing detail for draft row ${key}`);
      }
    }
    for (const key of detailsAsset.keys) {
      if (!indexAsset.keys.has(key)) {
        failures.push(`rosterDetails: orphan detail ${key} with no draft row`);
      }
    }
  }
  if (manifest.rosterDetails?.playoffProfilesSplit && manifest.playoffProfiles === undefined) {
    failures.push('rosterDetails: split playoff profiles are missing from the manifest');
  }
  if (manifest.playoffProfiles !== undefined) {
    const playoffAsset = await loadAsset(manifest.playoffProfiles, 'playoffProfiles');
    if (playoffAsset !== null) {
      const parsed = seasonPlayoffProfilesSchema.safeParse(playoffAsset.parsed);
      if (!parsed.success) {
        failures.push(
          `playoffProfiles: asset fails the schema: ${parsed.error.issues[0]?.path.join('.') ?? '(root)'} ${parsed.error.issues[0]?.message ?? ''}`,
        );
      } else {
        if (parsed.data.dataVersion !== manifest.dataVersion) {
          failures.push(
            `playoffProfiles: dataVersion ${parsed.data.dataVersion} does not match the manifest ${manifest.dataVersion}`,
          );
        }
        details.push(`playoffProfiles: ${String(parsed.data.profiles.length)} profiles`);
        const entry = manifest.draftCatalog;
        const catalogAsset = await loadAsset(entry, 'draftCatalog');
        if (catalogAsset !== null) {
          try {
            const catalog = seasonDraftCatalogSchema.parse(catalogAsset.parsed);
            const versions = new Set(catalog.candidates.map((row) => row.playerVersionId));
            if (parsed.data.profiles.some((row) => !versions.has(row.playerVersionId))) {
              failures.push('playoffProfiles: profile has no matching draft catalog entry');
            }
            const merged = applySeasonPlayoffProfiles(catalog, parsed.data);
            if (sha256Hex(`${JSON.stringify(merged)}\n`) !== entry?.identityHash) {
              failures.push('draftCatalog: reconstructed catalog does not match the identity hash');
            }
          } catch (error) {
            failures.push(`draftCatalog: split assets cannot be merged (${String(error)})`);
          }
        }
      }
    }
  }
  return { ok: failures.length === 0, details, failures };
}
async function auditCollectionCatalog(
  manifest: HoopRushManifest,
  manifestDir: string,
  verbose: boolean,
): Promise<AuditResult> {
  const failures: string[] = [];
  const details: string[] = [];
  const entry = manifest.collection;
  if (entry === undefined) {
    details.push('collection: none packaged');
    return { ok: true, details, failures };
  }
  async function readPinned(
    label: string,
    ref: { url: string; contentHash: string },
  ): Promise<Buffer | null> {
    const assetPath = isAbsolute(ref.url) ? ref.url : resolve(manifestDir, ref.url);
    let content: Buffer;
    try {
      const info = await stat(assetPath);
      if (!info.isFile()) {
        failures.push(`${label}: asset is not a file (${assetPath})`);
        return null;
      }
      content = await readFile(assetPath);
    } catch {
      failures.push(`${label}: asset missing (${assetPath})`);
      return null;
    }
    if (sha256Hex(content) !== ref.contentHash) {
      failures.push(`${label}: content hash mismatch (${assetPath})`);
    } else if (verbose) {
      details.push(`${label}: hash verified (${assetPath})`);
    }
    return content;
  }
  const catalogContent = await readPinned('collection-catalog', entry.catalog);
  const indexContent = await readPinned('collection-index', entry.index);
  if (catalogContent === null || indexContent === null) {
    return { ok: false, details, failures };
  }
  let catalogRaw: unknown;
  let indexRaw: unknown;
  try {
    catalogRaw = JSON.parse(catalogContent.toString('utf8')) as unknown;
    indexRaw = JSON.parse(indexContent.toString('utf8')) as unknown;
  } catch {
    failures.push('collection: artifact is not valid JSON');
    return { ok: false, details, failures };
  }
  const catalogParsed = collectionCatalogSchema.safeParse(catalogRaw);
  if (!catalogParsed.success) {
    failures.push(
      `collection-catalog: schema failure: ${catalogParsed.error.issues[0]?.path.join('.') ?? '(root)'} ${catalogParsed.error.issues[0]?.message ?? 'unknown'}`,
    );
    return { ok: false, details, failures };
  }
  const indexParsed = collectionIndexSchema.safeParse(indexRaw);
  if (!indexParsed.success) {
    failures.push(
      `collection-index: schema failure: ${indexParsed.error.issues[0]?.path.join('.') ?? '(root)'} ${indexParsed.error.issues[0]?.message ?? 'unknown'}`,
    );
    return { ok: false, details, failures };
  }
  const catalog = catalogParsed.data;
  const index = indexParsed.data;
  const catalogVersion: string = catalog.catalogVersion;
  if (catalogVersion !== COLLECTION_CATALOG_VERSION) {
    failures.push(`collection-catalog: catalogVersion ${catalogVersion} unexpected`);
  }
  const overlayVersion: string = catalog.overlayVersion;
  if (overlayVersion !== COLLECTION_OVERLAY_VERSION) {
    failures.push(`collection-catalog: overlayVersion ${overlayVersion} unexpected`);
  }
  if (catalog.specialsVersion !== COLLECTION_SPECIALS_VERSION) {
    failures.push(
      `collection-catalog: specialsVersion ${String(catalog.specialsVersion)} unexpected`,
    );
  }
  const indexCatalogVersion: string = index.catalogVersion;
  if (indexCatalogVersion !== COLLECTION_CATALOG_VERSION) {
    failures.push('collection-index: catalogVersion unexpected');
  }
  if (index.catalogHash !== entry.catalog.contentHash) {
    failures.push('collection-index: catalogHash does not match the packaged catalog');
  }
  const draftEntry = manifest.draftCatalog;
  if (draftEntry === undefined) {
    failures.push('collection-catalog: manifest has no draftCatalog entry to pin against');
  } else if (catalog.sourceCatalogHash !== seasonDraftCatalogIdentityHash(draftEntry)) {
    failures.push(
      'collection-catalog: sourceCatalogHash does not match the packaged draft catalog',
    );
  }
  const baseCount = catalog.cards.filter((card) => card.family === 'Base').length;
  const specialCount = catalog.cards.length - baseCount;
  const authoredSpecials = [
    ...COLLECTION_SPECIALS.map((special) => ({ ...special, availability: 'active' as const })),
  ];
  const activeSpecialCount = authoredSpecials.length;
  if (AUTHORED_SPECIALS_VERSION !== COLLECTION_SPECIALS_VERSION) {
    failures.push('collection-catalog: authored specials version is unexpected');
  }
  if (specialCount !== authoredSpecials.length) {
    failures.push(
      `collection-catalog: ${String(specialCount)} special cards do not match ${String(authoredSpecials.length)} authored entries`,
    );
  }
  for (const special of authoredSpecials) {
    const card = catalog.cards.find(
      (entry) =>
        entry.family === special.family &&
        entry.sourcePlayerVersionId === special.sourcePlayerVersionId,
    );
    if (card === undefined) {
      failures.push(
        `collection-catalog: missing ${special.family} special for ${special.sourcePlayerVersionId}`,
      );
      continue;
    }
    if (card.availability !== special.availability) {
      failures.push(`collection-catalog: ${card.cardId} has unexpected availability`);
    }
    if (card.rarity !== special.rarity) {
      failures.push(`collection-catalog: ${card.cardId} has unexpected rarity`);
    }
    if (canonicalJson(card.ratingOverlay ?? {}) !== canonicalJson(special.ratingOverlay ?? {})) {
      failures.push(`collection-catalog: ${card.cardId} has unexpected rating overlay`);
    }
    if (
      canonicalJson(card.tendencyOverlay ?? {}) !== canonicalJson(special.tendencyOverlay ?? {})
    ) {
      failures.push(`collection-catalog: ${card.cardId} has unexpected tendency overlay`);
    }
    if (
      canonicalJson(card.eligibilityOverlay ?? []) !==
      canonicalJson(special.eligibilityOverlay ?? [])
    ) {
      failures.push(`collection-catalog: ${card.cardId} has unexpected eligibility overlay`);
    }
  }
  if (index.cards.length !== catalog.cards.length) {
    failures.push(
      `collection-index: ${String(index.cards.length)} entries != ${String(catalog.cards.length)} cards`,
    );
  }
  details.push(
    `collection: ${String(catalog.cards.length)} cards (${String(baseCount)} base + ${String(activeSpecialCount)} specials), ${String(catalogContent.length)} bytes`,
  );
  return { ok: failures.length === 0, details, failures };
}
async function auditFullCourtHealthProfiles(
  manifest: HoopRushManifest,
  manifestDir: string,
  verbose: boolean,
): Promise<AuditResult> {
  const failures: string[] = [];
  const details: string[] = [];
  const entry = manifest.fullCourtHealthProfiles;
  if (entry === undefined) {
    details.push('full-court health: none packaged');
    return { ok: true, details, failures };
  }
  const assetPath = isAbsolute(entry.url) ? entry.url : resolve(manifestDir, entry.url);
  let content: Buffer;
  try {
    content = await readFile(assetPath);
  } catch {
    failures.push(`full-court health: asset missing (${assetPath})`);
    return { ok: false, details, failures };
  }
  if (sha256Hex(content) !== entry.contentHash) {
    failures.push(`full-court health: content hash mismatch (${assetPath})`);
    return { ok: false, details, failures };
  }
  if (verbose) details.push(`full-court health: hash verified (${assetPath})`);
  const catalogEntry = manifest.draftCatalog;
  if (catalogEntry === undefined) {
    failures.push('full-court health: manifest has no draftCatalog entry to pin against');
    return { ok: false, details, failures };
  }
  const catalogPath = isAbsolute(catalogEntry.url)
    ? catalogEntry.url
    : resolve(manifestDir, catalogEntry.url);
  try {
    const catalogContent = await readFile(catalogPath);
    if (sha256Hex(catalogContent) !== catalogEntry.contentHash) {
      failures.push(`full-court health: draft catalog content hash mismatch (${catalogPath})`);
      return { ok: false, details, failures };
    }
    const catalog = seasonDraftCatalogSchema.parse(
      JSON.parse(catalogContent.toString('utf8')) as unknown,
    );
    const profiles = fullCourtHealth.validateFullCourtHealthProfiles(
      JSON.parse(content.toString('utf8')) as unknown,
      catalog,
      catalogEntry.contentHash,
    );
    const playerSeason = Object.values(profiles.players).filter(
      (profile) => profile.playerEvidence.source === 'player-season',
    ).length;
    details.push(
      `full-court health: ${String(Object.keys(profiles.players).length)} profiles (${String(playerSeason)} player-season, ${String(Object.keys(profiles.players).length - playerSeason)} population)`,
    );
  } catch (error) {
    failures.push(`full-court health: ${String(error)}`);
  }
  return { ok: failures.length === 0, details, failures };
}
async function auditModernRoster(
  manifest: HoopRushManifest,
  manifestDir: string,
  verbose: boolean,
): Promise<AuditResult> {
  const failures: string[] = [];
  const details: string[] = [];
  const entry = manifest.modernRoster;
  if (entry === undefined) {
    failures.push('modern roster: manifest has no starting-roster entry');
    return { ok: false, details, failures };
  }
  const assetPath = isAbsolute(entry.url) ? entry.url : resolve(manifestDir, entry.url);
  let content: Buffer;
  try {
    content = await readFile(assetPath);
  } catch {
    failures.push(`modern roster: asset missing (${assetPath})`);
    return { ok: false, details, failures };
  }
  if (sha256Hex(content) !== entry.contentHash) {
    failures.push(`modern roster: content hash mismatch (${assetPath})`);
    return { ok: false, details, failures };
  }
  if (verbose) details.push(`modern roster: hash verified (${assetPath})`);
  try {
    const roster = modernRosterSchema.parse(JSON.parse(content.toString('utf8')) as unknown);
    if (roster.dataVersion !== manifest.dataVersion) {
      failures.push(
        `modern roster: dataVersion ${roster.dataVersion} does not match manifest ${manifest.dataVersion}`,
      );
    }
    const expected = new Map(
      manifest.modernFranchiseSlots.map((slot) => [
        slot.franchiseId,
        `${slot.displayName}/${slot.teamExternalId}`,
      ]),
    );
    for (const franchise of roster.franchises) {
      if (
        expected.get(franchise.franchiseId) !==
        `${franchise.displayName}/${franchise.teamExternalId}`
      ) {
        failures.push(
          `modern roster: franchise mapping does not match manifest for ${franchise.franchiseId}`,
        );
      }
      expected.delete(franchise.franchiseId);
    }
    if (expected.size > 0) {
      failures.push(
        `modern roster: missing ${String(expected.size)} manifest franchise mapping(s)`,
      );
    }
    const playerCount = roster.franchises.reduce(
      (sum, franchise) => sum + franchise.players.length,
      0,
    );
    const missingBirthDates = roster.franchises
      .flatMap((franchise) => franchise.players)
      .filter((player) => player.birthDate === null).length;
    const estimatedContracts = roster.franchises
      .flatMap((franchise) => franchise.players)
      .filter((player) => player.contract.status === 'estimated').length;
    details.push(
      `modern roster: ${roster.rosterVersion} · ${String(playerCount)} players across 30 legal franchises · ${String(missingBirthDates)} unavailable birth dates · ${String(estimatedContracts)} estimated contracts · source ${roster.source.seasonKey}`,
    );
  } catch (error) {
    failures.push(`modern roster: asset fails validation: ${String(error)}`);
  }
  return { ok: failures.length === 0, details, failures };
}
async function auditStartingRosters(
  manifest: HoopRushManifest,
  manifestDir: string,
  verbose: boolean,
): Promise<AuditResult> {
  const failures: string[] = [];
  const details: string[] = [];
  const entries = manifest.startingRosters;
  if (entries === undefined) {
    failures.push('starting rosters: manifest has no starting-roster entries');
    return { ok: false, details, failures };
  }
  const byEra = new Map<string, (typeof entries)[number]>();
  for (const entry of entries) {
    if (byEra.has(entry.eraId)) {
      failures.push(`starting rosters: duplicate era ${entry.eraId}`);
    }
    byEra.set(entry.eraId, entry);
  }
  for (const era of startingRoster.STARTING_ROSTER_ERAS) {
    if (!byEra.has(era.eraId)) {
      failures.push(`starting rosters: missing ${era.eraId} entry`);
    }
  }
  const slots = new Map(
    manifest.modernFranchiseSlots.map((slot) => [slot.franchiseId, slot] as const),
  );
  const profileByEra = new Map(
    manifest.eraSimulationProfiles.map((profile) => [profile.eraId, profile] as const),
  );
  for (const entry of entries) {
    const label = `starting rosters: ${entry.eraId}`;
    const assetPath = isAbsolute(entry.url) ? entry.url : resolve(manifestDir, entry.url);
    let content: Buffer;
    try {
      content = await readFile(assetPath);
    } catch {
      failures.push(`${label}: asset missing (${assetPath})`);
      continue;
    }
    if (sha256Hex(content) !== entry.contentHash) {
      failures.push(`${label}: content hash mismatch (${assetPath})`);
      continue;
    }
    if (verbose) details.push(`${label}: hash verified (${assetPath})`);
    let roster;
    try {
      roster = modernRosterSchema.parse(JSON.parse(content.toString('utf8')) as unknown);
    } catch (error) {
      failures.push(`${label}: asset fails validation: ${String(error)}`);
      continue;
    }
    if (roster.source.seasonKey !== entry.seasonKey) {
      failures.push(
        `${label}: asset sources ${roster.source.seasonKey}, manifest pins ${entry.seasonKey}`,
      );
    }
    if (roster.dataVersion !== manifest.dataVersion) {
      failures.push(
        `${label}: dataVersion ${roster.dataVersion} does not match manifest ${manifest.dataVersion}`,
      );
    }
    if (entry.eraId === '2020s') {
      if (
        manifest.modernRoster === undefined ||
        entry.url !== manifest.modernRoster.url ||
        entry.contentHash !== manifest.modernRoster.contentHash
      ) {
        failures.push(`${label}: must pin the packaged modern roster`);
      }
    } else if (roster.source.startingEraId !== entry.eraId) {
      failures.push(
        `${label}: asset startingEraId ${roster.source.startingEraId ?? '(missing)'} does not match the entry`,
      );
    }
    const profileEntry = profileByEra.get(entry.eraId);
    if (profileEntry === undefined) {
      failures.push(`${label}: no simulation profile for the era`);
    } else {
      const profilePath = isAbsolute(profileEntry.url)
        ? profileEntry.url
        : resolve(manifestDir, profileEntry.url);
      try {
        const profile = eraSimulationProfileSchema.parse(
          JSON.parse((await readFile(profilePath)).toString('utf8')) as unknown,
        );
        if (!profile.seasons.includes(entry.seasonKey)) {
          failures.push(`${label}: simulation profile does not cover ${entry.seasonKey}`);
        }
      } catch (error) {
        failures.push(`${label}: cannot verify the simulation profile (${String(error)})`);
      }
    }
    let playerCount = 0;
    let supplementalFranchises = 0;
    const seenFranchises = new Set<string>();
    for (const franchise of roster.franchises) {
      const slot = slots.get(franchise.franchiseId);
      if (slot === undefined) {
        failures.push(`${label}: unknown franchise ${franchise.franchiseId}`);
        continue;
      }
      if (seenFranchises.has(franchise.franchiseId)) {
        failures.push(`${label}: duplicate franchise ${franchise.franchiseId}`);
      }
      seenFranchises.add(franchise.franchiseId);
      if (slot.teamExternalId !== franchise.teamExternalId) {
        failures.push(
          `${label}: ${franchise.franchiseId} team external ID ${franchise.teamExternalId} does not match the modern slot`,
        );
      }
      const kind = franchise.provenance?.kind ?? 'observed';
      if (kind === 'supplemental') {
        supplementalFranchises += 1;
        if (franchise.provenance?.note === undefined) {
          failures.push(`${label}: supplemental franchise ${franchise.franchiseId} has no note`);
        }
      } else {
        const identity = resolveHistoricalIdentity(franchise.franchiseId, entry.seasonKey);
        if (identity === null) {
          failures.push(
            `${label}: ${franchise.franchiseId} has no historical identity for ${entry.seasonKey}`,
          );
        } else if (identity.displayName !== franchise.displayName) {
          failures.push(
            `${label}: ${franchise.franchiseId} is ${franchise.displayName}, expected ${identity.displayName}`,
          );
        }
      }
      for (const player of franchise.players) {
        playerCount += 1;
        if (player.provenance.rosterAssignment.kind !== kind) {
          failures.push(
            `${label}: ${player.playerId} assignment provenance does not match ${franchise.franchiseId}`,
          );
        }
        if (
          kind === 'supplemental' &&
          player.provenance.rosterAssignment.sourceTeamExternalId === undefined
        ) {
          failures.push(`${label}: ${player.playerId} supplemental assignment has no source team`);
        }
      }
    }
    if (seenFranchises.size !== manifest.modernFranchiseSlots.length) {
      failures.push(
        `${label}: ${String(seenFranchises.size)} franchises do not match ${String(manifest.modernFranchiseSlots.length)} slots`,
      );
    }
    details.push(
      `${label}: ${roster.source.seasonKey} · ${String(playerCount)} players · ${String(seenFranchises.size)} franchises${supplementalFranchises > 0 ? ` · ${String(supplementalFranchises)} supplemental` : ''}`,
    );
  }
  return { ok: failures.length === 0, details, failures };
}

export async function dataValidate(inputPath: string, verbose: boolean): Promise<CliReport> {
  let raw: string;
  try {
    raw = await readFile(inputPath, 'utf8');
  } catch {
    return makeReport(
      'data validate',
      { input: inputPath },
      {
        failures: [`manifest not found or unreadable: ${inputPath}`],
        exitCode: EXIT_USAGE_OR_DATA_ERROR,
      },
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    return makeReport(
      'data validate',
      { input: inputPath },
      {
        failures: [`manifest is not valid JSON: ${(error as Error).message}`],
        exitCode: EXIT_USAGE_OR_DATA_ERROR,
      },
    );
  }
  const result = hoopRushManifestSchema.safeParse(parsed);
  if (!result.success) {
    const failures = result.error.issues.map(
      (issue) => `manifest: ${issue.path.join('.') || '(root)'} ${issue.message}`,
    );
    return makeReport('data validate', { input: inputPath }, { failures });
  }
  const manifest = result.data;
  const manifestDir = dirname(inputPath);
  const audits = [
    auditLineage(manifest),
    auditEras(manifest),
    auditAvailability(manifest),
    await auditPools(manifest, manifestDir, verbose),
    await auditEraSimulationProfiles(manifest, manifestDir, verbose),
    await auditBracket(manifest, manifestDir, verbose),
    await auditGlobalAssets(manifest, manifestDir, verbose),
    await auditFullCourtHealthProfiles(manifest, manifestDir, verbose),
    await auditModernRoster(manifest, manifestDir, verbose),
    await auditStartingRosters(manifest, manifestDir, verbose),
    await auditCollectionCatalog(manifest, manifestDir, verbose),
    auditAssets(manifest),
  ];
  const details = [`dataVersion ${manifest.dataVersion}`, ...audits.flatMap((a) => a.details)];
  const failures = audits.flatMap((a) => a.failures);
  return makeReport(
    'data validate',
    { input: inputPath, dataVersion: manifest.dataVersion },
    {
      details,
      failures,
    },
  );
}
