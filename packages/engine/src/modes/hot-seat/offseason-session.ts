import {
  HOT_SEAT_MAX_ROSTER_SIZE,
  OFFSEASON_ROOKIE_SCALE_MAX_AGE,
  OFFSEASON_VETERAN_MINIMUM_MAX_YEARS,
  hotSeatOffseasonBoardSchema,
  hotSeatOffseasonOfferResultSchema,
  hotSeatOfferInterestSchema,
  offseasonSigningSchema,
  type FranchiseId,
  type HotSeatOffseasonBoard,
  type HotSeatOffseasonExtensionCandidate,
  type HotSeatOffseasonFreeAgent,
  type HotSeatNegotiation,
  type HotSeatOffseasonOfferResult,
  type HotSeatOffseasonOptionPrompt,
  type HotSeatOffseasonState,
  type HotSeatOfferInterest,
  type HotSeatPlayer,
  type HotSeatRoleExpectation,
  type HotSeatRolePromise,
  type HotSeatState,
  type OffseasonContractOffer,
  type OffseasonContractOption,
  type OffseasonContractType,
  type OffseasonExtension,
  type OffseasonOptionDecision,
  type OffseasonSigning,
  type OffseasonWave,
  type OffseasonWaveSummary,
  type PlayerId,
  type TradeGmPersonality,
  type TradePlayer,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { createRng, fnv1a32, hex32 } from '../../sim/rng.ts';
import {
  CONTENT_BIRD_INCUMBENT_POLICY,
  ROLE_PROMISE_TEMPLATES,
  agentFocusForMotivation,
  buildContractOffer,
  buildExtensionRecord,
  buildOffseasonCapSheet,
  contractYearlySalariesFor,
  counterOfferForFreeAgent,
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
  isNoTradeClauseEligible,
  isOneTimeOffseasonTool,
  maxRaisePercentForContractType,
  maxSalaryDollarsForPlayer,
  motivationForPlayer,
  offseasonCapRulesFor,
  patienceBandFor,
  projectRoleForPlayer,
  roleFromPromise,
  roleUtilityFor,
  roundToHundredThousands,
  yearsOfServiceForPlayer,
  type FreeAgentOfferCandidate,
  type FreeAgentPitch,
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
import { hotSeatTradeVerdict } from './trade-tools.ts';
import { runHotSeatOffseasonAiTrades } from './ai-gm.ts';
import { applyHotSeatStarPatience, hotSeatPatienceAfterTeamMove } from './patience.ts';
import { ensureHealthForRoster } from './phases/game-sim.ts';
import { hotSeatOffseasonSeed, hotSeatOffseasonSessionSeed } from './seeds.ts';
import { syncHotSeatCoaching } from './state.ts';
import { deadMoneyDueThisSeason, rosterSlotOf } from './roster.ts';
import {
  activeHardCapLockForTeam,
  applyActiveFrozenPickToCapSheet,
  applyHardCapLockToCapSheet,
  hotSeatHardCapViolationMessage,
  hotSeatTeamPayrollDollars,
  pruneHardCapLocksForOffseason,
  signAndTradeHardCapLock,
  upsertHardCapLock,
} from './hard-cap.ts';
import { clamp, compareIds, round1, seasonKeyForYear } from './util.ts';

function standardSlotCountFor(state: HotSeatState, teamId: string): number {
  return state.players.filter(
    (player) => player.teamId === teamId && rosterSlotOf(player) !== 'two-way',
  ).length;
}

const RFA_MIN_MATCH_PATIENCE = 35;
/** Free agents processed per market day inside a wave (day-by-day FA). */
export const HOT_SEAT_FREE_AGENCY_DAY_LIMIT = 4;

export interface HotSeatFreeAgentOfferInput {
  readonly contractType: OffseasonContractType;
  readonly firstYearSalaryDollars: number;
  readonly years: number;
  readonly option: OffseasonContractOption;
  readonly role?: HotSeatRoleExpectation;
  readonly minutes?: number;
  readonly raisePercent?: number;
  readonly noTradeClause?: boolean;
}

function promiseFromInput(
  teamId: string,
  input: { readonly role?: HotSeatRoleExpectation; readonly minutes?: number },
): HotSeatRolePromise | undefined {
  if (input.role === undefined) return undefined;
  const minutes =
    input.minutes === undefined ? undefined : Math.max(0, Math.min(48, Math.round(input.minutes)));
  return {
    teamId: teamId as HotSeatRolePromise['teamId'],
    role: input.role,
    ...(minutes === undefined ? {} : { minutes }),
  };
}

function freeAgencyDayOf(session: HotSeatOffseasonState): number {
  return session.freeAgencyDay ?? 0;
}

function negotiationOf(
  session: HotSeatOffseasonState,
  playerId: string,
): HotSeatNegotiation | null {
  return session.negotiations?.find((entry) => entry.playerId === playerId) ?? null;
}

function upsertNegotiation(
  session: HotSeatOffseasonState,
  next: HotSeatNegotiation,
): HotSeatNegotiation {
  const list = [...(session.negotiations ?? [])];
  const index = list.findIndex((entry) => entry.playerId === next.playerId);
  if (index >= 0) list[index] = next;
  else list.push(next);
  list.sort((left, right) => compareIds(left.playerId, right.playerId));
  session.negotiations = list;
  return next;
}

function persistRolePromise(
  state: HotSeatState,
  playerId: string,
  promise: HotSeatRolePromise,
): void {
  state.rolePromises = { ...(state.rolePromises ?? {}), [playerId]: promise };
  if (promise.teamId === state.userTeamId) {
    const minutes = promise.minutes ?? ROLE_PROMISE_TEMPLATES[promise.role].projectedMinutes;
    state.coaching = {
      ...state.coaching,
      minuteTargets: { ...(state.coaching.minuteTargets ?? {}), [playerId]: minutes },
    };
  }
}

function toTradePlayer(player: HotSeatPlayer): TradePlayer {
  const age = clamp(Math.round(player.age), 18, 45);
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    teamId: player.teamId,
    age,
    overall: clamp(Math.round(player.summaryRatings.overallRating), 40, 100),
    positions: [...player.positions.playable],
    yearsOfService: Math.max(0, Math.min(30, age - 19)),
    contract: {
      salaryDollars: player.contract.salaryDollars,
      yearsRemaining: player.contract.yearsRemaining,
      rookieScale: player.contract.rookieScale,
      option: player.contract.optionType !== 'none',
      optionType: player.contract.optionType,
      birdRights: player.contract.birdRights,
      ...(player.contract.noTradeClause === true ? { noTradeClause: true } : {}),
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
    expectedSalaryDollars: expectedMarketSalaryDollars(
      tradePlayer,
      state.seasonYear,
      state.header.startedSeasonYear,
    ),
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
  const payrollDollars =
    roster.reduce((sum, player) => sum + player.contract.salaryDollars, 0) +
    deadMoneyDueThisSeason(state, teamId);
  const unsignedBirdFas = session.freeAgents.filter(
    (fa) =>
      fa.incumbentTeamId === teamId &&
      fa.birdRights &&
      !session.signings.some((signing) => signing.playerId === fa.player.playerId),
  );
  const birdRightsFreeAgentIds = unsignedBirdFas.map((fa) => fa.player.playerId);
  let capHoldDollars = 0;
  for (const fa of unsignedBirdFas) {
    capHoldDollars += birdRightsCapHoldDollarsFor(
      toTradePlayer(fa.player),
      state.seasonYear,
      state.header.startedSeasonYear,
    );
  }
  const usedTools = usedToolsForTeam(session, teamId);
  const deadMoneyDollars = deadMoneyDueThisSeason(state, teamId);
  const baseCapSheet = buildOffseasonCapSheet({
    teamId,
    payrollDollars,
    capHoldDollars,
    birdRightsFreeAgentIds,
    usedTools,
    seasonYear: state.seasonYear,
    baseSeasonYear: state.header.startedSeasonYear,
    deadMoneyDollars,
  });
  const capSheet = applyActiveFrozenPickToCapSheet(
    applyHardCapLockToCapSheet(baseCapSheet, activeHardCapLockForTeam(state, teamId)),
    state,
    teamId,
  );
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
  const rules = offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear);
  const { roster, payrollDollars, capSheet, usedTools } = payscaleForTeam(state, session, teamId);
  if (standardSlotCountFor(state, teamId) >= HOT_SEAT_MAX_ROSTER_SIZE) return null;
  const tradePlayer = toTradePlayer(freeAgentPlayerOf(fa));
  const roleRoster = rosterRolePlayers(roster);
  const need = rosterNeedFor(
    { overall: tradePlayer.overall, positions: tradePlayer.positions },
    roleRoster,
  );
  const serviceYears = yearsOfServiceForPlayer(
    { age: tradePlayer.age, yearsOfService: tradePlayer.yearsOfService },
    state.seasonYear,
  );
  const playerInfo = {
    playerId: fa.player.playerId,
    age: tradePlayer.age,
    overall: tradePlayer.overall,
    incumbentTeamId: fa.incumbentTeamId,
    birdRights: fa.birdRights,
    yearsOfService: serviceYears,
    ...(fa.player.contract.rookieScalePick === undefined
      ? {}
      : { rookieScalePick: fa.player.contract.rookieScalePick }),
  };
  const playerMaxSalary = maxSalaryDollarsForPlayer(
    { age: tradePlayer.age, yearsOfService: serviceYears },
    state.seasonYear,
    state.header.startedSeasonYear,
  );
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
    const maxYears = contractType === 'bird-rights' ? rules.birdMaxYears : rules.nonBirdMaxYears;
    const safeYears = Math.max(1, Math.min(maxYears, Math.round(years)));
    const safeOption =
      safeYears >= 2 && (option === 'team' || option === 'player' || option === 'early-termination')
        ? option
        : 'none';
    const noTradeClause =
      contractType === 'bird-rights' &&
      isNoTradeClauseEligible({
        yearsOfService: serviceYears,
        birdRights: fa.birdRights,
        incumbentTeamId: fa.incumbentTeamId,
        teamId,
        contractType,
      });
    const offer = buildContractOffer({
      offerId: offerIdFor(wave, teamId, fa.player.playerId, contractType),
      teamId: team.teamId,
      playerId: fa.player.playerId,
      contractType,
      firstYearSalaryDollars: roundToHundredThousands(firstYearSalaryDollars),
      years: safeYears,
      option: safeOption,
      raisePercent: maxRaisePercentForContractType(contractType),
      ...(noTradeClause ? { noTradeClause: true } : {}),
    });
    const legality = evaluateOfferLegality({
      capSheet,
      offer,
      player: playerInfo,
      seasonYear: state.seasonYear,
      baseSeasonYear: state.header.startedSeasonYear,
      usedTools,
      rosterSize: standardSlotCountFor(state, teamId),
      rosterMaxSize: HOT_SEAT_MAX_ROSTER_SIZE,
    });
    if (!legality.legal) return null;
    const hardCapMessage = hotSeatHardCapViolationMessage(
      state,
      teamId,
      payrollDollars + offer.firstYearSalaryDollars,
    );
    return hardCapMessage === null ? offer : null;
  };

  if (wave === 'wave-3-roster-fill') {
    if (fa.incumbentTeamId === teamId && fa.birdRights) {
      const bird = makeOffer(
        'bird-rights',
        fa.expectedSalaryDollars,
        tradePlayer.age <= 28 ? rules.birdMaxYears : tradePlayer.age <= 31 ? 4 : 2,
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
      rules.veteranMinimumDollars,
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
      rules.veteranMinimumDollars,
      Math.min(rules.maxSalaryDollars, playerMaxSalary),
    ),
  );
  const candidates: OffseasonContractOffer[] = [];
  for (const tool of capSheet.tools) {
    if (!tool.available) continue;
    if (tool.tool === 'bird-rights') {
      if (fa.incumbentTeamId !== teamId || !fa.birdRights) continue;
      const birdYears =
        isContentBandIncumbent &&
        tradePlayer.age <= 30 &&
        tradePlayer.overall >= 84 &&
        targetYears >= 4
          ? rules.birdMaxYears
          : targetYears;
      const offer = makeOffer(
        'bird-rights',
        clamp(targetSalary, rules.veteranMinimumDollars, rules.maxSalaryDollars),
        Math.min(birdYears, rules.birdMaxYears),
        targetOption,
      );
      if (offer !== null) candidates.push(offer);
      continue;
    }
    if (tool.tool === 'veteran-minimum') {
      const offer = makeOffer(
        'veteran-minimum',
        rules.veteranMinimumDollars,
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
    if (tool.maxSalaryDollars < rules.veteranMinimumDollars) continue;
    const salary = roundToHundredThousands(
      clamp(targetSalary, rules.veteranMinimumDollars, tool.maxSalaryDollars),
    );
    const years = Math.max(1, Math.min(targetYears, tool.maxYears, rules.nonBirdMaxYears));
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

interface TeamPitchScores {
  readonly contender: number;
  readonly loyalty: number;
  readonly development: number;
  readonly city: number;
}

/** Deterministic non-money pitch a club can make to one camp (0-100 each). */
function pitchScoresForTeam(
  state: HotSeatState,
  fa: HotSeatOffseasonFreeAgent,
  teamId: string,
): TeamPitchScores {
  const record = standingsRecord(state, teamId);
  const contender = Math.round(Math.max(2, Math.min(98, ((record.wins - 18) / 44) * 100)));
  const loyalty =
    teamId === fa.incumbentTeamId
      ? fa.franchisePatience >= 65
        ? 88
        : fa.franchisePatience >= 45
          ? 62
          : 38
      : 12;
  const roster = state.players.filter((player) => player.teamId === teamId);
  const youngQuality = roster.filter(
    (player) => player.age <= 25 && player.summaryRatings.overallRating >= 70,
  ).length;
  const youngShare = roster.length === 0 ? 0 : youngQuality / roster.length;
  const team = state.teams.find((entry) => entry.teamId === teamId);
  const personalityBoost =
    team?.gmPersonality === 'tank-commander' ? 12 : team?.gmPersonality === 'analytics-lab' ? 7 : 0;
  const development = Math.round(
    Math.max(8, Math.min(94, 34 + youngShare * 110 + personalityBoost)),
  );
  const city = 35 + (fnv1a32(teamId) % 61);
  return { contender, loyalty, development, city };
}

function pitchForTeam(
  state: HotSeatState,
  fa: HotSeatOffseasonFreeAgent,
  teamId: string,
  role: ProjectedRole,
  promise?: HotSeatRolePromise,
): FreeAgentPitch {
  const scores = pitchScoresForTeam(state, fa, teamId);
  if (promise === undefined) {
    return { development: scores.development, city: scores.city };
  }
  const template = ROLE_PROMISE_TEMPLATES[promise.role];
  const promisedMinutes = promise.minutes ?? template.projectedMinutes;
  const gap = role.rotationRank - template.rotationRank;
  const credibility = gap <= 0 ? 1 : gap === 1 ? 0.85 : 0.65;
  return {
    role: promise.role,
    minutes: Math.max(4, Math.round(promisedMinutes * credibility)),
    development: scores.development,
    city: scores.city,
  };
}

function offerEvaluationCandidate(input: {
  state: HotSeatState;
  fa: HotSeatOffseasonFreeAgent;
  offer: OffseasonContractOffer;
  teamId: string;
  promise?: HotSeatRolePromise;
}): FreeAgentOfferCandidate {
  const { state, fa, offer, teamId, promise } = input;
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
      pitch: pitchForTeam(state, fa, teamId, role, promise),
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
      ...(player.contract.salaryScheduleDollars === undefined
        ? {}
        : { salaryScheduleDollars: [player.contract.salaryDollars] }),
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
  const contractRest = { ...player.contract };
  delete contractRest.annualRaisePercent;
  delete contractRest.rookieScalePick;
  const noTradeClause =
    player.contract.noTradeClause === true ||
    isNoTradeClauseEligible({
      age: player.age,
      draftYear: player.draftYear,
      birdRights: true,
      seasonYear: state.seasonYear,
    });
  player.contract = {
    ...contractRest,
    salaryDollars: extension.newSalaryDollars,
    yearsRemaining: extension.newYearsRemaining,
    optionType: 'none',
    rookieScale: false,
    birdRights: true,
    contractType: 'bird-rights',
    signedSeasonKey: nextSeasonKey,
    salaryScheduleDollars: contractYearlySalariesFor(
      extension.newSalaryDollars,
      extension.newYearsRemaining,
      0,
    ),
    ...(noTradeClause ? { noTradeClause: true } : {}),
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
        baseSeasonYear: state.header.startedSeasonYear,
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
  pruneHardCapLocksForOffseason(state);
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
    freeAgencyDay: 0,
    negotiations: [],
    dailySignings: [],
    dayProcessedPlayerIds: [],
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
        baseSeasonYear: state.header.startedSeasonYear,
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
      baseSeasonYear: state.header.startedSeasonYear,
      seed,
    });
    applyOptionDecisionToPlayer(state, session, player, decision, nextSeasonKey);
  }
  resolveAiExtensions(state, session, nextSeasonKey);
  session.expiredPlayerIds = [...new Set(session.expiredPlayerIds)].sort(compareIds);
  session.pendingOptions.sort((left, right) => compareIds(left.playerId, right.playerId));
  state.offseason = session;
  syncHotSeatCoaching(state);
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
  syncHotSeatCoaching(state);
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
  const defaultSalary = extensionSalaryDollars(
    tradePlayer,
    state.seasonYear,
    state.header.startedSeasonYear,
  );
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

export function setHotSeatOffseasonDelegation(
  state: HotSeatState,
  delegated: boolean,
): HotSeatState {
  const next = structuredClone(state);
  ensureSession(next).delegated = delegated;
  return next;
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
      expectedSalaryDollars: extensionSalaryDollars(
        tradePlayer,
        state.seasonYear,
        state.header.startedSeasonYear,
      ),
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
      const negotiation = negotiationOf(session, fa.player.playerId);
      const scores = pitchScoresForTeam(state, fa, state.userTeamId);
      const userRole = projectRoleForPlayer(
        tradePlayer,
        rosterRolePlayers(state.players.filter((player) => player.teamId === state.userTeamId)),
      );
      const userPitch = pitchForTeam(
        state,
        fa,
        state.userTeamId,
        userRole,
        negotiation?.rolePromise,
      );
      const effectiveUserRole =
        userPitch.role !== undefined
          ? roleFromPromise({
              role: userPitch.role,
              ...(userPitch.minutes === undefined ? {} : { minutes: userPitch.minutes }),
            })
          : userRole;
      const focus = agentFocusForMotivation(fa.motivation);
      const focusScore =
        focus === 'money'
          ? userOffer === undefined
            ? 40
            : Math.min(
                100,
                Math.round(
                  (userOffer.firstYearSalaryDollars / Math.max(1, fa.expectedSalaryDollars)) * 100,
                ),
              )
          : focus === 'role'
            ? Math.round(roleUtilityFor(effectiveUserRole))
            : focus === 'contender'
              ? scores.contender
              : scores.loyalty;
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
                ...(userOffer.raisePercent === undefined
                  ? {}
                  : { raisePercent: userOffer.raisePercent }),
                ...(userOffer.noTradeClause === undefined
                  ? {}
                  : { noTradeClause: userOffer.noTradeClause }),
              },
        pitch: {
          money:
            userOffer === undefined
              ? 40
              : Math.min(
                  100,
                  Math.round(
                    (userOffer.firstYearSalaryDollars / Math.max(1, fa.expectedSalaryDollars)) *
                      100,
                  ),
                ),
          role: Math.round(roleUtilityFor(effectiveUserRole)),
          contender: scores.contender,
          loyalty: scores.loyalty,
          development: scores.development,
          city: scores.city,
          headline:
            focus === 'money'
              ? `Guaranteed money leads this camp (${String(focusScore)} pitch).`
              : focus === 'role'
                ? `Minutes and featured role lead this camp (${String(focusScore)} pitch).`
                : focus === 'contender'
                  ? `A real contender leads this camp (${String(focusScore)} pitch).`
                  : `Home loyalty leads this camp (${String(focusScore)} pitch).`,
        },
        negotiation:
          negotiation === null
            ? null
            : {
                status: negotiation.status,
                meetings: negotiation.meetings,
                revisedBids: negotiation.revisedBids,
                lastDay: negotiation.lastDay,
                ...(negotiation.rolePromise === undefined
                  ? {}
                  : {
                      role: negotiation.rolePromise.role,
                      ...(negotiation.rolePromise.minutes === undefined
                        ? {}
                        : { minutes: negotiation.rolePromise.minutes }),
                    }),
                ...(negotiation.counterAsk === undefined
                  ? {}
                  : { counterAsk: negotiation.counterAsk }),
                agentNote: negotiation.agentNote,
              },
        ...(negotiation?.rolePromise === undefined ? {} : { rolePromise: negotiation.rolePromise }),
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
    freeAgencyDay: freeAgencyDayOf(session),
    waveProcessedCount: session.waveProgress?.processedCount ?? 0,
    waveCandidateCount: (() => {
      const wave = currentWaveOf(session);
      if (wave === null) return 0;
      const processed = processedIdsOf(session);
      const remaining = waveCandidates(state, session, wave).filter(
        (fa) => !processed.has(fa.player.playerId),
      ).length;
      return (session.waveProgress?.processedCount ?? 0) + remaining;
    })(),
    recentSignings: [...session.signings]
      .slice(-6)
      .reverse()
      .map((signing) => {
        const daily = [...(session.dailySignings ?? [])]
          .reverse()
          .find((entry) => entry.playerId === signing.playerId);
        return {
          playerId: signing.playerId,
          displayName: signing.displayName,
          overall: signing.overall,
          age: signing.age,
          teamId: signing.teamId,
          teamName: signing.teamName,
          salaryDollars: signing.contract.firstYearSalaryDollars,
          years: signing.contract.years,
          wave: signing.wave,
          ...(daily === undefined ? {} : { day: daily.day }),
          kind: daily?.kind ?? 'signing',
          userTeam: signing.teamId === state.userTeamId,
          reason: signing.reason,
        };
      }),
  });
}

export function hotSeatOffseasonBoard(state: HotSeatState): HotSeatOffseasonBoard | null {
  const session = state.offseason;
  if (session === null) return null;
  return boardFromSession(state, session);
}

function evaluateUserOfferDetailed(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  fa: HotSeatOffseasonFreeAgent,
  offer: OffseasonContractOffer,
  legalityViolations: readonly { code: string; message: string }[],
  promise?: HotSeatRolePromise,
): {
  interest: HotSeatOfferInterest;
  evaluation: ReturnType<typeof evaluateFreeAgentOffers>;
  userWins: boolean;
} {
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
      ...(promise === undefined ? {} : { promise }),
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
  const baseSummary = !legal
    ? (legalityViolations[0]?.message ?? 'Offer is not legal.')
    : userWins
      ? `Frontrunner: ${evaluation.reason}`
      : `Behind ${winner?.team.displayName ?? 'the field'} (${interestScore.toFixed(1)} vs ${winnerScore.toFixed(1)}).`;
  const restricted = isRestrictedFreeAgent({
    player: tradePlayerFromEntry(fa),
    birdRights: fa.birdRights,
  });
  const summary =
    legal && restricted && fa.incumbentTeamId !== state.userTeamId
      ? `${baseSummary} Restricted free agent: ${fa.incumbentTeamName} can match this sheet.`
      : baseSummary;
  const interest = hotSeatOfferInterestSchema.parse({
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
  return { interest, evaluation, userWins };
}

function userOfferResult(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  fa: HotSeatOffseasonFreeAgent,
  offer: OffseasonContractOffer,
  legalityViolations: readonly { code: string; message: string }[],
  promise?: HotSeatRolePromise,
): HotSeatOfferInterest {
  return evaluateUserOfferDetailed(state, session, fa, offer, legalityViolations, promise).interest;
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
    ...(offerInput.raisePercent === undefined ? {} : { raisePercent: offerInput.raisePercent }),
    ...(offerInput.noTradeClause === undefined ? {} : { noTradeClause: offerInput.noTradeClause }),
  });
  const { payrollDollars, capSheet, usedTools } = payscaleForTeam(state, session, state.userTeamId);
  const player = tradePlayerFromEntry(fa);
  const serviceYears = yearsOfServiceForPlayer(
    { age: player.age, yearsOfService: player.yearsOfService },
    state.seasonYear,
  );
  const legality = evaluateOfferLegality({
    capSheet,
    offer,
    player: {
      playerId: fa.player.playerId,
      age: player.age,
      overall: player.overall,
      incumbentTeamId: fa.incumbentTeamId,
      birdRights: fa.birdRights,
      yearsOfService: serviceYears,
      ...(fa.player.contract.rookieScalePick === undefined
        ? {}
        : { rookieScalePick: fa.player.contract.rookieScalePick }),
    },
    seasonYear: state.seasonYear,
    baseSeasonYear: state.header.startedSeasonYear,
    usedTools,
    rosterSize: standardSlotCountFor(state, state.userTeamId),
    rosterMaxSize: HOT_SEAT_MAX_ROSTER_SIZE,
  });
  const hardCapMessage = hotSeatHardCapViolationMessage(
    state,
    state.userTeamId,
    payrollDollars + offer.firstYearSalaryDollars,
  );
  return {
    offer,
    legality:
      hardCapMessage === null
        ? legality
        : {
            legal: false,
            violations: [
              ...legality.violations,
              { code: 'hard-cap-exceeded', message: hardCapMessage },
            ],
          },
  };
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
    interest: userOfferResult(
      state,
      session,
      fa,
      offer,
      legality.violations,
      promiseFromInput(state.userTeamId, offerInput),
    ),
  };
}

function counterAskForBid(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  fa: HotSeatOffseasonFreeAgent,
  offer: OffseasonContractOffer,
  promise: HotSeatRolePromise | undefined,
): {
  interest: HotSeatOfferInterest;
  counterAsk: ReturnType<typeof counterOfferForFreeAgent> | null;
  userWins: boolean;
} {
  const detailed = evaluateUserOfferDetailed(state, session, fa, offer, [], promise);
  if (detailed.userWins) return { interest: detailed.interest, counterAsk: null, userWins: true };
  const player = tradePlayerFromEntry(fa);
  const rivalEntry = detailed.evaluation.evaluated.find(
    (entry) => entry.team.teamId !== state.userTeamId,
  );
  const userRole = projectRoleForPlayer(
    player,
    rosterRolePlayers(state.players.filter((entry) => entry.teamId === state.userTeamId)),
  );
  const counterAsk = counterOfferForFreeAgent({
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
    currentOffer: offer,
    rivalOffer: rivalEntry?.offer ?? null,
    projectedRole: userRole,
    ...(promise === undefined
      ? {}
      : {
          promisedRole: promise.role,
          ...(promise.minutes === undefined ? {} : { promisedMinutes: promise.minutes }),
        }),
  });
  return { interest: detailed.interest, counterAsk, userWins: false };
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
  const promise = promiseFromInput(state.userTeamId, offerInput);
  const { interest, counterAsk, userWins } = counterAskForBid(state, session, fa, offer, promise);
  const existing = negotiationOf(session, playerId);
  const hadBid =
    existing !== null &&
    (existing.status === 'bid-live' ||
      existing.status === 'countered' ||
      existing.status === 'offer-sheet' ||
      existing.status === 'sign-and-trade');
  session.userOffers = session.userOffers.filter(
    (entry) => !(entry.teamId === state.userTeamId && entry.playerId === playerId),
  );
  session.userOffers.push(offer);
  const restricted = isRestrictedFreeAgent({
    player: tradePlayerFromEntry(fa),
    birdRights: fa.birdRights,
  });
  const status: HotSeatNegotiation['status'] =
    restricted && fa.incumbentTeamId !== state.userTeamId
      ? 'offer-sheet'
      : userWins
        ? 'bid-live'
        : 'countered';
  upsertNegotiation(session, {
    playerId: playerId as HotSeatNegotiation['playerId'],
    teamId: state.userTeamId,
    status,
    meetings: existing?.meetings ?? 0,
    revisedBids: (existing?.revisedBids ?? 0) + (hadBid ? 1 : 0),
    lastDay: freeAgencyDayOf(session),
    ...(promise === undefined ? {} : { rolePromise: promise }),
    ...(counterAsk === null ? {} : { counterAsk }),
    agentNote:
      counterAsk?.note ??
      (restricted && fa.incumbentTeamId !== state.userTeamId
        ? `Offer sheet lodged: ${fa.incumbentTeamName} has the right to match before this wave closes.`
        : `Camp is listening — your ${interest.interestLabel} standing leads the room.`),
  });
  return { interest, wave: currentWave };
}

export function meetHotSeatFreeAgent(
  state: HotSeatState,
  playerId: string,
): { playerName: string; meetings: number; agentNote: string; focus: string } {
  const session = ensureSession(state);
  if (session.stage !== 'free-agency') {
    throw new Error('hot seat offseason: open free agency before meeting agents');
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
  const existing = negotiationOf(session, playerId);
  const focus = agentFocusForMotivation(fa.motivation);
  const scores = pitchScoresForTeam(state, fa, state.userTeamId);
  const lever =
    focus === 'money'
      ? 'guaranteed money'
      : focus === 'role'
        ? 'a featured role and real minutes'
        : focus === 'contender'
          ? `a contender (${String(scores.contender)} pitch)`
          : `home loyalty (${String(scores.loyalty)} pitch)`;
  let agentNote = `Agent meeting: camp leads with ${lever}. Development pitch ${String(scores.development)}, city ${String(scores.city)}.`;
  let counterAsk = existing?.counterAsk;
  const storedOffer = [...session.userOffers]
    .reverse()
    .find((offer) => offer.teamId === state.userTeamId && offer.playerId === playerId);
  if (storedOffer !== undefined) {
    const refreshed = counterAskForBid(state, session, fa, storedOffer, existing?.rolePromise);
    if (refreshed.counterAsk !== null) {
      counterAsk = refreshed.counterAsk;
      agentNote = refreshed.counterAsk.note;
    }
  }
  const meetings = (existing?.meetings ?? 0) + 1;
  upsertNegotiation(session, {
    playerId: playerId as HotSeatNegotiation['playerId'],
    teamId: state.userTeamId,
    status: existing !== null && existing.status !== 'meeting' ? existing.status : 'meeting',
    meetings,
    revisedBids: existing?.revisedBids ?? 0,
    lastDay: freeAgencyDayOf(session),
    ...(existing?.rolePromise === undefined ? {} : { rolePromise: existing.rolePromise }),
    ...(counterAsk === undefined ? {} : { counterAsk }),
    agentNote,
  });
  return { playerName: fa.player.displayName, meetings, agentNote, focus };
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
  const withdrawn = session.userOffers.length !== before;
  if (withdrawn) {
    const existing = negotiationOf(session, playerId);
    if (existing !== null) {
      upsertNegotiation(session, {
        ...existing,
        status: 'closed',
        lastDay: freeAgencyDayOf(session),
        agentNote: 'Your bid is withdrawn; the camp keeps your number on file.',
      });
    }
  }
  return { withdrawn };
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
    baseSeasonYear: state.header.startedSeasonYear,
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
      baseSeasonYear: state.header.startedSeasonYear,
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
      salaryScheduleDollars: contractYearlySalariesFor(
        contract.firstYearSalaryDollars,
        contract.years,
        contract.raisePercent ?? 0,
      ),
      ...(contract.raisePercent === undefined ? {} : { annualRaisePercent: contract.raisePercent }),
      ...(contract.noTradeClause === true ? { noTradeClause: true } : {}),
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
    standardSlotCountFor(state, incumbentTeam.teamId) < HOT_SEAT_MAX_ROSTER_SIZE &&
    fa.franchisePatience >= RFA_MIN_MATCH_PATIENCE
  ) {
    const poisonPillLimit =
      player.overall >= 82
        ? offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear).maxSalaryDollars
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
      const matchRaise =
        winningOffer.raisePercent === undefined
          ? undefined
          : Math.min(winningOffer.raisePercent, maxRaisePercentForContractType(matchTool));
      const matchedOffer = buildContractOffer({
        offerId: offerIdFor(wave, incumbentTeam.teamId, fa.player.playerId, matchTool),
        teamId: incumbentTeam.teamId,
        playerId: fa.player.playerId,
        contractType: matchTool,
        firstYearSalaryDollars: winningOffer.firstYearSalaryDollars,
        years: winningOffer.years,
        option: winningOffer.option,
        ...(matchRaise === undefined ? {} : { raisePercent: matchRaise }),
        ...(winningOffer.noTradeClause === true ? { noTradeClause: true } : {}),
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
  const matchedIncumbent = signingReason.startsWith('Restricted Free Agent:');
  session.dailySignings = [
    ...(session.dailySignings ?? []),
    {
      playerId: fa.player.playerId,
      day: freeAgencyDayOf(session),
      teamId: winnerTeam.teamId,
      kind: matchedIncumbent ? 'rfa-match' : 'signing',
    },
  ];
  const negotiation = negotiationOf(session, fa.player.playerId);
  if (negotiation !== null) {
    const userWon = winnerTeam.teamId === state.userTeamId;
    if (userWon && negotiation.rolePromise !== undefined) {
      persistRolePromise(state, fa.player.playerId, negotiation.rolePromise);
    }
    upsertNegotiation(session, {
      ...negotiation,
      status: userWon ? 'won' : matchedIncumbent ? 'matched' : 'lost',
      lastDay: freeAgencyDayOf(session),
      counterAsk: userWon ? undefined : negotiation.counterAsk,
      agentNote: userWon
        ? `Signed with ${winnerTeam.displayName}: ${signingReason}`
        : matchedIncumbent
          ? `${fa.incumbentTeamName} matched the offer sheet to keep ${fa.player.displayName}.`
          : `Signed with ${winnerTeam.displayName}: ${signingReason}`,
    });
  }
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

function waveCandidates(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  wave: OffseasonWave,
): HotSeatOffseasonFreeAgent[] {
  void state;
  return session.freeAgents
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
}

function processedIdsOf(session: HotSeatOffseasonState): Set<string> {
  return new Set(session.dayProcessedPlayerIds ?? []);
}

function progressForWave(
  session: HotSeatOffseasonState,
  wave: OffseasonWave,
): NonNullable<HotSeatOffseasonState['waveProgress']> {
  if (session.waveProgress?.wave === wave) return session.waveProgress;
  const progress = {
    wave,
    processedCount: 0,
    offerCount: 0,
    signingCount: 0,
    totalGuaranteedDollars: 0,
  };
  session.waveProgress = progress;
  return progress;
}

function completeWave(
  session: HotSeatOffseasonState,
  wave: OffseasonWave,
  progress: NonNullable<HotSeatOffseasonState['waveProgress']>,
  candidateCount: number,
): void {
  const summary: OffseasonWaveSummary = {
    wave,
    freeAgentCount: candidateCount,
    offerCount: progress.offerCount,
    signingCount: progress.signingCount,
    totalGuaranteedDollars: progress.totalGuaranteedDollars,
  };
  session.waves.push(summary);
  session.waveProgress = undefined;
  const wavePlayerIds = new Set(
    session.freeAgents
      .filter((fa) => wave === 'wave-3-roster-fill' || fa.wave === wave)
      .map((fa) => fa.player.playerId),
  );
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
}

function resolveFreeAgentsChunk(
  state: HotSeatState,
  session: HotSeatOffseasonState,
  wave: OffseasonWave,
  candidates: readonly HotSeatOffseasonFreeAgent[],
): { offerCount: number; signingCount: number; totalGuaranteedDollars: number } {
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
        ...(storedUserOffer.raisePercent === undefined
          ? {}
          : { raisePercent: storedUserOffer.raisePercent }),
        ...(storedUserOffer.noTradeClause === undefined
          ? {}
          : { noTradeClause: storedUserOffer.noTradeClause }),
      });
      if (legality.legal) {
        const promise = negotiationOf(session, fa.player.playerId)?.rolePromise;
        offers.push(
          offerEvaluationCandidate({
            state,
            fa,
            offer,
            teamId: state.userTeamId,
            ...(promise === undefined ? {} : { promise }),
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
  return { offerCount, signingCount, totalGuaranteedDollars };
}

function advanceOneFreeAgencyDay(
  state: HotSeatState,
  session: HotSeatOffseasonState,
): {
  wave: OffseasonWave;
  day: number;
  signingCount: number;
  processedCount: number;
  waveCompleted: boolean;
  completed: boolean;
} {
  const wave = currentWaveOf(session);
  if (wave === null) throw new Error('hot seat offseason: no free-agency wave remaining');
  const day = freeAgencyDayOf(session) + 1;
  session.freeAgencyDay = day;
  const progress = progressForWave(session, wave);
  const processed = processedIdsOf(session);
  const remaining = waveCandidates(state, session, wave).filter(
    (fa) => !processed.has(fa.player.playerId),
  );
  const chunk = remaining.slice(0, HOT_SEAT_FREE_AGENCY_DAY_LIMIT);
  const counts =
    chunk.length === 0
      ? { offerCount: 0, signingCount: 0, totalGuaranteedDollars: 0 }
      : resolveFreeAgentsChunk(state, session, wave, chunk);
  progress.processedCount += chunk.length;
  progress.offerCount += counts.offerCount;
  progress.signingCount += counts.signingCount;
  progress.totalGuaranteedDollars += counts.totalGuaranteedDollars;
  const nextProcessed = new Set(processed);
  for (const fa of chunk) nextProcessed.add(fa.player.playerId);
  session.dayProcessedPlayerIds = [...nextProcessed].sort(compareIds) as PlayerId[];
  const stillRemaining = waveCandidates(state, session, wave).filter(
    (fa) => !nextProcessed.has(fa.player.playerId),
  );
  let waveCompleted = false;
  if (stillRemaining.length === 0) {
    completeWave(session, wave, progress, progress.processedCount);
    waveCompleted = true;
  }
  syncHotSeatCoaching(state);
  ensureHealthForRoster(state);
  return {
    wave,
    day,
    signingCount: counts.signingCount,
    processedCount: chunk.length,
    waveCompleted,
    completed: session.completed,
  };
}

export function advanceHotSeatFreeAgencyDay(state: HotSeatState): {
  day: number;
  wave: OffseasonWave;
  signingCount: number;
  processedCount: number;
  waveCompleted: boolean;
  completed: boolean;
} {
  const session = ensureSession(state);
  if (session.completed || session.stage === 'completed') {
    throw new Error('hot seat offseason: the offseason is already complete');
  }
  if (session.stage !== 'free-agency') {
    throw new Error('hot seat offseason: open free agency before advancing a market day');
  }
  const wave = currentWaveOf(session);
  if (wave === null) throw new Error('hot seat offseason: free agency is complete');
  if (session.delegated && session.waveProgress?.wave !== wave) {
    autoUserBidsForWave(state, session, wave);
  }
  const advanced = advanceOneFreeAgencyDay(state, session);
  if (advanced.completed) {
    runHotSeatOffseasonAiTrades(state);
  }
  return advanced;
}

function resolveWave(
  state: HotSeatState,
  session: HotSeatOffseasonState,
): { wave: OffseasonWave; signingCount: number; completed: boolean } {
  const wave = currentWaveOf(session);
  if (wave === null) throw new Error('hot seat offseason: no free-agency wave remaining');
  let signingCount = 0;
  let guard = 0;
  while (!session.waves.some((entry) => entry.wave === wave) && guard < 64) {
    guard += 1;
    const day = advanceOneFreeAgencyDay(state, session);
    signingCount += day.signingCount;
    if (session.completed) break;
  }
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
  if (resolved.completed) {
    runHotSeatOffseasonAiTrades(state);
  }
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
  while (!session.completed && guard < 16) {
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

export interface HotSeatSignAndTradeInput {
  readonly playerId: string;
  readonly firstYearSalaryDollars: number;
  readonly years: number;
  readonly option: OffseasonContractOption;
  readonly outgoingPlayerIds: readonly string[];
  readonly outgoingAssetIds: readonly string[];
  readonly role?: HotSeatRoleExpectation;
  readonly minutes?: number;
}

export interface HotSeatSignAndTradeEvaluation {
  readonly legal: boolean;
  readonly violations: readonly { code: string; message: string }[];
  readonly incumbentTeamId: string;
  readonly incumbentTeamName: string;
  readonly contractType: OffseasonContractType | null;
  readonly consentUserScore: number | null;
  readonly consentIncumbentScore: number | null;
}

/**
 * Sign-and-trade legality: the incumbent signs the free agent (Bird Rights,
 * or cap space when under the cap), the player consents to the destination,
 * and the package clears the shared trade verdict — salary matching, partner
 * acceptance and roster bounds — plus two SNT-only aprons: the acquiring
 * club is hard-capped at the first apron and the incumbent stays under the
 * second. The new deal itself must be option-free.
 */
export function evaluateHotSeatSignAndTrade(
  state: HotSeatState,
  input: HotSeatSignAndTradeInput,
): HotSeatSignAndTradeEvaluation {
  const session = state.offseason;
  if (session === null) {
    throw new Error('hot seat offseason: start the offseason session before sign-and-trades');
  }
  const fa = session.freeAgents.find((entry) => entry.player.playerId === input.playerId);
  if (fa === undefined) {
    throw new Error(`hot seat offseason: ${input.playerId} is not a free agent`);
  }
  const incumbentTeamId = fa.incumbentTeamId;
  const incumbentTeamName = fa.incumbentTeamName;
  const violations: { code: string; message: string }[] = [];
  const add = (code: string, message: string): void => {
    if (!violations.some((entry) => entry.code === code && entry.message === message)) {
      violations.push({ code, message });
    }
  };
  if (incumbentTeamId === state.userTeamId) {
    add(
      'snt-incumbent',
      'Sign-and-trades move a player from his incumbent club — just bid normally for your own free agent.',
    );
  }
  const alreadySigned =
    session.signings.some((signing) => signing.playerId === input.playerId) ||
    state.players.some((player) => player.playerId === input.playerId);
  if (alreadySigned) {
    add('snt-signed', `${fa.player.displayName} has already signed.`);
  }
  if (input.option !== 'none') {
    add('snt-option', 'Sign-and-trade contracts must be fully guaranteed (no team/player option).');
  }
  if (!Number.isInteger(input.years) || input.years < 1 || input.years > 4) {
    add('snt-years', 'Sign-and-trade contracts run 1-4 years.');
  }
  const outgoingPlayerIds = [...new Set(input.outgoingPlayerIds)];
  const outgoingAssetIds = [...new Set(input.outgoingAssetIds)];
  if (outgoingPlayerIds.length === 0 && outgoingAssetIds.length === 0) {
    add(
      'snt-consideration',
      'The incumbent needs consideration: send at least one player or pick.',
    );
  }
  const userPlayers = state.players.filter((player) => player.teamId === state.userTeamId);
  const userPlayerIds = new Set(userPlayers.map((player) => player.playerId as string));
  for (const playerId of outgoingPlayerIds) {
    if (!userPlayerIds.has(playerId)) {
      add('snt-package', `${playerId} is not on your roster.`);
    }
  }
  const userAssetIds = new Set(
    state.draftAssets
      .filter((asset) => asset.ownerTeamId === state.userTeamId)
      .map((asset) => asset.pickId),
  );
  for (const assetId of outgoingAssetIds) {
    if (!userAssetIds.has(assetId)) {
      add('snt-package', `Pick ${assetId} is not in your cupboard.`);
    }
  }

  const rules = offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear);
  const incumbentScale = payscaleForTeam(state, session, incumbentTeamId);
  let contractType: OffseasonContractType | null = null;
  if (fa.birdRights) contractType = 'bird-rights';
  else if (
    incumbentScale.capSheet.tier === 'under-cap' &&
    input.firstYearSalaryDollars <= incumbentScale.capSheet.capSpaceDollars
  ) {
    contractType = 'cap-space';
  }
  let incumbentOffer: OffseasonContractOffer | null = null;
  if (contractType === null) {
    add(
      'snt-tool',
      `${incumbentTeamName} cannot sign ${fa.player.displayName} first: no Bird Rights and not enough cap space.`,
    );
  } else {
    incumbentOffer = buildContractOffer({
      offerId: offerIdFor(fa.wave, incumbentTeamId, fa.player.playerId, contractType),
      teamId: incumbentTeamId,
      playerId: fa.player.playerId,
      contractType,
      firstYearSalaryDollars: input.firstYearSalaryDollars,
      years: Math.max(1, Math.min(4, Math.round(input.years))),
      option: 'none',
      raisePercent: maxRaisePercentForContractType(contractType),
    });
    const tradePlayer = tradePlayerFromEntry(fa);
    const serviceYears = yearsOfServiceForPlayer(
      { age: tradePlayer.age, yearsOfService: tradePlayer.yearsOfService },
      state.seasonYear,
    );
    const legality = evaluateOfferLegality({
      capSheet: incumbentScale.capSheet,
      offer: incumbentOffer,
      player: {
        playerId: fa.player.playerId,
        age: tradePlayer.age,
        overall: tradePlayer.overall,
        incumbentTeamId: fa.incumbentTeamId,
        birdRights: fa.birdRights,
        yearsOfService: serviceYears,
        ...(fa.player.contract.rookieScalePick === undefined
          ? {}
          : { rookieScalePick: fa.player.contract.rookieScalePick }),
      },
      seasonYear: state.seasonYear,
      baseSeasonYear: state.header.startedSeasonYear,
      usedTools: incumbentScale.usedTools,
      rosterSize: incumbentScale.roster.length + 1,
      rosterMaxSize: HOT_SEAT_MAX_ROSTER_SIZE,
    });
    for (const violation of legality.violations) add(violation.code, violation.message);
  }

  const outgoingSalary = userPlayers
    .filter((player) => outgoingPlayerIds.includes(player.playerId))
    .reduce((sum, player) => sum + player.contract.salaryDollars, 0);
  const userPayroll = hotSeatTeamPayrollDollars(state, state.userTeamId);
  const incumbentPayroll = incumbentScale.payrollDollars;
  const userPayrollAfter = userPayroll - outgoingSalary + input.firstYearSalaryDollars;
  if (userPayrollAfter > rules.firstApronDollars) {
    add(
      'snt-apron',
      `Acquiring a sign-and-trade hard-caps you at the first apron (${formatOffseasonMoneyCompact(userPayrollAfter)} projected).`,
    );
  }
  const incumbentPayrollAfter = incumbentPayroll + outgoingSalary;
  if (incumbentPayrollAfter > rules.secondApronDollars) {
    add(
      'snt-apron',
      `${incumbentTeamName} would cross the second apron (${formatOffseasonMoneyCompact(incumbentPayrollAfter)} projected).`,
    );
  }
  const incumbentRosterCount = incumbentScale.roster.length;
  const userCountAfter = userPlayers.length - outgoingPlayerIds.length + 1;
  const incumbentCountAfter = incumbentRosterCount + outgoingPlayerIds.length - 1;
  if (userCountAfter < 5 || userCountAfter > HOT_SEAT_MAX_ROSTER_SIZE) {
    add(
      'snt-roster',
      `Your roster would sit at ${String(userCountAfter)} after the deal (needs 5-${String(HOT_SEAT_MAX_ROSTER_SIZE)}).`,
    );
  }
  if (incumbentCountAfter < 5 || incumbentCountAfter > HOT_SEAT_MAX_ROSTER_SIZE) {
    add(
      'snt-roster',
      `${incumbentTeamName} would sit at ${String(incumbentCountAfter)} after the deal (needs 5-${String(HOT_SEAT_MAX_ROSTER_SIZE)}).`,
    );
  }

  let consentUserScore: number | null = null;
  let consentIncumbentScore: number | null = null;
  if (!alreadySigned && contractType !== null && incumbentOffer !== null) {
    const consentOffer = buildContractOffer({
      offerId: offerIdFor(fa.wave, state.userTeamId, fa.player.playerId, contractType),
      teamId: state.userTeamId,
      playerId: fa.player.playerId,
      contractType,
      firstYearSalaryDollars: input.firstYearSalaryDollars,
      years: incumbentOffer.years,
      option: 'none',
      raisePercent: maxRaisePercentForContractType(contractType),
    });
    const promise =
      promiseFromInput(state.userTeamId, input) ??
      negotiationOf(session, fa.player.playerId)?.rolePromise;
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
      offers: [
        offerEvaluationCandidate({ state, fa, offer: incumbentOffer, teamId: incumbentTeamId }),
        offerEvaluationCandidate({
          state,
          fa,
          offer: consentOffer,
          teamId: state.userTeamId,
          ...(promise === undefined ? {} : { promise }),
        }),
      ],
    });
    consentUserScore =
      evaluation.evaluated.find((entry) => entry.team.teamId === state.userTeamId)?.score
        .totalScore ?? null;
    consentIncumbentScore =
      evaluation.evaluated.find((entry) => entry.team.teamId === incumbentTeamId)?.score
        .totalScore ?? null;
    if (
      consentUserScore === null ||
      consentIncumbentScore === null ||
      consentUserScore < consentIncumbentScore * 0.9
    ) {
      add(
        'snt-consent',
        `${fa.player.displayName} is not sold on ${teamNameOf(state, state.userTeamId)} yet (fit ${consentUserScore?.toFixed(1) ?? '?'} vs ${consentIncumbentScore?.toFixed(1) ?? '?'} staying home) — sweeten the money or the role promise.`,
      );
    }

    const clone = structuredClone(state);
    clone.players.push(
      computeSignedPlayer(fa, incumbentTeamId, incumbentOffer, nextSeasonKeyOf(state)),
    );
    const proposal: TradeProposal = {
      sides: [
        {
          teamId: state.userTeamId,
          playerIds: outgoingPlayerIds as TradeProposal['sides'][number]['playerIds'],
          assetIds: outgoingAssetIds,
        },
        {
          teamId: incumbentTeamId,
          playerIds: [fa.player.playerId],
          assetIds: [],
        },
      ],
    };
    const verdict = hotSeatTradeVerdict(clone, proposal);
    if (!verdict.legal) {
      for (const violation of verdict.violations) add(violation.code, violation.message);
    } else if (!verdict.executable && verdict.rejection !== null) {
      add(verdict.rejection.code, verdict.rejection.message);
    }
  }

  return {
    legal: violations.length === 0,
    violations,
    incumbentTeamId,
    incumbentTeamName,
    contractType,
    consentUserScore,
    consentIncumbentScore,
  };
}

export function executeHotSeatSignAndTrade(
  state: HotSeatState,
  input: HotSeatSignAndTradeInput,
): { signing: OffseasonSigning; evaluation: HotSeatSignAndTradeEvaluation } {
  const session = ensureSession(state);
  if (session.stage !== 'free-agency') {
    throw new Error('hot seat offseason: open free agency before sign-and-trades');
  }
  const evaluation = evaluateHotSeatSignAndTrade(state, input);
  if (!evaluation.legal) {
    throw new Error(
      evaluation.violations[0]?.message ?? 'hot seat offseason: sign-and-trade is not legal',
    );
  }
  const fa = session.freeAgents.find((entry) => entry.player.playerId === input.playerId);
  if (fa === undefined)
    throw new Error(`hot seat offseason: ${input.playerId} is not a free agent`);
  if (
    session.signings.some((signing) => signing.playerId === fa.player.playerId) ||
    state.players.some((player) => player.playerId === fa.player.playerId)
  ) {
    throw new Error(`hot seat offseason: ${fa.player.displayName} has already signed.`);
  }
  if (evaluation.contractType === null) {
    throw new Error('hot seat offseason: sign-and-trade has no signing tool');
  }
  const incumbentTeamId = evaluation.incumbentTeamId;
  const offer = buildContractOffer({
    offerId: offerIdFor(fa.wave, incumbentTeamId, fa.player.playerId, evaluation.contractType),
    teamId: incumbentTeamId,
    playerId: fa.player.playerId,
    contractType: evaluation.contractType,
    firstYearSalaryDollars: input.firstYearSalaryDollars,
    years: input.years,
    option: 'none',
    raisePercent: maxRaisePercentForContractType(evaluation.contractType),
  });
  const outgoingPlayerIds = [...new Set(input.outgoingPlayerIds)];
  const outgoingAssetIds = [...new Set(input.outgoingAssetIds)];
  for (const playerId of outgoingPlayerIds) {
    const player = state.players.find((entry) => entry.playerId === playerId);
    if (player !== undefined) {
      player.starPatience = hotSeatPatienceAfterTeamMove(player.starPatience);
      player.teamId = incumbentTeamId as FranchiseId;
    }
  }
  for (const assetId of outgoingAssetIds) {
    const asset = state.draftAssets.find((entry) => entry.pickId === assetId);
    if (asset !== undefined) asset.ownerTeamId = incumbentTeamId as FranchiseId;
  }
  const player = tradePlayerFromEntry(fa);
  const outgoingNames = outgoingPlayerIds
    .map((id) => state.players.find((entry) => entry.playerId === id)?.displayName ?? id)
    .join(', ');
  const signing = offseasonSigningSchema.parse({
    playerId: fa.player.playerId,
    displayName: fa.player.displayName,
    overall: player.overall,
    age: player.age,
    positions: player.positions,
    motivation: fa.motivation,
    wave: fa.wave,
    incumbentTeamId: fa.incumbentTeamId,
    teamId: state.userTeamId,
    teamName: teamNameOf(state, state.userTeamId),
    contract: offer,
    runnerUpTeamId: incumbentTeamId,
    runnerUpTeamName: evaluation.incumbentTeamName,
    runnerUpContract: offer,
    playerScore: evaluation.consentUserScore ?? 0,
    runnerUpScore: evaluation.consentIncumbentScore,
    reason: `Sign-and-trade: ${evaluation.incumbentTeamName} signed ${fa.player.displayName} to ${formatOffseasonMoneyCompact(offer.firstYearSalaryDollars)}/yr and traded him to ${teamNameOf(state, state.userTeamId)}${outgoingNames === '' ? '' : ` for ${outgoingNames}`}.`,
    offersConsidered: 2,
  });
  session.signings.push(signing);
  state.players.push(computeSignedPlayer(fa, state.userTeamId, offer, nextSeasonKeyOf(state)));
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  upsertHardCapLock(state, signAndTradeHardCapLock(state));
  session.dailySignings = [
    ...(session.dailySignings ?? []),
    {
      playerId: fa.player.playerId,
      day: freeAgencyDayOf(session),
      teamId: state.userTeamId,
      kind: 'sign-and-trade',
    },
  ];
  const processed = processedIdsOf(session);
  processed.add(fa.player.playerId);
  session.dayProcessedPlayerIds = [...processed].sort(compareIds) as PlayerId[];
  if (
    session.waveProgress?.wave === fa.wave ||
    session.waveProgress?.wave === 'wave-3-roster-fill'
  ) {
    session.waveProgress.processedCount += 1;
    session.waveProgress.signingCount += 1;
    session.waveProgress.totalGuaranteedDollars += offer.guaranteedDollars;
  }
  session.userOffers = session.userOffers.filter((entry) => entry.playerId !== fa.player.playerId);
  const existing = negotiationOf(session, fa.player.playerId);
  const promise = promiseFromInput(state.userTeamId, input) ?? existing?.rolePromise;
  upsertNegotiation(session, {
    playerId: fa.player.playerId,
    teamId: state.userTeamId,
    status: 'won',
    meetings: existing?.meetings ?? 0,
    revisedBids: existing?.revisedBids ?? 0,
    lastDay: freeAgencyDayOf(session),
    ...(promise === undefined ? {} : { rolePromise: promise }),
    agentNote: signing.reason.slice(0, 320),
  });
  if (promise !== undefined) {
    persistRolePromise(state, fa.player.playerId, promise);
  }
  syncHotSeatCoaching(state);
  ensureHealthForRoster(state);
  return { signing, evaluation };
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
