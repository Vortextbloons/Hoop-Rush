import {
  UNIVERSE_UDFA_POOL_SIZE,
  UNIVERSE_DRAFT_CLASS_VERSION,
  UNIVERSE_DRAFT_CLASS_VERSION_LEGACY,
  UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS,
  OFFSEASON_CAP_BASE_SEASON_YEAR,
} from '@hoop-rush/data-contracts';
import type {
  UniverseDraftState,
  UniverseProspect,
  UniverseScoutReport,
  UniverseState,
  UniverseSummerLeagueLine,
  ScoutedProspect,
} from '@hoop-rush/data-contracts';
import { createRng } from '../../sim/rng.ts';
import { scoutProspect } from '../../draft-lab/index.ts';
import { universeProspectProfileSeed, universeScoutingSeed } from '../seeds.ts';
import {
  createUniverseProspect,
  createUniverseUdfaProspects,
  draftClassQualityOffsetFor,
  universeProspectCount,
  newProspectClassBuildState,
} from '../player-factory.ts';
import { resolveUniverseSettings } from '../universe-settings.ts';
import { normalizeNameKey } from '../../prospect-gen/names.ts';
import { buildProspectIdentity, scoutReportFor } from '../prospect-identity.ts';
import { universeVeteranMinimumDollarsForSeason } from '../roster.ts';
import type { UniverseHistoricalCatalog } from '../variants/hot-seat/scenarios/types.ts';
import { clamp, compareIds } from '../util.ts';
import { _prospectToDraftProspect, _withDealtPortraits, generateUniverseProspects } from './draft-prospects.ts';

export function _scoutingBoardOf(
  state: UniverseState,
  draft: UniverseDraftState,
  historicalCatalog?: UniverseHistoricalCatalog,
): { prospects: UniverseProspect[]; scouted: ScoutedProspect[]; reports: UniverseScoutReport[] } {
  const prospects = generateUniverseProspects(state, draft.draftYear, draft.classSeed, historicalCatalog);
  const workoutIds = new Set(draft.workoutProspectIds);
  const scoutingSeed = universeScoutingSeed(state.runSeed, draft.draftYear);
  // Legacy drafts keep the fog they were scouted under, bit for bit.
  const legacyFog = draft.classVersion === UNIVERSE_DRAFT_CLASS_VERSION_LEGACY;
  const scouted = prospects
    .map((prospect) =>
      scoutProspect(
        _prospectToDraftProspect(prospect),
        workoutIds.has(prospect.prospectId) ? 'full-workout' : draft.scoutingLevel,
        createRng(`${scoutingSeed}:scouting:${prospect.prospectId}`),
        { legacyFog },
      ),
    )
    .sort(
      (left, right) =>
        right.scoutedOverall - left.scoutedOverall ||
        right.ceilingOverall - left.ceilingOverall ||
        compareIds(left.prospectId, right.prospectId),
    );
  const reports = prospects.map((prospect) => {
    const level = workoutIds.has(prospect.prospectId) ? 'full-workout' : draft.scoutingLevel;
    const fallbackIdentity = prospect.identity;
    if (fallbackIdentity !== undefined) {
      return scoutReportFor(prospect.prospectId, fallbackIdentity, level, scoutingSeed);
    }
    return scoutReportFor(prospect.prospectId, buildFallbackIdentity(prospect), level, scoutingSeed);
  });
  if (!draft.completed) return { prospects, scouted, reports };
  // After the final pick the remaining class tail is the UDFA pool.
  const udfaProspects = generateUniverseUdfaProspects(state, historicalCatalog);
  const udfaScouted = udfaProspects
    .map((prospect) =>
      scoutProspect(_prospectToDraftProspect(prospect), 'basic', createRng(`${scoutingSeed}:scouting:${prospect.prospectId}`), {
        legacyFog,
      }),
    )
    .sort((left, right) => right.scoutedOverall - left.scoutedOverall || compareIds(left.prospectId, right.prospectId));
  const udfaReports = udfaProspects.map((prospect) =>
    scoutReportFor(prospect.prospectId, prospect.identity ?? buildFallbackIdentity(prospect), 'basic', scoutingSeed),
  );
  return { prospects: [...prospects, ...udfaProspects], scouted: [...scouted, ...udfaScouted], reports: [...reports, ...udfaReports] };
}

function buildFallbackIdentity(prospect: UniverseProspect): NonNullable<UniverseProspect['identity']> {
  // Prospects built without identity (older fixtures) still need a report:
  // derive a neutral measured identity from their physicals and health.
  return buildProspectIdentity({
    primaryPosition: prospect.primaryPosition,
    skills: prospect.skills,
    detailedRatings: prospect.detailedRatings,
    heightInches: prospect.heightInches ?? 78,
    weightLbs: prospect.weightLbs ?? 210,
    durabilityRating: prospect.durability.rating,
    staminaRating: prospect.stamina.rating,
    draftYear: 2024,
    age: prospect.age,
    seed: `fallback:${prospect.prospectId}:${String(prospect.trueOverall)}` as never,
    compArchetype: prospect.compArchetype,
    ...(prospect.originDetail === undefined ? {} : { originLabel: prospect.originDetail }),
  });
}

export function universeDraftBoard(
  state: UniverseState,
  historicalCatalog?: UniverseHistoricalCatalog,
): { prospects: UniverseProspect[]; scouted: ScoutedProspect[]; reports: UniverseScoutReport[] } | null {
  const draft = state.draft;
  if (draft === null) return null;
  return _scoutingBoardOf(state, draft, historicalCatalog);
}

/**
 * Build the post-draft UDFA pool (deterministic synthetic class tail).
 * Players the user already signed from this pool are excluded from the
 * taken-names set: their names are pool output, not external collisions,
 * so counting them would reroll the signed prospect — same `prospectId`,
 * new name and body — on every refresh after a signing.
 */
function buildUniverseUdfaPool(state: UniverseState, historicalCatalog?: UniverseHistoricalCatalog): UniverseProspect[] {
  const draft = state.draft;
  if (draft === null) return [];
  const signedProspectIds = new Set<string>(draft.udfaSignedProspectIds);
  const takenNames = new Set<string>([
    ...state.players.filter((player) => !signedProspectIds.has(player.playerId)).map((player) => player.displayName),
    ...generateUniverseProspects(state, draft.draftYear, draft.classSeed, historicalCatalog).map((prospect) => prospect.displayName),
  ]);
  const qualityOffset = draftClassQualityOffsetFor(resolveUniverseSettings(state).values.draftClassQuality);
  const startingQualityRevision: 0 | 1 | 2 =
    draft.classVersion === UNIVERSE_DRAFT_CLASS_VERSION ? 2 : draft.classVersion === UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS ? 1 : 0;
  const pool = createUniverseUdfaProspects({
    draftYear: draft.draftYear,
    classSeed: draft.classSeed,
    runSeed: state.runSeed,
    count: UNIVERSE_UDFA_POOL_SIZE,
    profileSeedFor: (index) => universeProspectProfileSeed(state.runSeed, draft.draftYear, String(index)),
    takenNames,
    startingQualityRevision,
    ...(qualityOffset === 0 ? {} : { qualityOffset }),
  });
  // Belt-and-braces: the factory already avoids taken names, but a
  // bloodline-forced surname can still collide. Retry by nameAttempt only
  // (same ratings/body/profile, next name candidate) so a signing never
  // reshuffles a pool prospect.
  const guardState = newProspectClassBuildState(takenNames);
  const dealtPool = pool.map((prospect, offset) => {
    const index = universeProspectCount() + offset;
    let candidate = prospect;
    let guard = 0;
    while (takenNames.has(candidate.displayName) || guardState.usedNameKeys.has(normalizeNameKey(candidate.displayName))) {
      guard += 1;
      if (guard > 32) break;
      candidate = createUniverseProspect({
        draftYear: draft.draftYear,
        index,
        classSeed: draft.classSeed,
        profileSeed: universeProspectProfileSeed(state.runSeed, draft.draftYear, String(index)),
        buildState: guardState,
        nameAttempt: guard,
        startingQualityRevision,
        ...(qualityOffset === 0 ? {} : { qualityOffset }),
      });
    }
    if (takenNames.has(candidate.displayName)) {
      let suffix = 2;
      while (takenNames.has(`${candidate.displayName} ${String(suffix)}`)) suffix += 1;
      candidate = { ...candidate, displayName: `${candidate.displayName} ${String(suffix)}` };
    }
    takenNames.add(candidate.displayName);
    guardState.usedNameKeys.add(normalizeNameKey(candidate.displayName));
    return candidate;
  });
  return _withDealtPortraits(state, draft.draftYear, dealtPool, universeProspectCount());
}

/**
 * Freeze the UDFA pool into the draft state (once). Drafts completed
 * before the snapshot existed build it on first freeze/signing, with
 * already-signed UDFAs excluded from collisions (see buildUniverseUdfaPool).
 */
export function _freezeUniverseUdfaPool(state: UniverseState, historicalCatalog?: UniverseHistoricalCatalog): UniverseProspect[] {
  const draft = state.draft;
  if (draft === null) return [];
  if (draft.udfaProspects === undefined) {
    draft.udfaProspects = buildUniverseUdfaPool(state, historicalCatalog);
  }
  return draft.udfaProspects;
}

/** Post-draft UDFA pool for a started draft (frozen at completion when present). */
export function generateUniverseUdfaProspects(state: UniverseState, historicalCatalog?: UniverseHistoricalCatalog): UniverseProspect[] {
  const draft = state.draft;
  if (draft === null) return [];
  return draft.udfaProspects ?? buildUniverseUdfaPool(state, historicalCatalog);
}

/**
 * Actual veteran-minimum salary for a UDFA signing in the draft's
 * season, grown from the run's opening season. Without an explicit
 * base it falls back to the shared cap base season, matching the
 * historical single-argument behaviour.
 */
export function universeUdfaMinimumDollars(draftYear: number, baseSeasonYear: number = OFFSEASON_CAP_BASE_SEASON_YEAR): number {
  return universeVeteranMinimumDollarsForSeason(draftYear, baseSeasonYear);
}

export function _summerLeagueLineFor(
  state: UniverseState,
  draft: UniverseDraftState,
  prospect: UniverseProspect,
): UniverseSummerLeagueLine {
  const rng = createRng(`${universeScoutingSeed(state.runSeed, draft.draftYear)}:summer:${prospect.prospectId}`);
  const workEthic = prospect.identity?.workEthicScore ?? 60;
  const talent = prospect.trueOverall;
  const pointsPerGame = Math.round(clamp(4 + (talent - 55) * 0.32 + (workEthic - 60) * 0.06 + (rng.next() * 6 - 3), 0, 38) * 10) / 10;
  const reboundsPerGame = Math.round(clamp(prospect.skills.rebounding * 0.09 + (rng.next() * 3 - 1.5), 0, 16) * 10) / 10;
  const assistsPerGame = Math.round(clamp(prospect.skills.creation * 0.07 + (rng.next() * 2.4 - 1.2), 0, 12) * 10) / 10;
  const pickedAt = draft.picks.find((pick) => pick.prospectId === prospect.prospectId);
  const standout = pointsPerGame >= 16 || (pickedAt === undefined && prospect.trueOverall >= 68 && pointsPerGame >= 13);
  const note = standout
    ? `${prospect.displayName} flashed in Vegas — ${String(pointsPerGame)} pts a night caught the staff's eye.`
    : `${prospect.displayName} showed ${pointsPerGame >= 10 ? 'rotation-level flashes' : 'a quieter week'} (${String(pointsPerGame)}/${String(reboundsPerGame)}/${String(assistsPerGame)}).`;
  return {
    prospectId: prospect.prospectId,
    displayName: prospect.displayName,
    primaryPosition: prospect.primaryPosition,
    pointsPerGame,
    reboundsPerGame,
    assistsPerGame,
    standout,
    note: note.slice(0, 240),
  };
}
