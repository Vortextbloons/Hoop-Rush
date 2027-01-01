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
  type PlayerAppearanceConfig,
  type PlayerId,
  type Position,
  type RebuildRushPlayerDefinition,
  type RebuildRushScenarioDefinition,
  type UniversePlayer,
} from '@hoop-rush/data-contracts';
import { progressionSummaryOf } from '../../../progression/index.ts';
import { calibrateRatingsToOverall, ratingPositionGroupFor } from '../../../skill-splits.ts';
import { clamp, round1 } from '../../../domain/math.ts';
import { buildProspectIdentity } from '../../prospect-identity.ts';
import { createRng } from '../../../sim/rng.ts';
import { templateRatings, templateTendencies, REBUILD_RUSH_PLAYER_TEMPLATE_LIBRARY } from './player-templates.ts';
import { generatePlayerAppearance, type AppearanceHints } from '../../../prospect-gen/appearance.ts';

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
  player: RebuildRushPlayerDefinition,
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
    age: player.age,
    heritageBucket: authored?.region ?? 'north-american',
    heightInches: player.heightInches,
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

export function buildRebuildRushPlayer(definition: RebuildRushScenarioDefinition, player: RebuildRushPlayerDefinition): UniversePlayer {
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
    playerVersionId: playerVersionId(playerId, definition.team.teamId, 'rebuild-rush', definition.season.seasonKey),
    displayName: player.displayName,
    teamId: definition.team.teamId,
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
  };
}

export function buildRebuildRushUserRoster(definition: RebuildRushScenarioDefinition): UniversePlayer[] {
  return definition.roster.players.map((player) => buildRebuildRushPlayer(definition, player));
}
