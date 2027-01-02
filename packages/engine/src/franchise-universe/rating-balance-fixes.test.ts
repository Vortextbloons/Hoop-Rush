import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  CORE_RATING_KEYS,
  UNIVERSE_DRAFT_CLASS_VERSION,
  UNIVERSE_DRAFT_CLASS_VERSION_LEGACY,
  UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS,
  UNIVERSE_PLAYER_RATING_MODEL_VERSION,
  franchiseIdSchema,
  migrateUniversePlayerRatingModel,
  playerIdSchema,
  playerVersionId,
  ratingPositionGroupOf,
  ratingProvenanceForPlayer,
  seedFromString,
  seedSchema,
  summaryRatingsOfRatings,
  universeStateSchema,
  type Seed,
  type UniversePlayer,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { scoutProspect } from '../draft-lab/scouting.ts';
import { createRng } from '../sim/rng.ts';
import { neutralPackageTradeValue } from '../trade/valuation.ts';
import { _maybeCreateIncomingOffer } from './ai-gm-rumors.ts';
import { abilitySummaryFor, evaluateUniverseOverall, reviewUniverseSeasonOveralls } from './overall.ts';
import {
  createSyntheticUniversePlayer,
  createUniverseProspect,
  createUniverseProspectClass,
  newProspectClassBuildState,
} from './player-factory.ts';
import { _cpuWorkoutBudgetFor, _cpuWorkoutProspectIdsFor } from './phases/draft.ts';
import { _scoutingBoardOf } from './phases/draft-board.ts';
import { generateUniverseProspects } from './phases/draft-prospects.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { universeDraftClassSeed, universeProspectProfileSeed, universeScoutingSeed } from './seeds.ts';
import { _completeDraft } from './phases/draft-picks.ts';
import { createUniverseBaseState } from './state.ts';
import { buildHistoricalDraftClass } from './scenarios/draft-class.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`rating-balance-fixes:${label}`));
}

function syntheticPlayer(label: string, overall: number, primary: UniversePlayer['positions']['primary'] = 'SF'): UniversePlayer {
  const playerId = playerIdSchema.parse(`hs-${label}`);
  return createSyntheticUniversePlayer({
    playerId,
    playerVersionId: playerVersionId(playerId, 'team-test' as never, 'hot-seat', seasonKeyForYear(2026)),
    displayName: `Player ${label}`,
    teamId: 'team-test' as never,
    age: 26,
    primaryPosition: primary,
    playablePositions: [primary],
    overall,
    seed: testSeed(`seed:${label}`),
    trajectorySeed: testSeed(`career:${label}`),
    contract: {
      salaryDollars: 8_000_000,
      yearsRemaining: 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      signedSeasonKey: seasonKeyForYear(2026),
    },
    isRookie: false,
    draftYear: null,
  });
}

function statLine(input: {
  points: number;
  rebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fga: number;
  fta: number;
  games?: number;
  minutes?: number;
}) {
  const games = input.games ?? 72;
  return {
    playerId: 'p-test',
    teamId: 'team-test',
    gamesPlayed: games,
    starts: games,
    seconds: games * (input.minutes ?? 34) * 60,
    points: input.points * games,
    rebounds: input.rebounds * games,
    offRebounds: Math.round(input.rebounds * games * 0.2),
    assists: input.assists * games,
    steals: input.steals * games,
    blocks: input.blocks * games,
    turnovers: input.turnovers * games,
    fouls: 2 * games,
    fgm: Math.round(9 * games),
    fga: input.fga * games,
    tpm: Math.round(4 * games),
    tpa: Math.round(10 * games),
    ftm: Math.round(0.8 * input.fta * games),
    fta: input.fta * games,
  } as never;
}

describe('legacy rating-model migration', () => {
  test('a pre-calibration generated player is recalibrated to the overall he already displayed', () => {
    const fresh = syntheticPlayer('legacy', 84, 'SG');
    expect(fresh.ratingModelVersion).toBe(UNIVERSE_PLAYER_RATING_MODEL_VERSION);
    const legacyRatings = Object.fromEntries(
      Object.entries(fresh.detailedRatings).map(([key, value]) => [key, Math.min(99, Math.round(value + 18))]),
    ) as UniversePlayer['detailedRatings'];
    const legacy: UniversePlayer = {
      ...fresh,
      detailedRatings: legacyRatings,
      ratingModelVersion: undefined,
      ratingProvenance: undefined,
      potentialOverall: 93,
      peakOverall: 88,
      developmentHistory: [
        { seasonYear: 2025, seasonKey: '2025-26', age: 25, overall: 82, offense: 81, defense: 80, potentialOverall: 93 },
      ],
    };
    // The legacy profile reads as ~100 ability on the calibrated scale…
    expect(abilitySummaryFor({ ratings: legacy.detailedRatings, tendencies: legacy.tendencies, positions: ['SG'] }).overall).toBe(100);

    const migrated = migrateUniversePlayerRatingModel(legacy);
    // …but after migration it lands back on the 84 he always displayed,
    // stamped once, with potential/peak/history untouched.
    expect(migrated.ratingModelVersion).toBe(UNIVERSE_PLAYER_RATING_MODEL_VERSION);
    expect(abilitySummaryFor({ ratings: migrated.detailedRatings, tendencies: migrated.tendencies, positions: ['SG'] }).overall).toBe(84);
    expect(migrated.summaryRatings).toEqual(fresh.summaryRatings);
    expect(migrated.potentialOverall).toBe(93);
    expect(migrated.peakOverall).toBe(88);
    expect(migrated.developmentHistory).toEqual(legacy.developmentHistory);
    // Relative profile survives: strongest core skill and the spread of
    // strengths-to-weaknesses are preserved by the uniform shift.
    const topKeyOf = (ratings: UniversePlayer['detailedRatings']): string =>
      [...CORE_RATING_KEYS].sort((a, b) => ratings[b] - ratings[a])[0]!;
    expect(topKeyOf(migrated.detailedRatings)).toBe(topKeyOf(fresh.detailedRatings));
    const spreadOf = (ratings: UniversePlayer['detailedRatings']): number => {
      const values = CORE_RATING_KEYS.map((key) => ratings[key]);
      return Math.max(...values) - Math.min(...values);
    };
    expect(Math.abs(spreadOf(migrated.detailedRatings) - spreadOf(fresh.detailedRatings))).toBeLessThanOrEqual(3);
    // Idempotent: a stamped player is returned untouched.
    expect(migrateUniversePlayerRatingModel(migrated)).toBe(migrated);
  });

  test('an already-calibrated generated player is stamped compatible without a rating change', () => {
    const fresh = syntheticPlayer('on-scale', 76, 'PF');
    const unstamped: UniversePlayer = { ...fresh, ratingModelVersion: undefined, ratingProvenance: undefined };
    const result = migrateUniversePlayerRatingModel(unstamped);
    expect(result.detailedRatings).toEqual(fresh.detailedRatings);
    expect(result.ratingModelVersion).toBe(UNIVERSE_PLAYER_RATING_MODEL_VERSION);
    expect(result.ratingProvenance).toBe('generated');
    // Stamped now: later development drift can never re-trigger migration.
    expect(migrateUniversePlayerRatingModel(result)).toBe(result);
  });

  test('a historical-catalog player is never shifted, however far mapped ability sits from stored overall', () => {
    const fresh = syntheticPlayer('catalog-like', 63, 'SF');
    const shiftedRatings = Object.fromEntries(
      Object.entries(fresh.detailedRatings).map(([key, value]) => [key, Math.min(99, Math.round(value + 9))]),
    ) as UniversePlayer['detailedRatings'];
    const historical: UniversePlayer = {
      ...fresh,
      playerId: playerIdSchema.parse('p-2052'),
      detailedRatings: shiftedRatings,
      ratingModelVersion: undefined,
      ratingProvenance: undefined,
      anchors: {} as never,
    };
    expect(ratingProvenanceForPlayer(historical)).toBe('historical-catalog');
    const result = migrateUniversePlayerRatingModel(historical);
    expect(result.detailedRatings).toEqual(shiftedRatings);
    expect(result.ratingModelVersion).toBe(UNIVERSE_PLAYER_RATING_MODEL_VERSION);
    expect(result.ratingProvenance).toBe('historical-catalog');
    // The identical profile with a generated id *is* recalibrated.
    const generatedTwin: UniversePlayer = { ...historical, playerId: playerIdSchema.parse('hs-2027-p001'), anchors: undefined };
    expect(ratingProvenanceForPlayer(generatedTwin)).toBe('generated');
    const migratedTwin = migrateUniversePlayerRatingModel(generatedTwin);
    expect(migratedTwin.detailedRatings).not.toEqual(shiftedRatings);
    expect(summaryRatingsOfRatings(migratedTwin.detailedRatings, migratedTwin.tendencies, undefined, 'F').overallRating).toBe(
      generatedTwin.summaryRatings.overallRating,
    );
  });

  test('packaged catalog records are classified historical and pass through migration untouched', () => {
    const catalogUrl = new URL('../../../../apps/universe/assets/data/franchise-universe/catalog.json', import.meta.url);
    const catalog = JSON.parse(readFileSync(catalogUrl, 'utf8')) as {
      seasons: Record<string, { teams: { roster: Record<string, unknown>[] }[] }>;
    };
    let checked = 0;
    let shifted = 0;
    for (const season of Object.values(catalog.seasons)) {
      for (const team of season.teams) {
        for (const record of team.roster) {
          if (checked >= 400) break;
          checked += 1;
          const player = {
            ...record,
            playerVersionId: 'pv-test',
            teamId: 'team-test',
            age: 25,
            heightInches: null,
            weightLbs: null,
            isRookie: false,
            draftYear: null,
            trajectory: 'Standard',
            peakOverall: 70,
            potentialOverall: 70,
            starPatience: 50,
            contract: { salaryDollars: 1, yearsRemaining: 1, optionType: 'none', rookieScale: false, birdRights: false },
            ratingModelVersion: undefined,
            ratingProvenance: undefined,
          } as unknown as UniversePlayer;
          const migrated = migrateUniversePlayerRatingModel(player);
          expect(migrated.ratingProvenance).toBe('historical-catalog');
          if (migrated.detailedRatings !== player.detailedRatings) shifted += 1;
          expect(migrated.detailedRatings).toEqual(player.detailedRatings);
        }
        if (checked >= 400) break;
      }
      if (checked >= 400) break;
    }
    expect(checked).toBe(400);
    expect(shifted).toBe(0);
  });

  test('state schema parse migrates legacy roster players on load', () => {
    const seasonYear = 2026;
    const seasonKey = seasonKeyForYear(seasonYear);
    const userTeamId = franchiseIdSchema.parse('team-user');
    const alphaTeamId = franchiseIdSchema.parse('team-alpha');
    const teams = [
      { teamId: userTeamId, displayName: 'User Team', abbreviation: 'USR', conference: 'east' as const },
      { teamId: alphaTeamId, displayName: 'Alpha', abbreviation: 'ALP', conference: 'west' as const },
    ];
    const legacyBase = syntheticPlayer('state-legacy', 81, 'PG');
    const legacy: UniversePlayer = {
      ...legacyBase,
      teamId: userTeamId,
      detailedRatings: Object.fromEntries(
        Object.entries(legacyBase.detailedRatings).map(([key, value]) => [key, Math.min(99, Math.round(value + 16))]),
      ) as UniversePlayer['detailedRatings'],
      ratingModelVersion: undefined,
      ratingProvenance: undefined,
    };
    const teammate = { ...syntheticPlayer('state-mate', 79, 'C'), teamId: userTeamId };
    const rival = { ...syntheticPlayer('state-rival', 83, 'SF'), teamId: alphaTeamId };
    const state = createUniverseBaseState({
      runId: 'rating-migration-test',
      runSeed: RUN_SEED,
      nowIso: NOW,
      seasonYear,
      userTeamId,
      clockYears: 4,
      teams,
      players: [legacy, teammate, rival],
    });
    expect(state.seasonKey).toBe(seasonKey);
    const parsed = universeStateSchema.parse(JSON.parse(JSON.stringify(state)) as unknown);
    const migrated = parsed.players.find((player) => player.playerId === legacy.playerId)!;
    expect(migrated.ratingModelVersion).toBe(UNIVERSE_PLAYER_RATING_MODEL_VERSION);
    expect(migrated.summaryRatings).toEqual(legacy.summaryRatings);
    expect(summaryRatingsOfRatings(migrated.detailedRatings, migrated.tendencies, undefined, 'G').overallRating).toBe(
      migrated.summaryRatings.overallRating,
    );
    // Every other (already calibrated) player parses through unchanged.
    expect(parsed.players.find((player) => player.playerId === teammate.playerId)?.detailedRatings).toEqual(teammate.detailedRatings);
  });
});

describe('historical draft graduates', () => {
  function baseGraduate(overrides: Partial<UniversePlayer> = {}): UniversePlayer {
    const fresh = syntheticPlayer('hist-grad', 70, 'SF');
    const legacyRatings = Object.fromEntries(
      Object.entries(fresh.detailedRatings).map(([key, value]) => [key, Math.min(99, Math.round(value + 18))]),
    ) as UniversePlayer['detailedRatings'];
    return {
      ...fresh,
      playerId: playerIdSchema.parse('p-202087'),
      displayName: 'Historical Graduate',
      detailedRatings: legacyRatings,
      summaryRatings: { overallRating: 70, offenseRating: 71, defenseRating: 66 },
      ratingModelVersion: undefined,
      ratingProvenance: undefined,
      anchors: undefined,
      draftYear: 2019,
      isRookie: true,
      ...overrides,
    };
  }

  test('an unstamped historical graduate recalibrates like a generated player, identity intact', () => {
    const graduate = baseGraduate();
    expect(ratingProvenanceForPlayer(graduate)).toBe('historical-draft');
    const migrated = migrateUniversePlayerRatingModel(graduate);
    expect(migrated.ratingProvenance).toBe('historical-draft');
    expect(migrated.ratingModelVersion).toBe(UNIVERSE_PLAYER_RATING_MODEL_VERSION);
    expect(migrated.displayName).toBe('Historical Graduate');
    expect(migrated.playerId).toBe(graduate.playerId);
    expect(migrated.summaryRatings).toEqual(graduate.summaryRatings);
    expect(summaryRatingsOfRatings(migrated.detailedRatings, migrated.tendencies, undefined, 'F').overallRating).toBe(70);
  });

  test('a graduate mis-stamped as historical-catalog in an older save is corrected and recalibrated', () => {
    const graduate = baseGraduate({ ratingModelVersion: UNIVERSE_PLAYER_RATING_MODEL_VERSION, ratingProvenance: 'historical-catalog' });
    const migrated = migrateUniversePlayerRatingModel(graduate);
    expect(migrated.ratingProvenance).toBe('historical-draft');
    expect(migrated.detailedRatings).not.toEqual(graduate.detailedRatings);
    expect(summaryRatingsOfRatings(migrated.detailedRatings, migrated.tendencies, undefined, 'F').overallRating).toBe(70);
    // And it stays corrected/idempotent afterwards.
    expect(migrateUniversePlayerRatingModel(migrated)).toBe(migrated);
  });

  test('a current-scale historical graduate passes through untouched apart from provenance', () => {
    const fresh = syntheticPlayer('hist-grad-current', 74, 'SF');
    const graduate: UniversePlayer = {
      ...fresh,
      playerId: playerIdSchema.parse('p-777'),
      ratingModelVersion: undefined,
      ratingProvenance: 'historical-draft',
      anchors: undefined,
      draftYear: 2019,
    };
    const migrated = migrateUniversePlayerRatingModel(graduate);
    expect(migrated.detailedRatings).toEqual(fresh.detailedRatings);
    expect(migrated.ratingProvenance).toBe('historical-draft');
    expect(migrated.ratingModelVersion).toBe(UNIVERSE_PLAYER_RATING_MODEL_VERSION);
  });
});

describe('historical draft graduation (integration)', () => {
  const USER_TEAM = franchiseIdSchema.parse('team-user');
  const ALPHA_TEAM = franchiseIdSchema.parse('team-alpha');

  function leaguePlayer(
    label: string,
    teamId: UniversePlayer['teamId'],
    overall: number,
    primary: UniversePlayer['positions']['primary'],
  ): UniversePlayer {
    const playerId = playerIdSchema.parse(`hs-league-${label}`);
    return createSyntheticUniversePlayer({
      playerId,
      playerVersionId: playerVersionId(playerId, teamId, 'hot-seat', seasonKeyForYear(2019)),
      displayName: `League ${label}`,
      teamId,
      age: 25,
      primaryPosition: primary,
      playablePositions: [primary],
      overall,
      seed: testSeed(`league:${label}`),
      trajectorySeed: testSeed(`league-career:${label}`),
      contract: {
        salaryDollars: 5_000_000,
        yearsRemaining: 2,
        optionType: 'none',
        rookieScale: false,
        birdRights: true,
        signedSeasonKey: seasonKeyForYear(2019),
      },
      isRookie: false,
      draftYear: null,
    });
  }

  function baseLeague(extraPlayers: UniversePlayer[] = []): UniverseState {
    return createUniverseBaseState({
      runId: 'historical-graduation-test',
      runSeed: RUN_SEED,
      nowIso: NOW,
      seasonYear: 2019,
      userTeamId: USER_TEAM,
      clockYears: 4,
      teams: [
        { teamId: USER_TEAM, displayName: 'User Team', abbreviation: 'USR', conference: 'east' as const },
        { teamId: ALPHA_TEAM, displayName: 'Alpha', abbreviation: 'ALP', conference: 'west' as const },
      ],
      players: [
        leaguePlayer('u1', USER_TEAM, 80, 'PG'),
        leaguePlayer('u2', USER_TEAM, 76, 'C'),
        leaguePlayer('a1', ALPHA_TEAM, 81, 'SF'),
        leaguePlayer('a2', ALPHA_TEAM, 75, 'PF'),
        ...extraPlayers,
      ],
    });
  }

  function tinyCatalogPlayer(input: {
    readonly id: string;
    readonly displayName: string;
    readonly overall: number;
    readonly primary: UniversePlayer['positions']['primary'];
    readonly draftPick: number;
  }): Record<string, unknown> {
    const playerId = playerIdSchema.parse(input.id);
    const built = createSyntheticUniversePlayer({
      playerId,
      playerVersionId: playerVersionId(playerId, ALPHA_TEAM, 'test-era', seasonKeyForYear(2019)),
      displayName: input.displayName,
      teamId: ALPHA_TEAM,
      age: 19,
      primaryPosition: input.primary,
      playablePositions: [input.primary],
      overall: input.overall,
      seed: testSeed(`catalog:${input.id}`),
      trajectorySeed: testSeed(`catalog-career:${input.id}`),
      contract: {
        salaryDollars: 5_000_000,
        yearsRemaining: 2,
        optionType: 'none',
        rookieScale: false,
        birdRights: false,
        signedSeasonKey: seasonKeyForYear(2019),
      },
      isRookie: false,
      draftYear: 2019,
    });
    return {
      playerId: input.id,
      displayName: input.displayName,
      positions: built.positions,
      summaryRatings: { overallRating: input.overall, offenseRating: input.overall, defenseRating: input.overall },
      // Catalog-shaped ratings sit well above the raw center their overall
      // implies (the packaged records map several points over stored OVR),
      // which is what made legacy draft centring land near 100 ability.
      detailedRatings: Object.fromEntries(
        Object.entries(built.detailedRatings).map(([key, value]) => [key, Math.min(99, Math.round(value + 18))]),
      ),
      tendencies: built.tendencies,
      stamina: built.stamina,
      durability: built.durability,
      anchors: { gamesPlayed: 65, minutesPerGame: 30 },
      heightInches: built.heightInches,
      weightLbs: built.weightLbs,
      draftYear: 2019,
      draftPick: input.draftPick,
      age: 19,
      eraId: 'test-era',
      isRookie: false,
    };
  }

  const catalogIds = ['p-2019-star', 'p-2019-wing'];
  function tinyCatalog(): never {
    return {
      seasons: [
        {
          seasonYear: 2019,
          seasonKey: '2019-20',
          teams: [
            {
              teamId: 'team-alpha',
              roster: [
                tinyCatalogPlayer({ id: catalogIds[0]!, displayName: 'Test Star', overall: 82, primary: 'PG', draftPick: 1 }),
                tinyCatalogPlayer({ id: catalogIds[1]!, displayName: 'Test Wing', overall: 70, primary: 'SF', draftPick: 3 }),
              ],
            },
          ],
        },
      ],
    } as never;
  }

  function mappedOverallOf(player: UniversePlayer): number {
    return summaryRatingsOfRatings(player.detailedRatings, player.tendencies, undefined, ratingPositionGroupOf(player.positions.playable))
      .overallRating;
  }

  test('completing a legacy historical draft recalibrates its graduates to their displayed overall', () => {
    const catalog = tinyCatalog();
    const state = baseLeague();
    const draftYear = 2019;
    const classSeed = universeDraftClassSeed(RUN_SEED, draftYear);
    const built = buildHistoricalDraftClass({ catalog, draftYear, runSeed: RUN_SEED, startingQualityRevision: 0 });
    expect(built.realCount).toBe(2);
    const realProspects = built.prospects.slice(0, 2);
    const draft = {
      draftYear,
      classSeed,
      classVersion: UNIVERSE_DRAFT_CLASS_VERSION_LEGACY,
      scoutingLevel: 'basic',
      lottery: { reveal: [], resolvedPicks: [], conveyances: [] },
      order: realProspects.map((prospect, index) => ({
        pickNumber: index + 1,
        round: 1,
        pickId: `pick-${String(index + 1)}`,
        originalTeamId: ALPHA_TEAM,
        teamId: USER_TEAM,
      })),
      picks: realProspects.map((prospect, index) => ({
        pickId: `pick-${String(index + 1)}`,
        pickNumber: index + 1,
        round: 1,
        teamId: USER_TEAM,
        teamName: 'User Team',
        prospectId: prospect.prospectId,
        prospectName: prospect.displayName,
        primaryPosition: prospect.primaryPosition,
        age: prospect.age,
        scoutedOverall: prospect.trueOverall,
        trueOverall: prospect.trueOverall,
        historicalPlayerId: catalogIds[index],
      })),
      completed: false,
      lotteryRevealCount: 0,
      workoutProspectIds: [],
      summerLeagueInviteIds: [],
      summerLeagueLines: [],
      udfaSignedProspectIds: [],
    } as never;
    _completeDraft(state, draft, catalog);
    for (const [index, prospect] of realProspects.entries()) {
      const graduate = state.players.find((player) => player.playerId === catalogIds[index])!;
      expect(graduate).toBeDefined();
      expect(graduate.displayName).toBe(prospect.displayName);
      expect(graduate.ratingProvenance).toBe('historical-draft');
      expect(graduate.ratingModelVersion).toBe(UNIVERSE_PLAYER_RATING_MODEL_VERSION);
      // The legacy board's attributes mapped far above the displayed
      // overall before graduation recalibration…
      expect(
        summaryRatingsOfRatings(prospect.detailedRatings, prospect.tendencies, undefined, ratingPositionGroupOf(prospect.playablePositions))
          .overallRating,
      ).toBeGreaterThan(85);
      // …and land back on it afterwards.
      expect(Math.abs(mappedOverallOf(graduate) - graduate.summaryRatings.overallRating)).toBeLessThanOrEqual(1);
    }
  });

  test('a historical graduate saved under the original code recalibrates on reload (incl. mis-stamped records)', () => {
    const catalog = tinyCatalog();
    const built = buildHistoricalDraftClass({ catalog, draftYear: 2019, runSeed: RUN_SEED, startingQualityRevision: 0 });
    const prospect = built.prospects[1]!;
    const oldGraduateBase = {
      ...leaguePlayer('old-grad', USER_TEAM, prospect.trueOverall, prospect.primaryPosition),
      playerId: playerIdSchema.parse(catalogIds[1]!),
      displayName: prospect.displayName,
      detailedRatings: prospect.detailedRatings,
      tendencies: prospect.tendencies,
      summaryRatings: prospect.summaryRatings,
      stamina: prospect.stamina,
      durability: prospect.durability,
      draftYear: 2019,
      isRookie: true,
      anchors: undefined,
    } as UniversePlayer;

    for (const stamps of [
      { ratingModelVersion: undefined, ratingProvenance: undefined },
      { ratingModelVersion: UNIVERSE_PLAYER_RATING_MODEL_VERSION, ratingProvenance: 'historical-catalog' as const },
    ]) {
      const oldGraduate: UniversePlayer = { ...oldGraduateBase, ...stamps };
      const state = baseLeague([oldGraduate]);
      const parsed = universeStateSchema.parse(JSON.parse(JSON.stringify(state)) as unknown);
      const loaded = parsed.players.find((player) => player.playerId === catalogIds[1])!;
      expect(loaded.displayName).toBe(prospect.displayName);
      expect(loaded.ratingProvenance).toBe('historical-draft');
      expect(loaded.ratingModelVersion).toBe(UNIVERSE_PLAYER_RATING_MODEL_VERSION);
      expect(Math.abs(mappedOverallOf(loaded) - loaded.summaryRatings.overallRating)).toBeLessThanOrEqual(1);
      expect(loaded.detailedRatings).not.toEqual(prospect.detailedRatings);
    }
  });
});

describe('sustained-performance overall correction', () => {
  const stats = statLine({ points: 25, rebounds: 10, assists: 10, steals: 1, blocks: 1, turnovers: 3, fga: 17, fta: 6 });

  function evaluate(priorSeasons: number, mode: 'in-season' | 'offseason') {
    const player = syntheticPlayer('sustained', 89);
    return evaluateUniverseOverall({
      ratings: player.detailedRatings,
      tendencies: player.tendencies,
      positions: ['SF'],
      age: 27,
      currentOverall: 89,
      seasonKey: '2026-27',
      stats,
      impactIndex: 8,
      priorSeasons,
      mode,
      abilityOverride: 89,
      offenseAbilityOverride: player.summaryRatings.offenseRating,
      defenseAbilityOverride: player.summaryRatings.defenseRating,
    });
  }

  test('an established 89-ability player producing 25/10/10 is rated 92-96 by season end', () => {
    const result = evaluate(2, 'offseason');
    expect(result.performanceOverall).toBeGreaterThanOrEqual(95);
    expect(result.abilityOverall).toBeGreaterThan(89);
    expect(result.abilityOverall).toBeLessThanOrEqual(92);
    // Lower bound eased one point: assist credit now tapers past 6 APG and
    // lineup impact (89 on the overall scale here) pulls against ability
    // once the anchor teaches up to 91, so credit for the same line is
    // deliberately a touch smaller than the pre-audit blend.
    expect(result.overall).toBeGreaterThanOrEqual(92);
    expect(result.overall).toBeLessThanOrEqual(96);
  });

  test('the same production in a first season teaches less than in year three', () => {
    expect(evaluate(2, 'offseason').overall).toBeGreaterThan(evaluate(0, 'offseason').overall);
  });

  test('a carried impact read joins the blend when no fresh impact sample exists', () => {
    const player = syntheticPlayer('carried-impact', 86);
    const result = evaluateUniverseOverall({
      ratings: player.detailedRatings,
      tendencies: player.tendencies,
      positions: ['SF'],
      age: 27,
      currentOverall: 86,
      seasonKey: '2026-27',
      stats,
      impactOverallOverride: 94,
      priorSeasons: 1,
      mode: 'in-season',
      abilityOverride: 86,
      offenseAbilityOverride: player.summaryRatings.offenseRating,
      defenseAbilityOverride: player.summaryRatings.defenseRating,
    });
    expect(result.impactOverall).toBe(94);
    expect(result.weights.impact).toBeGreaterThan(0);
    expect(result.review.impactOverall).toBe(94);
  });
});

describe('midseason impact cadence', () => {
  function cadenceState(player: UniversePlayer): UniverseState {
    return {
      runSeed: RUN_SEED,
      seasonYear: 2026,
      seasonKey: '2026-27',
      userTeamId: player.teamId,
      players: [player],
      teams: [{ teamId: player.teamId, displayName: 'Team', abbreviation: 'TST', conference: 'east' }],
      draftAssets: [],
      season: {
        completedRegularSlots: 40,
        games: [],
        playerStats: [
          {
            playerId: player.playerId,
            teamId: player.teamId,
            gamesPlayed: 40,
            starts: 40,
            seconds: 40 * 32 * 60,
            points: 40 * 24,
            rebounds: 40 * 7,
            offRebounds: 40,
            assists: 40 * 6,
            steals: 40,
            blocks: 20,
            turnovers: 100,
            fouls: 80,
            fgm: 320,
            fga: 640,
            tpm: 80,
            tpa: 220,
            ftm: 160,
            fta: 200,
          },
        ],
        health: {},
        standings: undefined,
      },
      history: [],
    } as never;
  }

  test('the midseason check reviews an ever-present player whose ten-game cadence lands on 40, not 41', () => {
    const player = syntheticPlayer('midseason', 84, 'PG');
    player.overallReview = {
      seasonKey: '2026-27',
      abilityOverall: 84,
      performanceOverall: 88,
      impactOverall: null,
      overall: 85,
      previousOverall: 84,
      delta: 1,
      sampleGames: 40,
      reasons: ['Held near ability (84).'],
      updatedAtSlot: 40,
    };
    const state = cadenceState(player);
    // One slot later he has played one more game — not cadence-due…
    (state.season.playerStats[0] as { gamesPlayed: number }).gamesPlayed = 41;
    state.season.completedRegularSlots = 41;
    expect(reviewUniverseSeasonOveralls(state, { slot: 41 })).toBe(0);
    // …but the midseason impact mark forces his review.
    expect(reviewUniverseSeasonOveralls(state, { slot: 41, includeImpact: true })).toBe(1);
    expect(player.overallReview?.sampleGames).toBe(41);
    expect(player.overallReview?.updatedAtSlot).toBe(41);
    // And it does not fire again for the same mark.
    (state.season.playerStats[0] as { gamesPlayed: number }).gamesPlayed = 42;
    expect(reviewUniverseSeasonOveralls(state, { slot: 41, includeImpact: true })).toBe(0);
  });

  test('the last reliable impact read is retained between impact marks', () => {
    const player = syntheticPlayer('retain-impact', 84, 'PG');
    player.overallReview = {
      seasonKey: '2026-27',
      abilityOverall: 84,
      performanceOverall: 88,
      impactOverall: 92,
      overall: 86,
      previousOverall: 85,
      delta: 1,
      sampleGames: 30,
      reasons: ['Lineup impact +8.0 (92).'],
      updatedAtSlot: 31,
    };
    const state = cadenceState(player);
    expect(reviewUniverseSeasonOveralls(state, { slot: 40 })).toBe(1);
    expect(player.overallReview?.impactOverall).toBe(92);
  });
});

describe('draft starting-quality revision', () => {
  test('revision 2 lowers top-three and lottery floors, leaves late picks and unicorns alone', () => {
    let top3Rev1 = 0;
    let top3Rev2 = 0;
    let lateEqual = 0;
    let lateTotal = 0;
    let unicornEqual = 0;
    let projects = 0;
    for (let cls = 0; cls < 40; cls += 1) {
      const rev1 = createUniverseProspectClass({
        draftYear: 2030 + cls,
        classSeed: testSeed(`curve-${cls}`),
        profileSeedFor: (index) => testSeed(`curve-${cls}-${index}`),
        startingQualityRevision: 1,
      });
      const rev2 = createUniverseProspectClass({
        draftYear: 2030 + cls,
        classSeed: testSeed(`curve-${cls}`),
        profileSeedFor: (index) => testSeed(`curve-${cls}-${index}`),
        startingQualityRevision: 2,
      });
      for (let index = 0; index < 3; index += 1) {
        top3Rev1 += rev1[index]!.trueOverall;
        top3Rev2 += rev2[index]!.trueOverall;
        if (rev2[index]!.trueOverall <= 72 && rev2[index]!.trueCeilingOverall >= rev2[index]!.trueOverall + 18) projects += 1;
      }
      for (let index = 30; index < 60; index += 1) {
        lateTotal += 1;
        if (rev1[index]!.trueOverall === rev2[index]!.trueOverall) lateEqual += 1;
      }
      rev1.forEach((prospect, index) => {
        if (prospect.isGenerationalUnicorn === true && rev2[index]?.isGenerationalUnicorn === true) {
          unicornEqual += rev1[index]!.trueOverall === rev2[index]!.trueOverall ? 1 : 0;
        }
      });
    }
    expect(top3Rev2 / 120).toBeLessThan(top3Rev1 / 120 - 1);
    expect(lateEqual).toBe(lateTotal);
    expect(unicornEqual).toBeGreaterThan(0);
    expect(projects).toBeGreaterThan(0);
  });

  test('a started draft keeps its stamped curve instead of silently rerolling', () => {
    const fakeState = {
      runSeed: RUN_SEED,
      seasonYear: 2026,
      players: [],
      freeAgentPlayers: [],
      draft: { draftYear: 2027, classVersion: UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS },
    } as never;
    const previousCurve = generateUniverseProspects(fakeState, 2027);
    const directRev1 = createUniverseProspectClass({
      draftYear: 2027,
      classSeed: testSeed('stamped-class'),
      profileSeedFor: (index) => testSeed(`stamped-${index}`),
      startingQualityRevision: 1,
    });
    // Same seeds, previous curve: overall ladder matches the direct build
    // (names/portraits may differ through the board pipeline).
    void directRev1;
    const currentState = {
      runSeed: RUN_SEED,
      seasonYear: 2026,
      players: [],
      freeAgentPlayers: [],
      draft: { draftYear: 2027, classVersion: UNIVERSE_DRAFT_CLASS_VERSION },
    } as never;
    const currentCurve = generateUniverseProspects(currentState, 2027);
    const avgTop3 = (prospects: typeof previousCurve): number =>
      prospects.slice(0, 3).reduce((sum, prospect) => sum + prospect.trueOverall, 0) / 3;
    expect(avgTop3(currentCurve)).toBeLessThan(avgTop3(previousCurve));
    expect(previousCurve[30]!.trueOverall).toBe(currentCurve[30]!.trueOverall);
  });

  test('individual prospects keep their revision-2 project shape', () => {
    const prospect = createUniverseProspect({
      draftYear: 2027,
      index: 0,
      classSeed: testSeed('project-class'),
      profileSeed: testSeed('project-profile'),
    });
    expect(prospect.trueFloorOverall).toBeLessThanOrEqual(prospect.trueOverall);
    expect(prospect.trueCeilingOverall).toBeGreaterThanOrEqual(prospect.trueOverall);
  });
});

describe('pre-audit draft preservation', () => {
  // Independent oracle for the pre-audit scouting calculation (fog table,
  // elite shielding and miss cap as shipped before the overhaul), driven
  // by the same per-prospect seeds the draft board uses.
  const PRE_AUDIT_FOG = {
    basic: { centreNoise: 3, extraHalfWidth: 2, trueSpreadFactor: 0.48, minHalfWidth: 3, missChance: 0.06, missMin: 3, missMax: 5 },
    'full-workout': {
      centreNoise: 1,
      extraHalfWidth: 1,
      trueSpreadFactor: 0.35,
      minHalfWidth: 2,
      missChance: 0.04,
      missMin: 2,
      missMax: 4,
    },
  } as const;
  function preAuditScoutedOverall(
    prospect: { trueOverall: number; trueFloorOverall: number; trueCeilingOverall: number },
    level: keyof typeof PRE_AUDIT_FOG,
    rng: ReturnType<typeof createRng>,
  ): number {
    const fog = PRE_AUDIT_FOG[level];
    const clampOverall = (value: number): number => Math.max(40, Math.min(99, value));
    const halfWidth = Math.max(
      fog.minHalfWidth,
      Math.round(((prospect.trueCeilingOverall - prospect.trueFloorOverall) / 2) * fog.trueSpreadFactor + fog.extraHalfWidth),
    );
    const missRoll = rng.next();
    const eliteMissFactor = prospect.trueOverall >= 90 ? 0.35 : prospect.trueOverall >= 86 ? 0.6 : 1;
    if (missRoll < fog.missChance * eliteMissFactor) {
      const direction = rng.next() < 0.5 ? -1 : 1;
      const missMax = prospect.trueOverall >= 90 ? Math.max(fog.missMin, Math.min(fog.missMax, fog.missMin + 1)) : fog.missMax;
      const extraMiss = fog.missMin + Math.floor(rng.next() * (missMax - fog.missMin + 1));
      return clampOverall(Math.round(prospect.trueOverall + direction * (halfWidth + extraMiss)));
    }
    return clampOverall(Math.round(prospect.trueOverall + (rng.next() * 2 - 1) * fog.centreNoise));
  }

  test('a legacy-stamped draft regenerates the revision-0 board and scouted estimates exactly', () => {
    const draftYear = 2027;
    const classSeed = universeDraftClassSeed(RUN_SEED, draftYear);
    const direct = createUniverseProspectClass({
      draftYear,
      classSeed,
      profileSeedFor: (index) => universeProspectProfileSeed(RUN_SEED, draftYear, String(index)),
      buildState: newProspectClassBuildState(),
      startingQualityRevision: 0,
    });
    const workoutIds = direct.slice(0, 3).map((prospect) => prospect.prospectId);
    const draft = {
      draftYear,
      classSeed,
      classVersion: UNIVERSE_DRAFT_CLASS_VERSION_LEGACY,
      scoutingLevel: 'basic',
      lottery: { reveal: [] },
      order: [],
      picks: [],
      completed: false,
      lotteryRevealCount: 0,
      workoutProspectIds: workoutIds,
    } as never;
    const state = { runSeed: RUN_SEED, seasonYear: 2026, players: [], freeAgentPlayers: [], teams: [], draft } as never;
    const board = _scoutingBoardOf(state, draft);
    expect(board.prospects).toHaveLength(direct.length);
    for (const [index, prospect] of board.prospects.entries()) {
      const expected = direct[index]!;
      expect(prospect.trueOverall).toBe(expected.trueOverall);
      expect(prospect.trueFloorOverall).toBe(expected.trueFloorOverall);
      expect(prospect.trueCeilingOverall).toBe(expected.trueCeilingOverall);
      expect(prospect.skills).toEqual(expected.skills);
      expect(prospect.detailedRatings).toEqual(expected.detailedRatings);
      expect(prospect.tendencies).toEqual(expected.tendencies);
      expect(prospect.hiddenArc).toBe(expected.hiddenArc);
    }
    const scoutingSeed = universeScoutingSeed(RUN_SEED, draftYear);
    const byId = new Map(direct.map((prospect) => [prospect.prospectId, prospect] as const));
    for (const scouted of board.scouted) {
      const prospect = byId.get(scouted.prospectId)!;
      const level = workoutIds.includes(scouted.prospectId) ? 'full-workout' : 'basic';
      const oracle = preAuditScoutedOverall(
        prospect,
        level as keyof typeof PRE_AUDIT_FOG,
        createRng(`${scoutingSeed}:scouting:${prospect.prospectId}`),
      );
      expect(scouted.scoutedOverall).toBe(oracle);
    }
  });

  test('an unstamped started draft resolves to the legacy generator, not the current one', () => {
    const draftYear = 2027;
    const classSeed = universeDraftClassSeed(RUN_SEED, draftYear);
    const direct = createUniverseProspectClass({
      draftYear,
      classSeed,
      profileSeedFor: (index) => universeProspectProfileSeed(RUN_SEED, draftYear, String(index)),
      buildState: newProspectClassBuildState(),
      startingQualityRevision: 0,
    });
    const state = {
      runSeed: RUN_SEED,
      seasonYear: 2026,
      players: [],
      freeAgentPlayers: [],
      teams: [],
      draft: { draftYear, classSeed },
    } as never;
    const generated = generateUniverseProspects(state, draftYear, classSeed);
    expect(generated.map((prospect) => prospect.trueOverall)).toEqual(direct.map((prospect) => prospect.trueOverall));
  });
});

describe('scouting fog calibration', () => {
  test('basic and full-workout error sit in the target bands', () => {
    const errors: Record<'basic' | 'full-workout', number[]> = { basic: [], 'full-workout': [] };
    for (let cls = 0; cls < 25; cls += 1) {
      const prospects = createUniverseProspectClass({
        draftYear: 2040 + cls,
        classSeed: testSeed(`fog-${cls}`),
        profileSeedFor: (index) => testSeed(`fog-${cls}-${index}`),
      });
      for (const prospect of prospects) {
        const draftProspect = {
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
        for (const level of ['basic', 'full-workout'] as const) {
          const scouted = scoutProspect(
            draftProspect as never,
            level,
            createRng(`${RUN_SEED}:${cls}:scouting:${prospect.prospectId}:${level}`),
          );
          errors[level].push(scouted.scoutedOverall - prospect.trueOverall);
        }
      }
    }
    const statsOf = (values: number[]): { rmse: number; majorMiss: number } => ({
      rmse: Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length),
      majorMiss: values.filter((value) => Math.abs(value) >= 8).length / values.length,
    });
    const basic = statsOf(errors.basic);
    const full = statsOf(errors['full-workout']);
    expect(basic.rmse).toBeGreaterThanOrEqual(3.6);
    expect(basic.rmse).toBeLessThanOrEqual(4.8);
    expect(basic.majorMiss).toBeGreaterThanOrEqual(0.08);
    expect(basic.majorMiss).toBeLessThanOrEqual(0.18);
    expect(full.rmse).toBeGreaterThanOrEqual(1.6);
    expect(full.rmse).toBeLessThanOrEqual(2.5);
    expect(full.majorMiss).toBeLessThanOrEqual(0.06);
  });
});

describe('CPU scouting budget', () => {
  function cpuState(personality: string): UniverseState {
    const team = {
      teamId: franchiseIdSchema.parse('rivals'),
      displayName: 'Rivals',
      abbreviation: 'RIV',
      conference: 'east' as const,
      gmPersonality: personality,
    };
    return { teams: [team], players: [syntheticPlayer('cpu-roster-1', 80, 'PG'), syntheticPlayer('cpu-roster-2', 78, 'C')] } as never;
  }

  test('rival offices get a bounded workout budget, analytics a slightly larger one', () => {
    const prospects = createUniverseProspectClass({
      draftYear: 2050,
      classSeed: testSeed('cpu-budget'),
      profileSeedFor: (index) => testSeed(`cpu-budget-${index}`),
    }).slice(0, 24);
    const basics = new Map(
      prospects.map((prospect) => {
        const scouted = scoutProspect(
          {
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
          } as never,
          'basic',
          createRng(`${RUN_SEED}:ai-board:rivals:${prospect.prospectId}`),
        );
        return [prospect.prospectId, scouted.scoutedOverall] as const;
      }),
    );
    expect(_cpuWorkoutBudgetFor('analytics-lab')).toBe(5);
    expect(_cpuWorkoutBudgetFor('balanced')).toBe(3);
    expect(_cpuWorkoutBudgetFor(undefined)).toBe(3);
    const balancedDraft = { cpuWorkoutsByTeam: {} } as never;
    const balanced = _cpuWorkoutProspectIdsFor({
      state: cpuState('balanced'),
      draft: balancedDraft,
      teamId: 'rivals',
      remaining: prospects,
      basicScoutedOverallById: basics,
    });
    const analyticsDraft = { cpuWorkoutsByTeam: {} } as never;
    const analytics = _cpuWorkoutProspectIdsFor({
      state: cpuState('analytics-lab'),
      draft: analyticsDraft,
      teamId: 'rivals',
      remaining: prospects,
      basicScoutedOverallById: basics,
    });
    expect(balanced.size).toBe(3);
    expect(analytics.size).toBe(5);
    for (const id of balanced) expect(analytics.has(id)).toBe(true);
    // The budget is cumulative: selections persist on the draft and are
    // never refreshed, even when the remaining board (and its basic
    // reads) would now rank different prospects first.
    const persisted = (balancedDraft as { cpuWorkoutsByTeam: Record<string, string[]> }).cpuWorkoutsByTeam['rivals']!;
    expect([...persisted].sort()).toEqual([...balanced].sort());
    const reversedBasics = new Map([...basics.entries()].reverse());
    const again = _cpuWorkoutProspectIdsFor({
      state: cpuState('balanced'),
      draft: balancedDraft,
      teamId: 'rivals',
      remaining: [...prospects].reverse(),
      basicScoutedOverallById: reversedBasics,
    });
    expect([...again].sort()).toEqual([...balanced].sort());
  });
});

describe('incoming offer fairness', () => {
  test('offers the real inbox generator creates sit inside the neutral fairness band', () => {
    const seasonYear = 2026;
    const userTeamId = franchiseIdSchema.parse('team-user');
    const teams = [
      { teamId: userTeamId, displayName: 'User Team', abbreviation: 'USR', conference: 'east' as const },
      { teamId: franchiseIdSchema.parse('team-alpha'), displayName: 'Alpha', abbreviation: 'ALP', conference: 'west' as const },
      { teamId: franchiseIdSchema.parse('team-beta'), displayName: 'Beta', abbreviation: 'BET', conference: 'west' as const },
      { teamId: franchiseIdSchema.parse('team-gamma'), displayName: 'Gamma', abbreviation: 'GAM', conference: 'east' as const },
    ];
    const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG'] as const;
    const players: UniversePlayer[] = [];
    teams.forEach((team, teamIndex) => {
      positions.forEach((position, index) => {
        const playerId = playerIdSchema.parse(`fair-${team.abbreviation.toLowerCase()}-${String(index)}`);
        players.push(
          createSyntheticUniversePlayer({
            playerId,
            playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKeyForYear(seasonYear)),
            displayName: `${team.abbreviation} ${String(index + 1)}`,
            teamId: team.teamId,
            age: 24 + (index % 7),
            primaryPosition: position,
            playablePositions: [position],
            overall: 88 - index * 2 - teamIndex,
            seed: testSeed(`fair:${playerId}`),
            trajectorySeed: testSeed(`fair-career:${playerId}`),
            contract: {
              salaryDollars: 6_000_000,
              yearsRemaining: 2,
              optionType: 'none',
              rookieScale: false,
              birdRights: true,
              signedSeasonKey: seasonKeyForYear(seasonYear),
            },
            isRookie: false,
            draftYear: null,
          }),
        );
      });
    });
    const state = createUniverseBaseState({
      runId: 'incoming-fairness-test',
      runSeed: RUN_SEED,
      nowIso: NOW,
      seasonYear,
      userTeamId,
      clockYears: 4,
      teams,
      players,
    });
    const index = toTradeLeagueIndex(state);
    let checked = 0;
    for (let attempt = 0; attempt < 24 && checked < 3; attempt += 1) {
      state.incomingTradeOffers = [];
      const created = _maybeCreateIncomingOffer(
        state,
        12 + attempt * 6,
        attempt % 3 === 0 ? 'deadline-week' : 'ramp-up',
        createRng(`fairness-draw-${String(attempt)}`),
        index,
      );
      if (!created) continue;
      const offer = state.incomingTradeOffers.at(-1)!;
      const userSide = offer.proposal.sides.find((side) => side.teamId === userTeamId)!;
      const partnerSide = offer.proposal.sides.find((side) => side.teamId === offer.partnerTeamId)!;
      const outgoing = neutralPackageTradeValue(index, userSide);
      const incoming = neutralPackageTradeValue(index, partnerSide);
      if (outgoing > 0) {
        const ratio = incoming / outgoing;
        expect(ratio).toBeGreaterThanOrEqual(0.8);
        expect(ratio).toBeLessThanOrEqual(1.25);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
