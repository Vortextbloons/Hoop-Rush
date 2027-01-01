import {
  CORE_RATING_KEYS,
  REQUIRED_RATING_KEYS,
  expandSimulationRatings,
  rawSkillScoreForOverall,
  rawSummaryRatingsOfRatings,
  type UniverseProspect,
  type Seed,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { archetypeLabelFor } from '../../../../draft-lab/index.ts';
import { createRng } from '../../../../sim/rng.ts';
import { calibrateRatingsToOverall, ratingPositionGroupFor } from '../../../../skill-splits.ts';
import {
  createUniverseProspect,
  universeProspectCount,
  newProspectClassBuildState,
  type ProspectClassBuildState,
} from '../../../player-factory.ts';
import { normalizeNameKey } from '../../../../prospect-gen/names.ts';
import { buildProspectIdentity } from '../../../prospect-identity.ts';
import { universeDraftClassSeed, universeProspectProfileSeed } from '../../../seeds.ts';
import { clamp, compareIds } from '../../../util.ts';
import type { UniverseHistoricalCatalog, UniverseHistoricalPlayer } from './types.ts';

const RATING_KEYS = [...REQUIRED_RATING_KEYS];

function skillsOf(ratings: SimulationRatings) {
  const clampRating = (value: number): number => Math.round(clamp(value, 20, 99));
  return {
    shooting: clampRating(ratings.threePoint * 0.45 + ratings.midrange * 0.3 + ratings.freeThrow * 0.25),
    creation: clampRating(ratings.ballHandling * 0.4 + ratings.passing * 0.35 + ratings.offensiveIq * 0.25),
    defense: clampRating((ratings.perimeterDefense + ratings.interiorDefense + ratings.defensiveIq) / 3),
    rebounding: clampRating((ratings.offensiveRebound + ratings.defensiveRebound) / 2),
    athleticism: clampRating((ratings.speed + ratings.strength + ratings.vertical) / 3),
  };
}

function minutesOf(player: UniverseHistoricalPlayer): number {
  return player.anchors?.minutesPerGame ?? player.stamina.historicalMpg;
}

/**
 * How much a catalog season's ratings can be trusted as draft evidence.
 * Zero-game redshirt placeholders and tiny samples carry little signal;
 * established rotation seasons carry the most.
 */
function sampleTrust(player: UniverseHistoricalPlayer): number {
  const mpgTrust = clamp(minutesOf(player) / 28, 0, 1);
  const games = player.anchors?.gamesPlayed;
  if (games === undefined) {
    return minutesOf(player) > 0 ? 0.25 + 0.5 * mpgTrust : 0.08;
  }
  if (games === 0) return 0.08;
  const gamesTrust = clamp(games / 60, 0, 1);
  return clamp(gamesTrust * 0.75 + mpgTrust * 0.25, 0, 1);
}

/** Credible rookie overall expected of a known draft slot, by interpolation. */
const PICK_PRIOR_ANCHORS: readonly (readonly [number, number])[] = [
  [1, 80],
  [2, 78],
  [3, 77],
  [5, 75],
  [8, 73],
  [10, 72],
  [14, 70],
  [20, 68],
  [30, 65],
  [40, 61],
  [50, 58],
  [60, 55],
];

function priorOverallForPick(pick: number | null): number | null {
  if (pick === null || pick < 1) return null;
  if (pick <= 1) return PICK_PRIOR_ANCHORS[0]?.[1] ?? 80;
  for (let index = 1; index < PICK_PRIOR_ANCHORS.length; index += 1) {
    const previous = PICK_PRIOR_ANCHORS[index - 1];
    const current = PICK_PRIOR_ANCHORS[index];
    if (previous === undefined || current === undefined) continue;
    if (pick <= current[0]) {
      const span = current[0] - previous[0];
      const share = span === 0 ? 0 : (pick - previous[0]) / span;
      return previous[1] + (current[1] - previous[1]) * share;
    }
  }
  return PICK_PRIOR_ANCHORS[PICK_PRIOR_ANCHORS.length - 1]?.[1] ?? 55;
}

/** Expected overall growth between a later catalog season and draft night. */
function growthCreditForOffset(offset: number): number {
  if (offset <= 0) return 0;
  if (offset === 1) return 3;
  if (offset === 2) return 5;
  if (offset === 3) return 7;
  return 9;
}

/**
 * Re-centre a version's detailed ratings on the estimated draft overall,
 * preserving the player's rating shape (strengths and weaknesses) while
 * shifting the level to the blended estimate.
 */
function adjustedRatings(
  player: UniverseHistoricalPlayer,
  targetOverall: number,
  rng: ReturnType<typeof createRng>,
  legacy = false,
): SimulationRatings {
  if (legacy) {
    // Pre-audit centring, exact for drafts already underway: shape around
    // the stored overall on the legacy scale, extended ratings mirroring
    // their core parents as they did when only 18 ratings existed.
    const identityOverall = player.summaryRatings.overallRating;
    const core: Record<string, number> = {};
    for (const key of CORE_RATING_KEYS) {
      const centred = targetOverall + (player.detailedRatings[key] - identityOverall) * 0.9;
      core[key] = Math.round(clamp(centred + rng.nextInt(-2, 2), 20, 99));
    }
    return expandSimulationRatings(core as never);
  }
  const group = ratingPositionGroupFor(player.positions.playable);
  const identityRaw = rawSummaryRatingsOfRatings(player.detailedRatings, player.tendencies, undefined, group).overallRating;
  const targetRaw = rawSkillScoreForOverall(targetOverall, group);
  const raw: Record<string, number> = {};
  for (const key of RATING_KEYS) {
    const centred = targetRaw + (player.detailedRatings[key] - identityRaw) * 0.9;
    raw[key] = Math.round(clamp(centred + rng.nextInt(-2, 2), 20, 99));
  }
  return calibrateRatingsToOverall({
    ratings: raw as unknown as SimulationRatings,
    tendencies: player.tendencies,
    positions: player.positions.playable,
    targetOverall,
  });
}

export interface HistoricalDraftClassResult {
  readonly draftYear: number;
  readonly classSeed: Seed;
  readonly prospects: readonly UniverseProspect[];
  readonly realCount: number;
  readonly syntheticCount: number;
}

export interface BuildHistoricalDraftClassInput {
  readonly catalog: UniverseHistoricalCatalog;
  readonly draftYear: number;
  readonly runSeed: Seed;
  readonly excludePlayerIds?: ReadonlySet<string>;
  readonly classSize?: number;
  /**
   * Draft-quality shift for generated prospects. Applied only when the
   * year has no real class members at all (a fully generated class):
   * historical classes keep their real prospects and their filler exactly.
   */
  readonly qualityOffset?: number;
  /**
   * Generator revision for synthetic filler prospects (and, at revision 0,
   * the pre-audit rating centring for real members). Revision 0 keeps
   * already-started legacy drafts byte-identical to what was scouted.
   */
  readonly startingQualityRevision?: 0 | 1 | 2;
}

const LATE_DEBUT_OVERRIDES: Readonly<Record<string, { readonly draftYear: number; readonly draftPick: number }>> = {
  'nerlens noel': { draftYear: 2013, draftPick: 6 },
  'ben simmons': { draftYear: 2016, draftPick: 1 },
  'joel embiid': { draftYear: 2014, draftPick: 3 },
  'dario saric': { draftYear: 2014, draftPick: 12 },
};

function normalizedName(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function effectiveDraftYear(player: UniverseHistoricalPlayer): number | null {
  if (player.draftYear != null && player.draftYear > 0) return player.draftYear;
  return LATE_DEBUT_OVERRIDES[normalizedName(player.displayName)]?.draftYear ?? null;
}

function effectiveDraftPick(player: UniverseHistoricalPlayer): number | null {
  if (player.draftPick != null && player.draftPick > 0) return player.draftPick;
  return LATE_DEBUT_OVERRIDES[normalizedName(player.displayName)]?.draftPick ?? null;
}

/**
 * Pure historical draft-class adapter for the follow-up draft integration.
 *
 * Real class members are every player whose actual draft year matches,
 * wherever their earliest catalog version sits: redshirt/late debuts
 * (Noel 2013, Embiid/Saric 2014, Simmons 2016) are corrected via
 * LATE_DEBUT_OVERRIDES. Draft-night talent blends the first four
 * catalog seasons (age-adjusted back to draft night and weighted by
 * sample trust) with a draft-slot prior, so redshirt and tiny-sample
 * seasons cannot sink an elite pick and a prime season cannot instal a
 * finished star. The identity version is the earliest credible-sample
 * season; its rating shape, positions, archetype and tendencies stay
 * recognizable while the level is re-centred on the blended estimate.
 * Ordering follows the real draft pick where known, then blended
 * overall. Seeded alternate development jitters true overall and
 * detailed ratings within a few points so replaying history does not
 * clone real outcomes. Any shortfall to `classSize` is filled
 * with the existing synthetic prospect factory under the same
 * class/profile seeds the draft phase already uses; synthetic names are
 * kept clear of every real identity in the catalog (and of excluded
 * players' names), so a missing class season (e.g. 2027) still yields a
 * full deterministic board with no duplicate prospect ids or names.
 */
export function buildHistoricalDraftClass(input: BuildHistoricalDraftClassInput): HistoricalDraftClassResult {
  const classSize = input.classSize ?? universeProspectCount();
  const classSeed = universeDraftClassSeed(input.runSeed, input.draftYear);
  const excluded = input.excludePlayerIds ?? new Set<string>();

  interface VersionEntry {
    readonly player: UniverseHistoricalPlayer;
    readonly seasonYear: number;
  }
  const versionsByPlayer = new Map<string, VersionEntry[]>();
  const catalogNames = new Set<string>();
  for (const season of input.catalog.seasons) {
    for (const team of season.teams) {
      for (const player of team.roster) {
        catalogNames.add(player.displayName);
        if (effectiveDraftYear(player) !== input.draftYear || excluded.has(player.playerId)) {
          continue;
        }
        const list = versionsByPlayer.get(player.playerId) ?? [];
        list.push({ player, seasonYear: season.seasonYear });
        versionsByPlayer.set(player.playerId, list);
      }
    }
  }
  // Blend every early-career catalog version into a draft-night estimate:
  // each version is age-adjusted back to draft night and weighted by how
  // trustworthy its sample is, then shrunk toward the overall a known
  // draft slot normally carries. Tiny/redshirt samples therefore cannot
  // drag an elite pick to the schema floor, and one hot prime season
  // cannot instal a finished star as a rookie.
  const realGroups = [...versionsByPlayer.entries()]
    .map(([playerId, versions]) => {
      const sorted = [...versions].sort((left, right) => left.seasonYear - right.seasonYear);
      const pick = sorted.map((entry) => effectiveDraftPick(entry.player)).find((value): value is number => value !== null) ?? null;
      const window = sorted.filter((entry) => entry.seasonYear - input.draftYear <= 3);
      const evidencePool = window.length > 0 ? window : sorted.slice(0, 1);
      let weightSum = 0;
      let weightedOverall = 0;
      let maxTrust = 0;
      for (const entry of evidencePool) {
        const offset = Math.max(0, entry.seasonYear - input.draftYear);
        const trust = sampleTrust(entry.player);
        maxTrust = Math.max(maxTrust, trust);
        const timeWeight = offset === 0 ? 1 : offset === 1 ? 0.8 : offset === 2 ? 0.55 : 0.35;
        const weight = timeWeight * (0.15 + 0.85 * trust);
        const adjusted = clamp(entry.player.summaryRatings.overallRating - growthCreditForOffset(offset), 40, 99);
        weightedOverall += adjusted * weight;
        weightSum += weight;
      }
      const evidence = weightSum > 0 ? weightedOverall / weightSum : (sorted[0]?.player.summaryRatings.overallRating ?? 60);
      const identity =
        evidencePool.find((entry) => sampleTrust(entry.player) >= 0.45) ??
        sorted.find((entry) => sampleTrust(entry.player) >= 0.45) ??
        sorted[0];
      return { playerId, versions: sorted, pick, evidence, maxTrust, identity };
    })
    .sort(
      (left, right) =>
        (left.pick ?? 999) - (right.pick ?? 999) || right.evidence - left.evidence || compareIds(left.playerId, right.playerId),
    );

  const prospects: UniverseProspect[] = [];
  const usedNames = new Set<string>(catalogNames);
  for (const [index, group] of realGroups.slice(0, classSize).entries()) {
    const identityEntry = group.identity;
    const player = identityEntry?.player;
    if (player === undefined) continue;
    const rng = createRng(`${classSeed}:historical:${player.playerId}`);
    const jitter = rng.nextInt(-3, 3);
    const prior = priorOverallForPick(group.pick);
    let priorWeight = 0;
    if (prior !== null) {
      const conflict = Math.abs(group.evidence - prior);
      priorWeight = clamp(0.38 + (1 - group.maxTrust) * 0.25 + Math.max(0, conflict - 12) * 0.008, 0.38, 0.72);
    }
    let estimated = prior === null ? group.evidence : group.evidence * (1 - priorWeight) + prior * priorWeight;
    estimated += jitter;
    // An elite known pick is never a 40-overall prospect on draft night,
    // however thin or role-crushed its first catalog sample is.
    if (prior !== null) estimated = Math.max(estimated, prior - 10);
    const trueOverall = Math.round(clamp(estimated, 40, 91));
    const agedEntry = group.versions.find((entry) => entry.player.age !== undefined) ?? identityEntry;
    let draftAge: number;
    if (agedEntry !== undefined && agedEntry.player.age !== undefined) {
      draftAge = Math.round(agedEntry.player.age) - Math.max(0, agedEntry.seasonYear - input.draftYear);
    } else {
      draftAge = 19 + rng.nextInt(0, 3);
    }
    const age = clamp(Math.round(draftAge), 18, 30);
    const uncertainty = 1 - group.maxTrust;
    let ceilingRoom = 6 + rng.nextInt(0, 6);
    if (group.pick !== null && group.pick <= 5) ceilingRoom += 3;
    else if (group.pick !== null && group.pick <= 14) ceilingRoom += 2;
    else if (group.pick !== null && group.pick <= 30) ceilingRoom += 1;
    if (age <= 20) ceilingRoom += 2;
    else if (age === 21) ceilingRoom += 1;
    if (uncertainty > 0.6) ceilingRoom += 2;
    ceilingRoom = clamp(ceilingRoom, 6, 16);
    let floorRoom = 3 + rng.nextInt(0, 5);
    if (uncertainty > 0.6) floorRoom += 3;
    else if (uncertainty > 0.3) floorRoom += 1;
    floorRoom = clamp(floorRoom, 3, 11);
    const detailedRatings = adjustedRatings(player, trueOverall, rng, input.startingQualityRevision === 0);
    const skills = skillsOf(detailedRatings);
    usedNames.add(player.displayName);
    const summaryShift = trueOverall - player.summaryRatings.overallRating;
    prospects.push({
      prospectId: `hs-${String(input.draftYear)}-p${String(index + 1).padStart(3, '0')}`,
      displayName: player.displayName,
      primaryPosition: player.positions.primary,
      playablePositions: [...player.positions.playable],
      age,
      trueOverall,
      trueFloorOverall: clamp(trueOverall - floorRoom, 40, trueOverall),
      trueCeilingOverall: clamp(trueOverall + ceilingRoom, trueOverall, 99),
      skills,
      compArchetype: archetypeLabelFor(player.positions.primary, skills),
      detailedRatings,
      tendencies: player.tendencies,
      summaryRatings: {
        overallRating: trueOverall,
        offenseRating: Math.round(clamp(player.summaryRatings.offenseRating + summaryShift, 0, 100)),
        defenseRating: Math.round(clamp(player.summaryRatings.defenseRating + summaryShift, 0, 100)),
      },
      stamina: player.stamina,
      durability: player.durability,
      heightInches: player.heightInches,
      weightLbs: player.weightLbs,
      identity: buildProspectIdentity({
        primaryPosition: player.positions.primary,
        skills,
        detailedRatings,
        heightInches: player.heightInches ?? 78,
        weightLbs: player.weightLbs ?? 210,
        durabilityRating: player.durability.rating,
        staminaRating: player.stamina.rating,
        draftYear: input.draftYear,
        age,
        seed: `${classSeed}:historical:${player.playerId}` as Seed,
        compArchetype: archetypeLabelFor(player.positions.primary, skills),
      }),
    });
  }
  const realCount = prospects.length;

  // Fill every remaining slot with a generated prospect. This is the path
  // for draft years the catalog covers only partially (e.g. a 2012 class
  // missing its late picks, or a year between catalog snapshots with no
  // real members at all): the board always carries a full classSize, with
  // generated players continuing the slot curve below the real picks.
  // Names are drawn from the rich region pools and kept clear of every
  // real catalog identity, excluded players, and already-placed prospects
  // by threading the class build state; retries change only the name
  // (nameAttempt), never the player's ratings/body/profile seed.
  const buildState = newProspectClassBuildState(catalogNames);
  const cloneBuildState = (state: ProspectClassBuildState): ProspectClassBuildState => ({
    usedNameKeys: new Set(state.usedNameKeys),
    classSurnames: new Map(state.classSurnames),
    usedNicknames: new Set(state.usedNicknames),
  });
  const fillerQualityOffset = realCount === 0 ? (input.qualityOffset ?? 0) : 0;
  for (let index = realCount; index < classSize; index += 1) {
    const profileSeed = universeProspectProfileSeed(input.runSeed, input.draftYear, String(index));
    let attemptState = cloneBuildState(buildState);
    let candidate = createUniverseProspect({
      draftYear: input.draftYear,
      index,
      classSeed,
      profileSeed,
      buildState: attemptState,
      ...(input.startingQualityRevision === undefined ? {} : { startingQualityRevision: input.startingQualityRevision }),
      ...(fillerQualityOffset === 0 ? {} : { qualityOffset: fillerQualityOffset }),
    });
    let guard = 0;
    while ((usedNames.has(candidate.displayName) || buildState.usedNameKeys.has(normalizeNameKey(candidate.displayName))) && guard < 32) {
      guard += 1;
      attemptState = cloneBuildState(buildState);
      candidate = createUniverseProspect({
        draftYear: input.draftYear,
        index,
        classSeed,
        profileSeed,
        buildState: attemptState,
        nameAttempt: guard,
        ...(input.startingQualityRevision === undefined ? {} : { startingQualityRevision: input.startingQualityRevision }),
        ...(fillerQualityOffset === 0 ? {} : { qualityOffset: fillerQualityOffset }),
      });
    }
    if (usedNames.has(candidate.displayName)) {
      // Practically unreachable with the region pools; guarantee uniqueness
      // with a numeric disambiguator instead of a slot placeholder name.
      let suffix = 2;
      while (usedNames.has(`${candidate.displayName} ${String(suffix)}`)) suffix += 1;
      candidate = { ...candidate, displayName: `${candidate.displayName} ${String(suffix)}` };
    }
    buildState.usedNameKeys.clear();
    for (const key of attemptState.usedNameKeys) buildState.usedNameKeys.add(key);
    buildState.usedNameKeys.add(normalizeNameKey(candidate.displayName));
    buildState.classSurnames.clear();
    for (const [key, value] of attemptState.classSurnames) {
      buildState.classSurnames.set(key, value);
    }
    buildState.usedNicknames.clear();
    for (const key of attemptState.usedNicknames) buildState.usedNicknames.add(key);
    usedNames.add(candidate.displayName);
    prospects.push({ ...candidate, prospectId: `hs-${String(input.draftYear)}-p${String(index + 1).padStart(3, '0')}` });
  }

  return { draftYear: input.draftYear, classSeed, prospects, realCount, syntheticCount: prospects.length - realCount };
}
/** A catalog player's real draft year (late-debut overrides applied). */
export function historicalDraftYearOf(player: UniverseHistoricalPlayer): number | null {
  return effectiveDraftYear(player);
}

/**
 * Every draft year with at least one real class member in the catalog,
 * sorted ascending. Catalog seasons are era snapshots (2012-13 to
 * 2017-18 and 2023-24 onward), so classes between snapshots (2018-2022)
 * are supported through their members' later-season versions.
 */
export function historicalDraftYears(catalog: UniverseHistoricalCatalog): readonly number[] {
  const years = new Set<number>();
  for (const season of catalog.seasons) {
    for (const team of season.teams) {
      for (const player of team.roster) {
        const draftYear = effectiveDraftYear(player);
        if (draftYear !== null) years.add(draftYear);
      }
    }
  }
  return [...years].sort((left, right) => left - right);
}
