import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import {
  UNIVERSE_MIN_ROSTER_SIZE,
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId as makePlayerVersionId,
  positionSchema,
  positionUnionSchema,
  progressionTrajectorySchema,
  seedFromString,
  seedSchema,
  simulationRatingsInputSchema,
  simulationTendenciesSchema,
  universeContractSchema,
  universeDestinyModeSchema,
  universePlayerSchema,
  type FranchiseId,
  type Position,
  type Seed,
  type UniverseDestinyMode,
  type UniversePlayer,
  type UniverseRunVariant,
} from '@hoop-rush/data-contracts';
import {
  abilitySummaryFor,
  createSyntheticUniversePlayer,
  createUniverseBaseState,
  fairSalaryDollarsFor,
  resolvePlayerDestiny,
  seasonKeyForYear,
  syntheticNameForSeed,
  type UniverseInitialTeam,
} from '@hoop-rush/engine';
import { UsageError } from '../args.ts';
import { REPO_ROOT, createPackagedData, eraIdForSeasonYear, type PackagedData } from './data-loader.ts';

/**
 * Custom-roster file for `lab hot-seat --roster <path>`.
 *
 * Two player forms are accepted:
 * - Compact spec (recommended for experiments): displayName, teamId, and any
 *   of age / primaryPosition / positions / overall / heightInches / weightLbs /
 *   starPatience / trajectory / potentialOverall / partial ratings /
 *   partial tendencies / partial contract / isRookie / draftYear /
 *   protectFromTrade. Ratings and tendencies start from the synthetic factory
 *   profile for the requested overall/position and are then overridden
 *   field-by-field, so archetype punching ("99 3PT, 40 defense") is a
 *   two-line spec. Summary ratings are recomputed from the final ratings.
 * - A full UniversePlayer object (validated as-is), for cloning real players.
 *
 * Teams not listed (or listed with too few players) are filled with seeded
 * synthetic players up to the minimum roster size, so an experiment file
 * only needs to spell out the players it actually cares about.
 */
export const customRosterPlayerSpecSchema = z
  .object({
    playerId: playerIdSchema.optional(),
    displayName: z.string().min(1).max(96),
    teamId: franchiseIdSchema,
    age: z.number().int().min(18).max(45).optional(),
    primaryPosition: positionSchema.optional(),
    positions: positionUnionSchema.optional(),
    overall: z.number().int().min(40).max(99).optional(),
    heightInches: z.number().int().min(60).max(96).optional(),
    weightLbs: z.number().int().min(120).max(400).optional(),
    starPatience: z.number().int().min(0).max(100).optional(),
    trajectory: progressionTrajectorySchema.optional(),
    potentialOverall: z.number().int().min(40).max(99).optional(),
    ratings: simulationRatingsInputSchema.partial().optional(),
    tendencies: simulationTendenciesSchema.partial().optional(),
    contract: universeContractSchema.partial().optional(),
    isRookie: z.boolean().optional(),
    draftYear: z.number().int().min(1900).max(2100).nullable().optional(),
    protectFromTrade: z.boolean().optional(),
  })
  .strict();
export type CustomRosterPlayerSpec = z.infer<typeof customRosterPlayerSpecSchema>;

export const customRosterTeamSchema = z
  .object({ teamId: franchiseIdSchema, displayName: z.string().min(1).max(96).optional(), conference: z.enum(['east', 'west']).optional() })
  .strict();

export const customRosterFileSchema = z
  .object({
    seasonYear: z.number().int().min(1960).max(2100).optional(),
    userTeamId: franchiseIdSchema.optional(),
    teamCount: z.number().int().min(6).max(30).optional(),
    teams: z.array(customRosterTeamSchema).min(6).max(30).optional(),
    players: z.array(z.union([universePlayerSchema, customRosterPlayerSpecSchema])).min(1),
    protectedPlayerNames: z.array(z.string().min(1).max(96)).optional(),
  })
  .strict();
export type CustomRosterFile = z.infer<typeof customRosterFileSchema>;
export type CustomRosterPlayerInput = CustomRosterFile['players'][number];

export interface BuiltCustomUniverseLeague {
  state: ReturnType<typeof createUniverseBaseState>;
  packaged: PackagedData;
  eraId: string;
  seasonYear: number;
  customPlayerCount: number;
  filledPlayerCount: number;
  protectedPlayerIds: string[];
  protectedPlayerNames: string[];
}

function slugForName(displayName: string): string {
  const slug = displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'player' : slug;
}

function latestCatalogSeasonYear(candidates: readonly { seasonKey: string }[]): number {
  let latest = 2002;
  for (const candidate of candidates) {
    const year = Number(candidate.seasonKey.slice(0, 4));
    if (Number.isInteger(year) && year > latest) latest = year;
  }
  return latest;
}

export function loadCustomRosterFile(path: string): CustomRosterFile {
  // `bun run hoop-rush` executes with the CLI package as cwd, so also try
  // the path relative to the repo root (the form used in docs/examples).
  const candidates = [...new Set([resolve(path), resolve(REPO_ROOT, path)])];
  let raw: string | undefined;
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      raw = readFileSync(candidate, 'utf8');
      break;
    } catch (error) {
      lastError = error;
    }
  }
  const resolved = candidates[0] ?? resolve(path);
  if (raw === undefined) {
    throw new UsageError(
      `--roster cannot read file at ${path} (tried ${candidates.join(', ')}): ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    );
  }
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new UsageError(`--roster file at ${resolved} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const parsed = customRosterFileSchema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.join('.') ?? 'file';
    throw new UsageError(`--roster file at ${resolved} fails validation at ${where}: ${issue?.message ?? 'invalid roster'}`);
  }
  return parsed.data;
}

function isFullPlayer(input: CustomRosterPlayerInput): input is UniversePlayer {
  return 'detailedRatings' in input;
}

function resolveTeams(file: CustomRosterFile, packaged: PackagedData): { teams: UniverseInitialTeam[]; userTeamId: FranchiseId } {
  let teams: UniverseInitialTeam[];
  if (file.teams !== undefined) {
    const half = file.teams.length / 2;
    teams = file.teams.map((team, index) => ({
      teamId: team.teamId,
      displayName: team.displayName ?? team.teamId,
      abbreviation: team.teamId.slice(0, 3).toUpperCase(),
      conference: team.conference ?? (index < half ? 'east' : 'west'),
    }));
  } else {
    const teamCount = file.teamCount ?? 30;
    const allSlots = packaged.manifest.modernFranchiseSlots;
    if (allSlots.length < teamCount) {
      throw new UsageError(
        `--roster: manifest has only ${String(allSlots.length)} franchise slots; cannot build ${String(teamCount)} teams`,
      );
    }
    // Teams referenced by userTeamId/players come first, so a compact file
    // naming e.g. the Lakers in a 6-team league actually gets the Lakers
    // instead of whichever franchises happen to sort first in the manifest.
    const slotById = new Map(allSlots.map((slot) => [slot.franchiseId, slot]));
    const referenced: FranchiseId[] = [];
    for (const teamId of [file.userTeamId, ...file.players.map((player) => player.teamId)]) {
      if (teamId !== undefined && !referenced.includes(teamId)) referenced.push(teamId);
    }
    for (const teamId of referenced) {
      if (!slotById.has(teamId)) {
        throw new UsageError(`--roster: team ${teamId} is not a manifest franchise`);
      }
    }
    if (referenced.length > teamCount) {
      throw new UsageError(
        `--roster: players reference ${String(referenced.length)} teams but teamCount is ${String(teamCount)}; raise teamCount or list teams explicitly`,
      );
    }
    const orderedSlots = [
      ...referenced.map((teamId) => slotById.get(teamId)!),
      ...allSlots.filter((slot) => !referenced.includes(slot.franchiseId)),
    ].slice(0, teamCount);
    const half = teamCount / 2;
    teams = orderedSlots.map((slot, index) => ({
      teamId: slot.franchiseId,
      displayName: slot.displayName,
      abbreviation: slot.franchiseId.slice(0, 3).toUpperCase(),
      conference: index < half ? ('east' as const) : ('west' as const),
    }));
  }
  if (teams.length < 6 || teams.length > 30 || teams.length % 2 !== 0) {
    throw new UsageError(`--roster: teams must be an even count from 6 to 30 (got ${String(teams.length)})`);
  }
  const east = teams.filter((team) => team.conference === 'east').length;
  const west = teams.length - east;
  if (east < 3 || west < 3) {
    throw new UsageError(`--roster: need at least 3 teams per conference (got ${String(east)} east / ${String(west)} west)`);
  }
  const seen = new Set<string>();
  for (const team of teams) {
    if (seen.has(team.teamId)) throw new UsageError(`--roster: duplicate team ${team.teamId}`);
    seen.add(team.teamId);
  }
  const firstPlayer = file.players[0];
  const userTeamId = file.userTeamId ?? (firstPlayer === undefined ? teams[0]?.teamId : firstPlayer.teamId);
  if (userTeamId === undefined || !teams.some((team) => team.teamId === userTeamId)) {
    throw new UsageError(`--roster: userTeamId ${String(userTeamId)} is not one of the roster teams`);
  }
  return { teams, userTeamId };
}

const FILL_POSITIONS: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
const FILL_OVERALLS: readonly number[] = [78, 76, 74, 72, 70, 69, 68, 67, 65, 64, 63, 62, 61, 60, 59];

function buildSpecPlayer(input: {
  spec: CustomRosterPlayerSpec;
  playerId: string;
  seed: Seed;
  seasonYear: number;
  destiny?: UniverseDestinyMode;
}): UniversePlayer {
  const { spec } = input;
  const seasonKey = seasonKeyForYear(input.seasonYear);
  const overallTarget = spec.overall ?? 72;
  const age = spec.age ?? 25;
  const playable = [...new Set(spec.positions ?? [spec.primaryPosition ?? 'SF'])];
  const primary = spec.primaryPosition ?? playable[0] ?? 'SF';
  const profileSeed = seedSchema.parse(seedFromString(`hoop-rush-lab-roster:${input.seed}:${input.playerId}`));
  const careerSeed = seedSchema.parse(seedFromString(`hoop-rush-lab-roster:career:${input.seed}:${input.playerId}`));
  const contract = {
    salaryDollars: spec.contract?.salaryDollars ?? fairSalaryDollarsFor(overallTarget, input.seasonYear),
    yearsRemaining: spec.contract?.yearsRemaining ?? 2,
    optionType: spec.contract?.optionType ?? ('none' as const),
    rookieScale: spec.contract?.rookieScale ?? false,
    birdRights: spec.contract?.birdRights ?? false,
    ...(spec.contract?.noTradeClause === undefined ? {} : { noTradeClause: spec.contract.noTradeClause }),
    signedSeasonKey: seasonKey,
  };
  const base = createSyntheticUniversePlayer({
    playerId: playerIdSchema.parse(input.playerId),
    playerVersionId: makePlayerVersionId(input.playerId, spec.teamId, 'lab-custom', seasonKey),
    displayName: spec.displayName,
    teamId: spec.teamId,
    age,
    primaryPosition: primary,
    playablePositions: playable,
    overall: overallTarget,
    seed: profileSeed,
    trajectorySeed: careerSeed,
    contract,
    isRookie: spec.isRookie ?? false,
    draftYear: spec.draftYear !== undefined ? spec.draftYear : spec.isRookie === true ? input.seasonYear : null,
  });
  const detailedRatings = { ...base.detailedRatings, ...(spec.ratings ?? {}) };
  const tendencies = { ...base.tendencies, ...(spec.tendencies ?? {}) };
  // Recompute on the calibrated displayed-overall scale (the same mapping
  // the synthetic factory used to hit the requested overall). The raw
  // progression summary sits ~20 points lower, which silently turned an
  // 88-overall spec into a 68-overall player.
  const summary = abilitySummaryFor({ ratings: detailedRatings, tendencies, positions: playable });
  const summaryDelta = summary.overall - base.summaryRatings.overallRating;
  const destiny =
    input.destiny === undefined || spec.trajectory !== undefined
      ? undefined
      : resolvePlayerDestiny({
          runSeed: input.seed,
          playerId: playerIdSchema.parse(input.playerId),
          age,
          overall: summary.overall,
          seasonYear: input.seasonYear,
          destiny: input.destiny,
        });
  const player: UniversePlayer = {
    ...base,
    ...(spec.heightInches === undefined ? {} : { heightInches: spec.heightInches }),
    ...(spec.weightLbs === undefined ? {} : { weightLbs: spec.weightLbs }),
    summaryRatings: { overallRating: summary.overall, offenseRating: summary.offense, defenseRating: summary.defense },
    detailedRatings,
    tendencies,
    ...(spec.trajectory === undefined && destiny === undefined
      ? {}
      : { trajectory: spec.trajectory ?? destiny?.trajectory ?? base.trajectory }),
    ...(destiny?.boomOrBustOutcome == null ? {} : { boomOrBustOutcome: destiny.boomOrBustOutcome }),
    peakOverall: Math.max(base.peakOverall + summaryDelta, summary.overall),
    potentialOverall:
      spec.potentialOverall ?? destiny?.potentialOverall ?? Math.min(99, Math.max(summary.overall, base.potentialOverall + summaryDelta)),
    starPatience: spec.starPatience ?? base.starPatience,
  };
  const validated = universePlayerSchema.safeParse(player);
  if (!validated.success) {
    const issue = validated.error.issues[0];
    throw new UsageError(
      `--roster: player "${spec.displayName}" (${input.playerId}) is invalid at ${issue?.path.join('.') ?? 'player'}: ${issue?.message ?? 'invalid player'}`,
    );
  }
  return validated.data;
}

function buildFillPlayer(input: {
  teamId: FranchiseId;
  slot: number;
  seed: Seed;
  seasonYear: number;
  takenNames: Set<string>;
  takenIds: Set<string>;
}): UniversePlayer {
  const position = FILL_POSITIONS[input.slot % FILL_POSITIONS.length] ?? 'SF';
  const overall = FILL_OVERALLS[Math.min(input.slot, FILL_OVERALLS.length - 1)] ?? 62;
  const profileSeed = seedSchema.parse(seedFromString(`hoop-rush-lab-roster:fill:${input.seed}:${input.teamId}:${String(input.slot)}`));
  const displayName = syntheticNameForSeed({ seed: profileSeed, takenNames: input.takenNames });
  input.takenNames.add(displayName);
  let playerId = `custom-fill-${input.teamId}-${String(input.slot + 1)}`;
  let suffix = 2;
  while (input.takenIds.has(playerId)) {
    playerId = `custom-fill-${input.teamId}-${String(input.slot + 1)}-${String(suffix)}`;
    suffix += 1;
  }
  input.takenIds.add(playerId);
  const seasonKey = seasonKeyForYear(input.seasonYear);
  return createSyntheticUniversePlayer({
    playerId: playerIdSchema.parse(playerId),
    playerVersionId: makePlayerVersionId(playerId, input.teamId, 'lab-custom', seasonKey),
    displayName,
    teamId: input.teamId,
    age: 24 + ((input.slot * 7) % 9),
    primaryPosition: position,
    playablePositions: [position],
    overall,
    seed: profileSeed,
    trajectorySeed: seedSchema.parse(seedFromString(`hoop-rush-lab-roster:fill-career:${input.seed}:${playerId}`)),
    contract: {
      salaryDollars: fairSalaryDollarsFor(overall, input.seasonYear),
      yearsRemaining: 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      signedSeasonKey: seasonKey,
    },
    isRookie: false,
    draftYear: null,
  });
}

export function buildCustomUniverseLeague(args: {
  roster: CustomRosterFile;
  seed: Seed;
  manifest?: string;
  years: number;
  variant?: UniverseRunVariant;
  persistedMorale: boolean;
  destiny?: UniverseDestinyMode;
  nowIso: string;
}): BuiltCustomUniverseLeague {
  const packaged = createPackagedData(args.manifest);
  const seasonYear = args.roster.seasonYear ?? latestCatalogSeasonYear(packaged.draftCatalog().candidates);
  const { teams, userTeamId } = resolveTeams(args.roster, packaged);
  const teamIds = new Set(teams.map((team) => team.teamId));

  const players: UniversePlayer[] = [];
  const takenNames = new Set<string>();
  const takenIds = new Set<string>();
  const protectedPlayerIds: string[] = [];
  const protectedNames = new Set<string>(args.roster.protectedPlayerNames ?? []);
  let customPlayerCount = 0;

  for (const [index, input] of args.roster.players.entries()) {
    if (!teamIds.has(input.teamId)) {
      throw new UsageError(`--roster: players[${String(index)}] references team ${input.teamId}, which is not in the roster league`);
    }
    let player: UniversePlayer;
    if (isFullPlayer(input)) {
      player = input;
      if (takenIds.has(player.playerId)) {
        throw new UsageError(`--roster: duplicate playerId ${player.playerId}`);
      }
    } else {
      let playerId = input.playerId ?? `custom-${slugForName(input.displayName)}`;
      let suffix = 2;
      while (takenIds.has(playerId)) {
        playerId = `${input.playerId ?? `custom-${slugForName(input.displayName)}`}-${String(suffix)}`;
        suffix += 1;
      }
      player = buildSpecPlayer({
        spec: input,
        playerId,
        seed: args.seed,
        seasonYear,
        ...(args.destiny === undefined ? {} : { destiny: universeDestinyModeSchema.parse(args.destiny) }),
      });
      if (input.protectFromTrade === true) protectedNames.add(player.displayName);
    }
    takenIds.add(player.playerId);
    takenNames.add(player.displayName);
    players.push(player);
    customPlayerCount += 1;
    if (player.teamId === userTeamId && protectedNames.has(player.displayName)) {
      protectedPlayerIds.push(player.playerId);
    }
  }

  let filledPlayerCount = 0;
  for (const team of teams) {
    let rostered = players.filter((player) => player.teamId === team.teamId).length;
    if (rostered > 15) {
      throw new UsageError(`--roster: team ${team.teamId} has ${String(rostered)} custom players; maximum roster size is 15`);
    }
    for (let slot = rostered; slot < UNIVERSE_MIN_ROSTER_SIZE; slot += 1) {
      players.push(buildFillPlayer({ teamId: team.teamId, slot, seed: args.seed, seasonYear, takenNames, takenIds }));
      filledPlayerCount += 1;
      rostered += 1;
    }
  }

  const state = createUniverseBaseState({
    runId: `hot-seat-custom-${args.seed.slice(0, 12)}`,
    runSeed: args.seed,
    nowIso: args.nowIso,
    seasonYear,
    userTeamId,
    clockYears: args.years,
    teams,
    players,
    ...(args.variant === undefined ? {} : { variant: args.variant }),
    persistedMorale: args.persistedMorale,
  });
  const eraId = eraIdForSeasonYear(packaged, seasonYear);
  return {
    state,
    packaged,
    eraId,
    seasonYear,
    customPlayerCount,
    filledPlayerCount,
    protectedPlayerIds: protectedPlayerIds.sort(),
    protectedPlayerNames: [...protectedNames].sort(),
  };
}
