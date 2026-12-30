import { HOT_SEAT_UDFA_POOL_SIZE, OFFSEASON_CAP_BASE_SEASON_YEAR } from '@hoop-rush/data-contracts';
import type {
  HotSeatDraftState,
  HotSeatProspect,
  HotSeatScoutReport,
  HotSeatState,
  HotSeatSummerLeagueLine,
  ScoutedProspect,
} from '@hoop-rush/data-contracts';
import { createRng } from '../../../sim/rng.ts';
import { scoutProspect } from '../../../draft-lab/index.ts';
import { hotSeatProspectProfileSeed, hotSeatScoutingSeed } from '../seeds.ts';
import {
  createHotSeatProspect,
  createHotSeatUdfaProspects,
  hotSeatProspectCount,
} from '../player-factory.ts';
import { buildProspectIdentity, scoutReportFor } from '../prospect-identity.ts';
import { hotSeatVeteranMinimumDollarsForSeason } from '../roster.ts';
import type { HotSeatHistoricalCatalog } from '../scenarios/types.ts';
import { clamp, compareIds } from '../util.ts';
import {
  _prospectToDraftProspect,
  _withDealtPortraits,
  generateHotSeatProspects,
} from './draft-prospects.ts';

export function _scoutingBoardOf(
  state: HotSeatState,
  draft: HotSeatDraftState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): { prospects: HotSeatProspect[]; scouted: ScoutedProspect[]; reports: HotSeatScoutReport[] } {
  const prospects = generateHotSeatProspects(
    state,
    draft.draftYear,
    draft.classSeed,
    historicalCatalog,
  );
  const workoutIds = new Set(draft.workoutProspectIds);
  const scoutingSeed = hotSeatScoutingSeed(state.runSeed, draft.draftYear);
  const scouted = prospects
    .map((prospect) =>
      scoutProspect(
        _prospectToDraftProspect(prospect),
        workoutIds.has(prospect.prospectId) ? 'full-workout' : draft.scoutingLevel,
        createRng(`${scoutingSeed}:scouting:${prospect.prospectId}`),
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
    return scoutReportFor(
      prospect.prospectId,
      buildFallbackIdentity(prospect),
      level,
      scoutingSeed,
    );
  });
  if (!draft.completed) return { prospects, scouted, reports };
  // After the final pick the remaining class tail is the UDFA pool.
  const udfaProspects = generateHotSeatUdfaProspects(state, historicalCatalog);
  const udfaScouted = udfaProspects
    .map((prospect) =>
      scoutProspect(
        _prospectToDraftProspect(prospect),
        'basic',
        createRng(`${scoutingSeed}:scouting:${prospect.prospectId}`),
      ),
    )
    .sort(
      (left, right) =>
        right.scoutedOverall - left.scoutedOverall || compareIds(left.prospectId, right.prospectId),
    );
  const udfaReports = udfaProspects.map((prospect) =>
    scoutReportFor(
      prospect.prospectId,
      prospect.identity ?? buildFallbackIdentity(prospect),
      'basic',
      scoutingSeed,
    ),
  );
  return {
    prospects: [...prospects, ...udfaProspects],
    scouted: [...scouted, ...udfaScouted],
    reports: [...reports, ...udfaReports],
  };
}

function buildFallbackIdentity(
  prospect: HotSeatProspect,
): NonNullable<HotSeatProspect['identity']> {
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
  });
}

export function hotSeatDraftBoard(
  state: HotSeatState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): {
  prospects: HotSeatProspect[];
  scouted: ScoutedProspect[];
  reports: HotSeatScoutReport[];
} | null {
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
function buildHotSeatUdfaPool(
  state: HotSeatState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): HotSeatProspect[] {
  const draft = state.draft;
  if (draft === null) return [];
  const signedProspectIds = new Set<string>(draft.udfaSignedProspectIds);
  const takenNames = new Set<string>([
    ...state.players
      .filter((player) => !signedProspectIds.has(player.playerId))
      .map((player) => player.displayName),
    ...generateHotSeatProspects(state, draft.draftYear, draft.classSeed, historicalCatalog).map(
      (prospect) => prospect.displayName,
    ),
  ]);
  const pool = createHotSeatUdfaProspects({
    draftYear: draft.draftYear,
    classSeed: draft.classSeed,
    runSeed: state.runSeed,
    count: HOT_SEAT_UDFA_POOL_SIZE,
    profileSeedFor: (index) =>
      hotSeatProspectProfileSeed(state.runSeed, draft.draftYear, String(index)),
  });
  const dealtPool = pool.map((prospect, offset) => {
    if (!takenNames.has(prospect.displayName)) {
      takenNames.add(prospect.displayName);
      return prospect;
    }
    // Name collision with a real identity: retry stepped indices.
    for (let guard = 1; guard <= 12; guard += 1) {
      const retryIndex = hotSeatProspectCount() + HOT_SEAT_UDFA_POOL_SIZE + offset * 7 + guard;
      const retry = createHotSeatProspect({
        draftYear: draft.draftYear,
        index: retryIndex,
        classSeed: draft.classSeed,
        profileSeed: hotSeatProspectProfileSeed(
          state.runSeed,
          draft.draftYear,
          `${String(retryIndex)}:udfa-retry`,
        ),
      });
      if (!takenNames.has(retry.displayName)) {
        takenNames.add(retry.displayName);
        return { ...retry, prospectId: prospect.prospectId };
      }
    }
    const renamed = {
      ...prospect,
      displayName: `Class of ${String(draft.draftYear)} Prospect ${String(hotSeatProspectCount() + offset + 1)}`,
    };
    takenNames.add(renamed.displayName);
    return renamed;
  });
  return _withDealtPortraits(state, draft.draftYear, dealtPool, hotSeatProspectCount());
}

/**
 * Freeze the UDFA pool into the draft state (once). Drafts completed
 * before the snapshot existed build it on first freeze/signing, with
 * already-signed UDFAs excluded from collisions (see buildHotSeatUdfaPool).
 */
export function _freezeHotSeatUdfaPool(
  state: HotSeatState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): HotSeatProspect[] {
  const draft = state.draft;
  if (draft === null) return [];
  if (draft.udfaProspects === undefined) {
    draft.udfaProspects = buildHotSeatUdfaPool(state, historicalCatalog);
  }
  return draft.udfaProspects;
}

/** Post-draft UDFA pool for a started draft (frozen at completion when present). */
export function generateHotSeatUdfaProspects(
  state: HotSeatState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): HotSeatProspect[] {
  const draft = state.draft;
  if (draft === null) return [];
  return draft.udfaProspects ?? buildHotSeatUdfaPool(state, historicalCatalog);
}

/**
 * Actual veteran-minimum salary for a UDFA signing in the draft's
 * season, grown from the run's opening season. Without an explicit
 * base it falls back to the shared cap base season, matching the
 * historical single-argument behaviour.
 */
export function hotSeatUdfaMinimumDollars(
  draftYear: number,
  baseSeasonYear: number = OFFSEASON_CAP_BASE_SEASON_YEAR,
): number {
  return hotSeatVeteranMinimumDollarsForSeason(draftYear, baseSeasonYear);
}

export function _summerLeagueLineFor(
  state: HotSeatState,
  draft: HotSeatDraftState,
  prospect: HotSeatProspect,
): HotSeatSummerLeagueLine {
  const rng = createRng(
    `${hotSeatScoutingSeed(state.runSeed, draft.draftYear)}:summer:${prospect.prospectId}`,
  );
  const workEthic = prospect.identity?.workEthicScore ?? 60;
  const talent = prospect.trueOverall;
  const pointsPerGame =
    Math.round(
      clamp(4 + (talent - 55) * 0.32 + (workEthic - 60) * 0.06 + (rng.next() * 6 - 3), 0, 38) * 10,
    ) / 10;
  const reboundsPerGame =
    Math.round(clamp(prospect.skills.rebounding * 0.09 + (rng.next() * 3 - 1.5), 0, 16) * 10) / 10;
  const assistsPerGame =
    Math.round(clamp(prospect.skills.creation * 0.07 + (rng.next() * 2.4 - 1.2), 0, 12) * 10) / 10;
  const pickedAt = draft.picks.find((pick) => pick.prospectId === prospect.prospectId);
  const standout =
    pointsPerGame >= 16 ||
    (pickedAt === undefined && prospect.trueOverall >= 68 && pointsPerGame >= 13);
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
