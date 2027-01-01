import {
  APPEARANCE_HAIR_COLORS,
  APPEARANCE_SKIN_TONE_PALETTES,
  SEASON_DURABILITY_VERSION,
  SEASON_STAMINA_VERSION,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  simulationRatingsSchema,
  summaryRatingsOfRatings,
  type AppearanceHairId,
  type FranchiseId,
  type PlayerAppearanceConfig,
  type PlayerId,
  type Position,
  type RebuildRushModifiedPlayerDefinition,
  type RebuildRushPlayerDefinition,
  type RebuildRushRosterPlayerDefinition,
  type RebuildRushScenarioDefinition,
  type RebuildRushSourcePlayerDefinition,
  type Seed,
  type UniversePlayer,
} from '@hoop-rush/data-contracts';
import { progressionSummaryOf } from '../../../progression/index.ts';
import { calibrateRatingsToOverall, ratingPositionGroupFor } from '../../../skill-splits.ts';
import { clamp, round1 } from '../../../domain/math.ts';
import { buildProspectIdentity } from '../../prospect-identity.ts';
import { createRng } from '../../../sim/rng.ts';
import { templateRatings, templateTendencies, REBUILD_RUSH_PLAYER_TEMPLATE_LIBRARY } from './player-templates.ts';
import { generatePlayerAppearance, type AppearanceHints } from '../../../prospect-gen/appearance.ts';
import { toUniverseHistoricalPlayer } from '../../scenarios/roster-builder.ts';
import type { UniverseHistoricalCatalog, UniverseHistoricalPlayer } from '../../scenarios/types.ts';

export function rebuildRushPlayerId(scenarioId: string, contentId: string): PlayerId {
  return playerIdSchema.parse(`rr-${scenarioId.slice(0, 12)}-${contentId}`.slice(0, 64));
}

const REBUILD_RUSH_HAIR_BY_STYLE: Readonly<Record<string, readonly AppearanceHairId[]>> = {
  'short-fade': ['short-fade', 'crop-fade'],
  'buzz-cut': ['crop', 'short-bald'],
  locs: ['dreads'],
  braids: ['cornrows'],
  curls: ['curly', 'curlyFade1'],
  afro: ['afro', 'afro2'],
  'swept-back': ['parted', 'messy-short'],
  bald: ['bald'],
  waves: ['short3', 'short-fade-2'],
};

/**
 * Permanent Faces.js appearance for an authored Rebuild Rush player.
 * Content appearance hints (skin tone, haircut, hair color, face gear,
 * region) are honored as generator constraints; everything else is
 * drawn deterministically from the scenario + content id, so the same
 * scenario always deals the same faces offline — no external avatars.
 */
export function rebuildRushAppearanceFor(
  scenarioId: string,
  player: Pick<RebuildRushRosterPlayerDefinition, 'id' | 'age' | 'heightInches' | 'position' | 'appearance'>,
  teamColors?: readonly [string, string, string],
): PlayerAppearanceConfig {
  const authored = player.appearance;
  const seed = `${scenarioId}:${player.id}:appearance`;
  const rng = createRng(seed);
  const hints: AppearanceHints = {};
  if (authored?.skinTone !== undefined) {
    hints.skinColor = rng.pick(APPEARANCE_SKIN_TONE_PALETTES[authored.skinTone]);
  }
  if (authored?.hairStyle !== undefined) {
    const candidates = REBUILD_RUSH_HAIR_BY_STYLE[authored.hairStyle];
    if (candidates !== undefined) hints.hairId = rng.pick(candidates);
  }
  if (authored?.hairColor !== undefined) {
    hints.hairColor = APPEARANCE_HAIR_COLORS[authored.hairColor];
  }
  if (authored?.faceGear === 'terry-headband') hints.accessoriesId = 'headband';
  if (authored?.faceGear === 'rec-spec-goggles') hints.glassesId = 'glasses1-primary';
  if (authored?.faceGear === 'tinted-shades') hints.glassesId = 'glasses2-black';
  return generatePlayerAppearance({
    seed,
    age: player.age ?? 25,
    heritageBucket: authored?.region ?? 'north-american',
    heightInches: player.heightInches ?? 78,
    primaryPosition: player.position,
    buildVibe: authored?.build,
    teamColors,
    hints,
  });
}

function calibratedRatings(
  player: RebuildRushPlayerDefinition,
  playablePositions: readonly Position[],
): {
  ratings: ReturnType<typeof templateRatings>;
  tendencies: ReturnType<typeof templateTendencies>;
  summary: { overallRating: number; offenseRating: number; defenseRating: number };
} {
  const template = REBUILD_RUSH_PLAYER_TEMPLATE_LIBRARY[player.template];
  const target = player.overallTarget ?? template.defaultOverall;
  let ratings = templateRatings(player.template, player.position, player.ratings);
  const tendencies = templateTendencies(player.template, player.position, player.tendencies);
  const playable = [...playablePositions];
  if (player.template === 'tryout-bum') {
    // The open-tryout roster sits on the schema attribute floor (20); keep its
    // stored summary on that same floor scale instead of calibrating it away.
    const floorSummary = progressionSummaryOf(ratings, tendencies, playable.sort());
    return {
      ratings,
      tendencies,
      summary: { overallRating: floorSummary.overall, offenseRating: floorSummary.offense, defenseRating: floorSummary.defense },
    };
  }
  // Explicitly authored content ratings and archetype-defining weaknesses are
  // fixed: overall calibration may only move the remaining attributes. This
  // keeps a 5'9" shooter a bad rebounder/rim protector even at 86 OVR while
  // keeping every non-exceptional roster on the shared calibrated scale.
  const fixedKeys = [
    ...Object.entries(player.ratings ?? {})
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key),
    ...(template.fixedRatingKeys ?? []),
  ];
  const calibrated = calibrateRatingsToOverall({
    ratings: simulationRatingsSchema.parse(ratings),
    tendencies,
    positions: playable,
    targetOverall: target,
    fixedRatingKeys: fixedKeys,
    refineSteps: 64,
  });
  const calibratedRecord = calibrated as unknown as Record<string, number>;
  ratings = Object.fromEntries(
    Object.keys(ratings).map((key) => [key, calibratedRecord[key] ?? ratings[key as keyof typeof ratings]]),
  ) as typeof ratings;
  const summary = summaryRatingsOfRatings(calibrated, tendencies, undefined, ratingPositionGroupFor(playable));
  return {
    ratings: calibrated as typeof ratings,
    tendencies,
    summary: { overallRating: summary.overallRating, offenseRating: summary.offenseRating, defenseRating: summary.defenseRating },
  };
}

function buildCustomRosterPlayer(
  definition: RebuildRushScenarioDefinition,
  player: RebuildRushPlayerDefinition | RebuildRushModifiedPlayerDefinition,
  teamId: FranchiseId,
): UniversePlayer {
  const template = REBUILD_RUSH_PLAYER_TEMPLATE_LIBRARY[player.template];
  const playerId = rebuildRushPlayerId(definition.id, player.id);
  const playable = [...new Set([player.position, ...player.playablePositions])].sort() as Position[];
  const calibrated = calibratedRatings(player, playable);
  const overall = calibrated.summary.overallRating;
  const summary = calibrated.summary;
  const potentialOverall =
    player.potentialOverall !== undefined
      ? Math.max(overall, player.potentialOverall)
      : template.flatPotential
        ? overall
        : clamp(overall + template.potentialHeadroom, overall, 99);
  const trajectory = player.trajectory ?? template.trajectory;
  const seed = `${definition.id}:${player.id}:identity`;
  const identity = buildProspectIdentity({
    primaryPosition: player.position,
    skills: {
      shooting: clamp(Math.round((calibrated.ratings.threePoint + calibrated.ratings.midrange + calibrated.ratings.freeThrow) / 3), 20, 99),
      creation: clamp(
        Math.round((calibrated.ratings.ballHandling + calibrated.ratings.passing + calibrated.ratings.offensiveIq) / 3),
        20,
        99,
      ),
      defense: clamp(
        Math.round((calibrated.ratings.perimeterDefense + calibrated.ratings.interiorDefense + calibrated.ratings.defensiveIq) / 3),
        20,
        99,
      ),
      rebounding: clamp(Math.round((calibrated.ratings.offensiveRebound + calibrated.ratings.defensiveRebound) / 2), 20, 99),
      athleticism: clamp(Math.round((calibrated.ratings.speed + calibrated.ratings.strength + calibrated.ratings.vertical) / 3), 20, 99),
    },
    detailedRatings: calibrated.ratings,
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
    durabilityRating: template.durability,
    staminaRating: template.stamina,
    draftYear: definition.season.seasonYear,
    age: player.age,
    seed: seedSchema.parse(seedFromString(seed)),
    originLabel: player.origin.slice(0, 64),
    compArchetype: template.archetypeDetail,
  });
  const patienceRng = createRng(`${seed}:patience`);
  const basePatience = overall >= 86 ? 88 : overall >= 80 ? 76 : overall >= 74 ? 66 : 58;
  return {
    playerId,
    playerVersionId: playerVersionId(playerId, teamId, 'rebuild-rush', definition.season.seasonKey),
    displayName: player.displayName,
    teamId,
    age: player.age,
    positions: { primary: player.position, secondary: playable.filter((position) => position !== player.position).slice(0, 4), playable },
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
    summaryRatings: { overallRating: overall, offenseRating: summary.offenseRating, defenseRating: summary.defenseRating },
    detailedRatings: calibrated.ratings,
    tendencies: calibrated.tendencies,
    stamina: {
      rating: template.stamina,
      historicalMpg: round1(clamp(14 + (overall - 60) * 0.5, 8, 38)),
      derivationVersion: SEASON_STAMINA_VERSION,
    },
    durability: { rating: template.durability, derivationVersion: SEASON_DURABILITY_VERSION },
    ...(player.nickname !== undefined ? { nickname: player.nickname } : {}),
    identity,
    appearance: rebuildRushAppearanceFor(definition.id, player, [
      definition.theme.primary,
      definition.theme.secondary,
      definition.theme.accent,
    ]),
    isRookie: false,
    draftYear: null,
    trajectory,
    peakOverall: overall,
    potentialOverall,
    starPatience: clamp(basePatience + patienceRng.nextInt(-6, 6), 0, 100),
    contract: {
      salaryDollars: player.contract.salaryDollars,
      yearsRemaining: player.contract.yearsRemaining,
      optionType: player.contract.optionType,
      rookieScale: player.contract.rookieScale,
      birdRights: player.contract.birdRights,
      signedSeasonKey: definition.season.seasonKey,
      ...(player.contract.contractType === undefined ? {} : { contractType: player.contract.contractType }),
      ...(player.contract.noTradeClause === true ? { noTradeClause: true } : {}),
    },
    ...(player.group === undefined ? {} : { scenarioGroup: player.group }),
    ...(player.scenarioIdentity === undefined ? {} : { scenarioIdentity: player.scenarioIdentity }),
    ...('source' in player ? { sourcePlayerId: player.sourcePlayerId, sourceSeasonKey: player.sourceSeasonKey } : {}),
  };
}

function findCatalogSourcePlayer(
  definition: RebuildRushScenarioDefinition,
  entry: RebuildRushSourcePlayerDefinition | RebuildRushModifiedPlayerDefinition,
  catalog: UniverseHistoricalCatalog,
): UniverseHistoricalPlayer {
  const season = catalog.seasons.find((candidate) => candidate.seasonKey === entry.sourceSeasonKey);
  if (season === undefined) {
    throw new Error(
      `Rebuild Rush ${definition.id}: source season ${entry.sourceSeasonKey} for ${entry.displayName} is missing from the historical catalog.`,
    );
  }
  const teams = entry.sourceTeamId === undefined ? season.teams : season.teams.filter((team) => team.teamId === entry.sourceTeamId);
  for (const team of teams) {
    const found = team.roster.find((player) => player.playerId === entry.sourcePlayerId);
    if (found !== undefined) return found;
  }
  throw new Error(
    `Rebuild Rush ${definition.id}: source player ${entry.sourcePlayerId} (${entry.displayName}) was not found in ${entry.sourceSeasonKey}.`,
  );
}

function buildCatalogRosterPlayer(
  definition: RebuildRushScenarioDefinition,
  entry: RebuildRushSourcePlayerDefinition,
  input: { readonly teamId: FranchiseId; readonly catalog: UniverseHistoricalCatalog; readonly runSeed: Seed },
): UniversePlayer {
  const source = findCatalogSourcePlayer(definition, entry, input.catalog);
  const playerId = rebuildRushPlayerId(definition.id, entry.id);
  const catalogPlayer: UniverseHistoricalPlayer = {
    ...source,
    playerId,
    displayName: entry.displayName,
    ...(entry.age === undefined ? {} : { age: entry.age }),
  };
  const built = toUniverseHistoricalPlayer(catalogPlayer, {
    teamId: input.teamId,
    seasonYear: definition.season.seasonYear,
    seasonKey: definition.season.seasonKey,
    runSeed: input.runSeed,
    historyDrift: definition.lockedSettings.historyDrift,
    specs: [],
  });
  const playable = [...new Set([entry.position, ...entry.playablePositions])].sort() as Position[];
  const hasRatingOverrides = entry.ratings !== undefined || entry.tendencies !== undefined;
  const targetChanged = entry.overallTarget !== source.summaryRatings.overallRating;
  let detailedRatings = built.detailedRatings;
  let tendencies = built.tendencies;
  let summaryRatings = built.summaryRatings;
  if (hasRatingOverrides || targetChanged) {
    const mergedRatings = simulationRatingsSchema.parse({ ...built.detailedRatings, ...(entry.ratings ?? {}) });
    tendencies = { ...built.tendencies, ...(entry.tendencies ?? {}) };
    const calibrated = calibrateRatingsToOverall({
      ratings: mergedRatings,
      tendencies,
      positions: playable,
      targetOverall: entry.overallTarget,
      fixedRatingKeys: Object.keys(entry.ratings ?? {}),
      refineSteps: 64,
    });
    detailedRatings = calibrated;
    const summary = summaryRatingsOfRatings(calibrated, tendencies, undefined, ratingPositionGroupFor(playable));
    summaryRatings = { overallRating: summary.overallRating, offenseRating: summary.offenseRating, defenseRating: summary.defenseRating };
  }
  const overall = summaryRatings.overallRating;
  const potentialOverall =
    entry.potentialOverall !== undefined ? Math.max(overall, entry.potentialOverall) : Math.max(overall, built.potentialOverall);
  const heightInches = entry.heightInches ?? built.heightInches;
  const weightLbs = entry.weightLbs ?? built.weightLbs;
  const builtAge = built.age;
  const appearance =
    entry.appearance === undefined
      ? undefined
      : rebuildRushAppearanceFor(
          definition.id,
          { id: entry.id, age: builtAge, heightInches: heightInches ?? 78, position: entry.position, appearance: entry.appearance },
          [definition.theme.primary, definition.theme.secondary, definition.theme.accent],
        );
  const contract =
    entry.contract === undefined
      ? built.contract
      : {
          salaryDollars: entry.contract.salaryDollars,
          yearsRemaining: entry.contract.yearsRemaining,
          optionType: entry.contract.optionType,
          rookieScale: entry.contract.rookieScale,
          birdRights: entry.contract.birdRights,
          signedSeasonKey: definition.season.seasonKey,
          ...(entry.contract.contractType === undefined ? {} : { contractType: entry.contract.contractType }),
          ...(entry.contract.noTradeClause === true ? { noTradeClause: true } : {}),
        };
  return {
    ...built,
    playerId,
    playerVersionId: playerVersionId(playerId, input.teamId, 'rebuild-rush', definition.season.seasonKey),
    displayName: entry.displayName,
    teamId: input.teamId,
    age: builtAge,
    positions: { primary: entry.position, secondary: playable.filter((position) => position !== entry.position).slice(0, 4), playable },
    heightInches,
    weightLbs,
    summaryRatings,
    detailedRatings,
    tendencies,
    durability: {
      rating: entry.durabilityRating ?? built.durability.rating,
      derivationVersion: built.durability.derivationVersion ?? SEASON_DURABILITY_VERSION,
    },
    ...(entry.nickname === undefined ? {} : { nickname: entry.nickname }),
    ...(appearance === undefined ? {} : { appearance }),
    peakOverall: overall,
    potentialOverall,
    trajectory: entry.trajectory ?? built.trajectory,
    contract: { ...contract, signedSeasonKey: contract.signedSeasonKey ?? definition.season.seasonKey },
    sourcePlayerId: entry.sourcePlayerId,
    sourceSeasonKey: entry.sourceSeasonKey,
    ...(entry.group === undefined ? {} : { scenarioGroup: entry.group }),
    ...(entry.scenarioIdentity === undefined ? {} : { scenarioIdentity: entry.scenarioIdentity }),
  };
}

export function buildRebuildRushPlayer(definition: RebuildRushScenarioDefinition, player: RebuildRushPlayerDefinition): UniversePlayer {
  return buildCustomRosterPlayer(definition, player, definition.team.teamId);
}

export interface BuildRebuildRushRosterInput {
  readonly definition: RebuildRushScenarioDefinition;
  readonly entries: readonly RebuildRushRosterPlayerDefinition[];
  readonly teamId: FranchiseId;
  readonly catalog?: UniverseHistoricalCatalog;
  readonly runSeed?: Seed;
}

export function buildRebuildRushRoster(input: BuildRebuildRushRosterInput): UniversePlayer[] {
  return input.entries.map((entry) => {
    if ('source' in entry && entry.source === 'modified') {
      return buildCustomRosterPlayer(input.definition, entry, input.teamId);
    }
    if ('source' in entry) {
      if (input.catalog === undefined || input.runSeed === undefined) {
        throw new Error(`Rebuild Rush ${input.definition.id}: catalog and run seed are required to build source player ${entry.id}.`);
      }
      return buildCatalogRosterPlayer(input.definition, entry, { teamId: input.teamId, catalog: input.catalog, runSeed: input.runSeed });
    }
    return buildCustomRosterPlayer(input.definition, entry, input.teamId);
  });
}

export function buildRebuildRushUserRoster(
  definition: RebuildRushScenarioDefinition,
  options: { readonly catalog?: UniverseHistoricalCatalog; readonly runSeed?: Seed } = {},
): UniversePlayer[] {
  return buildRebuildRushRoster({
    definition,
    entries: definition.roster.players,
    teamId: definition.team.teamId,
    ...(options.catalog === undefined ? {} : { catalog: options.catalog }),
    ...(options.runSeed === undefined ? {} : { runSeed: options.runSeed }),
  });
}
