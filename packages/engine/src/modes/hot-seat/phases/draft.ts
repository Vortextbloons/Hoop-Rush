import {
  HOT_SEAT_DRAFT_WORKOUT_LIMIT,
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  HOT_SEAT_SUMMER_LEAGUE_INVITE_LIMIT,
  HOT_SEAT_TWO_WAY_MAX,
  HOT_SEAT_UDFA_POOL_SIZE,
  HOT_SEAT_UDFA_SIGN_LIMIT,
  OFFSEASON_CAP_BASE_SEASON_YEAR,
  PORTRAIT_REGION_BUCKETS,
  hotSeatDraftStateSchema,
  portraitDeckStateSchema,
  hotSeatLotteryResultSchema,
  hotSeatLotteryRevealViewSchema,
  playerVersionId as makePlayerVersionId,
  type DraftOrderSlot,
  type DraftProspect,
  type DraftTeam,
  type FranchiseId,
  type GmPersonality,
  type HotSeatDraftOrderSlot,
  type HotSeatDraftPickResult,
  type HotSeatDraftState,
  type HotSeatLotteryResult,
  type HotSeatLotteryRevealView,
  type HotSeatPlayer,
  type HotSeatProspect,
  type HotSeatScoutReport,
  type HotSeatState,
  type HotSeatSummerLeagueLine,
  type PlayerId,
  type PortraitDeckState,
  type PortraitDealRecord,
  type ProspectPortraitDescriptor,
  type ScoutedProspect,
  type TradeGmPersonality,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { createRng } from '../../../sim/rng.ts';
import {
  lotteryOddsPctForSlot,
  pickProtectionTriggered,
  runAutoDraft,
  scoutProspect,
} from '../../../draft-lab/index.ts';
import { assignProgressionTrajectory } from '../../../progression/index.ts';
import {
  contractYearlySalariesFor,
  offseasonApronPenaltyForPayroll,
  rookieScaleDollarsForPick,
} from '../../../offseason/index.ts';
import { ensureHotSeatAwardsLocks } from '../awards.ts';
import {
  computeHotSeatStandings,
  playoffTeamsPerConferenceFor,
  toTradeLeagueIndex,
} from '../projections.ts';
import {
  hotSeatAutoDraftSeed,
  hotSeatDraftClassSeed,
  hotSeatLedgerEntryId,
  hotSeatLotterySeed,
  hotSeatProgressionCareerSeed,
  hotSeatProspectProfileSeed,
  hotSeatScoutingSeed,
} from '../seeds.ts';
import { evaluateTradeProposal } from '../../../trade/gm.ts';
import { validateTrade } from '../../../trade/legality.ts';
import {
  createHotSeatProspect,
  createHotSeatUdfaProspects,
  hotSeatProspectCount,
} from '../player-factory.ts';
import {
  activeFrozenFirstRoundPicks,
  hotSeatHardCapViolationMessage,
  hotSeatTeamPayrollDollars,
  syncSecondApronPickFreezes,
} from '../hard-cap.ts';
import { buildProspectIdentity, scoutReportFor } from '../prospect-identity.ts';
import {
  addPlayerToFreeAgentPool,
  deadMoneyDueThisSeason,
  hotSeatTwoWaySalaryDollarsForSeason,
  hotSeatVeteranMinimumDollarsForSeason,
  rosterCountsForTeam,
  rosterSlotOf,
  twoWayEligibilityReason,
} from '../roster.ts';
import { createMockPortraitDeckManifest } from '../../../prospect-gen/mock-deck.ts';
import {
  dealClassPortraits,
  lotteryPickCountFor,
  retirePortraitDealsBeforeYear,
  type PortraitDealCandidate,
} from '../../../prospect-gen/portrait-deck.ts';
import { buildHistoricalDraftClass, historicalDraftYearOf } from '../scenarios/draft-class.ts';
import type { HotSeatHistoricalCatalog } from '../scenarios/types.ts';
import { clamp, compareIds, seasonKeyForYear } from '../util.ts';

function mapGmPersonality(personality: TradeGmPersonality): GmPersonality {
  switch (personality) {
    case 'tank-commander':
      return 'youth-movement';
    case 'win-now-desperate':
      return 'win-now';
    case 'analytics-lab':
      return 'balanced';
    case 'chaos-gm':
      return 'chaos';
    case 'balanced':
      return 'balanced';
  }
}

function weightedDraw<T>(
  items: readonly T[],
  weights: readonly number[],
  rng: ReturnType<typeof createRng>,
): T {
  let total = 0;
  for (const weight of weights) total += weight;
  let roll = rng.next() * total;
  for (let index = 0; index < items.length; index += 1) {
    const weight = weights[index] ?? 0;
    if (roll < weight) {
      const item = items[index];
      if (item !== undefined) return item;
    }
    roll -= weight;
  }
  const last = items[items.length - 1];
  if (last === undefined) throw new Error('hot seat lottery: empty pool');
  return last;
}

interface ResolvedFirstRoundSlot {
  finalPick: number;
  originalTeamId: FranchiseId;
  ownerTeamId: FranchiseId;
}

interface FirstRoundResolution {
  readonly slots: ResolvedFirstRoundSlot[];
  readonly ownersByOriginal: ReadonlyMap<string, FranchiseId>;
  readonly conveyances: HotSeatLotteryResult['conveyances'];
}

/**
 * Resolve first-round ownership over the full league order (lottery picks
 * first, then the remaining teams in inverse-record order). Pick
 * conveyances and protections settle first; swap rights then exchange
 * slots only when the holder still owns its own pick, the counterparty
 * still owns the target pick, the target is better, and neither slot has
 * already been swapped. That keeps every original pick assigned exactly
 * once and stops a pick already conveyed to a third team from also being
 * promised to a swap holder.
 */
function resolveFirstRoundOwners(
  state: HotSeatState,
  fullOrder: readonly FranchiseId[],
  draftYear: number,
): FirstRoundResolution {
  const nameOf = (teamId: string): string =>
    state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
  const slots: ResolvedFirstRoundSlot[] = fullOrder.map((originalTeamId, index) => ({
    finalPick: index + 1,
    originalTeamId,
    ownerTeamId: originalTeamId,
  }));
  const slotByOriginal = new Map<string, ResolvedFirstRoundSlot>(
    slots.map((slot) => [slot.originalTeamId as string, slot]),
  );
  const conveyances: HotSeatLotteryResult['conveyances'] = [];
  const consumedPickIds = new Set<string>();
  for (const slot of slots) {
    const asset = state.draftAssets.find(
      (entry) =>
        entry.kind === 'pick' &&
        entry.draftYear === draftYear &&
        entry.round === 1 &&
        entry.originalTeamId === slot.originalTeamId &&
        !consumedPickIds.has(entry.pickId),
    );
    if (asset === undefined) continue;
    consumedPickIds.add(asset.pickId);
    if (asset.ownerTeamId === slot.originalTeamId) continue;
    if (pickProtectionTriggered(asset.protection, slot.finalPick)) {
      slot.ownerTeamId = slot.originalTeamId;
      conveyances.push({
        pickId: asset.pickId,
        finalPick: slot.finalPick,
        originalTeamId: slot.originalTeamId,
        holderTeamId: asset.ownerTeamId,
        outcome: 'protected-retained',
        note: `Pick #${String(slot.finalPick)} retained by ${nameOf(slot.originalTeamId)}; ${asset.protection} protection triggered.`,
      });
    } else {
      slot.ownerTeamId = asset.ownerTeamId;
      conveyances.push({
        pickId: asset.pickId,
        finalPick: slot.finalPick,
        originalTeamId: slot.originalTeamId,
        holderTeamId: asset.ownerTeamId,
        outcome: 'conveyed',
        note: `Pick #${String(slot.finalPick)} conveys to ${nameOf(asset.ownerTeamId)}.`,
      });
    }
  }
  const swappedOriginals = new Set<string>();
  for (const swap of state.draftAssets) {
    if (swap.kind !== 'swap' || swap.draftYear !== draftYear || swap.round !== 1) continue;
    const holderSlot = slotByOriginal.get(swap.ownerTeamId);
    const counterSlot = slotByOriginal.get(swap.counterpartyTeamId);
    if (holderSlot === undefined || counterSlot === undefined) continue;
    if (holderSlot.originalTeamId === counterSlot.originalTeamId) continue;
    if (
      swappedOriginals.has(holderSlot.originalTeamId) ||
      swappedOriginals.has(counterSlot.originalTeamId)
    ) {
      continue;
    }
    if (holderSlot.ownerTeamId !== swap.ownerTeamId) continue;
    if (counterSlot.ownerTeamId !== swap.counterpartyTeamId) continue;
    if (counterSlot.finalPick >= holderSlot.finalPick) continue;
    const holderOwner = holderSlot.ownerTeamId;
    holderSlot.ownerTeamId = counterSlot.ownerTeamId;
    counterSlot.ownerTeamId = holderOwner;
    swappedOriginals.add(holderSlot.originalTeamId);
    swappedOriginals.add(counterSlot.originalTeamId);
    conveyances.push({
      pickId: swap.pickId,
      finalPick: counterSlot.finalPick,
      originalTeamId: counterSlot.originalTeamId,
      holderTeamId: swap.ownerTeamId,
      outcome: 'swapped',
      note: `Swap exercised: ${nameOf(swap.ownerTeamId)} takes Pick #${String(counterSlot.finalPick)}.`,
    });
  }
  return {
    slots,
    ownersByOriginal: new Map(
      slots.map((slot) => [slot.originalTeamId as string, slot.ownerTeamId]),
    ),
    conveyances,
  };
}

interface LotteryBuild {
  readonly lottery: HotSeatLotteryResult;
  readonly fullOrder: FranchiseId[];
  readonly ownersByOriginal: ReadonlyMap<string, FranchiseId>;
}

function buildLottery(state: HotSeatState): LotteryBuild {
  const qualifiedPerConference = playoffTeamsPerConferenceFor(state.teams);
  const standings = computeHotSeatStandings(state, qualifiedPerConference);
  const allRows = [...standings.east, ...standings.west];
  const lotteryRows = allRows
    .filter((row) => !row.qualified)
    .sort(
      (left, right) =>
        left.winPct - right.winPct ||
        left.pointDifferential - right.pointDifferential ||
        left.pointsFor - right.pointsFor ||
        compareIds(left.teamId, right.teamId),
    );
  if (lotteryRows.length === 0 || lotteryRows.length > 14) {
    throw new Error(`hot seat lottery: unsupported lottery size ${String(lotteryRows.length)}`);
  }
  const entries = lotteryRows.map((row, index) => ({
    finalPick: 0,
    preLotterySlot: index + 1,
    teamId: row.teamId,
    displayName: row.displayName.slice(0, 64),
    oddsPct: lotteryOddsPctForSlot(Math.min(index + 1, 14)),
    movement: 0,
  }));
  const rng = createRng(hotSeatLotterySeed(state.runSeed, state.seasonYear + 1));
  const remaining = [...entries].sort((left, right) => left.preLotterySlot - right.preLotterySlot);
  const top: typeof entries = [];
  const drawCount = Math.min(4, remaining.length);
  while (top.length < drawCount) {
    const weights = remaining.map((entry) =>
      lotteryOddsPctForSlot(Math.min(entry.preLotterySlot, 14)),
    );
    const winner = weightedDraw(remaining, weights, rng);
    top.push(winner);
    remaining.splice(remaining.indexOf(winner), 1);
  }
  const finalOrder = [...top, ...remaining];
  const reveal = finalOrder.map((entry, index) => {
    const finalPick = index + 1;
    return {
      finalPick,
      preLotterySlot: entry.preLotterySlot,
      teamId: entry.teamId,
      displayName: entry.displayName,
      oddsPct: lotteryOddsPctForSlot(Math.min(entry.preLotterySlot, 14)),
      movement: entry.preLotterySlot - finalPick,
    };
  });
  const draftYear = state.seasonYear + 1;
  const lotterySet = new Set<string>(reveal.map((entry) => entry.teamId));
  const nonLotteryOrder = allRows
    .filter((row) => !lotterySet.has(row.teamId))
    .sort(
      (left, right) =>
        left.winPct - right.winPct ||
        left.pointDifferential - right.pointDifferential ||
        left.pointsFor - right.pointsFor ||
        compareIds(left.teamId, right.teamId),
    )
    .map((row) => row.teamId as FranchiseId);
  const fullOrder: FranchiseId[] = [
    ...finalOrder.map((entry) => entry.teamId as FranchiseId),
    ...nonLotteryOrder,
  ];
  if (fullOrder.length !== state.teams.length) {
    throw new Error('hot seat draft: draft order does not cover every team');
  }
  const resolution = resolveFirstRoundOwners(state, fullOrder, draftYear);
  const resolved: HotSeatLotteryResult['resolvedPicks'] = resolution.slots
    .filter((slot) => lotterySet.has(slot.originalTeamId))
    .map((slot) => ({
      finalPick: slot.finalPick,
      originalTeamId: slot.originalTeamId,
      ownerTeamId: slot.ownerTeamId,
    }))
    .sort((left, right) => left.finalPick - right.finalPick);
  const conveyances = resolution.conveyances.filter((entry) => entry.finalPick <= 14);
  const lottery = hotSeatLotteryResultSchema.parse({
    reveal,
    conveyances,
    resolvedPicks: resolved,
  });
  return { lottery, fullOrder, ownersByOriginal: resolution.ownersByOriginal };
}

function historicalIdentityByProspectName(
  catalog: HotSeatHistoricalCatalog,
  draftYear: number,
  excludedPlayerIds: ReadonlySet<string>,
): Map<string, string[]> {
  // Catalog seasons are era snapshots, not a full year-by-year archive:
  // classes between snapshots (e.g. 2018-2022, present only as members of
  // 2023-24 rosters) must still resolve their real player ids. Scan every
  // season, deduped by player, instead of only the draft year's own season.
  const seen = new Set<string>();
  const players: {
    readonly playerId: string;
    readonly displayName: string;
    readonly draftPick: number | null;
    readonly overall: number;
  }[] = [];
  for (const season of catalog.seasons) {
    for (const team of season.teams) {
      for (const player of team.roster) {
        if (excludedPlayerIds.has(player.playerId) || seen.has(player.playerId)) continue;
        if (historicalDraftYearOf(player) !== draftYear) continue;
        seen.add(player.playerId);
        players.push({
          playerId: player.playerId,
          displayName: player.displayName,
          draftPick: player.draftPick ?? null,
          overall: player.summaryRatings.overallRating,
        });
      }
    }
  }
  players.sort(
    (left, right) =>
      (left.draftPick ?? 999) - (right.draftPick ?? 999) ||
      right.overall - left.overall ||
      compareIds(left.playerId, right.playerId),
  );
  const byName = new Map<string, string[]>();
  for (const player of players) {
    const list = byName.get(player.displayName) ?? [];
    list.push(player.playerId);
    byName.set(player.displayName, list);
  }
  return byName;
}

/**
 * Dealt portraits for synthetic Hot Seat prospects.
 *
 * Classes are regenerated deterministically on every board read, so dealing
 * is derived the same way identities and scout reports are: the dealer runs
 * over the synthetic tail with a deck state reconstructed from the portraits
 * already carried by signed players. Unsigned prospects from earlier classes
 * leave the UI with their class, so excluding them from the reconstruction
 * only risks reusing a face nobody active is showing. Historical prospects
 * never enter the deal — they resolve real photos via `historicalPlayerId`.
 * Deal years clamp into the portrait schema's 1990..2049 window (historical
 * Hot Seat sorts predate it); intra-class uniqueness is unaffected.
 */
const PORTRAIT_HERITAGE_WEIGHTS: readonly number[] = [145, 41, 34, 31, 35, 8, 6];

function portraitDealYear(draftYear: number): number {
  return Math.min(2049, Math.max(1990, draftYear));
}

function deckStateFromSignedPlayers(
  state: HotSeatState,
  excludeDraftYear?: number,
): PortraitDeckState {
  const deals: PortraitDealRecord[] = [];
  for (const player of [...state.players, ...state.freeAgentPlayers]) {
    // This class's own graduates (drafted or signed UDFAs) were dealt in the
    // same dealer run the board regenerates from; counting them here would
    // reshuffle the remaining prospects' portraits after every signing.
    if (player.draftYear === excludeDraftYear) continue;
    const portrait = player.portrait;
    if (portrait === undefined || player.draftYear === null) continue;
    const classYear = portraitDealYear(player.draftYear);
    const ageAtDraft = clamp(player.age - Math.max(0, state.seasonYear - player.draftYear), 18, 30);
    const retireAge = 35;
    deals.push({
      portraitId: portrait.portraitId,
      prospectId: player.playerId,
      classYear,
      pickRank: 30,
      lotteryPick: false,
      division: 'div-0',
      projectedStarter: false,
      familyPoolTag: portrait.familyPoolTag,
      ageAtDraft,
      retireAge,
      retireAtYear: classYear + Math.max(1, retireAge - ageAtDraft),
      retiredYear: null,
      fallbackReasons: [],
    });
  }
  return portraitDeckStateSchema.parse({ cooldownYears: 22, deals });
}

function withDealtPortraits(
  state: HotSeatState,
  draftYear: number,
  prospects: readonly HotSeatProspect[],
  rankOffset = 0,
): HotSeatProspect[] {
  if (prospects.length === 0) return [...prospects];
  let dealt: ReadonlyMap<string, ProspectPortraitDescriptor>;
  try {
    const classSeed = hotSeatDraftClassSeed(state.runSeed, draftYear);
    const lotteryCount = lotteryPickCountFor(rankOffset + prospects.length);
    const candidates: PortraitDealCandidate[] = [];
    prospects.forEach((prospect, index) => {
      if (prospect.historicalPlayerId !== undefined) return;
      const rank = rankOffset + index + 1;
      const heritageRng = createRng(`${classSeed}:portrait-heritage:${prospect.prospectId}`);
      candidates.push({
        prospectId: prospect.prospectId,
        pickRank: rank,
        classYear: portraitDealYear(draftYear),
        lotteryPick: rank <= lotteryCount,
        age: prospect.age,
        primaryPosition: prospect.primaryPosition,
        heightInches: prospect.heightInches ?? 78,
        heritageBucket: heritageRng.weightedPick(
          PORTRAIT_REGION_BUCKETS,
          PORTRAIT_HERITAGE_WEIGHTS,
        ),
        isUnicorn: false,
        division: `div-${String((rank - 1) % 6)}`,
        projectedStarter: rank <= 5,
        retireAge: 35,
        bloodlineParentFamily: null,
        compArchetype: prospect.compArchetype,
        tendencies: prospect.tendencies,
      });
    });
    if (candidates.length === 0) return [...prospects];
    dealt = dealClassPortraits({
      seed: `${String(state.runSeed)}:portraits`,
      manifest: createMockPortraitDeckManifest(),
      state: retirePortraitDealsBeforeYear(
        deckStateFromSignedPlayers(state, draftYear),
        portraitDealYear(draftYear),
      ),
      candidates,
    }).descriptors;
  } catch {
    // Portraits are presentation only — a board must never fail because the
    // deck could not deal. Prospects fall back to monogram wells.
    return [...prospects];
  }
  if (dealt.size === 0) return [...prospects];
  return prospects.map((prospect) => {
    const portrait = dealt.get(prospect.prospectId);
    return portrait === undefined ? prospect : { ...prospect, portrait };
  });
}

export function generateHotSeatProspects(
  state: HotSeatState,
  draftYear: number,
  classSeed = hotSeatDraftClassSeed(state.runSeed, draftYear),
  historicalCatalog?: HotSeatHistoricalCatalog,
): HotSeatProspect[] {
  if (historicalCatalog !== undefined) {
    const excluded = new Set<string>(state.players.map((player) => player.playerId as string));
    const historical = buildHistoricalDraftClass({
      catalog: historicalCatalog,
      draftYear,
      runSeed: state.runSeed,
      excludePlayerIds: excluded,
    });
    const identityByName = historicalIdentityByProspectName(historicalCatalog, draftYear, excluded);
    const consumed = new Map<string, number>();
    const prospects = historical.prospects.map((prospect, index) => {
      if (index >= historical.realCount) return prospect;
      const ids = identityByName.get(prospect.displayName);
      if (ids === undefined) return prospect;
      const offset = consumed.get(prospect.displayName) ?? 0;
      consumed.set(prospect.displayName, offset + 1);
      const historicalPlayerId = ids[offset] ?? ids[0];
      return historicalPlayerId === undefined ? prospect : { ...prospect, historicalPlayerId };
    });
    return withDealtPortraits(state, draftYear, prospects);
  }
  return withDealtPortraits(
    state,
    draftYear,
    Array.from({ length: hotSeatProspectCount() }, (_, index) =>
      createHotSeatProspect({
        draftYear,
        index,
        classSeed,
        profileSeed: hotSeatProspectProfileSeed(state.runSeed, draftYear, String(index)),
      }),
    ),
  );
}

function prospectToDraftProspect(prospect: HotSeatProspect): DraftProspect {
  return {
    prospectId: prospect.prospectId,
    displayName: prospect.displayName,
    primaryPosition: prospect.primaryPosition,
    playablePositions: prospect.playablePositions,
    age: prospect.age,
    trueOverall: prospect.trueOverall,
    trueFloorOverall: prospect.trueFloorOverall,
    trueCeilingOverall: prospect.trueCeilingOverall,
    skills: prospect.skills,
    compArchetype: prospect.compArchetype,
  };
}

function scoutingBoardOf(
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
        prospectToDraftProspect(prospect),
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
        prospectToDraftProspect(prospect),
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
  return scoutingBoardOf(state, draft, historicalCatalog);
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
  return withDealtPortraits(state, draft.draftYear, dealtPool, hotSeatProspectCount());
}

/**
 * Freeze the UDFA pool into the draft state (once). Drafts completed
 * before the snapshot existed build it on first freeze/signing, with
 * already-signed UDFAs excluded from collisions (see buildHotSeatUdfaPool).
 */
function freezeHotSeatUdfaPool(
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

function summerLeagueLineFor(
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

function buildDraftOrder(
  state: HotSeatState,
  resolution: LotteryBuild,
  draftYear: number,
): HotSeatDraftOrderSlot[] {
  const originalOrder: FranchiseId[] = resolution.fullOrder;
  if (originalOrder.length !== state.teams.length) {
    throw new Error('hot seat draft: draft order does not cover every team');
  }
  const resolvedOwner = resolution.ownersByOriginal;
  const order: HotSeatDraftOrderSlot[] = [];
  let pickNumber = 1;
  for (const round of [1, 2] as const) {
    for (const originalTeamId of originalOrder) {
      const asset = state.draftAssets.find(
        (entry) =>
          entry.kind === 'pick' &&
          entry.draftYear === draftYear &&
          entry.round === round &&
          entry.originalTeamId === originalTeamId,
      );
      const pickId =
        asset?.pickId ?? `pick-${originalTeamId}-${String(draftYear)}-r${String(round)}`;
      const owner: FranchiseId =
        round === 1
          ? (resolvedOwner.get(originalTeamId) ?? asset?.ownerTeamId ?? originalTeamId)
          : (asset?.ownerTeamId ?? originalTeamId);
      order.push({
        pickNumber,
        round,
        pickId,
        originalTeamId,
        teamId: owner,
      });
      pickNumber += 1;
    }
  }
  // Assess this season's freezes now and persist them: the bump below
  // and the draft-night trade freeze share this one assessed set, so a
  // payroll dip after the assessment cannot unfreeze the pick.
  syncSecondApronPickFreezes(state);
  const penalizedTeamIds = new Set<string>(
    activeFrozenFirstRoundPicks(state)
      .filter((entry) => entry.draftYear === draftYear)
      .map((entry) => entry.originalTeamId),
  );
  for (const team of state.teams) {
    const payrollDollars =
      state.players
        .filter((player) => player.teamId === team.teamId)
        .reduce((sum, player) => sum + player.contract.salaryDollars, 0) +
      deadMoneyDueThisSeason(state, team.teamId);
    const penalty = offseasonApronPenaltyForPayroll(
      payrollDollars,
      state.seasonYear,
      state.header.startedSeasonYear,
    );
    if (penalty.draftPickPenalty !== 'none') penalizedTeamIds.add(team.teamId);
  }
  if (penalizedTeamIds.size === 0) return order;
  const roundOne = order.filter((slot) => slot.round === 1);
  const roundTwo = order.filter((slot) => slot.round === 2);
  const cleanRoundOne = roundOne.filter((slot) => !penalizedTeamIds.has(slot.originalTeamId));
  const frozenRoundOne = roundOne.filter((slot) => penalizedTeamIds.has(slot.originalTeamId));
  return [...cleanRoundOne, ...frozenRoundOne, ...roundTwo].map((slot, index) => ({
    ...slot,
    pickNumber: index + 1,
  }));
}

export function startHotSeatDraft(state: HotSeatState): HotSeatDraftState {
  ensureHotSeatAwardsLocks(state);
  if (state.draft !== null && !state.draft.completed) return state.draft;
  const draftYear = state.seasonYear + 1;
  const resolution = buildLottery(state);
  const lottery = resolution.lottery;
  const order = buildDraftOrder(state, resolution, draftYear);
  const draft = hotSeatDraftStateSchema.parse({
    draftYear,
    classSeed: hotSeatDraftClassSeed(state.runSeed, draftYear),
    scoutingLevel: 'basic',
    lottery,
    order,
    picks: [],
    completed: false,
    lotteryRevealCount: 0,
    workoutProspectIds: [],
  });
  state.draft = draft;
  return draft;
}

export function ensureHotSeatDraftStarted(state: HotSeatState): HotSeatDraftState {
  ensureHotSeatAwardsLocks(state);
  if (state.draft === null) return startHotSeatDraft(state);
  return state.draft;
}

export function hotSeatLotteryRevealView(state: HotSeatState): HotSeatLotteryRevealView | null {
  const draft = state.draft;
  if (draft === null) return null;
  const revealCount = Math.min(draft.lotteryRevealCount, draft.lottery.reveal.length);
  const resolvedByOriginal = new Map(
    draft.lottery.resolvedPicks.map((pick) => [pick.originalTeamId as string, pick]),
  );
  const protectedByPick = new Map(
    draft.lottery.conveyances
      .filter((entry) => entry.outcome === 'protected-retained')
      .map((entry) => [entry.pickId, entry]),
  );
  const picks = draft.lottery.reveal.slice(0, revealCount).map((entry) => {
    const resolved = resolvedByOriginal.get(entry.teamId);
    const ownerTeamId = resolved?.ownerTeamId ?? entry.teamId;
    const protectedRetained = [...protectedByPick.values()].some(
      (conveyance) =>
        conveyance.finalPick === entry.finalPick && conveyance.originalTeamId === entry.teamId,
    );
    return {
      ...entry,
      ownerTeamId,
      protectedRetained,
    };
  });
  const conveyances = draft.lottery.conveyances.filter((entry) => entry.finalPick <= revealCount);
  const firstRoundObligations = state.draftAssets
    .filter((asset) => asset.draftYear === draft.draftYear && asset.round === 1)
    .sort((left, right) => compareIds(left.pickId, right.pickId))
    .map((asset) => ({
      pickId: asset.pickId,
      originalTeamId: asset.kind === 'pick' ? asset.originalTeamId : asset.ownerTeamId,
      ownerTeamId: asset.ownerTeamId,
      protection: asset.protection,
      kind: asset.kind,
      counterpartyTeamId: asset.kind === 'swap' ? asset.counterpartyTeamId : null,
    }));
  return hotSeatLotteryRevealViewSchema.parse({
    draftYear: draft.draftYear,
    revealCount,
    totalEntries: draft.lottery.reveal.length,
    fullyRevealed: revealCount >= draft.lottery.reveal.length,
    picks,
    conveyances,
    firstRoundObligations,
  });
}

export function revealHotSeatLottery(
  state: HotSeatState,
  entries: number,
): { revealed: number; total: number; fullyRevealed: boolean; newlyRevealed: number } {
  const draft = ensureHotSeatDraftStarted(state);
  const total = draft.lottery.reveal.length;
  if (draft.lotteryRevealCount >= total) {
    throw new Error('hot seat draft: the lottery is already fully revealed');
  }
  const requested = Math.max(1, Math.min(total - draft.lotteryRevealCount, Math.floor(entries)));
  const newlyRevealed = requested;
  draft.lotteryRevealCount += requested;
  return {
    revealed: draft.lotteryRevealCount,
    total,
    fullyRevealed: draft.lotteryRevealCount >= total,
    newlyRevealed,
  };
}

export function scoutHotSeatProspect(
  state: HotSeatState,
  prospectId: string,
  historicalCatalog?: HotSeatHistoricalCatalog,
): { workoutsUsed: number; workoutsRemaining: number } {
  const draft = ensureHotSeatDraftStarted(state);
  if (draft.completed) throw new Error('hot seat draft: the draft is already complete');
  if (draft.workoutProspectIds.includes(prospectId)) {
    throw new Error(`hot seat draft: prospect ${prospectId} already completed a workout`);
  }
  if (draft.workoutProspectIds.length >= HOT_SEAT_DRAFT_WORKOUT_LIMIT) {
    throw new Error(
      `hot seat draft: workout budget exhausted (${String(HOT_SEAT_DRAFT_WORKOUT_LIMIT)} prospects max)`,
    );
  }
  const { prospects } = scoutingBoardOf(state, draft, historicalCatalog);
  if (!prospects.some((prospect) => prospect.prospectId === prospectId)) {
    throw new Error(`hot seat draft: unknown prospect ${prospectId}`);
  }
  if (draft.picks.some((pick) => pick.prospectId === prospectId)) {
    throw new Error(`hot seat draft: prospect ${prospectId} is already drafted`);
  }
  draft.workoutProspectIds.push(prospectId);
  return {
    workoutsUsed: draft.workoutProspectIds.length,
    workoutsRemaining: HOT_SEAT_DRAFT_WORKOUT_LIMIT - draft.workoutProspectIds.length,
  };
}

function ledgerDraftPick(
  state: HotSeatState,
  draft: HotSeatDraftState,
  slot: HotSeatDraftOrderSlot,
  prospect: HotSeatProspect,
  scoutedOverall: number,
): void {
  if (slot.teamId !== state.userTeamId) return;
  const team = state.teams.find((entry) => entry.teamId === slot.teamId);
  const entryId = hotSeatLedgerEntryId(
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
    ...(prospect.historicalPlayerId === undefined
      ? {}
      : { historicalPlayerId: prospect.historicalPlayerId }),
    note: `Pick #${String(slot.pickNumber)} (R${String(slot.round)}): ${prospect.displayName} (${String(prospect.trueOverall)} OVR) to ${team?.displayName ?? slot.teamId}.`.slice(
      0,
      320,
    ),
  });
}

function makeDraftPickResult(
  state: HotSeatState,
  draft: HotSeatDraftState,
  slot: HotSeatDraftOrderSlot,
  prospect: HotSeatProspect,
  scoutedOverall: number,
): HotSeatDraftPickResult {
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
    ...(prospect.historicalPlayerId === undefined
      ? {}
      : { historicalPlayerId: prospect.historicalPlayerId }),
  };
}

function graduateProspect(
  state: HotSeatState,
  draft: HotSeatDraftState,
  pick: HotSeatDraftPickResult,
  prospect: HotSeatProspect,
): HotSeatPlayer {
  const playerId = (prospect.historicalPlayerId ?? prospect.prospectId) as PlayerId;
  const teamId = pick.teamId;
  const nextSeasonKey = seasonKeyForYear(draft.draftYear);
  const playable = [...new Set([prospect.primaryPosition, ...prospect.playablePositions])].sort();
  const careerSeed = hotSeatProgressionCareerSeed(state.runSeed, playerId);
  const rookieScaleSalary = rookieScaleDollarsForPick(
    pick.pickNumber,
    draft.draftYear,
    state.header.startedSeasonYear,
  );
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
    tendencies: prospect.tendencies,
    stamina: prospect.stamina,
    durability: prospect.durability,
    isRookie: true,
    draftYear: draft.draftYear,
    trajectory: assignProgressionTrajectory(careerSeed, playerId),
    peakOverall: prospect.trueOverall,
    potentialOverall: clamp(Math.max(prospect.trueCeilingOverall, prospect.trueOverall), 0, 99),
    starPatience:
      prospect.identity?.characterTier === 'leader'
        ? 80
        : prospect.identity?.characterTier === 'professional'
          ? 74
          : prospect.identity?.characterTier === 'volatile' ||
              prospect.identity?.characterTier === 'immature'
            ? 58
            : 70,
    ...(prospect.identity === undefined ? {} : { identity: prospect.identity }),
    ...(prospect.portrait === undefined ? {} : { portrait: prospect.portrait }),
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

function completeDraft(
  state: HotSeatState,
  draft: HotSeatDraftState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): void {
  if (draft.completed) return;
  const hasHistoricalPicks = draft.picks.some((pick) => pick.historicalPlayerId !== undefined);
  if (hasHistoricalPicks && historicalCatalog === undefined) {
    throw new Error(
      'hot seat draft: historicalCatalog is required to graduate historical prospects',
    );
  }
  const prospects = generateHotSeatProspects(
    state,
    draft.draftYear,
    draft.classSeed,
    historicalCatalog,
  );
  draft.completed = true;
  // Freeze the UDFA pool before graduation/roster trims move players
  // around, so the pool the user sees after the draft never reshuffles.
  freezeHotSeatUdfaPool(state, historicalCatalog);
  const byId = new Map(prospects.map((prospect) => [prospect.prospectId, prospect]));
  for (const pick of draft.picks) {
    const prospect = byId.get(pick.prospectId);
    if (prospect === undefined) continue;
    const playerId = (prospect.historicalPlayerId ?? prospect.prospectId) as PlayerId;
    const existing = state.players.find(
      (player) => player.playerId === pick.prospectId || player.playerId === playerId,
    );
    if (existing !== undefined) continue;
    state.players.push(graduateProspect(state, draft, pick, prospect));
  }
  const usedPickIds = new Set(draft.order.map((slot) => slot.pickId));
  state.draftAssets = state.draftAssets.filter((asset) => {
    if (asset.kind === 'pick') return !usedPickIds.has(asset.pickId);
    return asset.draftYear > draft.draftYear;
  });
  for (const team of state.teams) {
    for (;;) {
      const roster = state.players
        .filter((player) => player.teamId === team.teamId && rosterSlotOf(player) !== 'two-way')
        .sort(
          (left, right) =>
            left.summaryRatings.overallRating - right.summaryRatings.overallRating ||
            compareIds(left.playerId, right.playerId),
        );
      if (roster.length <= HOT_SEAT_MAX_ROSTER_SIZE) break;
      const cut = roster[0];
      if (cut === undefined) break;
      addPlayerToFreeAgentPool(state, cut);
    }
  }
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  // The completed draft's freeze is spent: drop its record and assess
  // the next unconsumed year's projection against the final rosters.
  syncSecondApronPickFreezes(state);
}

function draftTeamsForState(state: HotSeatState, draft: HotSeatDraftState): DraftTeam[] {
  const draftedPositionsByTeam = new Map<string, string[]>();
  for (const pick of draft.picks) {
    const list = draftedPositionsByTeam.get(pick.teamId) ?? [];
    list.push(pick.primaryPosition);
    draftedPositionsByTeam.set(pick.teamId, list);
  }
  return state.teams
    .map((team) => {
      const roster = state.players.filter((player) => player.teamId === team.teamId);
      const rosterPositions = [
        ...roster.map((player) => player.positions.primary),
        ...(draftedPositionsByTeam.get(team.teamId) ?? []),
      ].slice(0, 20);
      return {
        teamId: team.teamId,
        displayName: team.displayName.slice(0, 64),
        gmPersonality: mapGmPersonality(team.gmPersonality),
        rosterPositions: rosterPositions as DraftTeam['rosterPositions'],
        hasFranchiseCenter: roster.some((player) => player.positions.playable.includes('C')),
      };
    })
    .sort((left, right) => compareIds(left.teamId, right.teamId));
}

function advanceDraftWithAutoPicks(
  state: HotSeatState,
  draft: HotSeatDraftState,
  slotsToRun: readonly HotSeatDraftOrderSlot[],
  historicalCatalog?: HotSeatHistoricalCatalog,
): number {
  if (slotsToRun.length === 0) return 0;
  const { prospects, scouted } = scoutingBoardOf(state, draft, historicalCatalog);
  const prospectById = new Map(prospects.map((prospect) => [prospect.prospectId, prospect]));
  const scoutedById = new Map(scouted.map((prospect) => [prospect.prospectId, prospect]));
  const pickedIds = new Set(draft.picks.map((pick) => pick.prospectId));
  const remainingScouted = scouted.filter((prospect) => !pickedIds.has(prospect.prospectId));
  const order: DraftOrderSlot[] = slotsToRun.map((slot) => ({
    pickNumber: slot.pickNumber,
    round: slot.round,
    teamId: slot.teamId,
  }));
  const picks = runAutoDraft({
    order,
    board: remainingScouted,
    teams: draftTeamsForState(state, draft),
    seed: hotSeatAutoDraftSeed(state.runSeed, draft.draftYear),
  });
  let picksMade = 0;
  for (const autoPick of picks) {
    const slot = draft.order.find((entry) => entry.pickNumber === autoPick.pickNumber);
    if (slot === undefined)
      throw new Error(`hot seat draft: missing slot ${String(autoPick.pickNumber)}`);
    const prospect = prospectById.get(autoPick.prospectId);
    if (prospect === undefined) {
      throw new Error(`hot seat draft: unknown prospect ${autoPick.prospectId}`);
    }
    const scoutedProspect = scoutedById.get(prospect.prospectId);
    const result = makeDraftPickResult(
      state,
      draft,
      slot,
      prospect,
      scoutedProspect?.scoutedOverall ?? autoPick.scoutedOverall,
    );
    draft.picks.push(result);
    ledgerDraftPick(state, draft, slot, prospect, result.scoutedOverall);
    picksMade += 1;
  }
  draft.picks.sort((left, right) => left.pickNumber - right.pickNumber);
  if (draft.picks.length >= draft.order.length) {
    completeDraft(state, draft, historicalCatalog);
  }
  return picksMade;
}

export function simulateHotSeatDraftPicks(
  state: HotSeatState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): { picksMade: number; completed: boolean; userOnClock: boolean } {
  const draft = ensureHotSeatDraftStarted(state);
  if (draft.completed) return { picksMade: 0, completed: true, userOnClock: false };
  if (draft.lotteryRevealCount < draft.lottery.reveal.length) {
    throw new Error('hot seat draft: reveal the full lottery before drafting');
  }
  let picksMade = 0;
  const isComplete = (): boolean => draft.completed;
  for (let guard = 0; guard < 120; guard += 1) {
    if (isComplete()) break;
    const remaining = draft.order.slice(draft.picks.length);
    const next = remaining[0];
    if (next === undefined) break;
    if (next.teamId === state.userTeamId) break;
    const aiSlots: HotSeatDraftOrderSlot[] = [];
    for (const slot of remaining) {
      if (slot.teamId === state.userTeamId) break;
      aiSlots.push(slot);
    }
    if (aiSlots.length === 0) break;
    picksMade += advanceDraftWithAutoPicks(state, draft, aiSlots, historicalCatalog);
  }
  return {
    picksMade,
    completed: draft.completed,
    userOnClock: !isComplete() && draft.order[draft.picks.length]?.teamId === state.userTeamId,
  };
}

export function runHotSeatDraft(
  state: HotSeatState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): {
  picksMade: number;
  completed: boolean;
} {
  const draft = ensureHotSeatDraftStarted(state);
  if (draft.completed) return { picksMade: 0, completed: true };
  draft.lotteryRevealCount = draft.lottery.reveal.length;
  const remainingOrder = draft.order.slice(draft.picks.length);
  if (remainingOrder.length === 0) {
    completeDraft(state, draft, historicalCatalog);
    return { picksMade: 0, completed: true };
  }
  const picksMade = advanceDraftWithAutoPicks(state, draft, remainingOrder, historicalCatalog);
  return { picksMade, completed: draft.completed };
}

export function makeHotSeatDraftPick(
  state: HotSeatState,
  prospectId: string,
  historicalCatalog?: HotSeatHistoricalCatalog,
): { result: HotSeatDraftPickResult; completed: boolean } {
  const draft = ensureHotSeatDraftStarted(state);
  if (draft.completed) throw new Error('hot seat draft: the draft is already complete');
  const slot = draft.order[draft.picks.length];
  if (slot === undefined) throw new Error('hot seat draft: no picks remaining');
  if (slot.teamId !== state.userTeamId) {
    throw new Error('hot seat draft: it is not the user team’s pick');
  }
  if (draft.picks.some((pick) => pick.prospectId === prospectId)) {
    throw new Error(`hot seat draft: prospect ${prospectId} is already drafted`);
  }
  const { prospects, scouted } = scoutingBoardOf(state, draft, historicalCatalog);
  const prospect = prospects.find((entry) => entry.prospectId === prospectId);
  if (prospect === undefined) {
    throw new Error(`hot seat draft: unknown prospect ${prospectId}`);
  }
  const scoutedProspect = scouted.find((entry) => entry.prospectId === prospectId);
  const result = makeDraftPickResult(
    state,
    draft,
    slot,
    prospect,
    scoutedProspect?.scoutedOverall ?? prospect.trueOverall,
  );
  draft.picks.push(result);
  ledgerDraftPick(state, draft, slot, prospect, result.scoutedOverall);
  if (draft.picks.length >= draft.order.length) {
    draft.picks.sort((left, right) => left.pickNumber - right.pickNumber);
    completeDraft(state, draft, historicalCatalog);
  }
  return { result, completed: draft.completed };
}

function findClassOrUdfaProspect(
  state: HotSeatState,
  draft: HotSeatDraftState,
  prospectId: string,
  historicalCatalog?: HotSeatHistoricalCatalog,
): HotSeatProspect | undefined {
  const inClass = generateHotSeatProspects(
    state,
    draft.draftYear,
    draft.classSeed,
    historicalCatalog,
  );
  const found = inClass.find((prospect) => prospect.prospectId === prospectId);
  if (found !== undefined) return found;
  return generateHotSeatUdfaProspects(state, historicalCatalog).find(
    (prospect) => prospect.prospectId === prospectId,
  );
}

/**
 * Invite a drafted rookie or UDFA-pool prospect to the user's summer-league
 * roster. The Vegas line is generated deterministically at invite time, so
 * an invite before or after draft night yields the same showcase.
 */
export function inviteHotSeatSummerLeague(
  state: HotSeatState,
  prospectId: string,
  historicalCatalog?: HotSeatHistoricalCatalog,
): { line: HotSeatSummerLeagueLine; invitesUsed: number; invitesRemaining: number } {
  const draft = ensureHotSeatDraftStarted(state);
  if (draft.completed) freezeHotSeatUdfaPool(state, historicalCatalog);
  if (draft.summerLeagueInviteIds.includes(prospectId)) {
    throw new Error(`hot seat draft: ${prospectId} is already invited to summer league`);
  }
  if (draft.summerLeagueInviteIds.length >= HOT_SEAT_SUMMER_LEAGUE_INVITE_LIMIT) {
    throw new Error(
      `hot seat draft: summer-league roster full (${String(HOT_SEAT_SUMMER_LEAGUE_INVITE_LIMIT)} invites max)`,
    );
  }
  const prospect = findClassOrUdfaProspect(state, draft, prospectId, historicalCatalog);
  if (prospect === undefined) {
    throw new Error(`hot seat draft: unknown prospect ${prospectId}`);
  }
  const alreadyRostered = state.players.some(
    (player) => player.playerId === prospectId || player.playerId === prospect.historicalPlayerId,
  );
  const signedElsewhere =
    prospect.historicalPlayerId !== undefined &&
    state.draft?.picks.some(
      (pick) => pick.prospectId === prospectId && pick.teamId !== state.userTeamId,
    );
  if (
    alreadyRostered &&
    !draft.picks.some(
      (pick) => pick.teamId === state.userTeamId && pick.prospectId === prospectId,
    ) &&
    signedElsewhere
  ) {
    throw new Error(`hot seat draft: ${prospect.displayName} is already signed elsewhere`);
  }
  if (
    draft.picks.some((pick) => pick.prospectId === prospectId && pick.teamId !== state.userTeamId)
  ) {
    throw new Error(`hot seat draft: ${prospect.displayName} was drafted by another team`);
  }
  const line = summerLeagueLineFor(state, draft, prospect);
  draft.summerLeagueInviteIds.push(prospectId);
  draft.summerLeagueLines.push(line);
  return {
    line,
    invitesUsed: draft.summerLeagueInviteIds.length,
    invitesRemaining: HOT_SEAT_SUMMER_LEAGUE_INVITE_LIMIT - draft.summerLeagueInviteIds.length,
  };
}

export type HotSeatUdfaContractKind = 'standard' | 'two-way';

/**
 * Sign an undrafted prospect from the completed draft board. `standard`
 * is a veteran-minimum deal at the applicable minimum for the draft
 * season; `two-way` follows the roster flow's real two-way rules
 * (rookie / age-27 eligibility, two slots max, roster two-way salary).
 * Both kinds count toward the UDFA signing limit; standard deals occupy
 * a standard slot, two-ways sit outside the standard count.
 */
export function signHotSeatUdfa(
  state: HotSeatState,
  prospectId: string,
  historicalCatalog?: HotSeatHistoricalCatalog,
  options?: { contractKind?: HotSeatUdfaContractKind },
): { player: HotSeatPlayer; signedCount: number; contractKind: HotSeatUdfaContractKind } {
  const contractKind = options?.contractKind ?? 'standard';
  const draft = ensureHotSeatDraftStarted(state);
  if (!draft.completed) {
    throw new Error('hot seat draft: UDFAs can only be signed after the draft completes');
  }
  if (draft.udfaSignedProspectIds.includes(prospectId)) {
    throw new Error(`hot seat draft: ${prospectId} is already signed`);
  }
  if (draft.udfaSignedProspectIds.length >= HOT_SEAT_UDFA_SIGN_LIMIT) {
    throw new Error(
      `hot seat draft: UDFA signing limit reached (${String(HOT_SEAT_UDFA_SIGN_LIMIT)} max)`,
    );
  }
  if (draft.picks.some((pick) => pick.prospectId === prospectId)) {
    throw new Error(`hot seat draft: ${prospectId} was drafted — not a UDFA`);
  }
  const counts = rosterCountsForTeam(state, state.userTeamId);
  if (contractKind === 'two-way') {
    if (counts.twoWay >= HOT_SEAT_TWO_WAY_MAX) {
      throw new Error(
        `hot seat draft: both two-way slots are taken (${String(HOT_SEAT_TWO_WAY_MAX)} max)`,
      );
    }
  } else if (counts.standardSlotsUsed >= HOT_SEAT_MAX_ROSTER_SIZE) {
    throw new Error('hot seat draft: roster is full — cut or trade a player before signing a UDFA');
  }
  const prospect = freezeHotSeatUdfaPool(state, historicalCatalog).find(
    (entry) => entry.prospectId === prospectId,
  );
  if (prospect === undefined) {
    // A drafted-class name can be signed only if it somehow went undrafted
    // (class smaller than the order); fall back to the class prospect.
    const classProspect = findClassOrUdfaProspect(state, draft, prospectId, historicalCatalog);
    if (classProspect === undefined) {
      throw new Error(`hot seat draft: unknown UDFA ${prospectId}`);
    }
    return signUndraftedProspect(state, draft, classProspect, contractKind);
  }
  return signUndraftedProspect(state, draft, prospect, contractKind);
}

function signUndraftedProspect(
  state: HotSeatState,
  draft: HotSeatDraftState,
  prospect: HotSeatProspect,
  contractKind: HotSeatUdfaContractKind,
): { player: HotSeatPlayer; signedCount: number; contractKind: HotSeatUdfaContractKind } {
  const playerId = (prospect.historicalPlayerId ?? prospect.prospectId) as PlayerId;
  if (state.players.some((player) => player.playerId === playerId)) {
    throw new Error(`hot seat draft: ${prospect.displayName} is already rostered`);
  }
  const nextSeasonKey = seasonKeyForYear(draft.draftYear);
  const playable = [...new Set([prospect.primaryPosition, ...prospect.playablePositions])].sort();
  const careerSeed = hotSeatProgressionCareerSeed(state.runSeed, playerId);
  const summerLine = draft.summerLeagueLines.find(
    (line) => line.prospectId === prospect.prospectId,
  );
  // Summer-league standouts earn a modest development bump on signing:
  // proven against pros, not a ratings rewrite.
  const showcaseBump = summerLine?.standout === true ? 2 : 0;
  const nextSalaryDollars =
    contractKind === 'two-way'
      ? hotSeatTwoWaySalaryDollarsForSeason(draft.draftYear, state.header.startedSeasonYear)
      : hotSeatUdfaMinimumDollars(draft.draftYear, state.header.startedSeasonYear);
  const hardCapMessage = hotSeatHardCapViolationMessage(
    state,
    state.userTeamId,
    hotSeatTeamPayrollDollars(state, state.userTeamId) + nextSalaryDollars,
  );
  if (hardCapMessage !== null) throw new Error(`hot seat draft: ${hardCapMessage}`);
  const player: HotSeatPlayer = {
    playerId,
    playerVersionId: makePlayerVersionId(playerId, state.userTeamId, 'hot-seat', nextSeasonKey),
    displayName: prospect.displayName,
    teamId: state.userTeamId,
    age: prospect.age,
    positions: {
      primary: prospect.primaryPosition,
      secondary: playable.filter((position) => position !== prospect.primaryPosition).slice(0, 4),
      playable,
    },
    heightInches: prospect.heightInches,
    weightLbs: prospect.weightLbs,
    summaryRatings: {
      overallRating: clamp(prospect.summaryRatings.overallRating + showcaseBump, 40, 99),
      offenseRating: prospect.summaryRatings.offenseRating,
      defenseRating: prospect.summaryRatings.defenseRating,
    },
    detailedRatings: prospect.detailedRatings,
    tendencies: prospect.tendencies,
    stamina: prospect.stamina,
    durability: prospect.durability,
    isRookie: true,
    draftYear: draft.draftYear,
    trajectory: assignProgressionTrajectory(careerSeed, playerId),
    peakOverall: prospect.trueOverall,
    potentialOverall: clamp(Math.max(prospect.trueCeilingOverall, prospect.trueOverall), 0, 99),
    starPatience: 55,
    ...(prospect.identity === undefined ? {} : { identity: prospect.identity }),
    ...(prospect.portrait === undefined ? {} : { portrait: prospect.portrait }),
    contract:
      contractKind === 'two-way'
        ? {
            salaryDollars: nextSalaryDollars,
            yearsRemaining: 1,
            optionType: 'none' as const,
            rookieScale: false,
            birdRights: false,
            signedSeasonKey: nextSeasonKey,
          }
        : {
            // Veteran-minimum deals must pay exactly the applicable minimum
            // for the signing season (the cap sheet rejects bumped rookie
            // scale instead).
            salaryDollars: nextSalaryDollars,
            yearsRemaining: 2,
            optionType: 'none' as const,
            rookieScale: false,
            birdRights: false,
            contractType: 'veteran-minimum' as const,
            signedSeasonKey: nextSeasonKey,
          },
    rosterSlot: contractKind === 'two-way' ? 'two-way' : 'standard',
  };
  if (contractKind === 'two-way') {
    const reason = twoWayEligibilityReason(player);
    if (reason !== null) throw new Error(`hot seat draft: ${reason}`);
  }
  state.players.push(player);
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  draft.udfaSignedProspectIds.push(prospect.prospectId);
  const team = state.teams.find((entry) => entry.teamId === state.userTeamId);
  state.gmLedger.push({
    kind: 'draft-pick',
    entryId: hotSeatLedgerEntryId(
      state.runSeed,
      'udfa',
      state.seasonYear,
      `${String(draft.draftYear)}:${prospect.prospectId}`,
    ),
    seasonKey: state.seasonKey,
    pickId: `udfa-${prospect.prospectId}`,
    pickNumber: 60,
    round: 2,
    prospectId: prospect.prospectId,
    prospectName: prospect.displayName,
    teamId: state.userTeamId,
    teamName: team?.displayName ?? state.userTeamId,
    trueOverall: prospect.trueOverall,
    scoutedOverall: prospect.trueOverall,
    ...(prospect.historicalPlayerId === undefined
      ? {}
      : { historicalPlayerId: prospect.historicalPlayerId }),
    note: `UDFA signing: ${prospect.displayName} (${String(prospect.trueOverall)} OVR) to ${team?.displayName ?? state.userTeamId} on a ${contractKind === 'two-way' ? 'two-way' : 'standard minimum'} deal.`.slice(
      0,
      320,
    ),
  });
  return { player, signedCount: draft.udfaSignedProspectIds.length, contractKind };
}

export interface HotSeatDraftTradeRosterCount {
  readonly teamId: FranchiseId;
  readonly standard: number;
  readonly twoWay: number;
}

export interface HotSeatDraftTradeViolation {
  readonly code: string;
  readonly message: string;
}

/** Read-only verdict for one draft-night package (same gates as execution). */
export interface HotSeatDraftTradePreview {
  readonly legal: boolean;
  readonly executable: boolean;
  readonly partnerAccepted: boolean | null;
  readonly partnerTeamId: FranchiseId | null;
  readonly reasons: readonly string[];
  readonly violations: readonly HotSeatDraftTradeViolation[];
  readonly rosterCountsAfter: readonly HotSeatDraftTradeRosterCount[];
}

interface PreparedDraftTrade {
  readonly draft: HotSeatDraftState;
  readonly userSide: TradeProposal['sides'][number];
  readonly partnerSide: TradeProposal['sides'][number];
  readonly partnerTeamId: FranchiseId;
  readonly rosterCountsAfter: HotSeatDraftTradeRosterCount[];
  readonly rosterViolations: HotSeatDraftTradeViolation[];
}

function draftTradeRosterCounts(
  state: HotSeatState,
  userSide: TradeProposal['sides'][number],
  partnerSide: TradeProposal['sides'][number],
): { counts: HotSeatDraftTradeRosterCount[]; violations: HotSeatDraftTradeViolation[] } {
  const deltaFor = (playerIds: readonly string[]): { standard: number; twoWay: number } => {
    let standard = 0;
    let twoWay = 0;
    for (const playerId of playerIds) {
      const player = state.players.find((entry) => entry.playerId === playerId);
      if (player !== undefined && rosterSlotOf(player) === 'two-way') twoWay += 1;
      else standard += 1;
    }
    return { standard, twoWay };
  };
  const counts: HotSeatDraftTradeRosterCount[] = [];
  const violations: HotSeatDraftTradeViolation[] = [];
  for (const [side, other] of [
    [userSide, partnerSide],
    [partnerSide, userSide],
  ] as const) {
    const baseline = rosterCountsForTeam(state, side.teamId);
    const outgoing = deltaFor(side.playerIds);
    const incoming = deltaFor(other.playerIds);
    const standard = baseline.standardSlotsUsed - outgoing.standard + incoming.standard;
    const twoWay = baseline.twoWay - outgoing.twoWay + incoming.twoWay;
    counts.push({ teamId: side.teamId, standard, twoWay });
    const effectiveMin = Math.min(HOT_SEAT_MIN_ROSTER_SIZE, baseline.standardSlotsUsed);
    if (standard > HOT_SEAT_MAX_ROSTER_SIZE) {
      violations.push({
        code: 'roster-invalid',
        message: `hot seat draft: trade would leave ${side.teamId} with ${String(standard)} standard-slot players (max ${String(HOT_SEAT_MAX_ROSTER_SIZE)})`,
      });
    }
    if (standard < effectiveMin) {
      violations.push({
        code: 'roster-invalid',
        message: `hot seat draft: trade would leave ${side.teamId} with ${String(standard)} standard-slot players (needs ${String(effectiveMin)}-${String(HOT_SEAT_MAX_ROSTER_SIZE)})`,
      });
    }
    if (twoWay > HOT_SEAT_TWO_WAY_MAX) {
      violations.push({
        code: 'roster-invalid',
        message: `hot seat draft: trade would leave ${side.teamId} with ${String(twoWay)} two-way players (max ${String(HOT_SEAT_TWO_WAY_MAX)})`,
      });
    }
  }
  return { counts, violations };
}

/**
 * Validate and price one draft-night package without touching the real
 * state. The virtual snapshot promotes every remaining live slot to a
 * tradeable pick asset so pick swaps price like future picks. Packages
 * may combine live picks, future picks, and players; swap rights and
 * no-trade-clause players cannot move, and every piece must be owned by
 * the side sending it — there is no draft-night bypass around either rule.
 */
function prepareDraftTrade(
  state: HotSeatState,
  proposal: TradeProposal,
): PreparedDraftTrade & {
  readonly legality: ReturnType<typeof validateTrade>;
  readonly evaluation: ReturnType<typeof evaluateTradeProposal>;
} {
  const draft = ensureHotSeatDraftStarted(state);
  if (draft.completed) throw new Error('hot seat draft: the draft is already complete');
  if (draft.lotteryRevealCount < draft.lottery.reveal.length) {
    throw new Error('hot seat draft: reveal the full lottery before trading on draft night');
  }
  if (proposal.sides.length !== 2) {
    throw new Error('hot seat draft: draft-night trades take exactly two teams');
  }
  const userSide = proposal.sides.find((side) => side.teamId === state.userTeamId);
  const partnerSide = proposal.sides.find((side) => side.teamId !== state.userTeamId);
  if (userSide === undefined || partnerSide === undefined) {
    throw new Error('hot seat draft: trade needs your team and one partner team');
  }
  const partnerTeamId = partnerSide.teamId;

  const seenPlayers = new Set<string>();
  const seenAssets = new Set<string>();
  for (const side of proposal.sides) {
    for (const playerId of side.playerIds) {
      if (seenPlayers.has(playerId)) {
        throw new Error(`hot seat draft: player ${playerId} appears more than once`);
      }
      seenPlayers.add(playerId);
    }
    for (const assetId of side.assetIds) {
      if (seenAssets.has(assetId)) {
        throw new Error(`hot seat draft: pick ${assetId} appears more than once`);
      }
      seenAssets.add(assetId);
    }
  }

  // Ownership before spending an evaluation: live slots for this draft,
  // future pick assets beyond it. Swap rights stay put — reassigning a
  // swap's holder would corrupt the counterparty's side of the obligation.
  const liveSlots = draft.order.slice(draft.picks.length);
  const liveByPickId = new Map(liveSlots.map((slot) => [slot.pickId, slot]));
  for (const side of proposal.sides) {
    for (const assetId of side.assetIds) {
      const slot = liveByPickId.get(assetId);
      if (slot !== undefined) {
        if (slot.teamId !== side.teamId) {
          throw new Error(`hot seat draft: pick ${assetId} is not owned by ${side.teamId}`);
        }
        continue;
      }
      const alreadyMade = draft.order.find((entry) => entry.pickId === assetId);
      if (alreadyMade !== undefined) {
        throw new Error(`hot seat draft: pick ${assetId} was already made`);
      }
      const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset === undefined) {
        throw new Error(`hot seat draft: unknown pick ${assetId}`);
      }
      if (asset.kind === 'swap') {
        throw new Error(`hot seat draft: swap rights (${assetId}) cannot be traded on draft night`);
      }
      if (asset.ownerTeamId !== side.teamId) {
        throw new Error(`hot seat draft: pick ${assetId} is not owned by ${side.teamId}`);
      }
    }
    for (const playerId of side.playerIds) {
      const player = state.players.find((entry) => entry.playerId === playerId);
      if (player === undefined || player.teamId !== side.teamId) {
        throw new Error(`hot seat draft: ${playerId} is not on ${side.teamId}`);
      }
      if (player.contract.noTradeClause === true) {
        throw new Error(
          `hot seat draft: ${player.displayName} has a no-trade clause and cannot be traded without consent`,
        );
      }
    }
  }
  const roster = draftTradeRosterCounts(state, userSide, partnerSide);

  // Virtual snapshot: live slots become pick assets owned by their holder.
  const virtual = structuredClone(state);
  const virtualDraft = virtual.draft as NonNullable<typeof virtual.draft>;
  const assetByPickId = new Map(virtual.draftAssets.map((asset) => [asset.pickId, asset]));
  for (const slot of liveSlots) {
    const existing = assetByPickId.get(slot.pickId);
    if (existing !== undefined) {
      existing.ownerTeamId = slot.teamId;
    } else {
      const created = {
        kind: 'pick' as const,
        pickId: slot.pickId,
        round: slot.round,
        draftYear: virtualDraft.draftYear,
        protection: 'unprotected' as const,
        ownerTeamId: slot.teamId,
        originalTeamId: slot.originalTeamId,
      };
      virtual.draftAssets.push(created);
      assetByPickId.set(slot.pickId, created);
    }
  }
  const index = toTradeLeagueIndex(virtual);
  const legality = validateTrade(index.snapshot, proposal);
  const evaluation = evaluateTradeProposal(index, proposal);
  const salaryOf = (playerId: string): number =>
    state.players.find((player) => player.playerId === playerId)?.contract.salaryDollars ?? 0;
  for (const [side, other] of [
    [userSide, partnerSide],
    [partnerSide, userSide],
  ] as const) {
    const outgoingSalary = side.playerIds.reduce((sum, id) => sum + salaryOf(id), 0);
    const incomingSalary = other.playerIds.reduce((sum, id) => sum + salaryOf(id), 0);
    const hardCapMessage = hotSeatHardCapViolationMessage(
      state,
      side.teamId,
      hotSeatTeamPayrollDollars(state, side.teamId) - outgoingSalary + incomingSalary,
    );
    if (hardCapMessage !== null) throw new Error(`hot seat draft: ${hardCapMessage}`);
  }
  return {
    draft,
    userSide,
    partnerSide,
    partnerTeamId,
    rosterCountsAfter: roster.counts,
    rosterViolations: roster.violations,
    legality,
    evaluation,
  };
}

/** Price a draft-night package without executing it (never mutates state). */
export function evaluateHotSeatDraftTrade(
  state: HotSeatState,
  proposal: TradeProposal,
): HotSeatDraftTradePreview {
  if (state.draft === null) {
    const message = 'hot seat draft: the draft has not started';
    return {
      legal: false,
      executable: false,
      partnerAccepted: null,
      partnerTeamId:
        proposal.sides.find((side) => side.teamId !== state.userTeamId)?.teamId ?? null,
      reasons: [message],
      violations: [{ code: 'draft-trade-invalid', message }],
      rosterCountsAfter: [],
    };
  }
  const fallbackCounts = (): HotSeatDraftTradeRosterCount[] => {
    const userSide = proposal.sides.find((side) => side.teamId === state.userTeamId);
    const partnerSide = proposal.sides.find((side) => side.teamId !== state.userTeamId);
    if (userSide === undefined || partnerSide === undefined) return [];
    return [userSide, partnerSide].map((side) => {
      const counts = rosterCountsForTeam(state, side.teamId);
      return {
        teamId: side.teamId,
        standard: counts.standardSlotsUsed,
        twoWay: counts.twoWay,
      };
    });
  };
  const partnerSideOf = (): FranchiseId | null =>
    proposal.sides.find((side) => side.teamId !== state.userTeamId)?.teamId ?? null;
  let prepared: ReturnType<typeof prepareDraftTrade>;
  try {
    prepared = prepareDraftTrade(state, proposal);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'hot seat draft: trade is not legal';
    return {
      legal: false,
      executable: false,
      partnerAccepted: null,
      partnerTeamId: partnerSideOf(),
      reasons: [message],
      violations: [{ code: 'draft-trade-invalid', message }],
      rosterCountsAfter: fallbackCounts(),
    };
  }
  const partnerEval = prepared.evaluation.teams.find(
    (entry) => entry.teamId === prepared.partnerTeamId,
  );
  const partnerAccepted = partnerEval?.accepted ?? false;
  const violations: HotSeatDraftTradeViolation[] = [
    ...prepared.legality.violations.map((violation) => ({
      code: violation.code,
      message: violation.message,
    })),
    ...prepared.rosterViolations,
  ];
  const reasons: string[] = violations.map((violation) => violation.message);
  if (!partnerAccepted) {
    reasons.push(
      partnerEval?.vetoes[0] ?? `${prepared.partnerTeamId} rejected the draft-night package.`,
    );
  }
  const legal = prepared.legality.legal && prepared.rosterViolations.length === 0;
  return {
    legal,
    executable: legal && partnerAccepted,
    partnerAccepted,
    partnerTeamId: prepared.partnerTeamId,
    reasons: [...new Set(reasons)].slice(0, 16),
    violations: violations.slice(0, 16),
    rosterCountsAfter: prepared.rosterCountsAfter,
  };
}

/**
 * Live draft-night trade through the shared trade machinery. Execution
 * rewrites the live order (and any future assets/players) on the real
 * state once the prepared package clears legality, roster bounds, and
 * the partner GM.
 */
export function executeHotSeatDraftTrade(
  state: HotSeatState,
  proposal: TradeProposal,
): { summary: string; partnerTeamId: FranchiseId } {
  const prepared = prepareDraftTrade(state, proposal);
  const { draft, userSide, partnerSide, partnerTeamId } = prepared;
  if (!prepared.legality.legal) {
    throw new Error(
      prepared.legality.violations[0]?.message ?? 'hot seat draft: trade is not legal',
    );
  }
  const partnerEval = prepared.evaluation.teams.find((entry) => entry.teamId === partnerTeamId);
  if (partnerEval === undefined || !partnerEval.accepted) {
    throw new Error(partnerEval?.vetoes[0] ?? `${partnerTeamId} rejected the draft-night package.`);
  }
  const firstRosterViolation = prepared.rosterViolations[0];
  if (firstRosterViolation !== undefined) {
    throw new Error(firstRosterViolation.message);
  }

  // Apply on the real state: players, future assets, then live slots.
  for (const [side, other] of [
    [userSide, partnerSide],
    [partnerSide, userSide],
  ] as const) {
    for (const playerId of side.playerIds) {
      const player = state.players.find((entry) => entry.playerId === playerId);
      if (player !== undefined) player.teamId = other.teamId;
    }
    for (const assetId of side.assetIds) {
      const slot = draft.order.find((entry) => entry.pickId === assetId);
      if (slot !== undefined && slot.pickNumber > draft.picks.length) {
        slot.teamId = other.teamId;
      }
      const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset !== undefined) asset.ownerTeamId = other.teamId;
    }
  }
  const partnerName =
    state.teams.find((team) => team.teamId === partnerTeamId)?.displayName ?? partnerTeamId;
  const labelFor = (assetId: string): string => {
    const slot = draft.order.find((entry) => entry.pickId === assetId);
    if (slot !== undefined)
      return `Pick #${String(slot.pickNumber)} (${String(slot.originalTeamId)})`;
    const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
    return asset === undefined
      ? assetId
      : `${String(asset.draftYear)} ${asset.round === 1 ? '1st' : '2nd'}-round pick`;
  };
  const note = [
    `Sent: ${[...userSide.playerIds.map((id) => state.players.find((p) => p.playerId === id)?.displayName ?? id), ...userSide.assetIds.map(labelFor)].join(', ') || 'nothing'}`,
    `Got: ${[...partnerSide.playerIds.map((id) => state.players.find((p) => p.playerId === id)?.displayName ?? id), ...partnerSide.assetIds.map(labelFor)].join(', ') || 'nothing'}`,
  ].join(' · ');
  return {
    summary: `Draft-night trade with ${partnerName}: ${note}`.slice(0, 320),
    partnerTeamId,
  };
}
