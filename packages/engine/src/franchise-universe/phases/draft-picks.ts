import {
  UNIVERSE_DRAFT_CLASS_VERSION_LEGACY,
  UNIVERSE_MAX_ROSTER_SIZE,
  UNIVERSE_PLAYER_RATING_MODEL_VERSION,
  migrateUniversePlayerRatingModel,
  playerVersionId as makePlayerVersionId,
} from '@hoop-rush/data-contracts';
import type {
  UniverseDraftOrderSlot,
  UniverseDraftPickResult,
  UniverseDraftState,
  UniversePlayer,
  UniverseProspect,
  UniverseState,
  PlayerId,
} from '@hoop-rush/data-contracts';
import { assignProgressionTrajectory } from '../../progression/index.ts';
import { progressionTrajectoryForArc } from '../../prospect-gen/adapters.ts';
import { contractYearlySalariesFor, rookieScaleDollarsForPick } from '../../offseason/index.ts';
import { recordUniverseCareerEvent } from '../career-history.ts';
import { universeLedgerEntryId, universeProgressionCareerSeed } from '../seeds.ts';
import { syncSecondApronPickFreezes } from '../hard-cap.ts';
import { addPlayerToFreeAgentPool, rosterSlotOf } from '../roster.ts';
import type { UniverseHistoricalCatalog } from '../scenarios/types.ts';
import { clamp, compareIds, seasonKeyForYear } from '../util.ts';
import { generateUniverseProspects } from './draft-prospects.ts';
import { _freezeUniverseUdfaPool } from './draft-board.ts';
import { rebuildRushProtectedPlayers } from '../variants/rebuild-rush/protection.ts';
import { rebuildRushWaiverRestrictionRejection } from '../variants/rebuild-rush/restrictions.ts';

export function _ledgerDraftPick(
  state: UniverseState,
  draft: UniverseDraftState,
  slot: UniverseDraftOrderSlot,
  prospect: UniverseProspect,
  scoutedOverall: number,
): void {
  if (slot.teamId !== state.userTeamId) return;
  const team = state.teams.find((entry) => entry.teamId === slot.teamId);
  const entryId = universeLedgerEntryId(
    state.runSeed,
    'draft',
    state.seasonYear,
    `${String(draft.draftYear)}:${String(slot.pickNumber)}:${prospect.prospectId}`,
  );
  state.gmLedger.push({
    kind: 'draft-pick',
    entryId,
    seasonKey: state.seasonKey,
    pickId: slot.pickId,
    pickNumber: slot.pickNumber,
    round: slot.round,
    prospectId: prospect.prospectId,
    prospectName: prospect.displayName,
    teamId: slot.teamId,
    teamName: team?.displayName ?? slot.teamId,
    trueOverall: prospect.trueOverall,
    scoutedOverall,
    ...(prospect.historicalPlayerId === undefined ? {} : { historicalPlayerId: prospect.historicalPlayerId }),
    note: `Pick #${String(slot.pickNumber)} (R${String(slot.round)}): ${prospect.displayName} (${String(prospect.trueOverall)} OVR) to ${team?.displayName ?? slot.teamId}.`.slice(
      0,
      320,
    ),
  });
}

export function _makeDraftPickResult(
  state: UniverseState,
  draft: UniverseDraftState,
  slot: UniverseDraftOrderSlot,
  prospect: UniverseProspect,
  scoutedOverall: number,
): UniverseDraftPickResult {
  const team = state.teams.find((entry) => entry.teamId === slot.teamId);
  return {
    pickId: slot.pickId,
    pickNumber: slot.pickNumber,
    round: slot.round,
    teamId: slot.teamId,
    teamName: team?.displayName ?? slot.teamId,
    prospectId: prospect.prospectId,
    prospectName: prospect.displayName,
    primaryPosition: prospect.primaryPosition,
    age: prospect.age,
    scoutedOverall: clamp(Math.round(scoutedOverall), 40, 99),
    trueOverall: prospect.trueOverall,
    ...(prospect.historicalPlayerId === undefined ? {} : { historicalPlayerId: prospect.historicalPlayerId }),
  };
}

function graduateProspect(
  state: UniverseState,
  draft: UniverseDraftState,
  pick: UniverseDraftPickResult,
  prospect: UniverseProspect,
): UniversePlayer {
  const playerId = (prospect.historicalPlayerId ?? prospect.prospectId) as PlayerId;
  const teamId = pick.teamId;
  const nextSeasonKey = seasonKeyForYear(draft.draftYear);
  const playable = [...new Set([prospect.primaryPosition, ...prospect.playablePositions])].sort();
  const careerSeed = universeProgressionCareerSeed(state.runSeed, playerId);
  const rookieScaleSalary = rookieScaleDollarsForPick(pick.pickNumber, draft.draftYear, state.header.startedSeasonYear);
  const rookieRaisePercent = 5;
  return {
    playerId,
    playerVersionId: makePlayerVersionId(playerId, teamId, 'hot-seat', nextSeasonKey),
    displayName: prospect.displayName,
    teamId,
    age: prospect.age,
    positions: {
      primary: prospect.primaryPosition,
      secondary: playable.filter((position) => position !== prospect.primaryPosition).slice(0, 4),
      playable,
    },
    heightInches: prospect.heightInches,
    weightLbs: prospect.weightLbs,
    summaryRatings: prospect.summaryRatings,
    detailedRatings: prospect.detailedRatings,
    // Legacy-class graduates keep their pre-audit attributes unversioned
    // here; _completeDraft recalibrates them onto the current model (to
    // the overall the legacy board displayed) immediately after creation.
    ...(draft.classVersion === UNIVERSE_DRAFT_CLASS_VERSION_LEGACY ? {} : { ratingModelVersion: UNIVERSE_PLAYER_RATING_MODEL_VERSION }),
    // Historical identities drafted out of a historical class are
    // draft-generated attributes, not catalog imports: recalibratable
    // when they were built on the legacy scale, preserved when current.
    ratingProvenance: prospect.historicalPlayerId === undefined ? 'generated' : 'historical-draft',
    tendencies: prospect.tendencies,
    stamina: prospect.stamina,
    durability: prospect.durability,
    isRookie: true,
    draftYear: draft.draftYear,
    trajectory:
      prospect.hiddenArc === undefined
        ? assignProgressionTrajectory(careerSeed, playerId)
        : progressionTrajectoryForArc(prospect.hiddenArc),
    peakOverall: prospect.trueOverall,
    potentialOverall: clamp(Math.max(prospect.trueCeilingOverall, prospect.trueOverall), 0, 99),
    starPatience:
      prospect.identity?.characterTier === 'leader'
        ? 80
        : prospect.identity?.characterTier === 'professional'
          ? 74
          : prospect.identity?.characterTier === 'volatile' || prospect.identity?.characterTier === 'immature'
            ? 58
            : 70,
    ...(prospect.identity === undefined ? {} : { identity: prospect.identity }),
    ...(prospect.hometown === undefined ? {} : { hometown: prospect.hometown }),
    ...(prospect.country === undefined ? {} : { country: prospect.country }),
    ...(prospect.nickname === undefined ? {} : { nickname: prospect.nickname }),
    ...(prospect.appearance === undefined ? {} : { appearance: prospect.appearance }),
    ...(prospect.offensiveRole === undefined ? {} : { offensiveRole: prospect.offensiveRole }),
    ...(prospect.defensiveRole === undefined ? {} : { defensiveRole: prospect.defensiveRole }),
    ...(prospect.ruleBreaker === undefined ? {} : { ruleBreaker: prospect.ruleBreaker }),
    ...(prospect.flaw === undefined ? {} : { flaw: prospect.flaw }),
    rosterSlot: 'standard',
    contract: {
      salaryDollars: rookieScaleSalary,
      yearsRemaining: 4,
      optionType: 'team',
      rookieScale: true,
      birdRights: false,
      contractType: 'rookie-scale',
      signedSeasonKey: nextSeasonKey,
      salaryScheduleDollars: contractYearlySalariesFor(rookieScaleSalary, 4, rookieRaisePercent),
      annualRaisePercent: rookieRaisePercent,
      rookieScalePick: pick.pickNumber,
    },
  };
}

export function _completeDraft(state: UniverseState, draft: UniverseDraftState, historicalCatalog?: UniverseHistoricalCatalog): void {
  if (draft.completed) return;
  const hasHistoricalPicks = draft.picks.some((pick) => pick.historicalPlayerId !== undefined);
  if (hasHistoricalPicks && historicalCatalog === undefined) {
    throw new Error('hot seat draft: historicalCatalog is required to graduate historical prospects');
  }
  const prospects = generateUniverseProspects(state, draft.draftYear, draft.classSeed, historicalCatalog);
  draft.completed = true;
  // Freeze the UDFA pool before graduation/roster trims move players
  // around, so the pool the user sees after the draft never reshuffles.
  _freezeUniverseUdfaPool(state, historicalCatalog);
  const byId = new Map(prospects.map((prospect) => [prospect.prospectId, prospect]));
  for (const pick of draft.picks) {
    const prospect = byId.get(pick.prospectId);
    if (prospect === undefined) continue;
    const playerId = (prospect.historicalPlayerId ?? prospect.prospectId) as PlayerId;
    const existing = state.players.find((player) => player.playerId === pick.prospectId || player.playerId === playerId);
    if (existing !== undefined) continue;
    // No-op for stamped graduates; recalibrates legacy-class graduates
    // (and stamps their provenance) so no rostered player stays on the
    // old attribute scale after draft night.
    const graduate = migrateUniversePlayerRatingModel(graduateProspect(state, draft, pick, prospect));
    recordUniverseCareerEvent(
      state,
      graduate,
      'drafted',
      graduate.teamId,
      `Drafted #${String(pick.pickNumber)} by ${state.teams.find((team) => team.teamId === graduate.teamId)?.displayName ?? graduate.teamId}`,
    );
    state.players.push(graduate);
  }
  const usedPickIds = new Set(draft.order.map((slot) => slot.pickId));
  state.draftAssets = state.draftAssets.filter((asset) => {
    if (asset.kind === 'pick') return !usedPickIds.has(asset.pickId);
    return asset.draftYear > draft.draftYear;
  });
  const protectedPlayerIds = new Set(rebuildRushProtectedPlayers(state).map((entry) => entry.playerId));
  for (const team of state.teams) {
    for (;;) {
      const roster = state.players
        .filter((player) => player.teamId === team.teamId && rosterSlotOf(player) !== 'two-way')
        .sort(
          (left, right) =>
            left.summaryRatings.overallRating - right.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
        );
      if (roster.length <= UNIVERSE_MAX_ROSTER_SIZE) break;
      const cut = roster.find(
        (player) =>
          !protectedPlayerIds.has(player.playerId as string) &&
          (team.teamId !== state.userTeamId || rebuildRushWaiverRestrictionRejection(state, player.playerId) === null),
      );
      if (cut === undefined) break;
      addPlayerToFreeAgentPool(state, cut);
    }
  }
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  // The completed draft's freeze is spent: drop its record and assess
  // the next unconsumed year's projection against the final rosters.
  syncSecondApronPickFreezes(state);
}
