import type {
  EraSimulationProfile,
  HavocCatalog,
  HavocCatalogSource,
  HavocCreateDraftCommand,
  HavocGameResult,
  HavocHighlight,
  HavocLockedInputs,
  HavocMutationRollup,
  HavocParticipant,
  HavocParticipantLine,
  HavocStatLine,
  HavocTeamResult,
  Position,
  SeasonDraftCandidate,
  SeasonDraftCatalog,
  Seed,
} from '@hoop-rush/data-contracts';
import {
  HAVOC_MUTATION_CATALOG_VERSION,
  HAVOC_RULES_VERSION,
  HAVOC_SCHEMA_VERSION,
  PLAYER_VERSION_ID_VERSION,
  POSITION_NORMALIZATION_VERSION,
  RATINGS_VERSION,
  SEASON_DRAFT_CATALOG_VERSION,
  SEASON_DURABILITY_VERSION,
  SEASON_STAMINA_VERSION,
  contentHashSchema,
  eraSimulationProfileSchema,
  havocCreateDraftCommandSchema,
  havocGameResultSchema,
  havocGameSeed,
  playerIdSchema,
  playerVersionId,
  seasonDraftCandidateSchema,
  seasonDraftCatalogSchema,
  seasonKeySchema,
  seedFromString,
  seedSchema,
} from '@hoop-rush/data-contracts';
import {
  buildHavocEraProfile,
  buildHavocVersionSet,
  buildSeasonDraftCandidate,
  buildSeasonDraftCatalog,
} from '@hoop-rush/test-fixtures';
import { createRng } from '../../sim/rng.ts';
import type { HavocStoredGame } from './api.ts';
import { AdaptHavocCatalog } from './catalog.ts';
import { havocSeasonTotalsOf } from './comparison.ts';
import { havocGameResultDigest } from './digests.ts';
import type { HavocCommandEnvironment } from './draft-commands.ts';
import { createHavocCommandEnvironment } from './draft-commands.ts';
import { HAVOC_MUTATION_DEFINITIONS } from './mutations.ts';

export const HAVOC_TEST_RUN_SEED = seedSchema.parse(seedFromString('havoc-test-run'));
export const HAVOC_TEST_RUN_ID = 'havoc-test-run';
export const GAME_COUNT = 82;

export function buildHavocCatalogSource(catalog: SeasonDraftCatalog): HavocCatalogSource {
  return {
    catalogVersion: catalog.catalogVersion,
    catalogHash: contentHashSchema.parse('ab'.repeat(32)),
    dataVersion: catalog.dataVersion,
    ratingsVersion: catalog.ratingsVersion,
    playerVersionIdVersion: catalog.playerVersionIdVersion,
    positionNormalizationVersion: catalog.positionNormalizationVersion,
  };
}

export interface HavocCatalogFixture {
  readonly catalog: SeasonDraftCatalog;
  readonly source: HavocCatalogSource;
  readonly adapted: HavocCatalog;
}

export function buildHavocCatalogFixture(): HavocCatalogFixture {
  const catalog = buildSeasonDraftCatalog();
  const source = buildHavocCatalogSource(catalog);
  return { catalog, source, adapted: AdaptHavocCatalog(catalog, source) };
}

export function buildHavocEnvironmentFixture(adapted: HavocCatalog): HavocCommandEnvironment {
  return createHavocCommandEnvironment(adapted, {
    rngFactory: createRng,
    definitions: HAVOC_MUTATION_DEFINITIONS,
  });
}

export function buildHavocEraProfileFixture(): EraSimulationProfile {
  return eraSimulationProfileSchema.parse(buildHavocEraProfile());
}

export function buildHavocCreateCommandFixture(
  fixture: HavocCatalogFixture,
  overrides: Partial<HavocCreateDraftCommand> = {},
): HavocCreateDraftCommand {
  return havocCreateDraftCommandSchema.parse({
    schemaVersion: HAVOC_SCHEMA_VERSION,
    commandId: 'cmd-create',
    runId: HAVOC_TEST_RUN_ID,
    command: 'create-havoc-draft',
    runSeed: HAVOC_TEST_RUN_SEED,
    versionSet: buildHavocVersionSet(),
    catalog: fixture.source,
    ...overrides,
  });
}

export function zeroLine(): HavocStatLine {
  return {
    secondsPlayed: 0,
    minutes: 0,
    points: 0,
    fieldGoals: { made: 0, attempted: 0 },
    threes: { made: 0, attempted: 0 },
    freeThrows: { made: 0, attempted: 0 },
    rebounds: { total: 0, offensive: 0, defensive: 0 },
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    chargedFouls: 0,
    adjustments: 0,
  };
}

export function lineFor(
  participant: HavocParticipant,
  overrides?: Partial<HavocStatLine>,
): HavocParticipantLine {
  return {
    instanceId: participant.instanceId,
    kind: participant.kind,
    slot: participant.slot,
    ownerInstanceId: participant.ownerInstanceId,
    sourcePlayerId: participant.source.playerId,
    sourcePlayerVersionId: participant.source.playerVersionId,
    displayName: participant.source.displayName,
    ...zeroLine(),
    ...overrides,
  };
}

export interface SyntheticSpec {
  humanScore: number;
  opponentScore: number;
  humanAdjustments?: number;
  lines?: Record<string, Partial<HavocStatLine>>;
  rollups?: HavocMutationRollup[];
  highlights?: HavocHighlight[];
}

export function syntheticStoredGame(
  locked: HavocLockedInputs,
  gameNumber: number,
  variant: 'havoc' | 'normal',
  spec: SyntheticSpec,
  inputDigest = 'a'.repeat(32),
): HavocStoredGame {
  const entry = locked.schedule[gameNumber - 1];
  if (entry === undefined)
    throw new Error(`test: no schedule entry for game ${String(gameNumber)}`);
  const humanSide = entry.humanHome ? 'home' : 'away';
  const humanParticipants = [
    ...locked.human.starters,
    ...locked.human.replacements.filter(
      (participant) => spec.lines?.[participant.instanceId] !== undefined,
    ),
    ...locked.human.clones.filter(
      (participant) => spec.lines?.[participant.instanceId] !== undefined,
    ),
  ];
  const humanLines = humanParticipants.map((participant) =>
    lineFor(participant, spec.lines?.[participant.instanceId]),
  );
  const opponent = locked.opponents.find((candidate) => candidate.opponentId === entry.opponentId);
  if (opponent === undefined) throw new Error('test: unknown opponent');
  const opponentLines = opponent.team.starters.map((participant) => lineFor(participant));
  const humanTeam: HavocTeamResult = {
    side: humanSide,
    teamId: locked.human.teamId,
    displayName: locked.human.displayName,
    points: spec.humanScore,
    fieldGoals: { made: 0, attempted: 0 },
    threes: { made: 0, attempted: 0 },
    freeThrows: { made: 0, attempted: 0 },
    rebounds: { total: 0, offensive: 0, defensive: 0, team: 0 },
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    adjustments: spec.humanAdjustments ?? 0,
    teamBonusPoints: 0,
    periods: [spec.humanScore, 0, 0, 0],
    courtSeconds: 5 * 48 * 60,
    participants: humanLines,
  };
  const opponentTeam: HavocTeamResult = {
    side: humanSide === 'home' ? 'away' : 'home',
    teamId: opponent.team.teamId,
    displayName: opponent.team.displayName,
    points: spec.opponentScore,
    fieldGoals: { made: 0, attempted: 0 },
    threes: { made: 0, attempted: 0 },
    freeThrows: { made: 0, attempted: 0 },
    rebounds: { total: 0, offensive: 0, defensive: 0, team: 0 },
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    adjustments: 0,
    teamBonusPoints: 0,
    periods: [spec.opponentScore, 0, 0, 0],
    courtSeconds: 5 * 48 * 60,
    participants: opponentLines,
  };
  const home = humanSide === 'home' ? humanTeam : opponentTeam;
  const away = humanSide === 'home' ? opponentTeam : humanTeam;
  const result: HavocGameResult = havocGameResultSchema.parse({
    schemaVersion: 1,
    gameNumber,
    variant,
    seed: havocGameSeed(locked.runSeed, gameNumber),
    engineVersion: 'm3-engine-v24',
    rulesVersion: HAVOC_RULES_VERSION,
    mutationCatalogVersion: HAVOC_MUTATION_CATALOG_VERSION,
    profileVersion: locked.profile.profileVersion,
    dataVersion: locked.versionSet.dataVersion,
    humanSide,
    home,
    away,
    winner:
      spec.humanScore > spec.opponentScore ? humanSide : humanSide === 'home' ? 'away' : 'home',
    overtimePeriods: 0,
    inputDigest,
    rollups: spec.rollups ?? [],
    highlights: spec.highlights ?? [],
  });
  return { gameNumber, result, resultDigest: havocGameResultDigest(result) };
}

export function buildStoredSet(
  locked: HavocLockedInputs,
  variant: 'havoc' | 'normal',
  specFor: (gameNumber: number) => SyntheticSpec,
  options: { count?: number; inputDigest?: string } = {},
): HavocStoredGame[] {
  const count = options.count ?? GAME_COUNT;
  const inputDigest = options.inputDigest ?? 'a'.repeat(32);
  return Array.from({ length: count }, (_value, index) =>
    syntheticStoredGame(locked, index + 1, variant, specFor(index + 1), inputDigest),
  );
}

export function mutationRollup(
  mutationId: HavocMutationRollup['mutationId'],
  ownerInstanceId: string,
  overrides: Partial<HavocMutationRollup> = {},
): HavocMutationRollup {
  return {
    ownerInstanceId,
    mutationId,
    side: 'human',
    triggers: 0,
    pointsDelta: 0,
    freeThrowsGranted: 0,
    turnoversCancelled: 0,
    extraPossessionsEarned: 0,
    extraPossessionsUsed: 0,
    extraPossessionsExpired: 0,
    swapPoints: 0,
    swapSeconds: 0,
    capSeconds: 0,
    activeSeconds: 0,
    ratingChanges: 0,
    ...overrides,
  };
}

export function aggregateOf(games: readonly HavocStoredGame[]) {
  const totals = havocSeasonTotalsOf(games);
  return {
    games: totals.games,
    wins: totals.wins,
    losses: totals.losses,
    pointsFor: totals.pointsFor,
    pointsAgainst: totals.pointsAgainst,
    adjustments: totals.adjustments,
  };
}

export function testSeed(value: string): Seed {
  return seedSchema.parse(seedFromString(value));
}

export function customCandidate(input: {
  readonly playerId: string;
  readonly seasonKey: string;
  readonly franchiseId: string;
  readonly index: number;
  readonly playable: readonly [Position, ...Position[]];
  readonly overall: number;
}): SeasonDraftCandidate {
  const base = buildSeasonDraftCandidate({
    franchiseId: input.franchiseId,
    eraId: '1990s',
    index: input.index,
  });
  return seasonDraftCandidateSchema.parse({
    ...base,
    playerId: playerIdSchema.parse(input.playerId),
    playerVersionId: playerVersionId(input.playerId, input.franchiseId, '1990s', input.seasonKey),
    seasonKey: seasonKeySchema.parse(input.seasonKey),
    displayName: input.playerId,
    positions: {
      primary: input.playable[0],
      secondary: [],
      playable: [...input.playable],
      normalizationVersion: base.positions.normalizationVersion,
    },
    summaryRatings: {
      overallRating: input.overall,
      offenseRating: input.overall,
      defenseRating: input.overall,
    },
  });
}

export function customCatalog(candidates: readonly SeasonDraftCandidate[]): SeasonDraftCatalog {
  const first = candidates[0];
  if (first === undefined) throw new Error('custom catalog requires a candidate');
  return seasonDraftCatalogSchema.parse({
    schemaVersion: 1,
    catalogVersion: SEASON_DRAFT_CATALOG_VERSION,
    dataVersion: `m10-${RATINGS_VERSION}`,
    ratingsVersion: RATINGS_VERSION,
    positionNormalizationVersion: POSITION_NORMALIZATION_VERSION,
    playerVersionIdVersion: PLAYER_VERSION_ID_VERSION,
    staminaVersion: SEASON_STAMINA_VERSION,
    durabilityVersion: SEASON_DURABILITY_VERSION,
    pools: [
      {
        franchiseId: first.franchiseId,
        eraId: first.eraId,
        playerVersionIds: candidates.map((candidate) => candidate.playerVersionId),
      },
    ],
    candidates: [...candidates],
  });
}

export function fillerCandidates(
  prefix: string,
  slots: readonly (readonly [Position, ...Position[]])[],
  baseIndex: number,
  baseOverall: number,
  options: { franchise?: string; overallStep?: number } = {},
): SeasonDraftCandidate[] {
  return slots.map((playable, index) =>
    customCandidate({
      playerId: `${prefix}-${String(index)}`,
      seasonKey: '1995-96',
      franchiseId: options.franchise ?? (index % 2 === 0 ? 'lakers' : 'celtics'),
      index: baseIndex + index,
      playable,
      overall: baseOverall + index * (options.overallStep ?? 1),
    }),
  );
}
