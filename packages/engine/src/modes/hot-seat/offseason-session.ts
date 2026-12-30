import {
  HOT_SEAT_MAX_ROSTER_SIZE,
  OFFSEASON_MAX_SALARY_DOLLARS,
  OFFSEASON_ROOKIE_SCALE_MAX_AGE,
  OFFSEASON_VETERAN_MINIMUM_DOLLARS,
  OFFSEASON_VETERAN_MINIMUM_MAX_YEARS,
  hotSeatOffseasonBoardSchema,
  hotSeatOffseasonOfferResultSchema,
  hotSeatOfferInterestSchema,
  offseasonSigningSchema,
  type FranchiseId,
  type HotSeatOffseasonBoard,
  type HotSeatOffseasonExtensionCandidate,
  type HotSeatOffseasonFreeAgent,
  type HotSeatOffseasonOfferResult,
  type HotSeatOffseasonOptionPrompt,
  type HotSeatOffseasonState,
  type HotSeatOfferInterest,
  type HotSeatPlayer,
  type HotSeatState,
  type OffseasonContractOffer,
  type OffseasonContractOption,
  type OffseasonContractType,
  type OffseasonExtension,
  type OffseasonOptionDecision,
  type OffseasonSigning,
  type OffseasonWave,
  type OffseasonWaveSummary,
  type TradeGmPersonality,
  type TradePlayer,
} from '@hoop-rush/data-contracts';
import { createRng, fnv1a32, hex32 } from '../../sim/rng.ts';
import {
  CONTENT_BIRD_INCUMBENT_POLICY,
  buildContractOffer,
  buildExtensionRecord,
  buildOffseasonCapSheet,
  decideOption,
  evaluateEarlyExtensionDecision,
  evaluateFreeAgentOffers,
  evaluateOfferLegality,
  expectedMarketSalaryDollars,
  extensionSalaryDollars,
  extensionYearsRemaining,
  formatOffseasonMoneyCompact,
  isEarlyExtensionEligible,
  isExtensionRefused,
  isOneTimeOffseasonTool,
  motivationForPlayer,
  patienceBandFor,
  projectRoleForPlayer,
  roundToHundredThousands,
  type FreeAgentOfferCandidate,
  type ProjectedRole,
  type RoleRosterPlayer,
} from '../../offseason/index.ts';
import {
  OFFSEASON_WAVE_ORDER,
  birdRightsCapHoldDollarsFor,
  isRestrictedFreeAgent,
  rosterNeedFor,
  waveForOverall,
} from '../../offseason/market.ts';
import { ensureHotSeatAwardsLocks } from './awards.ts';
import { computeHotSeatStandings } from './projections.ts';
import { applyHotSeatStarPatience, hotSeatPatienceAfterTeamMove } from './patience.ts';
import { ensureHealthForRoster } from './phases/game-sim.ts';
import { hotSeatOffseasonSeed, hotSeatOffseasonSessionSeed } from './seeds.ts';
import { syncHotSeatCoachingTiers } from './state.ts';
import { clamp, compareIds, round1, seasonKeyForYear } from './util.ts';

const RFA_MIN_MATCH_PATIENCE = 35;

export interface HotSeatFreeAgentOfferInput {
  readonly contractType: OffseasonContractType;
  readonly firstYearSalaryDollars: number;
  readonly years: number;
  readonly option: OffseasonContractOption;
}

function toTradePlayer(player: HotSeatPlayer): TradePlayer {
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    teamId: player.teamId,
    age: clamp(Math.round(player.age), 18, 45),
    overall: clamp(Math.round(player.summaryRatings.overallRating), 40, 100),
    positions: [...player.positions.playable],
    contract: {
      salaryDollars: player.contract.salaryDollars,
      yearsRemaining: player.contract.yearsRemaining,
      rookieScale: player.contract.rookieScale,
      option: player.contract.optionType !== 'none',
      birdRights: player.contract.birdRights,
    },
  };
}

function teamNameOf(state: HotSeatState, teamId: string): string {
  return state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
}

function teamOf(state: HotSeatState, teamId: string) {
  const team = state.teams.find((entry) => entry.teamId === teamId);
  if (team === undefined) throw new Error(`hot seat offseason: unknown team ${teamId}`);
  return team;
}

function playerOf(state: HotSeatState, playerId: string): HotSeatPlayer {
  const player = state.players.find((entry) => entry.playerId === playerId);
  if (player === undefined) throw new Error(`hot seat offseason: unknown player ${playerId}`);
  return player;
}

function freeAgentPlayerOf(entry: HotSeatOffseasonFreeAgent): HotSeatPlayer {
  return { ...entry.player, teamId: entry.incumbentTeamId };
}

function createFreeAgentEntry(
  state: HotSeatState,
  player: HotSeatPlayer,
  incumbentTeamId: FranchiseId,
  incumbentTeamName: string,
): HotSeatOffseasonFreeAgent {
  const tradePlayer = toTradePlayer(player);
  const seed = hotSeatOffseasonSeed(state.runSeed, state.seasonYear);
  return {
    player: structuredClone(player),
    incumbentTeamId,
    incumbentTeamName,
    birdRights: player.contract.birdRights,
    motivation: motivationForPlayer(
      {
        playerId: player.playerId,
        age: tradePlayer.age,
        overall: tradePlayer.overall,
        birdRights: player.contract.birdRights,
      },
      seed,
      state.seasonYear,
    ),
    wave: waveForOverall(tradePlayer.overall),
    expectedSalaryDollars: expectedMarketSalaryDollars(tradePlayer, state.seasonYear),
    franchisePatience: player.starPatience,
  };
}

function usedToolsForTeam(session: HotSeatOffseasonState, teamId: string): OffseasonContractType[] {
  const tools = new Set<OffseasonContractType>();
  for (const signing of session.signings) {
    if (signing.teamId !== teamId) continue;
    if (isOneTimeOffseasonTool(signing.contract.contractType)) {
      tools.add(signing.contract.contractType);
    }
  }
  return [...tools].sort(compareIds);
}

function payscaleForTeam(state: HotSeatState, session: HotSeatOffseasonState, teamId: string) {
  const roster = state.players.filter((player) => player.teamId === teamId);
  const payrollDollars = roster.reduce((sum, player) => sum + player.contract.salaryDollars, 0);
  const unsignedBirdFas = session.freeAgents.filter(
    (fa) =>
      fa.incumbentTeamId === teamId &&
      fa.birdRights &&
      !session.signings.some((signing) => signing.playerId === fa.player.playerId),
  );
  const birdRightsFreeAgentIds = unsignedBirdFas.map((fa) => fa.player.playerId);
  let capHoldDollars = 0;
  for (const fa of unsignedBirdFas) {
    capHoldDollars += birdRightsCapHoldDollarsFor(toTradePlayer(fa.player));
  }
  const usedTools = usedToolsForTeam(session, teamId);
  const capSheet = buildOffseasonCapSheet({
    teamId,
    payrollDollars,
    capHoldDollars,
    birdRightsFreeAgentIds,
    usedTools,
  });
  return { roster, payrollDollars, capSheet, usedTools };
}

function standingsRecord(state: HotSeatState, teamId: string): { wins: number; losses: number } {
  const standings = computeHotSeatStandings(state);
  const row = [...standings.east, ...standings.west].find((entry) => entry.teamId === teamId);
  if (row !== undefined && row.gamesPlayed > 0) {
    return { wins: row.wins, losses: row.losses };
  }
  const archived = state.history[state.history.length - 1]?.standings.find(
    (entry) => entry.teamId === teamId,
  );
  if (archived !== undefined) return { wins: archived.wins, losses: archived.losses };
  return { wins: 41, losses: 41 };
}

function rosterRolePlayers(roster: readonly HotSeatPlayer[]): RoleRosterPlayer[] {
  return roster.map((player) => ({
    overall: Math.round(player.summaryRatings.overallRating),
    positions: [...player.positions.playable],
  }));
}

function betterOffer(left: OffseasonContractOffer, right: OffseasonContractOffer): boolean {
  if (left.firstYearSalaryDollars !== right.firstYearSalaryDollars) {
    return left.firstYearSalaryDollars > right.firstYearSalaryDollars;
  }
  if (left.years !== right.years) return left.years > right.years;
  return left.guaranteedDollars > right.guaranteedDollars;
}

function offerIdFor(
  wave: OffseasonWave,
  teamId: string,
  playerId: string,
  tool: OffseasonContractType,
): string {
  return `off-${tool}-${hex32(fnv1a32(`${wave}:${teamId}:${playerId}:${tool}`))}`;
}

function generateOfferForTeam(input: {
  state: HotSeatState;
  session: HotSeatOffseasonState;
  fa: HotSeatOffseasonFreeAgent;
  wave: OffseasonWave;
  teamId: string;
  personality: TradeGmPersonality;
}): OffseasonContractOffer | null {
  const { state, session, fa, wave, teamId, personality } = input;
  const team = teamOf(state, teamId);
  const { roster, capSheet, usedTools } = payscaleForTeam(state, session, teamId);
  if (roster.length >= HOT_SEAT_MAX_ROSTER_SIZE) return null;
  const tradePlayer = toTradePlayer(freeAgentPlayerOf(fa));
  const roleRoster = rosterRolePlayers(roster);
  const need = rosterNeedFor(
    { overall: tradePlayer.overall, positions: tradePlayer.positions },
    roleRoster,
  );
  const playerInfo = {
    playerId: fa.player.playerId,
    age: tradePlayer.age,
    overall: tradePlayer.overall,
    incumbentTeamId: fa.incumbentTeamId,
    birdRights: fa.birdRights,
  };
  const seed = hotSeatOffseasonSessionSeed(
    state.runSeed,
    state.seasonYear,
    `bid:${wave}:${teamId}:${fa.player.playerId}`,
  );
  const makeOffer = (
    contractType: OffseasonContractType,
    firstYearSalaryDollars: number,
    years: number,
    option: OffseasonContractOption,
  ): OffseasonContractOffer | null => {
    const safeYears = Math.max(1, Math.min(4, Math.round(years)));
    const safeOption =
      safeYears >= 2 && (option === 'team' || option === 'player') ? option : 'none';
    const offer = buildContractOffer({
      offerId: offerIdFor(wave, teamId, fa.player.playerId, contractType),
      teamId: team.teamId,
      playerId: fa.player.playerId,
      contractType,
      firstYearSalaryDollars: roundToHundredThousands(firstYearSalaryDollars),
      years: safeYears,
      option: safeOption,
    });
    const legality = evaluateOfferLegality({
      capSheet,
      offer,
      player: playerInfo,
      seasonYear: state.seasonYear,
      usedTools,
      rosterSize: roster.length,
      rosterMaxSize: HOT_SEAT_MAX_ROSTER_SIZE,
    });
    return legality.legal ? offer : null;
  };

  if (wave === 'wave-3-roster-fill') {
    if (fa.incumbentTeamId === teamId && fa.birdRights) {
      const bird = makeOffer(
        'bird-rights',
        fa.expectedSalaryDollars,
        tradePlayer.age <= 28 ? 4 : tradePlayer.age <= 31 ? 3 : 2,
        'none',
      );
      if (bird !== null) return bird;
    }
    if (
      tradePlayer.age <= OFFSEASON_ROOKIE_SCALE_MAX_AGE &&
      capSheet.tier === 'under-cap' &&
      capSheet.tools.some((tool) => tool.tool === 'rookie-scale' && tool.available)
    ) {
      const tool = capSheet.tools.find((entry) => entry.tool === 'rookie-scale');
      const scale = Math.min(
        tool?.maxSalaryDollars ?? 0,
        Math.round(fa.expectedSalaryDollars * 0.55),
      );
      const rookie = makeOffer('rookie-scale', scale, 4, 'team');
      if (rookie !== null) return rookie;
    }
    return makeOffer(
      'veteran-minimum',
      OFFSEASON_VETERAN_MINIMUM_DOLLARS,
      tradePlayer.age <= 25 ? 2 : 1,
      'none',
    );
  }

  const isIncumbentBirdRights = fa.incumbentTeamId === teamId && fa.birdRights;
  if (!isIncumbentBirdRights) {
    if (personality === 'tank-commander' && tradePlayer.age >= 29) return null;
    if (personality === 'analytics-lab' && tradePlayer.age >= 34) return null;
    if (personality === 'chaos-gm') {
      const rng = createRng(`${seed}:interest`);
      if (!rng.chance(0.82)) return null;
    } else if (personality !== 'win-now-desperate' && need < 0.18) {
      return null;
    }
  }

  let salaryMultiplier = 1;
  let targetYears = 4;
  let targetOption: OffseasonContractOption = 'none';
  if (personality === 'win-now-desperate') {
    salaryMultiplier = tradePlayer.overall >= 78 ? 1.12 : 1.05;
    targetYears = tradePlayer.age >= 35 ? 2 : tradePlayer.overall >= 82 ? 4 : 3;
    if (tradePlayer.overall >= 88 && targetYears >= 3) targetOption = 'player';
  } else if (personality === 'tank-commander') {
    salaryMultiplier = tradePlayer.age <= 26 ? 0.95 : 0.82;
    targetYears = tradePlayer.age <= 23 ? 4 : tradePlayer.age <= 26 ? 3 : 2;
    if (tradePlayer.age <= 25 && targetYears >= 3) targetOption = 'team';
  } else if (personality === 'analytics-lab') {
    salaryMultiplier = 0.94;
    targetYears =
      tradePlayer.age <= 27 ? 4 : tradePlayer.age <= 30 ? 3 : tradePlayer.age <= 32 ? 2 : 1;
    if (tradePlayer.age <= 25 && targetYears >= 3) targetOption = 'team';
  } else if (personality === 'chaos-gm') {
    const rng = createRng(`${seed}:terms`);
    salaryMultiplier = 0.78 + rng.next() * 0.62;
    targetYears = rng.nextInt(1, 4);
    targetOption = rng.chance(0.35) ? (rng.chance(0.5) ? 'team' : 'player') : 'none';
  } else {
    targetYears =
      tradePlayer.age <= 28 ? 4 : tradePlayer.age <= 31 ? 3 : tradePlayer.age <= 34 ? 2 : 1;
  }
  salaryMultiplier *= 0.92 + 0.16 * need;
  const isContentIncumbent =
    fa.incumbentTeamId === teamId &&
    fa.birdRights &&
    fa.franchisePatience >= 55 &&
    personality !== 'tank-commander';
  if (isContentIncumbent && tradePlayer.overall >= 78) {
    salaryMultiplier = Math.max(salaryMultiplier, tradePlayer.overall >= 85 ? 1.16 : 1.06);
  }
  const birdPolicy = CONTENT_BIRD_INCUMBENT_POLICY;
  const isContentBandIncumbent =
    fa.incumbentTeamId === teamId &&
    fa.birdRights &&
    fa.franchisePatience >= birdPolicy.contentPatienceMin &&
    personality !== 'tank-commander';
  if (isContentBandIncumbent && tradePlayer.overall >= 78) {
    salaryMultiplier = Math.max(
      salaryMultiplier,
      tradePlayer.overall >= 85
        ? birdPolicy.starSalaryMultiplier
        : birdPolicy.starterSalaryMultiplier,
    );
    targetYears = Math.max(
      targetYears,
      tradePlayer.age <= 31
        ? birdPolicy.minYearsYoung
        : tradePlayer.age <= 34
          ? birdPolicy.minYearsPrime
          : birdPolicy.minYearsVeteran,
    );
  }
  const targetSalary = roundToHundredThousands(
    clamp(
      fa.expectedSalaryDollars * salaryMultiplier,
      OFFSEASON_VETERAN_MINIMUM_DOLLARS,
      OFFSEASON_MAX_SALARY_DOLLARS,
    ),
  );
  const candidates: OffseasonContractOffer[] = [];
  for (const tool of capSheet.tools) {
    if (!tool.available) continue;
    if (tool.tool === 'bird-rights') {
      if (fa.incumbentTeamId !== teamId || !fa.birdRights) continue;
      const offer = makeOffer(
        'bird-rights',
        clamp(targetSalary, OFFSEASON_VETERAN_MINIMUM_DOLLARS, OFFSEASON_MAX_SALARY_DOLLARS),
        Math.min(targetYears, 4),
        targetOption,
      );
      if (offer !== null) candidates.push(offer);
      continue;
    }
    if (tool.tool === 'veteran-minimum') {
      const offer = makeOffer(
        'veteran-minimum',
        OFFSEASON_VETERAN_MINIMUM_DOLLARS,
        Math.min(targetYears, OFFSEASON_VETERAN_MINIMUM_MAX_YEARS),
        'none',
      );
      if (offer !== null) candidates.push(offer);
      continue;
    }
    if (tool.tool === 'rookie-scale') {
      if (tradePlayer.age > OFFSEASON_ROOKIE_SCALE_MAX_AGE) continue;
      const salary = Math.min(tool.maxSalaryDollars, roundToHundredThousands(targetSalary));
      const offer = makeOffer('rookie-scale', salary, 4, 'team');
      if (offer !== null) candidates.push(offer);
      continue;
    }
    if (tool.maxSalaryDollars < OFFSEASON_VETERAN_MINIMUM_DOLLARS) continue;
    const salary = roundToHundredThousands(
      clamp(targetSalary, OFFSEASON_VETERAN_MINIMUM_DOLLARS, tool.maxSalaryDollars),
    );
    const years = Math.max(1, Math.min(targetYears, tool.maxYears, 4));
    const offer = makeOffer(tool.tool, salary, years, targetOption);
    if (offer !== null) candidates.push(offer);
  }
  if (candidates.length === 0) return null;
  let best = candidates[0];
  if (best === undefined) return null;
  for (const candidate of candidates) {
    if (betterOffer(candidate, best)) best = candidate;
  }
  return best;
}

function tradePlayerFromEntry(entry: HotSeatOffseasonFreeAgent): TradePlayer {
  return toTradePlayer(freeAgentPlayerOf(entry));
}

function offerEvaluationCandidate(input: {
  state: HotSeatState;
  fa: HotSeatOffseasonFreeAgent;
  offer: OffseasonContractOffer;
  teamId: string;
}): FreeAgentOfferCandidate {
  const { state, fa, offer, teamId } = input;
  const roster = state.players.filter((player) => player.teamId === teamId);
  const role: ProjectedRole = projectRoleForPlayer(
    {
      overall: offer.playerId === fa.player.playerId ? tradePlayerFromEntry(fa).overall : 70,
      positions: tradePlayerFromEntry(fa).positions,
    },
    rosterRolePlayers(roster),
  );
  const record = standingsRecord(state, teamId);
  return {
    offer,
    team: {
      teamId,
      displayName: teamNameOf(state, teamId),
      wins: record.wins,
      role,
    },
  };
}

function expirePlayerToFreeAgency(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  player: HotSeatPlayer,
): void {
  const teamId = player.teamId;
  const teamName = teamNameOf(state, teamId);
  state.players = state.players.filter((entry) => entry.playerId !== player.playerId);
  const entry = createFreeAgentEntry(state, player, teamId, teamName);
  session.freeAgents.push(entry);
  if (!session.expiredPlayerIds.includes(player.playerId)) {
    session.expiredPlayerIds.push(player.playerId);
  }
  session.freeAgents.sort((left, right) => compareIds(left.player.playerId, right.player.playerId));
  session.expiredPlayerIds.sort(compareIds);
}

function applyOptionDecisionToPlayer(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  player: HotSeatPlayer,
  decision: OffseasonOptionDecision,
  nextSeasonKey: HotSeatState['seasonKey'],
): void {
  session.optionDecisions.push(decision);
  if (decision.exercised) {
    player.contract = {
      ...player.contract,
      yearsRemaining: 1,
      optionType: 'none',
      signedSeasonKey: nextSeasonKey,
    };
    return;
  }
  expirePlayerToFreeAgency(state, session, player);
}

function applyExtensionRecord(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  player: HotSeatPlayer,
  extension: OffseasonExtension,
  nextSeasonKey: HotSeatState['seasonKey'],
): void {
  session.extensions.push(extension);
  if (!extension.accepted) return;
  player.contract = {
    ...player.contract,
    salaryDollars: extension.newSalaryDollars,
    yearsRemaining: extension.newYearsRemaining,
    optionType: 'none',
    rookieScale: false,
    birdRights: true,
    contractType: 'bird-rights',
    signedSeasonKey: nextSeasonKey,
  };
}

function resolveAiExtensions(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  nextSeasonKey: HotSeatState['seasonKey'],
): void {
  const seed = hotSeatOffseasonSeed(state.runSeed, state.seasonYear);
  for (const team of [...state.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    if (team.teamId === state.userTeamId) continue;
    const roster = state.players
      .filter((player) => player.teamId === team.teamId)
      .sort((left, right) => compareIds(left.playerId, right.playerId));
    for (const player of roster) {
      const tradePlayer = toTradePlayer(player);
      if (!isEarlyExtensionEligible(tradePlayer)) continue;
      const decision = evaluateEarlyExtensionDecision({
        player: tradePlayer,
        team: { teamId: team.teamId, displayName: team.displayName },
        personality: team.gmPersonality,
        seasonYear: state.seasonYear,
        patience: player.starPatience,
        seed,
      });
      if (!decision.offered) continue;
      const extension = buildExtensionRecord({
        player: tradePlayer,
        team: { teamId: team.teamId, displayName: team.displayName },
        decision,
        patience: player.starPatience,
      });
      applyExtensionRecord(state, session, player, extension, nextSeasonKey);
    }
  }
}

export function startHotSeatOffseason(state: HotSeatState): HotSeatOffseasonState {
  const existing = state.offseason;
  if (existing !== null) {
    if (existing.completed || existing.stage === 'completed') {
      throw new Error('hot seat offseason: this offseason is already complete');
    }
    return existing;
  }
  ensureHotSeatAwardsLocks(state);
  applyHotSeatStarPatience(state);
  const nextSeasonKey = seasonKeyForYear(state.seasonYear + 1);
  const session: HotSeatOffseasonState = {
    optionDecisions: [],
    extensions: [],
    signings: [],
    waves: [],
    expiredPlayerIds: [],
    unsignedPlayerIds: [],
    completed: false,
    stage: 'options-and-extensions',
    delegated: false,
    pendingOptions: [],
    freeAgents: [],
    userOffers: [],
  };
  const seed = hotSeatOffseasonSeed(state.runSeed, state.seasonYear);
  const playersSorted = [...state.players].sort((left, right) =>
    compareIds(left.playerId, right.playerId),
  );
  for (const player of playersSorted) {
    if (player.contract.yearsRemaining !== 1) continue;
    const team = teamOf(state, player.teamId);
    if (player.contract.optionType === 'none') {
      expirePlayerToFreeAgency(state, session, player);
      continue;
    }
    const tradePlayer = toTradePlayer(player);
    if (player.contract.optionType === 'team' && player.teamId === state.userTeamId) {
      const recommendation = decideOption({
        player: tradePlayer,
        team: { teamId: team.teamId, displayName: team.displayName },
        personality: team.gmPersonality,
        seasonYear: state.seasonYear,
        seed,
      });
      session.pendingOptions.push({
        playerId: player.playerId,
        displayName: player.displayName,
        teamId: team.teamId,
        optionType: 'team',
        salaryDollars: player.contract.salaryDollars,
        recommendation: recommendation.reason,
      });
      continue;
    }
    const decision = decideOption({
      player: tradePlayer,
      team: { teamId: team.teamId, displayName: team.displayName },
      personality: team.gmPersonality,
      seasonYear: state.seasonYear,
      seed,
    });
    applyOptionDecisionToPlayer(state, session, player, decision, nextSeasonKey);
  }
  resolveAiExtensions(state, session, nextSeasonKey);
  session.expiredPlayerIds = [...new Set(session.expiredPlayerIds)].sort(compareIds);
  session.pendingOptions.sort((left, right) => compareIds(left.playerId, right.playerId));
  state.offseason = session;
  syncHotSeatCoachingTiers(state);
  ensureHealthForRoster(state);
  return session;
}

function ensureSession(state: HotSeatState): HotSeatOffseasonState {
  return startHotSeatOffseason(state);
}

function nextSeasonKeyOf(state: HotSeatState): HotSeatState['seasonKey'] {
  return seasonKeyForYear(state.seasonYear + 1);
}

export function decideHotSeatOption(
  state: HotSeatState,
  playerId: string,
  exercise: boolean,
): { playerName: string; exercised: boolean; remainingOptions: number } {
  const session = ensureSession(state);
  if (session.stage !== 'options-and-extensions') {
    throw new Error('hot seat offseason: option decisions are closed');
  }
  const promptIndex = session.pendingOptions.findIndex((entry) => entry.playerId === playerId);
  const prompt = session.pendingOptions[promptIndex];
  if (promptIndex < 0 || prompt === undefined) {
    throw new Error(`hot seat offseason: no pending option for ${playerId}`);
  }
  const player = playerOf(state, playerId);
  const team = teamOf(state, prompt.teamId);
  const decision: OffseasonOptionDecision = {
    playerId: prompt.playerId,
    displayName: prompt.displayName,
    teamId: prompt.teamId,
    teamName: team.displayName,
    optionType: prompt.optionType,
    salaryDollars: prompt.salaryDollars,
    exercised: exercise,
    reason: exercise
      ? `${team.displayName} exercised the ${formatOffseasonMoneyCompact(prompt.salaryDollars)} team option.`
      : `${team.displayName} declined the ${formatOffseasonMoneyCompact(prompt.salaryDollars)} team option.`,
  };
  session.pendingOptions.splice(promptIndex, 1);
  applyOptionDecisionToPlayer(state, session, player, decision, nextSeasonKeyOf(state));
  syncHotSeatCoachingTiers(state);
  ensureHealthForRoster(state);
  return {
    playerName: prompt.displayName,
    exercised: exercise,
    remainingOptions: session.pendingOptions.length,
  };
}

export function offerHotSeatExtension(
  state: HotSeatState,
  playerId: string,
  salaryOverride?: number,
  yearsOverride?: number,
): { extension: OffseasonExtension; playerName: string } {
  const session = ensureSession(state);
  if (session.completed || session.stage === 'completed') {
    throw new Error('hot seat offseason: the offseason is already complete');
  }
  if (session.extensions.some((entry) => entry.playerId === playerId)) {
    throw new Error(`hot seat offseason: an extension decision already exists for ${playerId}`);
  }
  const player = playerOf(state, playerId);
  if (player.teamId !== state.userTeamId) {
    throw new Error('hot seat offseason: extensions can only be offered to your own players');
  }
  const team = teamOf(state, player.teamId);
  const tradePlayer = toTradePlayer(player);
  if (!isEarlyExtensionEligible(tradePlayer)) {
    throw new Error(
      `hot seat offseason: ${player.displayName} is not eligible for an early extension`,
    );
  }
  const defaultSalary = extensionSalaryDollars(tradePlayer, state.seasonYear);
  const defaultYears = extensionYearsRemaining(tradePlayer);
  const salaryDollars = roundToHundredThousands(
    Math.max(1, Math.round(salaryOverride ?? defaultSalary)),
  );
  const yearsRemaining = clamp(Math.round(yearsOverride ?? defaultYears), 1, 5);
  const patience = player.starPatience;
  const band = patienceBandFor(patience);
  let accepted = false;
  let reason: string;
  if (isExtensionRefused(patience)) {
    accepted = false;
    reason = `Refused early extension at patience ${String(patience)} (${band}).`;
  } else {
    const baseChance = patience < 65 ? 0.42 : patience < 80 ? 0.28 : patience < 95 ? 0.2 : 0.14;
    const ratio = salaryDollars / Math.max(1, defaultSalary);
    const adjustedChance = clamp(
      baseChance *
        (ratio < 0.85 ? 1.55 : ratio < 1 ? 1.15 : ratio >= 1.15 ? 0.35 : ratio >= 1.05 ? 0.6 : 1),
      0.04,
      0.85,
    );
    const rng = createRng(
      hotSeatOffseasonSessionSeed(state.runSeed, state.seasonYear, `extension:${playerId}`),
    );
    const refusedForMarket = rng.chance(adjustedChance);
    accepted = !refusedForMarket;
    reason = refusedForMarket
      ? `Declined early extension to test the open market (patience ${String(patience)}, ${band}).`
      : `Accepted early extension: ${formatOffseasonMoneyCompact(salaryDollars)}/yr, ${String(yearsRemaining)} total years (patience ${String(patience)}).`;
  }
  const extension = buildExtensionRecord({
    player: tradePlayer,
    team: { teamId: team.teamId, displayName: team.displayName },
    decision: {
      eligible: true,
      offered: true,
      accepted,
      newSalaryDollars: salaryDollars,
      newYearsRemaining: yearsRemaining,
      reason,
    },
    patience,
  });
  applyExtensionRecord(state, session, player, extension, nextSeasonKeyOf(state));
  return { extension, playerName: player.displayName };
}

export function setHotSeatOffseasonDelegation(state: HotSeatState, delegated: boolean): void {
  const session = ensureSession(state);
  session.delegated = delegated;
}

function currentWaveOf(session: HotSeatOffseasonState): OffseasonWave | null {
  if (session.stage !== 'free-agency') return null;
  return OFFSEASON_WAVE_ORDER[session.waves.length] ?? null;
}

function buildCapSheetForBoard(state: HotSeatState, session: HotSeatOffseasonState) {
  return payscaleForTeam(state, session, state.userTeamId).capSheet;
}

function boardFromSession(
  state: HotSeatState,
  session: HotSeatOffseasonState,
): HotSeatOffseasonBoard {
  if (state.offseason === null) throw new Error('hot seat offseason: session missing');
  const capSheet = buildCapSheetForBoard(state, session);
  const pendingOptions = session.pendingOptions.map((entry) => ({
    playerId: entry.playerId,
    displayName: entry.displayName,
    optionType: entry.optionType,
    salaryDollars: entry.salaryDollars,
    recommendation: entry.recommendation,
  }));
  const userRoster = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
  const extensionCandidates: HotSeatOffseasonExtensionCandidate[] = [];
  for (const player of userRoster) {
    const existing = [...session.extensions]
      .reverse()
      .find((entry) => entry.playerId === player.playerId);
    const tradePlayer = toTradePlayer(player);
    const eligible = isEarlyExtensionEligible(tradePlayer);
    if (!eligible && existing === undefined) continue;
    extensionCandidates.push({
      playerId: player.playerId,
      displayName: player.displayName,
      age: player.age,
      overall: clamp(Math.round(player.summaryRatings.overallRating), 40, 100),
      salaryDollars: player.contract.salaryDollars,
      yearsRemaining: player.contract.yearsRemaining,
      expectedSalaryDollars: extensionSalaryDollars(tradePlayer, state.seasonYear),
      offeredYearsRemaining: extensionYearsRemaining(tradePlayer),
      patience: player.starPatience,
      band: patienceBandFor(player.starPatience),
      offered: existing !== undefined,
      accepted: existing === undefined ? null : existing.accepted,
      reason:
        existing?.reason ??
        (eligible
          ? 'Eligible for an early extension offer.'
          : 'Not eligible for an early extension.'),
    });
  }
  const freeAgents = [...session.freeAgents]
    .sort(
      (left, right) =>
        OFFSEASON_WAVE_ORDER.indexOf(left.wave) - OFFSEASON_WAVE_ORDER.indexOf(right.wave) ||
        right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
        compareIds(left.player.playerId, right.player.playerId),
    )
    .map((fa) => {
      const signed = session.signings.some((signing) => signing.playerId === fa.player.playerId);
      const userOffer = [...session.userOffers]
        .reverse()
        .find(
          (offer) => offer.playerId === fa.player.playerId && offer.teamId === state.userTeamId,
        );
      const tradePlayer = tradePlayerFromEntry(fa);
      return {
        playerId: fa.player.playerId,
        displayName: fa.player.displayName,
        age: tradePlayer.age,
        overall: tradePlayer.overall,
        positions: tradePlayer.positions,
        motivation: fa.motivation,
        wave: fa.wave,
        incumbentTeamId: fa.incumbentTeamId,
        incumbentTeamName: fa.incumbentTeamName,
        birdRights: fa.birdRights,
        restricted: isRestrictedFreeAgent({ player: tradePlayer, birdRights: fa.birdRights }),
        expectedSalaryDollars: fa.expectedSalaryDollars,
        franchisePatience: fa.franchisePatience,
        signed,
        userOffer:
          userOffer === undefined
            ? null
            : {
                contractType: userOffer.contractType,
                firstYearSalaryDollars: userOffer.firstYearSalaryDollars,
                years: userOffer.years,
                option: userOffer.option,
              },
      };
    });
  return hotSeatOffseasonBoardSchema.parse({
    stage: session.stage,
    currentWave: currentWaveOf(session),
    wavesCompleted: session.waves.length,
    delegated: session.delegated,
    completed: session.completed,
    capSheet,
    pendingOptions,
    extensionCandidates,
    freeAgents,
  });
}

export function hotSeatOffseasonBoard(state: HotSeatState): HotSeatOffseasonBoard | null {
  const session = state.offseason;
  if (session === null) return null;
  return boardFromSession(state, session);
}

function userOfferResult(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  fa: HotSeatOffseasonFreeAgent,
  offer: OffseasonContractOffer,
  legalityViolations: readonly { code: string; message: string }[],
): HotSeatOfferInterest {
  const candidates: FreeAgentOfferCandidate[] = [];
  for (const team of [...state.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    if (team.teamId === state.userTeamId) continue;
    const aiOffer = generateOfferForTeam({
      state,
      session,
      fa,
      wave: fa.wave,
      teamId: team.teamId,
      personality: team.gmPersonality,
    });
    if (aiOffer === null) continue;
    candidates.push(
      offerEvaluationCandidate({
        state,
        fa,
        offer: aiOffer,
        teamId: team.teamId,
      }),
    );
  }
  const legal = legalityViolations.length === 0;
  let userCandidate: FreeAgentOfferCandidate | null = null;
  if (legal) {
    userCandidate = offerEvaluationCandidate({
      state,
      fa,
      offer,
      teamId: state.userTeamId,
    });
    candidates.push(userCandidate);
  }
  const player = tradePlayerFromEntry(fa);
  const evaluation = evaluateFreeAgentOffers({
    player: {
      playerId: fa.player.playerId,
      displayName: fa.player.displayName,
      age: player.age,
      overall: player.overall,
      motivation: fa.motivation,
      incumbentTeamId: fa.incumbentTeamId,
      franchisePatience: fa.franchisePatience,
      expectedAnnualSalaryDollars: fa.expectedSalaryDollars,
    },
    offers: candidates,
  });
  const evaluated = evaluation.evaluated;
  const userEntry = evaluated.find((entry) => entry.team.teamId === state.userTeamId);
  const rank = userEntry === undefined ? evaluated.length + 1 : evaluated.indexOf(userEntry) + 1;
  const winner = evaluated[0];
  const userWins =
    winner !== undefined && winner.team.teamId === state.userTeamId && userEntry !== undefined;
  const interestScore = round1(userEntry?.score.totalScore ?? 0);
  const winnerScore = round1(winner?.score.totalScore ?? 0);
  const interestLabel: HotSeatOfferInterest['interestLabel'] = !legal
    ? 'cold'
    : userWins
      ? 'frontrunner'
      : rank <= 2 && interestScore >= winnerScore * 0.85
        ? 'strong'
        : rank <= Math.max(2, Math.ceil(evaluated.length / 2))
          ? 'warm'
          : 'cold';
  const rival = userWins
    ? evaluated[1]
    : evaluated.find((entry) => entry.team.teamId !== state.userTeamId);
  const summary = !legal
    ? (legalityViolations[0]?.message ?? 'Offer is not legal.')
    : userWins
      ? `Frontrunner: ${evaluation.reason}`
      : `Behind ${winner?.team.displayName ?? 'the field'} (${interestScore.toFixed(1)} vs ${winnerScore.toFixed(1)}).`;
  return hotSeatOfferInterestSchema.parse({
    legal,
    violations: legalityViolations.map((violation) => ({
      code: violation.code,
      message: violation.message,
    })),
    interestScore,
    interestLabel,
    summary: summary.slice(0, 320),
    rivalTeamId: rival?.team.teamId ?? null,
    rivalTeamName: rival?.team.displayName ?? null,
  });
}

function legalityForUserOffer(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  fa: HotSeatOffseasonFreeAgent,
  offerInput: HotSeatFreeAgentOfferInput,
) {
  const offer = buildContractOffer({
    offerId: offerIdFor(fa.wave, state.userTeamId, fa.player.playerId, offerInput.contractType),
    teamId: state.userTeamId,
    playerId: fa.player.playerId,
    contractType: offerInput.contractType,
    firstYearSalaryDollars: offerInput.firstYearSalaryDollars,
    years: offerInput.years,
    option: offerInput.option,
  });
  const { roster, capSheet, usedTools } = payscaleForTeam(state, session, state.userTeamId);
  const player = tradePlayerFromEntry(fa);
  const legality = evaluateOfferLegality({
    capSheet,
    offer,
    player: {
      playerId: fa.player.playerId,
      age: player.age,
      overall: player.overall,
      incumbentTeamId: fa.incumbentTeamId,
      birdRights: fa.birdRights,
    },
    seasonYear: state.seasonYear,
    usedTools,
    rosterSize: roster.length,
    rosterMaxSize: HOT_SEAT_MAX_ROSTER_SIZE,
  });
  return { offer, legality };
}

export function evaluateHotSeatFreeAgentOffer(
  state: HotSeatState,
  playerId: string,
  offerInput: HotSeatFreeAgentOfferInput,
): { offer: OffseasonContractOffer; interest: HotSeatOfferInterest } {
  const session = state.offseason;
  if (session === null) {
    throw new Error('hot seat offseason: start the offseason session before evaluating offers');
  }
  const fa = session.freeAgents.find((entry) => entry.player.playerId === playerId);
  if (fa === undefined) throw new Error(`hot seat offseason: ${playerId} is not a free agent`);
  const { offer, legality } = legalityForUserOffer(state, session, fa, offerInput);
  return {
    offer,
    interest: userOfferResult(state, session, fa, offer, legality.violations),
  };
}

export function submitHotSeatFreeAgentBid(
  state: HotSeatState,
  playerId: string,
  offerInput: HotSeatFreeAgentOfferInput,
): { interest: HotSeatOfferInterest; wave: OffseasonWave } {
  const session = ensureSession(state);
  if (session.stage !== 'free-agency') {
    throw new Error('hot seat offseason: resolve options and open free agency before bidding');
  }
  const currentWave = currentWaveOf(session);
  if (currentWave === null) {
    throw new Error('hot seat offseason: free agency is complete');
  }
  const fa = session.freeAgents.find((entry) => entry.player.playerId === playerId);
  if (fa === undefined) throw new Error(`hot seat offseason: ${playerId} is not a free agent`);
  if (session.signings.some((signing) => signing.playerId === playerId)) {
    throw new Error(`hot seat offseason: ${playerId} has already signed`);
  }
  if (fa.wave !== currentWave) {
    throw new Error(
      `hot seat offseason: ${fa.player.displayName} belongs to ${fa.wave} (open wave is ${currentWave})`,
    );
  }
  const { offer, legality } = legalityForUserOffer(state, session, fa, offerInput);
  if (!legality.legal) {
    throw new Error(
      legality.violations[0]?.message ?? 'hot seat offseason: free-agent offer is not legal',
    );
  }
  const interest = userOfferResult(state, session, fa, offer, legality.violations);
  session.userOffers = session.userOffers.filter(
    (entry) => !(entry.teamId === state.userTeamId && entry.playerId === playerId),
  );
  session.userOffers.push(offer);
  return { interest, wave: currentWave };
}

export function withdrawHotSeatFreeAgentBid(
  state: HotSeatState,
  playerId: string,
): { withdrawn: boolean } {
  const session = ensureSession(state);
  const before = session.userOffers.length;
  session.userOffers = session.userOffers.filter(
    (entry) => !(entry.teamId === state.userTeamId && entry.playerId === playerId),
  );
  return { withdrawn: session.userOffers.length !== before };
}

function applyUserOptionAuto(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  prompt: HotSeatOffseasonOptionPrompt,
): void {
  const player = playerOf(state, prompt.playerId);
  const team = teamOf(state, prompt.teamId);
  const decision = decideOption({
    player: toTradePlayer(player),
    team: { teamId: team.teamId, displayName: team.displayName },
    personality: team.gmPersonality,
    seasonYear: state.seasonYear,
    seed: hotSeatOffseasonSeed(state.runSeed, state.seasonYear),
  });
  session.pendingOptions = session.pendingOptions.filter(
    (entry) => entry.playerId !== prompt.playerId,
  );
  applyOptionDecisionToPlayer(state, session, player, decision, nextSeasonKeyOf(state));
}

function autoUserExtensions(state: HotSeatState, session: HotSeatOffseasonState): void {
  const team = teamOf(state, state.userTeamId);
  const seed = hotSeatOffseasonSeed(state.runSeed, state.seasonYear);
  const roster = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort((left, right) => compareIds(left.playerId, right.playerId));
  for (const player of roster) {
    if (session.extensions.some((entry) => entry.playerId === player.playerId)) continue;
    const tradePlayer = toTradePlayer(player);
    if (!isEarlyExtensionEligible(tradePlayer)) continue;
    const decision = evaluateEarlyExtensionDecision({
      player: tradePlayer,
      team: { teamId: team.teamId, displayName: team.displayName },
      personality: team.gmPersonality,
      seasonYear: state.seasonYear,
      patience: player.starPatience,
      seed,
    });
    if (!decision.offered) continue;
    const extension = buildExtensionRecord({
      player: tradePlayer,
      team: { teamId: team.teamId, displayName: team.displayName },
      decision,
      patience: player.starPatience,
    });
    applyExtensionRecord(state, session, player, extension, nextSeasonKeyOf(state));
  }
}

function computeSignedPlayer(
  fa: HotSeatOffseasonFreeAgent,
  teamId: FranchiseId,
  contract: OffseasonContractOffer,
  nextSeasonKey: HotSeatState['seasonKey'],
): HotSeatPlayer {
  const base = freeAgentPlayerOf(fa);
  return {
    ...base,
    teamId,
    starPatience:
      teamId !== fa.incumbentTeamId
        ? hotSeatPatienceAfterTeamMove(base.starPatience)
        : base.starPatience,
    contract: {
      salaryDollars: contract.firstYearSalaryDollars,
      yearsRemaining: contract.years,
      optionType: contract.option,
      rookieScale: contract.contractType === 'rookie-scale',
      birdRights: contract.contractType === 'bird-rights',
      contractType: contract.contractType,
      signedSeasonKey: nextSeasonKey,
    },
  };
}

function resolveFreeAgentSigning(input: {
  state: HotSeatState;
  session: HotSeatOffseasonState;
  fa: HotSeatOffseasonFreeAgent;
  wave: OffseasonWave;
  offers: readonly FreeAgentOfferCandidate[];
  nextSeasonKey: HotSeatState['seasonKey'];
}): { signing: OffseasonSigning; offersConsidered: number } | null {
  const { state, session, fa, wave, offers, nextSeasonKey } = input;
  if (offers.length === 0) return null;
  const player = tradePlayerFromEntry(fa);
  const evaluation = evaluateFreeAgentOffers({
    player: {
      playerId: fa.player.playerId,
      displayName: fa.player.displayName,
      age: player.age,
      overall: player.overall,
      motivation: fa.motivation,
      incumbentTeamId: fa.incumbentTeamId,
      franchisePatience: fa.franchisePatience,
      expectedAnnualSalaryDollars: fa.expectedSalaryDollars,
    },
    offers,
  });
  let winningOffer = evaluation.winningOffer;
  let winningTeamId = evaluation.winningTeamId;
  if (winningOffer === null || winningTeamId === null) return null;
  let runnerUpTeamId = evaluation.runnerUpTeamId;
  let runnerUpTeamName = evaluation.runnerUpTeamName;
  let runnerUpContract = evaluation.runnerUpOffer;
  let signingReason = evaluation.reason;
  const incumbentTeam = teamOf(state, fa.incumbentTeamId);
  if (
    winningTeamId !== incumbentTeam.teamId &&
    isRestrictedFreeAgent({ player, birdRights: fa.birdRights }) &&
    state.players.filter((entry) => entry.teamId === incumbentTeam.teamId).length <
      HOT_SEAT_MAX_ROSTER_SIZE &&
    fa.franchisePatience >= RFA_MIN_MATCH_PATIENCE
  ) {
    const poisonPillLimit =
      player.overall >= 82
        ? OFFSEASON_MAX_SALARY_DOLLARS
        : Math.round(fa.expectedSalaryDollars * 1.28);
    const incumbentScale = payscaleForTeam(state, session, incumbentTeam.teamId);
    const canMatchTool =
      player.contract.rookieScale ||
      (fa.birdRights &&
        incumbentScale.capSheet.birdRightsFreeAgentIds.includes(fa.player.playerId));
    const underCapRoom =
      incumbentScale.capSheet.tier === 'under-cap' &&
      winningOffer.firstYearSalaryDollars <= incumbentScale.capSheet.capSpaceDollars;
    const matchTool: OffseasonContractType | null = canMatchTool
      ? 'bird-rights'
      : underCapRoom
        ? 'cap-space'
        : null;
    if (matchTool !== null && winningOffer.firstYearSalaryDollars <= poisonPillLimit) {
      const winnerTeamName = teamNameOf(state, winningTeamId);
      const matchedOffer = buildContractOffer({
        offerId: offerIdFor(wave, incumbentTeam.teamId, fa.player.playerId, matchTool),
        teamId: incumbentTeam.teamId,
        playerId: fa.player.playerId,
        contractType: matchTool,
        firstYearSalaryDollars: winningOffer.firstYearSalaryDollars,
        years: winningOffer.years,
        option: winningOffer.option,
      });
      runnerUpTeamId = winningTeamId;
      runnerUpTeamName = winnerTeamName;
      runnerUpContract = winningOffer;
      winningOffer = matchedOffer;
      winningTeamId = incumbentTeam.teamId;
      signingReason = `Restricted Free Agent: ${incumbentTeam.displayName} matched ${winnerTeamName}'s $${(runnerUpContract.guaranteedDollars / 1_000_000).toFixed(1)}M offer sheet to retain ${fa.player.displayName}.`;
    }
  }
  const winnerTeam = teamOf(state, winningTeamId);
  const signing = offseasonSigningSchema.parse({
    playerId: fa.player.playerId,
    displayName: fa.player.displayName,
    overall: player.overall,
    age: player.age,
    positions: player.positions,
    motivation: fa.motivation,
    wave,
    incumbentTeamId: fa.incumbentTeamId,
    teamId: winnerTeam.teamId,
    teamName: winnerTeam.displayName,
    contract: winningOffer,
    runnerUpTeamId,
    runnerUpTeamName,
    runnerUpContract,
    playerScore: evaluation.winningScore?.totalScore ?? 0,
    runnerUpScore: evaluation.runnerUpScore?.totalScore ?? null,
    reason: signingReason,
    offersConsidered: offers.length,
  });
  const existingPlayer = state.players.find((entry) => entry.playerId === fa.player.playerId);
  if (existingPlayer === undefined) {
    state.players.push(computeSignedPlayer(fa, winnerTeam.teamId, winningOffer, nextSeasonKey));
  }
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  session.signings.push(signing);
  return { signing, offersConsidered: offers.length };
}

function autoUserBidsForWave(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  wave: OffseasonWave,
): void {
  const userTeam = teamOf(state, state.userTeamId);
  const candidates = session.freeAgents
    .filter(
      (fa) =>
        !session.signings.some((signing) => signing.playerId === fa.player.playerId) &&
        (wave === 'wave-3-roster-fill' ? true : fa.wave === wave),
    )
    .sort(
      (left, right) =>
        right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
        compareIds(left.player.playerId, right.player.playerId),
    );
  const maxBids = wave === 'wave-3-roster-fill' ? 2 : 1;
  let bids = 0;
  for (const fa of candidates) {
    if (bids >= maxBids) break;
    if (session.signings.some((signing) => signing.playerId === fa.player.playerId)) continue;
    const offer = generateOfferForTeam({
      state,
      session,
      fa,
      wave,
      teamId: state.userTeamId,
      personality: userTeam.gmPersonality,
    });
    if (offer === null) continue;
    const interest = userOfferResult(state, session, fa, offer, []);
    if (interest.interestLabel === 'cold' && bids > 0) continue;
    session.userOffers = session.userOffers.filter(
      (entry) => !(entry.teamId === state.userTeamId && entry.playerId === fa.player.playerId),
    );
    session.userOffers.push(offer);
    bids += 1;
  }
}

function resolveWave(
  state: HotSeatState,
  session: HotSeatOffseasonState,
): { wave: OffseasonWave; signingCount: number; completed: boolean } {
  const wave = currentWaveOf(session);
  if (wave === null) throw new Error('hot seat offseason: no free-agency wave remaining');
  const candidates = session.freeAgents
    .filter(
      (fa) =>
        !session.signings.some((signing) => signing.playerId === fa.player.playerId) &&
        (wave === 'wave-3-roster-fill' ? true : fa.wave === wave),
    )
    .sort((left, right) => {
      const leftOverall = left.player.summaryRatings.overallRating;
      const rightOverall = right.player.summaryRatings.overallRating;
      if (rightOverall !== leftOverall) return rightOverall - leftOverall;
      if (left.player.age !== right.player.age) return left.player.age - right.player.age;
      return compareIds(left.player.playerId, right.player.playerId);
    });
  let offerCount = 0;
  let signingCount = 0;
  let totalGuaranteedDollars = 0;
  const nextSeasonKey = nextSeasonKeyOf(state);
  for (const fa of candidates) {
    if (session.signings.some((signing) => signing.playerId === fa.player.playerId)) continue;
    const offers: FreeAgentOfferCandidate[] = [];
    const aiTeams = state.teams
      .filter((team) => team.teamId !== state.userTeamId)
      .sort((left, right) => compareIds(left.teamId, right.teamId));
    for (const team of aiTeams) {
      const offer = generateOfferForTeam({
        state,
        session,
        fa,
        wave,
        teamId: team.teamId,
        personality: team.gmPersonality,
      });
      if (offer === null) continue;
      offers.push(
        offerEvaluationCandidate({
          state,
          fa,
          offer,
          teamId: team.teamId,
        }),
      );
    }
    const storedUserOffer = [...session.userOffers]
      .reverse()
      .find((offer) => offer.teamId === state.userTeamId && offer.playerId === fa.player.playerId);
    if (storedUserOffer !== undefined) {
      const { offer, legality } = legalityForUserOffer(state, session, fa, {
        contractType: storedUserOffer.contractType,
        firstYearSalaryDollars: storedUserOffer.firstYearSalaryDollars,
        years: storedUserOffer.years,
        option: storedUserOffer.option,
      });
      if (legality.legal) {
        offers.push(
          offerEvaluationCandidate({
            state,
            fa,
            offer,
            teamId: state.userTeamId,
          }),
        );
      }
    }
    offerCount += offers.length;
    const resolved = resolveFreeAgentSigning({
      state,
      session,
      fa,
      wave,
      offers,
      nextSeasonKey,
    });
    if (resolved !== null) {
      signingCount += 1;
      totalGuaranteedDollars += resolved.signing.contract.guaranteedDollars;
    }
  }
  const summary: OffseasonWaveSummary = {
    wave,
    freeAgentCount: candidates.length,
    offerCount,
    signingCount,
    totalGuaranteedDollars,
  };
  session.waves.push(summary);
  const wavePlayerIds = new Set(candidates.map((fa) => fa.player.playerId));
  session.userOffers = session.userOffers.filter((offer) => !wavePlayerIds.has(offer.playerId));
  session.unsignedPlayerIds = session.freeAgents
    .filter((fa) => !session.signings.some((signing) => signing.playerId === fa.player.playerId))
    .map((fa) => fa.player.playerId)
    .sort(compareIds);
  if (session.waves.length >= OFFSEASON_WAVE_ORDER.length) {
    session.stage = 'completed';
    session.completed = true;
    session.pendingOptions = [];
  }
  syncHotSeatCoachingTiers(state);
  ensureHealthForRoster(state);
  return { wave, signingCount, completed: session.completed };
}

export function advanceHotSeatOffseasonStep(state: HotSeatState): {
  step: 'free-agency-opened' | 'wave-resolved';
  wave?: OffseasonWave;
  signingCount?: number;
  completed: boolean;
  delegated: boolean;
} {
  const session = ensureSession(state);
  if (session.completed || session.stage === 'completed') {
    throw new Error('hot seat offseason: the offseason is already complete');
  }
  if (session.stage === 'options-and-extensions') {
    if (session.delegated) {
      const pending = [...session.pendingOptions];
      for (const prompt of pending) {
        applyUserOptionAuto(state, session, prompt);
      }
      autoUserExtensions(state, session);
    } else if (session.pendingOptions.length > 0) {
      throw new Error('hot seat offseason: decide pending team options before opening free agency');
    }
    session.stage = 'free-agency';
    session.userOffers = [];
    return {
      step: 'free-agency-opened',
      completed: false,
      delegated: session.delegated,
    };
  }
  if (session.delegated) {
    autoUserBidsForWave(state, session, currentWaveOf(session) ?? 'wave-1-star');
  }
  const resolved = resolveWave(state, session);
  return {
    step: 'wave-resolved',
    wave: resolved.wave,
    signingCount: resolved.signingCount,
    completed: resolved.completed,
    delegated: session.delegated,
  };
}

export function autoCompleteHotSeatOffseason(state: HotSeatState): {
  optionDecisionCount: number;
  extensionCount: number;
  signingCount: number;
  unsignedCount: number;
} {
  const session = ensureSession(state);
  session.delegated = true;
  let guard = 0;
  while (!session.completed && guard < 8) {
    guard += 1;
    advanceHotSeatOffseasonStep(state);
  }
  if (!session.completed) {
    throw new Error('hot seat offseason: delegated session did not complete');
  }
  session.unsignedPlayerIds = session.freeAgents
    .filter((fa) => !session.signings.some((signing) => signing.playerId === fa.player.playerId))
    .map((fa) => fa.player.playerId)
    .sort(compareIds);
  return {
    optionDecisionCount: session.optionDecisions.length,
    extensionCount: session.extensions.length,
    signingCount: session.signings.length,
    unsignedCount: session.unsignedPlayerIds.length,
  };
}

export function hotSeatOffseasonOfferPreview(
  state: HotSeatState,
  playerId: string,
  offerInput: HotSeatFreeAgentOfferInput,
): HotSeatOffseasonOfferResult {
  const board = hotSeatOffseasonBoard(state);
  if (board === null) throw new Error('hot seat offseason: no active offseason session');
  const evaluated = evaluateHotSeatFreeAgentOffer(state, playerId, offerInput);
  return hotSeatOffseasonOfferResultSchema.parse({
    board,
    interest: evaluated.interest,
  });
}

export function hotSeatUsedToolsForSession(state: HotSeatState): OffseasonContractType[] {
  if (state.offseason === null) return [];
  return usedToolsForTeam(state.offseason, state.userTeamId);
}
