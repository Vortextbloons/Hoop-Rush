import { UNIVERSE_MAX_ROSTER_SIZE, OFFSEASON_ROOKIE_SCALE_MAX_AGE, OFFSEASON_VETERAN_MINIMUM_MAX_YEARS } from '@hoop-rush/data-contracts';
import type {
  UniverseOffseasonFreeAgent,
  UniverseOffseasonState,
  UniverseRolePromise,
  UniverseState,
  OffseasonContractOffer,
  OffseasonContractOption,
  OffseasonContractType,
  OffseasonWave,
  TradeGmPersonality,
  TradePlayer,
} from '@hoop-rush/data-contracts';
import { createRng, fnv1a32 } from '../sim/rng.ts';
import {
  CONTENT_BIRD_INCUMBENT_POLICY,
  ROLE_PROMISE_TEMPLATES,
  buildContractOffer,
  evaluateOfferLegality,
  isNoTradeClauseEligible,
  maxRaisePercentForContractType,
  maxSalaryDollarsForPlayer,
  offseasonCapRulesFor,
  projectRoleForPlayer,
  roundToHundredThousands,
  yearsOfServiceForPlayer,
} from '../offseason/index.ts';
import type { FreeAgentOfferCandidate, FreeAgentPitch, ProjectedRole } from '../offseason/index.ts';
import { rosterNeedFor } from '../offseason/market.ts';
import { universeOffseasonSessionSeed } from './seeds.ts';
import { universeHardCapViolationMessage } from './hard-cap.ts';
import { clamp } from './util.ts';
import {
  _betterOffer,
  _freeAgentPlayerOf,
  _offerIdFor,
  _payscaleForTeam,
  _rosterRolePlayers,
  _standardSlotCountFor,
  _standingsRecord,
  _teamNameOf,
  _teamOf,
  _toTradePlayer,
} from './offseason-session-support.ts';

export function _generateOfferForTeam(input: {
  state: UniverseState;
  session: UniverseOffseasonState;
  fa: UniverseOffseasonFreeAgent;
  wave: OffseasonWave;
  teamId: string;
  personality: TradeGmPersonality;
}): OffseasonContractOffer | null {
  const { state, session, fa, wave, teamId, personality } = input;
  const team = _teamOf(state, teamId);
  const rules = offseasonCapRulesFor(state.seasonYear, state.header.startedSeasonYear);
  const { roster, payrollDollars, capSheet, usedTools } = _payscaleForTeam(state, session, teamId);
  if (_standardSlotCountFor(state, teamId) >= UNIVERSE_MAX_ROSTER_SIZE) return null;
  const tradePlayer = _toTradePlayer(_freeAgentPlayerOf(fa));
  const roleRoster = _rosterRolePlayers(roster);
  const need = rosterNeedFor({ overall: tradePlayer.overall, positions: tradePlayer.positions }, roleRoster);
  const serviceYears = yearsOfServiceForPlayer({ age: tradePlayer.age, yearsOfService: tradePlayer.yearsOfService }, state.seasonYear);
  const playerInfo = {
    playerId: fa.player.playerId,
    age: tradePlayer.age,
    overall: tradePlayer.overall,
    incumbentTeamId: fa.incumbentTeamId,
    birdRights: fa.birdRights,
    yearsOfService: serviceYears,
    ...(fa.player.contract.rookieScalePick === undefined ? {} : { rookieScalePick: fa.player.contract.rookieScalePick }),
  };
  const playerMaxSalary = maxSalaryDollarsForPlayer(
    { age: tradePlayer.age, yearsOfService: serviceYears },
    state.seasonYear,
    state.header.startedSeasonYear,
  );
  const seed = universeOffseasonSessionSeed(state.runSeed, state.seasonYear, `bid:${wave}:${teamId}:${fa.player.playerId}`);
  const makeOffer = (
    contractType: OffseasonContractType,
    firstYearSalaryDollars: number,
    years: number,
    option: OffseasonContractOption,
  ): OffseasonContractOffer | null => {
    const maxYears = contractType === 'bird-rights' ? rules.birdMaxYears : rules.nonBirdMaxYears;
    const safeYears = Math.max(1, Math.min(maxYears, Math.round(years)));
    const safeOption = safeYears >= 2 && (option === 'team' || option === 'player' || option === 'early-termination') ? option : 'none';
    const noTradeClause =
      contractType === 'bird-rights' &&
      isNoTradeClauseEligible({
        yearsOfService: serviceYears,
        birdRights: fa.birdRights,
        incumbentTeamId: fa.incumbentTeamId,
        teamId,
        contractType,
      });
    const salaryDollars = roundToHundredThousands(firstYearSalaryDollars);
    // Degenerate salaries (e.g. a rookie-scale offer against a few dollars of
    // cap space) skip this offer instead of throwing and aborting the wave.
    if (salaryDollars <= 0) return null;
    const offer = buildContractOffer({
      offerId: _offerIdFor(wave, teamId, fa.player.playerId, contractType),
      teamId: team.teamId,
      playerId: fa.player.playerId,
      contractType,
      firstYearSalaryDollars: salaryDollars,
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
      rosterSize: _standardSlotCountFor(state, teamId),
      rosterMaxSize: UNIVERSE_MAX_ROSTER_SIZE,
    });
    if (!legality.legal) return null;
    const hardCapMessage = universeHardCapViolationMessage(state, teamId, payrollDollars + offer.firstYearSalaryDollars);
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
      const scale = Math.min(tool?.maxSalaryDollars ?? 0, Math.round(fa.expectedSalaryDollars * 0.55));
      const rookie = makeOffer('rookie-scale', scale, 4, 'team');
      if (rookie !== null) return rookie;
    }
    return makeOffer('veteran-minimum', rules.veteranMinimumDollars, tradePlayer.age <= 25 ? 2 : 1, 'none');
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
    targetYears = tradePlayer.age <= 27 ? 4 : tradePlayer.age <= 30 ? 3 : tradePlayer.age <= 32 ? 2 : 1;
    if (tradePlayer.age <= 25 && targetYears >= 3) targetOption = 'team';
  } else if (personality === 'chaos-gm') {
    const rng = createRng(`${seed}:terms`);
    salaryMultiplier = 0.78 + rng.next() * 0.62;
    targetYears = rng.nextInt(1, 4);
    targetOption = rng.chance(0.35) ? (rng.chance(0.5) ? 'team' : 'player') : 'none';
  } else {
    targetYears = tradePlayer.age <= 28 ? 4 : tradePlayer.age <= 31 ? 3 : tradePlayer.age <= 34 ? 2 : 1;
  }
  salaryMultiplier *= 0.92 + 0.16 * need;
  const isContentIncumbent =
    fa.incumbentTeamId === teamId && fa.birdRights && fa.franchisePatience >= 55 && personality !== 'tank-commander';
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
      tradePlayer.overall >= 85 ? birdPolicy.starSalaryMultiplier : birdPolicy.starterSalaryMultiplier,
    );
    targetYears = Math.max(
      targetYears,
      tradePlayer.age <= 31 ? birdPolicy.minYearsYoung : tradePlayer.age <= 34 ? birdPolicy.minYearsPrime : birdPolicy.minYearsVeteran,
    );
  }
  const targetSalary = roundToHundredThousands(
    clamp(fa.expectedSalaryDollars * salaryMultiplier, rules.veteranMinimumDollars, Math.min(rules.maxSalaryDollars, playerMaxSalary)),
  );
  const candidates: OffseasonContractOffer[] = [];
  for (const tool of capSheet.tools) {
    if (!tool.available) continue;
    if (tool.tool === 'bird-rights') {
      if (fa.incumbentTeamId !== teamId || !fa.birdRights) continue;
      const birdYears =
        isContentBandIncumbent && tradePlayer.age <= 30 && tradePlayer.overall >= 84 && targetYears >= 4 ? rules.birdMaxYears : targetYears;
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
    const salary = roundToHundredThousands(clamp(targetSalary, rules.veteranMinimumDollars, tool.maxSalaryDollars));
    const years = Math.max(1, Math.min(targetYears, tool.maxYears, rules.nonBirdMaxYears));
    const offer = makeOffer(tool.tool, salary, years, targetOption);
    if (offer !== null) candidates.push(offer);
  }
  if (candidates.length === 0) return null;
  let best = candidates[0];
  if (best === undefined) return null;
  for (const candidate of candidates) {
    if (_betterOffer(candidate, best)) best = candidate;
  }
  return best;
}

export function _tradePlayerFromEntry(entry: UniverseOffseasonFreeAgent): TradePlayer {
  return _toTradePlayer(_freeAgentPlayerOf(entry));
}

interface TeamPitchScores {
  readonly contender: number;
  readonly loyalty: number;
  readonly development: number;
  readonly city: number;
}

/**
 * Development-staff quality a camp can hear about in the room (0-100):
 * the development coach weighted like the runtime growth multiplier
 * (see `staffDevelopmentMultiplier`), with the head coach's development
 * touch making up the rest. Neutral 50 when the staff snapshot is absent
 * (legacy saves, bare engine fixtures), so seeded paths without a staff
 * market are untouched.
 */
export function developmentStaffScoreForTeam(state: UniverseState, teamId: string): number {
  const staff = state.franchiseSystems?.staff?.teams.find((entry) => entry.teamId === teamId)?.staff;
  if (staff === undefined) return 50;
  const head = staff['head-coach']?.attributes.development ?? 50;
  const developmentCoach = staff['development-coach']?.attributes.development ?? 50;
  return Math.round(head * 0.3 + developmentCoach * 0.7);
}

/** Deterministic non-money pitch a club can make to one camp (0-100 each). */
export function _pitchScoresForTeam(state: UniverseState, fa: UniverseOffseasonFreeAgent, teamId: string): TeamPitchScores {
  const record = _standingsRecord(state, teamId);
  const contender = Math.round(Math.max(2, Math.min(98, ((record.wins - 18) / 44) * 100)));
  const loyalty = teamId === fa.incumbentTeamId ? (fa.franchisePatience >= 65 ? 88 : fa.franchisePatience >= 45 ? 62 : 38) : 12;
  const roster = state.players.filter((player) => player.teamId === teamId);
  const youngQuality = roster.filter((player) => player.age <= 25 && player.summaryRatings.overallRating >= 70).length;
  const youngShare = roster.length === 0 ? 0 : youngQuality / roster.length;
  const team = state.teams.find((entry) => entry.teamId === teamId);
  const personalityBoost = team?.gmPersonality === 'tank-commander' ? 12 : team?.gmPersonality === 'analytics-lab' ? 7 : 0;
  // Camps hear about the development staff, most keenly when the free
  // agent is young enough that his next leap is the whole decision.
  // Tightly capped so a great staff is a tie-breaker, not a paycut.
  const staffScore = developmentStaffScoreForTeam(state, teamId);
  const staffWeight = fa.player.age <= 24 ? 0.22 : fa.player.age <= 28 ? 0.14 : 0.07;
  const staffAdjustment = Math.round(clamp(staffScore - 50, -40, 45) * staffWeight);
  const development = Math.round(Math.max(8, Math.min(94, 34 + youngShare * 110 + personalityBoost + staffAdjustment)));
  const city = 35 + (fnv1a32(teamId) % 61);
  return { contender, loyalty, development, city };
}

export function _pitchForTeam(
  state: UniverseState,
  fa: UniverseOffseasonFreeAgent,
  teamId: string,
  role: ProjectedRole,
  promise?: UniverseRolePromise,
  providedScores?: TeamPitchScores,
): FreeAgentPitch {
  const scores = providedScores ?? _pitchScoresForTeam(state, fa, teamId);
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

export function _offerEvaluationCandidate(input: {
  state: UniverseState;
  fa: UniverseOffseasonFreeAgent;
  offer: OffseasonContractOffer;
  teamId: string;
  promise?: UniverseRolePromise;
}): FreeAgentOfferCandidate {
  const { state, fa, offer, teamId, promise } = input;
  const roster = state.players.filter((player) => player.teamId === teamId);
  const tradePlayer = _tradePlayerFromEntry(fa);
  const role: ProjectedRole = projectRoleForPlayer(
    { overall: offer.playerId === tradePlayer.playerId ? tradePlayer.overall : 70, positions: tradePlayer.positions },
    _rosterRolePlayers(roster),
  );
  const record = _standingsRecord(state, teamId);
  return {
    offer,
    team: {
      teamId,
      displayName: _teamNameOf(state, teamId),
      wins: record.wins,
      role,
      pitch: _pitchForTeam(state, fa, teamId, role, promise),
    },
  };
}
