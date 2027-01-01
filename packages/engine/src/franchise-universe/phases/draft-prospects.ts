import {
  PORTRAIT_REGION_BUCKETS,
  UNIVERSE_DRAFT_CLASS_VERSION,
  UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS,
  portraitDeckStateSchema,
} from '@hoop-rush/data-contracts';
import type {
  DraftProspect,
  UniverseProspect,
  UniverseState,
  PortraitDeckState,
  PortraitDealRecord,
  ProspectPortraitDescriptor,
} from '@hoop-rush/data-contracts';
import { createRng } from '../../sim/rng.ts';
import { universeDraftClassSeed, universeProspectProfileSeed } from '../seeds.ts';
import {
  createUniverseProspectClass,
  draftClassQualityOffsetFor,
  universeProspectCount,
  newProspectClassBuildState,
} from '../player-factory.ts';
import { resolveUniverseSettings } from '../universe-settings.ts';
import { createMockPortraitDeckManifest } from '../../prospect-gen/mock-deck.ts';
import { dealClassPortraits, lotteryPickCountFor, retirePortraitDealsBeforeYear } from '../../prospect-gen/portrait-deck.ts';
import type { PortraitDealCandidate } from '../../prospect-gen/portrait-deck.ts';
import { buildHistoricalDraftClass, historicalDraftYearOf } from '../variants/hot-seat/scenarios/draft-class.ts';
import type { UniverseHistoricalCatalog } from '../variants/hot-seat/scenarios/types.ts';
import { clamp, compareIds } from '../util.ts';

function historicalIdentityByProspectName(
  catalog: UniverseHistoricalCatalog,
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
      (left.draftPick ?? 999) - (right.draftPick ?? 999) || right.overall - left.overall || compareIds(left.playerId, right.playerId),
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

function deckStateFromSignedPlayers(state: UniverseState, excludeDraftYear?: number): PortraitDeckState {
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

export function _withDealtPortraits(
  state: UniverseState,
  draftYear: number,
  prospects: readonly UniverseProspect[],
  rankOffset = 0,
): UniverseProspect[] {
  if (prospects.length === 0) return [...prospects];
  let dealt: ReadonlyMap<string, ProspectPortraitDescriptor>;
  try {
    const classSeed = universeDraftClassSeed(state.runSeed, draftYear);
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
        // Generated prospects carry their name-region heritage bucket, so
        // the dealt face matches the name; the weighted roll is only a
        // fallback for prospects without a generated profile.
        heritageBucket: prospect.heritageBucket ?? heritageRng.weightedPick(PORTRAIT_REGION_BUCKETS, PORTRAIT_HERITAGE_WEIGHTS),
        isUnicorn: prospect.isGenerationalUnicorn ?? false,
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
      state: retirePortraitDealsBeforeYear(deckStateFromSignedPlayers(state, draftYear), portraitDealYear(draftYear)),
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

export function generateUniverseProspects(
  state: UniverseState,
  draftYear: number,
  classSeed = universeDraftClassSeed(state.runSeed, draftYear),
  historicalCatalog?: UniverseHistoricalCatalog,
): UniverseProspect[] {
  // Draft quality is locked at creation (boards regenerate from seeds, so
  // a live edit could never safely reroll a scouted class). Historical
  // classes ignore it inside the adapter; fully generated classes shift.
  const qualityOffset = draftClassQualityOffsetFor(resolveUniverseSettings(state).values.draftClassQuality);
  // A started draft keeps the generator it was stamped with — including
  // the pre-audit generator for drafts underway when versioning landed
  // (their saves carry no stamp, which the schema resolves to legacy). A
  // class that has not started yet uses the current generator.
  const startingQualityRevision: 0 | 1 | 2 =
    state.draft?.draftYear === draftYear
      ? state.draft.classVersion === UNIVERSE_DRAFT_CLASS_VERSION
        ? 2
        : state.draft.classVersion === UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS
          ? 1
          : 0
      : 2;
  if (historicalCatalog !== undefined) {
    const excluded = new Set<string>(state.players.map((player) => player.playerId as string));
    const historical = buildHistoricalDraftClass({
      catalog: historicalCatalog,
      draftYear,
      runSeed: state.runSeed,
      excludePlayerIds: excluded,
      startingQualityRevision,
      ...(qualityOffset === 0 ? {} : { qualityOffset }),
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
    return _withDealtPortraits(state, draftYear, prospects);
  }
  // Names already in the league (from other classes) are taken, so a new
  // class never drafts a duplicate of a rostered player. Graduates of this
  // very class are excluded: counting them would reshuffle the remaining
  // prospects' names after every signing, like the portrait dealer avoids.
  const takenLeagueNames = [...state.players, ...state.freeAgentPlayers]
    .filter((player) => player.draftYear !== draftYear)
    .map((player) => player.displayName);
  return _withDealtPortraits(
    state,
    draftYear,
    createUniverseProspectClass({
      draftYear,
      classSeed,
      profileSeedFor: (index) => universeProspectProfileSeed(state.runSeed, draftYear, String(index)),
      count: universeProspectCount(),
      buildState: newProspectClassBuildState(takenLeagueNames),
      startingQualityRevision,
      ...(qualityOffset === 0 ? {} : { qualityOffset }),
    }),
  );
}

export function _prospectToDraftProspect(prospect: UniverseProspect): DraftProspect {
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
