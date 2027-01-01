import { PORTRAIT_REGION_BUCKETS, UNIVERSE_DRAFT_CLASS_VERSION, UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS } from '@hoop-rush/data-contracts';
import type { DraftProspect, PlayerAppearanceConfig, UniverseProspect, UniverseState } from '@hoop-rush/data-contracts';
import { createRng } from '../../sim/rng.ts';
import { universeDraftClassSeed, universeProspectProfileSeed } from '../seeds.ts';
import {
  createUniverseProspectClass,
  draftClassQualityOffsetFor,
  universeProspectCount,
  newProspectClassBuildState,
} from '../player-factory.ts';
import { resolveUniverseSettings } from '../universe-settings.ts';
import { APPEARANCE_SIMILARITY_THRESHOLDS, generateUniquePlayerAppearance } from '../../prospect-gen/appearance.ts';
import { buildHistoricalDraftClass, historicalDraftYearOf } from '../scenarios/draft-class.ts';
import type { UniverseHistoricalCatalog } from '../scenarios/types.ts';
import { compareIds } from '../util.ts';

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
 * Permanent Faces.js appearances for synthetic prospects.
 *
 * Classes are regenerated deterministically on every board read, so faces
 * are derived the same way identities and scout reports are: each
 * prospect's face is seeded by run + prospect id, drawn in board order
 * against the class faces already drawn (85% similarity cap) and the
 * faces carried by signed players from other classes (95% cap). This
 * class's own graduates are excluded from the league set, so signing a
 * prospect never reshuffles the remaining board. Historical prospects
 * never enter generation — they resolve real photos via
 * `historicalPlayerId`. Once drafted, the graduate copies the face
 * verbatim, so it survives trades and reloads unchanged.
 */
const PORTRAIT_HERITAGE_WEIGHTS: readonly number[] = [145, 41, 34, 31, 35, 8, 6];

export function _withGeneratedAppearances(
  state: UniverseState,
  draftYear: number,
  prospects: readonly UniverseProspect[],
): UniverseProspect[] {
  if (prospects.length === 0) return [...prospects];
  try {
    const classSeed = universeDraftClassSeed(state.runSeed, draftYear);
    const leagueAppearances: PlayerAppearanceConfig[] = [];
    for (const player of [...state.players, ...state.freeAgentPlayers]) {
      if (player.draftYear === draftYear) continue;
      if (player.appearance !== undefined) leagueAppearances.push(player.appearance);
    }
    const classAppearances: PlayerAppearanceConfig[] = [];
    return prospects.map((prospect) => {
      if (prospect.historicalPlayerId !== undefined) return prospect;
      // Already-stamped prospects (e.g. the UDFA pool re-entering through
      // the scouting board) keep their face; it still counts for the
      // uniqueness of faces drawn after it in this pass.
      if (prospect.appearance !== undefined) {
        classAppearances.push(prospect.appearance);
        return prospect;
      }
      const heritageRng = createRng(`${classSeed}:appearance-heritage:${prospect.prospectId}`);
      const generated = generateUniquePlayerAppearance({
        seed: `${String(state.runSeed)}:appearances:${prospect.prospectId}`,
        age: prospect.age,
        // Generated prospects carry their name-region heritage bucket, so
        // the face matches the name; the weighted roll is only a fallback
        // for prospects without a generated profile.
        heritageBucket: prospect.heritageBucket ?? heritageRng.weightedPick(PORTRAIT_REGION_BUCKETS, PORTRAIT_HERITAGE_WEIGHTS),
        heightInches: prospect.heightInches ?? 78,
        primaryPosition: prospect.primaryPosition,
        existingGroups: [
          { appearances: classAppearances, threshold: APPEARANCE_SIMILARITY_THRESHOLDS.draftClass },
          { appearances: leagueAppearances, threshold: APPEARANCE_SIMILARITY_THRESHOLDS.league },
        ],
      });
      classAppearances.push(generated.appearance);
      return { ...prospect, appearance: generated.appearance };
    });
  } catch {
    // Faces are presentation only — a board must never fail because the
    // generator could not draw. Prospects fall back to monogram wells.
    return [...prospects];
  }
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
    return _withGeneratedAppearances(state, draftYear, prospects);
  }
  // Names already in the league (from other classes) are taken, so a new
  // class never drafts a duplicate of a rostered player. Graduates of this
  // very class are excluded: counting them would reshuffle the remaining
  // prospects' names after every signing, like the portrait dealer avoids.
  const takenLeagueNames = [...state.players, ...state.freeAgentPlayers]
    .filter((player) => player.draftYear !== draftYear)
    .map((player) => player.displayName);
  return _withGeneratedAppearances(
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
