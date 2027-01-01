import {
  UNIVERSE_MAX_ROSTER_SIZE,
  UNIVERSE_MIN_ROSTER_SIZE,
  UNIVERSE_PLAYER_RATING_MODEL_VERSION,
  playerVersionId,
  type FranchiseId,
  type UniverseContract,
  type UniversePlayer,
  type PlayerId,
  type Position,
  type Seed,
  type UniverseDestinyMode,
} from '@hoop-rush/data-contracts';
import { offseasonCapRulesFor, rookieScaleDollarsFor } from '../../../../offseason/index.ts';
import { careerFactsFromArc, resolvePlayerDestiny, type CareerArc } from '../../../career-destiny.ts';
import { createRng } from '../../../../sim/rng.ts';
import { careerFactsForCandidate, deriveHistoricalIdentity, historicalSchemaIdentityFor } from '../../../prospect-identity.ts';
import { createSyntheticUniversePlayer, syntheticNameForSeed } from '../../../player-factory.ts';
import { createUniverseReplacementPlayer } from '../../../replacement-player.ts';
import { universeProgressionCareerSeed, universeReplacementNameSeed, universeReplacementSeed } from '../../../seeds.ts';
import { clamp, compareIds } from '../../../util.ts';
import type {
  UniverseHistoricalPlayer,
  UniverseHistoricalSeason,
  HotSeatScenarioContractSpec,
  HotSeatScenarioDefinition,
} from './types.ts';

import { historicalOpeningCapDollarsForYear, universeSimulationDollarsForSeasonYear } from './economics.ts';

/**
 * Era-scaled salary band for players without a researched contract spec,
 * returned in actual opening-year dollars. The raw source salaries are
 * overall-band placeholders, so non-core contracts are approximations by
 * design; researched specs win first. Simulation contracts convert this
 * band to OFFSEASON_CAP_LINE_DOLLARS units in historicalContractFor.
 */
export function historicalSalaryDollarsFor(overall: number, seasonYear: number): number {
  const scale = historicalOpeningCapDollarsForYear(seasonYear) / 136_021_000;
  const base2023 =
    overall >= 90
      ? 32_000_000
      : overall >= 85
        ? 24_000_000
        : overall >= 82
          ? 17_000_000
          : overall >= 78
            ? 12_000_000
            : overall >= 74
              ? 8_000_000
              : overall >= 70
                ? 5_000_000
                : overall >= 65
                  ? 3_000_000
                  : 1_800_000;
  const gradient = (overall - 70) * 120_000;
  return Math.round(Math.max(800_000, (base2023 + gradient) * scale) / 100_000) * 100_000;
}

export function contractSpecFor(
  player: UniverseHistoricalPlayer,
  specs: readonly HotSeatScenarioContractSpec[],
): HotSeatScenarioContractSpec | undefined {
  return (
    specs.find((spec) => spec.playerId !== undefined && spec.playerId === player.playerId) ??
    specs.find((spec) => spec.playerName !== undefined && spec.playerName === player.displayName)
  );
}

function derivedAge(player: UniverseHistoricalPlayer, seasonYear: number, runSeed: Seed): number {
  if (player.age !== undefined) return clamp(Math.round(player.age), 18, 45);
  if (player.draftYear != null && player.draftYear > 0) {
    return clamp(seasonYear - player.draftYear + 19, 18, 45);
  }
  const rng = createRng(`${runSeed}:historical-age:${player.playerId}`);
  return 21 + rng.nextInt(0, 8);
}

export function historicalContractFor(
  player: UniverseHistoricalPlayer,
  input: { readonly seasonYear: number; readonly runSeed: Seed; readonly specs: readonly HotSeatScenarioContractSpec[] },
): UniverseContract {
  const spec = contractSpecFor(player, input.specs);
  if (spec !== undefined) {
    return {
      salaryDollars: universeSimulationDollarsForSeasonYear(spec.salaryDollars, input.seasonYear),
      yearsRemaining: clamp(Math.round(spec.yearsRemaining), 1, 5),
      optionType: spec.optionType,
      rookieScale: spec.rookieScale,
      birdRights: spec.birdRights,
      ...(spec.contractType !== undefined ? { contractType: spec.contractType } : {}),
    };
  }
  const overall = player.summaryRatings.overallRating;
  const draftYear = player.draftYear ?? null;
  const yearsSinceDraft = draftYear !== null && draftYear > 0 ? input.seasonYear - draftYear : null;
  const isRookieScale = player.isRookie === true || (yearsSinceDraft !== null && yearsSinceDraft >= 0 && yearsSinceDraft <= 3);
  if (isRookieScale) {
    // rookieScaleDollarsFor already prices in simulation (cap-line) units.
    const elapsed = yearsSinceDraft ?? 0;
    const yearsRemaining = clamp(4 - elapsed, 1, 4);
    return {
      salaryDollars: rookieScaleDollarsFor(overall, draftYear ?? input.seasonYear),
      yearsRemaining,
      optionType: yearsRemaining === 1 ? 'team' : 'none',
      rookieScale: true,
      birdRights: false,
    };
  }
  const rng = createRng(`${input.runSeed}:historical-contract:${player.playerId}`);
  const yearsRemaining =
    player.contractYearsRemaining != null ? clamp(Math.round(player.contractYearsRemaining), 1, 5) : 1 + rng.nextInt(0, 2);
  return {
    salaryDollars: universeSimulationDollarsForSeasonYear(historicalSalaryDollarsFor(overall, input.seasonYear), input.seasonYear),
    yearsRemaining,
    optionType: player.contractOption ?? 'none',
    rookieScale: false,
    birdRights: yearsRemaining >= 3,
  };
}

export function toUniverseHistoricalPlayer(
  player: UniverseHistoricalPlayer,
  input: {
    readonly teamId: FranchiseId;
    readonly seasonYear: number;
    readonly seasonKey: UniverseHistoricalSeason['seasonKey'];
    readonly runSeed: Seed;
    readonly specs: readonly HotSeatScenarioContractSpec[];
    readonly destiny?: UniverseDestinyMode;
    readonly historyDrift?: number;
    readonly careerArc?: CareerArc;
  },
): UniversePlayer {
  const overall = player.summaryRatings.overallRating;
  const age = derivedAge(player, input.seasonYear, input.runSeed);
  const destiny = resolvePlayerDestiny({
    runSeed: input.runSeed,
    playerId: player.playerId,
    age,
    overall,
    seasonYear: input.seasonYear,
    ...(input.historyDrift === undefined ? { destiny: input.destiny ?? 'wild-card' } : { historyDrift: input.historyDrift }),
    ...(input.careerArc === undefined ? {} : { arc: input.careerArc }),
  });
  const trajectory = destiny.trajectory;
  const potentialOverall = destiny.potentialOverall;
  const patienceRng = createRng(`${input.runSeed}:star-patience:${player.playerId}`);
  const basePatience = overall >= 86 ? 88 : overall >= 80 ? 76 : overall >= 74 ? 66 : 58;
  const converted: UniversePlayer = {
    playerId: player.playerId,
    playerVersionId: playerVersionId(player.playerId, input.teamId, player.eraId, input.seasonKey),
    displayName: player.displayName,
    teamId: input.teamId,
    age,
    positions: { primary: player.positions.primary, secondary: [...player.positions.secondary], playable: [...player.positions.playable] },
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
    summaryRatings: player.summaryRatings,
    detailedRatings: player.detailedRatings,
    // Catalog attributes already live on the calibrated scale.
    ratingModelVersion: UNIVERSE_PLAYER_RATING_MODEL_VERSION,
    ratingProvenance: 'historical-catalog',
    tendencies: player.tendencies,
    stamina: player.stamina,
    durability: player.durability,
    ...(player.anchors !== undefined ? { anchors: player.anchors } : {}),
    ...(player.reconstructedThreePoint !== undefined ? { reconstructedThreePoint: player.reconstructedThreePoint } : {}),
    isRookie: player.isRookie ?? false,
    draftYear: player.draftYear ?? null,
    trajectory,
    ...(destiny.boomOrBustOutcome === null ? {} : { boomOrBustOutcome: destiny.boomOrBustOutcome }),
    peakOverall: overall,
    potentialOverall,
    starPatience: clamp(basePatience + patienceRng.nextInt(-6, 6), 0, 100),
    contract: {
      ...historicalContractFor(player, { seasonYear: input.seasonYear, runSeed: input.runSeed, specs: input.specs }),
      signedSeasonKey: input.seasonKey,
    },
  };
  // Catalog veterans diverge from drafted prospects only by lacking a
  // persona; derive one from observable career facts so starting stars
  // age, grow, and stay healthy as distinct people instead of blank
  // slates. Single-row facts here — builders with a full catalog can
  // enrich later without changing this contract.
  const historicalProfile = deriveHistoricalIdentity(
    converted,
    input.careerArc === undefined ? careerFactsForCandidate(player) : careerFactsFromArc(input.careerArc),
    input.runSeed,
  );
  return { ...converted, identity: historicalSchemaIdentityFor(historicalProfile, converted) };
}

function matchesMove(player: UniverseHistoricalPlayer, move: HotSeatScenarioDefinition['rosterMoves'][number]): boolean {
  if (move.playerId !== undefined) return move.playerId === player.playerId;
  return move.playerName !== undefined && move.playerName === player.displayName;
}

export interface BuildHistoricalSeasonPlayersInput {
  readonly season: UniverseHistoricalSeason;
  readonly runSeed: Seed;
  /** Error-message subject, e.g. `scenario okc-2012` or `franchise`. */
  readonly label: string;
  readonly seasonYear?: number;
  readonly seasonKey?: UniverseHistoricalSeason['seasonKey'];
  readonly rosterMoves?: readonly HotSeatScenarioDefinition['rosterMoves'][number][];
  readonly contractSpecs?: readonly HotSeatScenarioContractSpec[];
  readonly featuredPlayerNames?: readonly string[];
  readonly destiny?: UniverseDestinyMode;
  readonly historyDrift?: number;
  readonly careerArcs?: ReadonlyMap<PlayerId, CareerArc>;
}

/**
 * Deterministic bench-depth player for a historical catalog team that
 * carries fewer than the 12-man roster minimum (the packaged catalogs
 * keep only eight rotation players per team). Delegates to the shared
 * replacement factory (see replacement-player.ts) with the established
 * hs-depth playerId scheme; takenNames carries every historical and
 * previously generated name in the league so depth names stay unique
 * and clear of historical identities.
 */
export function buildHistoricalSeasonPlayers(input: BuildHistoricalSeasonPlayersInput): UniversePlayer[] {
  const { season, runSeed } = input;
  const seasonYear = input.seasonYear ?? season.seasonYear;
  const seasonKey = input.seasonKey ?? season.seasonKey;
  const rosterMoves = input.rosterMoves ?? [];
  const contractSpecs = input.contractSpecs ?? [];
  const featuredPlayerNames = input.featuredPlayerNames ?? [];
  const placed = new Map<FranchiseId, UniverseHistoricalPlayer[]>();
  for (const team of season.teams) placed.set(team.teamId, [...team.roster]);

  for (const move of rosterMoves) {
    if (move.kind === 'remove-player') {
      const pool = move.fromTeamId !== undefined ? placed.get(move.fromTeamId) : undefined;
      const source = pool ?? [...placed.values()].find((roster) => roster.some((player) => matchesMove(player, move)));
      if (source !== undefined) {
        const index = source.findIndex((player) => matchesMove(player, move));
        if (index >= 0) source.splice(index, 1);
      }
    } else {
      const toTeamId = move.toTeamId;
      if (toTeamId === undefined) continue;
      let moving: UniverseHistoricalPlayer | undefined;
      for (const [teamId, roster] of placed) {
        const index = roster.findIndex(
          (player) => matchesMove(player, move) && (move.fromTeamId === undefined || teamId === move.fromTeamId),
        );
        if (index >= 0) {
          moving = roster[index];
          roster.splice(index, 1);
          break;
        }
      }
      if (moving !== undefined) {
        const destination = placed.get(toTeamId);
        if (destination !== undefined && !destination.some((p) => p.playerId === moving.playerId)) {
          destination.push(moving);
        }
      }
    }
  }

  const protectedNames = new Set<string>([
    ...featuredPlayerNames,
    ...contractSpecs.flatMap((spec) => (spec.playerName !== undefined ? [spec.playerName] : [])),
  ]);
  const seen = new Set<string>();
  // Reserve every historical name in the placed pools up front so generated
  // depth names can never collide with a historical identity on any team,
  // including teams processed later in this loop.
  const takenNames = new Set<string>([...placed.values()].flatMap((roster) => roster.map((player) => player.displayName)));
  const players: UniversePlayer[] = [];
  for (const team of [...season.teams].sort((a, b) => compareIds(a.teamId, b.teamId))) {
    const roster = placed.get(team.teamId) ?? [];
    const rank = (left: UniverseHistoricalPlayer, right: UniverseHistoricalPlayer): number =>
      (right.anchors?.minutesPerGame ?? 0) - (left.anchors?.minutesPerGame ?? 0) ||
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      compareIds(left.playerId, right.playerId);
    const isProtected = (player: UniverseHistoricalPlayer): boolean => protectedNames.has(player.displayName);
    const ranked = [...roster.filter(isProtected).sort(rank), ...roster.filter((player) => !isProtected(player)).sort(rank)];
    const trimmed = ranked.slice(0, UNIVERSE_MAX_ROSTER_SIZE);
    if (trimmed.length === 0) {
      throw new Error(`hot seat ${input.label}: team ${team.teamId} has no historical players to build a roster from`);
    }
    let teamCount = 0;
    for (const candidate of trimmed) {
      if (seen.has(candidate.playerId)) continue;
      seen.add(candidate.playerId);
      teamCount += 1;
      const careerArc = input.careerArcs?.get(candidate.playerId);
      players.push(
        toUniverseHistoricalPlayer(candidate, {
          teamId: team.teamId,
          seasonYear,
          seasonKey,
          runSeed,
          specs: contractSpecs,
          ...(input.historyDrift === undefined
            ? input.destiny === undefined
              ? {}
              : { destiny: input.destiny }
            : { historyDrift: input.historyDrift }),
          ...(careerArc === undefined ? {} : { careerArc }),
        }),
      );
    }
    // Short historical catalogs (eight rotation players) are valid opening
    // rosters: keep every historical player and pad only the missing slots
    // with deterministic supplemental depth up to the shared minimum.
    let supplementIndex = 0;
    while (teamCount < UNIVERSE_MIN_ROSTER_SIZE) {
      supplementIndex += 1;
      const playerId = `hs-depth-${String(seasonYear)}-${team.teamId}-${String(supplementIndex)}` as PlayerId;
      const depth = createUniverseReplacementPlayer({
        runSeed,
        seasonYear,
        seasonKey,
        teamId: team.teamId,
        index: supplementIndex,
        playerId,
        takenNames,
        // Opening-season depth: priced at the scenario year's own cap
        // rules, preserving the historical opening salary.
        baseSeasonYear: seasonYear,
        capSeasonYear: seasonYear,
      });
      if (seen.has(depth.playerId)) continue;
      seen.add(depth.playerId);
      takenNames.add(depth.displayName);
      teamCount += 1;
      players.push(depth);
    }
  }
  return players.sort((left, right) => compareIds(left.teamId, right.teamId) || compareIds(left.playerId, right.playerId));
}

const CUSTOM_ROSTER_POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG'] as const;

const CUSTOM_ROSTER_ADJACENT: Readonly<Record<Position, Position>> = { PG: 'SG', SG: 'PG', SF: 'PF', PF: 'SF', C: 'PF' };

const CUSTOM_ROSTER_ORIGINS = [
  'Veteran · G League',
  'Veteran · Overseas pro',
  'Veteran · Two-way graduate',
  'Veteran · Summer-league survivor',
] as const;

/**
 * Build a scenario's custom user-team roster (see
 * `HotSeatScenarioCustomRosterSpec`): seeded synthetic veterans clustered
 * at the spec's overall target on expiring veteran-minimum contracts, so
 * the user team starts with a clean cap sheet and no protected core. The
 * definition's featured names lead the roster when they do not collide
 * with a supplied league name; every other slot draws a synthetic name
 * that probes clear of `takenNames` (callers pass every built league
 * name). Deterministic in `runSeed`.
 */
export function buildScenarioCustomUserRoster(input: {
  readonly definition: HotSeatScenarioDefinition;
  readonly runSeed: Seed;
  readonly takenNames?: ReadonlySet<string>;
}): UniversePlayer[] {
  const { definition, runSeed } = input;
  const spec = definition.customUserRoster;
  if (spec === undefined) {
    throw new Error(`hot seat scenario ${definition.id}: custom user roster requested without a spec`);
  }
  const teamId = definition.userTeamId;
  const seasonYear = definition.seasonYear;
  const seasonKey = definition.seasonKey;
  const taken = new Set<string>(input.takenNames ?? []);
  const veteranMinimum = offseasonCapRulesFor(seasonYear, seasonYear).veteranMinimumDollars;
  const players: UniversePlayer[] = [];
  for (let index = 0; index < spec.rosterSize; index += 1) {
    const slot = index + 1;
    const primary = CUSTOM_ROSTER_POSITIONS[index % CUSTOM_ROSTER_POSITIONS.length] ?? 'SF';
    const adjacent = CUSTOM_ROSTER_ADJACENT[primary] ?? 'SG';
    const playerId = `hs-nothing-${String(seasonYear)}-${teamId}-${String(slot).padStart(2, '0')}` as PlayerId;
    const draw = createRng(`${runSeed}:nothing-draw:${playerId}`);
    const featuredName = definition.featuredPlayerNames[index];
    let displayName: string;
    if (featuredName !== undefined && !taken.has(featuredName)) {
      displayName = featuredName;
    } else {
      displayName = syntheticNameForSeed({ seed: universeReplacementNameSeed(runSeed, seasonYear, teamId, slot), takenNames: taken });
    }
    taken.add(displayName);
    players.push(
      createSyntheticUniversePlayer({
        playerId,
        playerVersionId: playerVersionId(playerId, teamId, 'hot-seat', seasonKey),
        displayName,
        teamId,
        age: 23 + draw.nextInt(0, 10),
        primaryPosition: primary,
        playablePositions: [primary, adjacent],
        // The factory's summary sits ~2 points over its input target, so
        // dock the draw to land custom-spec summaries on the target.
        overall: spec.overallTarget - 2 + draw.nextInt(-1, 2),
        seed: universeReplacementSeed(runSeed, seasonYear, teamId, slot),
        trajectorySeed: universeProgressionCareerSeed(runSeed, playerId),
        contract: {
          salaryDollars: veteranMinimum,
          yearsRemaining: 1,
          optionType: 'none',
          rookieScale: false,
          birdRights: false,
          contractType: 'veteran-minimum',
          signedSeasonKey: seasonKey,
        },
        isRookie: false,
        draftYear: null,
        originDetail: draw.pick(CUSTOM_ROSTER_ORIGINS),
      }),
    );
  }
  return players;
}

export function buildScenarioPlayers(
  definition: HotSeatScenarioDefinition,
  season: UniverseHistoricalSeason,
  runSeed: Seed,
  options?: {
    readonly destiny?: UniverseDestinyMode;
    readonly historyDrift?: number;
    readonly careerArcs?: ReadonlyMap<PlayerId, CareerArc>;
  },
): UniversePlayer[] {
  return buildHistoricalSeasonPlayers({
    season,
    runSeed,
    label: `scenario ${definition.id}`,
    seasonYear: definition.seasonYear,
    seasonKey: definition.seasonKey,
    rosterMoves: definition.rosterMoves,
    contractSpecs: definition.contractSpecs,
    featuredPlayerNames: definition.featuredPlayerNames,
    ...(options?.historyDrift === undefined
      ? options?.destiny === undefined
        ? {}
        : { destiny: options.destiny }
      : { historyDrift: options.historyDrift }),
    ...(options?.careerArcs === undefined ? {} : { careerArcs: options.careerArcs }),
  });
}
