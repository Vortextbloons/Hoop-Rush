import {
  HOT_SEAT_DEFAULT_AUTOMATION_SETTINGS,
  HOT_SEAT_DEFAULT_HEALTH_SETTINGS,
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  HOT_SEAT_STATE_SCHEMA_VERSION,
  HOT_SEAT_TRADE_DEADLINE_SLOT,
  hotSeatStateSchema,
  type FranchiseId,
  type HotSeatCoaching,
  type HotSeatContract,
  type HotSeatDraftAsset,
  type HotSeatHeader,
  type HotSeatHealthSettings,
  type HotSeatMandate,
  type HotSeatPlayer,
  type HotSeatPlayerHealth,
  type HotSeatScenarioId,
  type HotSeatSeasonState,
  type HotSeatState,
  type HotSeatTeam,
  type HotSeatTeamHealth,
  type MyNbaRunVariant,
  type PickProtection,
  type Seed,
  type TradeDraftAsset,
  type TradeGmAssignment,
  type TradeLeagueSnapshot,
  type TradePlayer,
  tradeLeagueSnapshotSchema,
} from '@hoop-rush/data-contracts';
import { assignTradeGmPersonalities } from '../../trade/gm.ts';
import { createRng } from '../../sim/rng.ts';
import { emptyHotSeatPlayerHealth } from './health.ts';
import { scenarioMandateFor } from './scenario-rules.ts';
import { hotSeatGmSeed, hotSeatScheduleSeed } from './seeds.ts';
import { compareIds, seasonKeyForYear } from './util.ts';
import { defaultHotSeatStartingFive, resolveHotSeatRotation } from './rotation.ts';
import { emptyPersistedMoraleStore } from './persisted-morale.ts';
import { recommendedHotSeatScheme } from './game-plan.ts';

export interface HotSeatInitialTeam {
  readonly teamId: FranchiseId;
  readonly displayName: string;
  readonly abbreviation: string;
  readonly conference: 'east' | 'west';
}

export interface CreateHotSeatStateInput {
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
  readonly seasonYear: number;
  readonly userTeamId: FranchiseId;
  readonly clockYears?: number;
  readonly variant?: MyNbaRunVariant;
  readonly scenarioId?: HotSeatScenarioId;
  readonly tradeDeadlineSlot?: number;
  readonly teams: readonly HotSeatInitialTeam[];
  readonly players: readonly HotSeatPlayer[];
  readonly ownerMandate?: HotSeatMandate;
  readonly healthSettings?: HotSeatHealthSettings;
  /**
   * Persisted mood/chemistry + demand pipeline. Defaults on for new runs;
   * pass false to reproduce legacy derived-only behavior (headless lab
   * builders that A/B the feature itself use this).
   */
  readonly persistedMorale?: boolean;
}

/**
 * Health settings seeded from a setup's optional injury-frequency preset;
 * league defaults when the player did not choose one.
 */
export function hotSeatHealthSettingsForSetup(injuryFrequency?: number): HotSeatHealthSettings {
  return {
    ...HOT_SEAT_DEFAULT_HEALTH_SETTINGS,
    ...(injuryFrequency === undefined ? {} : { injuryFrequency }),
  };
}

function protectionForRoll(roll: number, round: 1 | 2): PickProtection {
  if (round === 2) return roll < 0.9 ? 'unprotected' : 'top-3';
  if (roll < 0.55) return 'unprotected';
  if (roll < 0.8) return 'top-3';
  return 'lottery';
}

export function buildInitialDraftAssets(
  teams: readonly { readonly teamId: FranchiseId }[],
  seasonYear: number,
  runSeed: Seed,
): HotSeatDraftAsset[] {
  const assets: HotSeatDraftAsset[] = [];
  for (const team of teams) {
    for (let offset = 1; offset <= 5; offset += 1) {
      const draftYear = seasonYear + offset;
      for (const round of [1, 2] as const) {
        const rng = createRng(
          `${String(hotSeatScheduleSeed(runSeed, draftYear))}:picks:${team.teamId}:${String(round)}`,
        );
        assets.push({
          pickId: `pick-${team.teamId}-${String(draftYear)}-r${String(round)}`,
          kind: 'pick',
          originalTeamId: team.teamId,
          ownerTeamId: team.teamId,
          round,
          draftYear,
          protection: protectionForRoll(rng.next(), round),
        });
      }
    }
  }
  return assets.sort((left, right) => compareIds(left.pickId, right.pickId));
}

export function ensureFutureDraftAssets(
  teams: readonly { readonly teamId: FranchiseId }[],
  existing: readonly HotSeatDraftAsset[],
  seasonYear: number,
  runSeed: Seed,
): HotSeatDraftAsset[] {
  const retained = existing
    .filter((asset) => asset.draftYear > seasonYear)
    .map((asset) => ({ ...asset }));
  const present = new Set(retained.map((asset) => asset.pickId));
  const originalKeys = new Set(
    retained
      .filter((asset) => asset.kind === 'pick')
      .map((asset) => `${asset.originalTeamId}:${String(asset.draftYear)}:${String(asset.round)}`),
  );
  for (const team of teams) {
    for (let offset = 1; offset <= 5; offset += 1) {
      const draftYear = seasonYear + offset;
      for (const round of [1, 2] as const) {
        const key = `${team.teamId}:${String(draftYear)}:${String(round)}`;
        const pickId = `pick-${team.teamId}-${String(draftYear)}-r${String(round)}`;
        if (present.has(pickId) || originalKeys.has(key)) continue;
        const rng = createRng(
          `${String(hotSeatScheduleSeed(runSeed, draftYear))}:picks:${team.teamId}:${String(round)}`,
        );
        retained.push({
          pickId,
          kind: 'pick',
          originalTeamId: team.teamId,
          ownerTeamId: team.teamId,
          round,
          draftYear,
          protection: protectionForRoll(rng.next(), round),
        });
        present.add(pickId);
        originalKeys.add(key);
      }
    }
  }
  return retained.sort((left, right) => compareIds(left.pickId, right.pickId));
}

function assignGmPersonalities(
  teams: readonly HotSeatInitialTeam[],
  players: readonly HotSeatPlayer[],
  seasonYear: number,
  runSeed: Seed,
  draftAssets: readonly HotSeatDraftAsset[],
): Map<string, TradeGmAssignment['personality']> {
  const assetsByTeam = new Map<string, TradeDraftAsset[]>();
  for (const team of teams) assetsByTeam.set(team.teamId, []);
  for (const asset of draftAssets) {
    if (asset.draftYear <= seasonYear || asset.draftYear > seasonYear + 5) continue;
    const list = assetsByTeam.get(asset.ownerTeamId);
    if (list === undefined) continue;
    if (asset.kind === 'pick') {
      list.push({
        assetId: asset.pickId,
        kind: 'pick',
        originalTeamId: asset.originalTeamId,
        round: asset.round,
        year: asset.draftYear,
        protection: asset.protection,
      });
    } else {
      list.push({
        assetId: asset.pickId,
        kind: 'swap',
        counterpartyTeamId: asset.counterpartyTeamId,
        round: asset.round,
        year: asset.draftYear,
        protection: asset.protection,
      });
    }
  }
  const tradePlayers: TradePlayer[] = players.map((player) => ({
    playerId: player.playerId,
    displayName: player.displayName,
    teamId: player.teamId,
    age: Math.max(18, Math.min(45, player.age)),
    overall: Math.max(40, Math.min(100, Math.round(player.summaryRatings.overallRating))),
    positions: [...player.positions.playable],
    yearsOfService:
      player.draftYear !== null
        ? Math.max(0, Math.min(30, seasonYear - player.draftYear))
        : Math.max(0, Math.min(30, player.age - 19)),
    contract: {
      salaryDollars: player.contract.salaryDollars,
      yearsRemaining: player.contract.yearsRemaining,
      rookieScale: player.contract.rookieScale,
      option: player.contract.optionType !== 'none',
      optionType: player.contract.optionType,
      birdRights: player.contract.birdRights,
      ...(player.contract.noTradeClause === true ? { noTradeClause: true } : {}),
    },
  }));
  // GM affinities key off win percentage, so give each team the record its
  // starting-five strength implies instead of a neutral 41-41 for everyone:
  // contenders lean win-now, weak rosters lean rebuilding.
  const estimatedWinsFor = (teamId: string): number => {
    const topFive = tradePlayers
      .filter((player) => player.teamId === teamId)
      .map((player) => player.overall)
      .sort((left, right) => right - left)
      .slice(0, 5);
    const average =
      topFive.length === 0
        ? 82
        : topFive.reduce((sum, overall) => sum + overall, 0) / topFive.length;
    return Math.max(18, Math.min(68, Math.round(41 + (average - 82) * 2)));
  };
  const snapshot: TradeLeagueSnapshot = tradeLeagueSnapshotSchema.parse({
    schemaVersion: 1,
    seasonYear,
    teams: teams.map((team) => {
      const wins = estimatedWinsFor(team.teamId);
      return {
        teamId: team.teamId,
        displayName: team.displayName,
        wins,
        losses: 82 - wins,
        draftAssets: assetsByTeam.get(team.teamId) ?? [],
      };
    }),
    players: tradePlayers,
  });
  const assignments = assignTradeGmPersonalities(snapshot, hotSeatGmSeed(runSeed));
  return new Map(assignments.map((assignment) => [assignment.teamId, assignment.personality]));
}

export function chooseOwnerMandate(input: {
  readonly teams: readonly HotSeatInitialTeam[];
  readonly players: readonly HotSeatPlayer[];
  readonly userTeamId: string;
  readonly clockYears: number;
}): HotSeatMandate {
  const strengthByTeam = new Map<string, number>();
  for (const team of input.teams) {
    const overalls = input.players
      .filter((player) => player.teamId === team.teamId)
      .map((player) => player.summaryRatings.overallRating)
      .sort((left, right) => right - left)
      .slice(0, 5);
    const total = overalls.reduce((sum, value) => sum + value, 0);
    strengthByTeam.set(team.teamId, overalls.length === 0 ? 60 : total / overalls.length);
  }
  const ranked = [...input.teams].sort(
    (left, right) =>
      (strengthByTeam.get(right.teamId) ?? 0) - (strengthByTeam.get(left.teamId) ?? 0) ||
      compareIds(left.teamId, right.teamId),
  );
  const rank = ranked.findIndex((team) => team.teamId === input.userTeamId) + 1;
  const count = Math.max(1, ranked.length);
  const share = rank / count;
  if (share <= 0.16) {
    return {
      kind: 'win-championship',
      label: 'Win the Championship',
      description: `Raise a banner within the ${String(input.clockYears)}-year window.`,
      targetWins: null,
      targetPlayoffs: null,
    };
  }
  if (share <= 0.42) {
    return {
      kind: 'reach-conference-finals',
      label: 'Reach the Conference Finals',
      description: `Make a deep playoff run inside the ${String(input.clockYears)}-year window.`,
      targetWins: null,
      targetPlayoffs: null,
    };
  }
  if (share <= 0.75) {
    const targetWins = input.clockYears * 42;
    return {
      kind: 'win-total',
      label: `Win ${String(targetWins)} Games`,
      description: `Stack ${String(targetWins)} regular-season wins across the ${String(input.clockYears)}-season clock.`,
      targetWins,
      targetPlayoffs: null,
    };
  }
  const targetPlayoffs = Math.max(1, input.clockYears - 2);
  return {
    kind: 'make-playoffs',
    label: `Make the Playoffs ${String(targetPlayoffs)} Times`,
    description: `Build a playoff habit with at least ${String(targetPlayoffs)} berths in ${String(input.clockYears)} seasons.`,
    targetWins: null,
    targetPlayoffs,
  };
}

export function createDefaultCoaching(
  players: readonly HotSeatPlayer[],
  userTeamId: string,
): HotSeatCoaching {
  const roster = players
    .filter((player) => player.teamId === userTeamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
  return {
    startingFive: defaultHotSeatStartingFive(roster),
    trainingIntensity: 'standard',
    schemeId: recommendedHotSeatScheme(roster),
  };
}

export function syncHotSeatCoaching(state: HotSeatState): void {
  const userRoster = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
  const userIds = new Set(userRoster.map((player) => player.playerId as string));
  const coaching = state.coaching;
  const filteredTargets =
    coaching.minuteTargets === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(coaching.minuteTargets).filter(([playerId]) => userIds.has(playerId)),
        );
  const hasTargets = filteredTargets !== undefined && Object.keys(filteredTargets).length > 0;
  const resolution = resolveHotSeatRotation(
    userRoster,
    {
      ...(coaching.startingFive === undefined ? {} : { startingFive: coaching.startingFive }),
      ...(hasTargets ? { minuteTargets: filteredTargets } : {}),
      ...(coaching.developmentPlayerId === undefined
        ? {}
        : { developmentPlayerId: coaching.developmentPlayerId }),
    },
    null,
    {
      phase: state.phase,
      twoWayGamesPlayed: new Map(
        Object.entries(state.season.health[state.userTeamId]?.players ?? {}).map(
          ([playerId, entry]) => [playerId, entry.gamesPlayed],
        ),
      ),
    },
  );
  const startingFive = coaching.startingFive === undefined ? undefined : [...resolution.starters];
  const minuteTargets = hasTargets ? { ...resolution.minuteTargets } : undefined;
  const developmentPlayerId =
    coaching.developmentPlayerId !== undefined &&
    coaching.developmentPlayerId !== null &&
    userIds.has(coaching.developmentPlayerId)
      ? coaching.developmentPlayerId
      : undefined;
  state.coaching = {
    ...(startingFive === undefined ? {} : { startingFive }),
    ...(minuteTargets === undefined ? {} : { minuteTargets }),
    ...(developmentPlayerId === undefined ? {} : { developmentPlayerId }),
    ...(coaching.trainingIntensity === undefined
      ? {}
      : { trainingIntensity: coaching.trainingIntensity }),
    ...(coaching.trainingFocus === undefined || coaching.trainingFocus === null
      ? {}
      : { trainingFocus: coaching.trainingFocus }),
    ...(coaching.offseasonProgram === undefined || coaching.offseasonProgram === null
      ? {}
      : { offseasonProgram: coaching.offseasonProgram }),
    ...(coaching.schemeId === undefined ? {} : { schemeId: coaching.schemeId }),
    ...(coaching.prepId === undefined ? {} : { prepId: coaching.prepId }),
  };
  // Promises follow the player only while they remain on the promising team.
  if (state.rolePromises !== undefined) {
    const teamByPlayer = new Map(
      state.players.map((player) => [player.playerId as string, player.teamId]),
    );
    state.rolePromises = Object.fromEntries(
      Object.entries(state.rolePromises).filter(
        ([playerId, promise]) => teamByPlayer.get(playerId) === promise.teamId,
      ),
    );
  }
}

export function emptySeasonState(
  teams: readonly { readonly teamId: string }[],
  players: readonly { readonly playerId: string; readonly teamId: string }[],
): HotSeatSeasonState {
  const health: Record<string, HotSeatTeamHealth> = {};
  for (const team of teams) {
    const teamPlayers: Record<string, HotSeatPlayerHealth> = {};
    for (const player of players) {
      if (player.teamId !== team.teamId) continue;
      const playerId = player.playerId as HotSeatPlayerHealth['playerId'];
      teamPlayers[playerId] = emptyHotSeatPlayerHealth(playerId);
    }
    health[team.teamId] = {
      teamId: team.teamId as HotSeatTeamHealth['teamId'],
      players: teamPlayers,
      trainingLoad: 20,
    };
  }
  return { completedRegularSlots: 0, games: [], playerStats: [], health };
}

export function freshSeasonHealthForState(
  teams: readonly { readonly teamId: string }[],
  players: readonly { readonly playerId: string; readonly teamId: string }[],
): HotSeatSeasonState['health'] {
  return emptySeasonState(teams, players).health;
}

export function createHotSeatState(input: CreateHotSeatStateInput): HotSeatState {
  const seasonKey = seasonKeyForYear(input.seasonYear);
  const variant = input.variant;
  const legacyScenarioRun =
    input.scenarioId !== undefined && (variant === undefined || variant === 'hot-seat');
  if (legacyScenarioRun && input.clockYears !== undefined && input.clockYears !== 4) {
    throw new Error('hot seat: scenario runs use a four-season clock');
  }
  const clockYears = legacyScenarioRun ? 4 : (input.clockYears ?? 4);
  if (!Number.isInteger(clockYears) || clockYears < 1 || clockYears > 5) {
    throw new Error('hot seat: clockYears must be an integer between 1 and 5');
  }
  const teamsInitial = [...input.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  );
  const playerIds = new Set<string>();
  for (const player of input.players) {
    if (playerIds.has(player.playerId)) {
      throw new Error(`hot seat: duplicate player ${player.playerId}`);
    }
    playerIds.add(player.playerId);
  }
  const teamIds = new Set(teamsInitial.map((team) => team.teamId));
  if (!teamIds.has(input.userTeamId)) {
    throw new Error(`hot seat: user team ${input.userTeamId} is not in the league`);
  }
  const players = [...input.players]
    .map((player) => ({
      ...player,
      contract: {
        ...player.contract,
        signedSeasonKey: player.contract.signedSeasonKey ?? seasonKey,
      },
    }))
    .sort((left, right) => compareIds(left.playerId, right.playerId));
  for (const player of players) {
    if (!teamIds.has(player.teamId)) {
      throw new Error(`hot seat: player ${player.playerId} references unknown team`);
    }
  }
  const draftAssets = buildInitialDraftAssets(teamsInitial, input.seasonYear, input.runSeed);
  const gmByTeam = assignGmPersonalities(
    teamsInitial,
    players,
    input.seasonYear,
    input.runSeed,
    draftAssets,
  );
  const teams: HotSeatTeam[] = teamsInitial.map((team) => ({
    ...team,
    gmPersonality: gmByTeam.get(team.teamId) ?? 'balanced',
  }));
  const header: HotSeatHeader = {
    clockYears,
    startedSeasonYear: input.seasonYear,
    tradeDeadlineSlot: input.tradeDeadlineSlot ?? HOT_SEAT_TRADE_DEADLINE_SLOT,
    ownerMandate:
      input.ownerMandate ??
      (legacyScenarioRun
        ? scenarioMandateFor(input.scenarioId)
        : chooseOwnerMandate({
            teams: teamsInitial,
            players,
            userTeamId: input.userTeamId,
            clockYears,
          })),
    stretchBadge: null,
    stretchBadges: [],
    ...(input.scenarioId === undefined ? {} : { scenarioId: input.scenarioId }),
  };
  const state: HotSeatState = {
    schemaVersion: HOT_SEAT_STATE_SCHEMA_VERSION,
    runId: input.runId as HotSeatState['runId'],
    runSeed: input.runSeed,
    ...(variant === undefined ? {} : { variant }),
    status: 'active',
    createdAtIso: input.nowIso,
    updatedAtIso: input.nowIso,
    seasonYear: input.seasonYear,
    seasonKey,
    phase: 'regular-season',
    revision: 0,
    userTeamId: input.userTeamId,
    header,
    teams,
    players,
    draftAssets,
    gmLedger: [],
    coaching: createDefaultCoaching(players, input.userTeamId),
    season: emptySeasonState(teams, players),
    playoffs: null,
    draft: null,
    offseason: null,
    progression: null,
    history: [],
    seatAssessments: [],
    frozenOutcome: null,
    patienceEvents: [],
    tradeRumors: [],
    incomingTradeOffers: [],
    leagueTransactions: [],
    leagueStories: [],
    injuryEvents: [],
    healthSettings: input.healthSettings ?? { ...HOT_SEAT_DEFAULT_HEALTH_SETTINGS },
    automation: { ...HOT_SEAT_DEFAULT_AUTOMATION_SETTINGS },
    buyouts: [],
    freeAgentPlayers: [],
    hardCapLocks: [],
    frozenFirstRoundPicks: [],
    ...((input.persistedMorale ?? true)
      ? { persistedMorale: emptyPersistedMoraleStore(teamsInitial.map((team) => team.teamId)) }
      : {}),
  };
  return hotSeatStateSchema.parse(state);
}

export function playerContractForSeason(
  contract: HotSeatContract,
  nextSeasonKey: HotSeatState['seasonKey'],
): HotSeatContract {
  if (contract.signedSeasonKey === nextSeasonKey) return contract;
  const yearsRemaining = Math.max(0, contract.yearsRemaining - 1);
  if (contract.salaryScheduleDollars === undefined || yearsRemaining <= 0) {
    return { ...contract, yearsRemaining };
  }
  const schedule = contract.salaryScheduleDollars;
  const nextSchedule = schedule.slice(1, 1 + yearsRemaining);
  while (nextSchedule.length < yearsRemaining) {
    nextSchedule.push(nextSchedule[nextSchedule.length - 1] ?? contract.salaryDollars);
  }
  return {
    ...contract,
    salaryDollars: nextSchedule[0] ?? contract.salaryDollars,
    salaryScheduleDollars: nextSchedule,
    yearsRemaining,
  };
}

export function initialRosterBounds(): { min: number; max: number } {
  return { min: HOT_SEAT_MIN_ROSTER_SIZE, max: HOT_SEAT_MAX_ROSTER_SIZE };
}
