import type {
  HotSeatRoleExpectation,
  OffseasonContractOffer,
  OffseasonMotivation,
  Position,
  Seed,
} from '@hoop-rush/data-contracts';
import { OFFSEASON_MOTIVATION_TAGS, STAR_PATIENCE_CONTENT_MIN } from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';

export const OFFSEASON_MOTIVATION_LABELS: Readonly<Record<OffseasonMotivation, string>> = {
  'ring-chaser': 'Ring Chaser',
  'bag-chaser': 'Bag Chaser',
  'spotlight-seeker': 'Spotlight Seeker',
  loyalist: 'Loyalist',
};

export interface ProjectedRole {
  readonly rotationRank: number;
  readonly projectedMinutes: number;
  readonly usageRate: number;
}

export interface RoleRosterPlayer {
  readonly overall: number;
  readonly positions: readonly Position[];
}

const ROLE_BY_RANK: Readonly<
  Record<number, { readonly projectedMinutes: number; readonly usageRate: number }>
> = {
  1: { projectedMinutes: 35, usageRate: 0.3 },
  2: { projectedMinutes: 33, usageRate: 0.26 },
  3: { projectedMinutes: 30, usageRate: 0.22 },
  4: { projectedMinutes: 26, usageRate: 0.17 },
  5: { projectedMinutes: 20, usageRate: 0.12 },
};

export function roleLabelFor(rank: number): string {
  if (rank <= 1) return '1st option';
  if (rank === 2) return '2nd option';
  if (rank === 3) return '3rd option';
  if (rank === 4) return '4th option';
  return 'deep bench role';
}

export function projectRoleForPlayer(
  player: { readonly overall: number; readonly positions: readonly Position[] },
  roster: readonly RoleRosterPlayer[],
): ProjectedRole {
  let better = 0;
  for (const other of roster) {
    if (other.overall > player.overall) better += 1;
  }
  const rotationRank = Math.min(5, better + 1);
  const template = ROLE_BY_RANK[rotationRank] ?? ROLE_BY_RANK[5];
  if (template === undefined) throw new Error('role projection has no rank template');
  return {
    rotationRank,
    projectedMinutes: template.projectedMinutes,
    usageRate: template.usageRate,
  };
}

export function expectedRoleForOverall(overall: number): ProjectedRole {
  if (overall >= 90) return { rotationRank: 1, projectedMinutes: 35, usageRate: 0.3 };
  if (overall >= 84) return { rotationRank: 1, projectedMinutes: 34, usageRate: 0.28 };
  if (overall >= 78) return { rotationRank: 2, projectedMinutes: 32, usageRate: 0.24 };
  if (overall >= 70) return { rotationRank: 3, projectedMinutes: 28, usageRate: 0.19 };
  return { rotationRank: 4, projectedMinutes: 22, usageRate: 0.15 };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function roleUtilityFor(role: ProjectedRole): number {
  const rank = Math.max(1, Math.min(5, role.rotationRank));
  const rankScore = rank === 1 ? 100 : rank === 2 ? 82 : rank === 3 ? 60 : rank === 4 ? 38 : 18;
  const usageScore = clamp((role.usageRate / 0.32) * 100, 0, 100);
  const minutesScore = clamp(((role.projectedMinutes - 8) / 28) * 100, 0, 100);
  return round1(rankScore * 0.55 + usageScore * 0.25 + minutesScore * 0.2);
}

export function championshipOddsFromWins(wins: number): number {
  const clamped = clamp(wins, 0, 82);
  const z = (clamped - 52) / 7;
  const logistic = 1 / (1 + Math.exp(-z));
  return Math.round(clamp(logistic * 0.5, 0.01, 0.46) * 1000) / 1000;
}

export interface MotivationPlayerInput {
  readonly playerId: string;
  readonly age: number;
  readonly overall: number;
  readonly birdRights: boolean;
}

export function motivationWeightsFor(
  player: Omit<MotivationPlayerInput, 'playerId'>,
): Record<OffseasonMotivation, number> {
  const age = player.age;
  const overall = player.overall;
  const ringBase = round2(1.2 + Math.max(0, age - 27) * 1.7 + (overall >= 80 ? 0.5 : 0));
  const ringChaser = age < 24 ? 0 : overall >= 85 && age < 32 ? round2(ringBase * 0.3) : ringBase;
  return {
    'ring-chaser': ringChaser,
    'bag-chaser': round2(
      2.5 + Math.max(0, overall - 65) * 0.16 + (age >= 24 && age <= 31 ? 1.5 : 0),
    ),
    'spotlight-seeker':
      age >= 33 ? 0 : round2(1.2 + Math.max(0, overall - 72) * 0.28 + (age <= 30 ? 1 : 0)),
    loyalist: round2(0.8 + (player.birdRights ? 4 : 0) + (age >= 27 ? 1.2 : 0)),
  };
}

export function motivationForPlayer(
  player: MotivationPlayerInput,
  seed: Seed,
  seasonYear: number,
): OffseasonMotivation {
  const rng = createRng(`${seed}:offseason:motivation:${String(seasonYear)}:${player.playerId}`);
  const weights = motivationWeightsFor(player);
  const ordered = [...OFFSEASON_MOTIVATION_TAGS];
  const weightList = ordered.map((motivation) => weights[motivation]);
  return rng.weightedPick(ordered, weightList);
}

export interface FreeAgentMotivationAssignment {
  readonly playerId: string;
  readonly motivation: OffseasonMotivation;
}

export function assignFreeAgentMotivations(
  players: readonly MotivationPlayerInput[],
  seed: Seed,
  seasonYear: number,
): FreeAgentMotivationAssignment[] {
  return players
    .map((player) => ({
      playerId: player.playerId,
      motivation: motivationForPlayer(player, seed, seasonYear),
    }))
    .sort((left, right) => compareStrings(left.playerId, right.playerId));
}

function compareStrings(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export interface MotivationWeights {
  readonly moneyWeight: number;
  readonly yearsWeight: number;
  readonly titleWeightMillions: number;
  readonly roleWeightMillions: number;
  readonly loyaltyBonusMillions: number;
  readonly developmentWeightMillions: number;
  readonly cityWeightMillions: number;
}

export const OFFSEASON_MOTIVATION_WEIGHTS: Readonly<
  Record<OffseasonMotivation, MotivationWeights>
> = {
  'ring-chaser': {
    moneyWeight: 0.4,
    yearsWeight: 0.4,
    titleWeightMillions: 320,
    roleWeightMillions: 20,
    loyaltyBonusMillions: 6,
    developmentWeightMillions: 0,
    cityWeightMillions: 15,
  },
  'bag-chaser': {
    moneyWeight: 1,
    yearsWeight: 0,
    titleWeightMillions: 0,
    roleWeightMillions: 0,
    loyaltyBonusMillions: 0,
    developmentWeightMillions: 0,
    cityWeightMillions: 0,
  },
  'spotlight-seeker': {
    moneyWeight: 0.62,
    yearsWeight: 0.35,
    titleWeightMillions: 18,
    roleWeightMillions: 130,
    loyaltyBonusMillions: 5,
    developmentWeightMillions: 25,
    cityWeightMillions: 45,
  },
  loyalist: {
    moneyWeight: 0.75,
    yearsWeight: 0.45,
    titleWeightMillions: 10,
    roleWeightMillions: 25,
    loyaltyBonusMillions: 55,
    developmentWeightMillions: 10,
    cityWeightMillions: 12,
  },
};

/**
 * A club's non-money pitch to one camp. Present only when a caller computed
 * a pitch (Hot Seat agent meetings); shared market callers omit it and keep
 * the historical seeded scoring exactly.
 */
export interface FreeAgentPitch {
  readonly role?: HotSeatRoleExpectation;
  readonly minutes?: number;
  readonly development?: number;
  readonly city?: number;
}

/** Minutes/usage a promised role implies, aligned with the morale expectations. */
export const ROLE_PROMISE_TEMPLATES: Readonly<Record<HotSeatRoleExpectation, ProjectedRole>> = {
  star: { rotationRank: 1, projectedMinutes: 34, usageRate: 0.28 },
  starter: { rotationRank: 2, projectedMinutes: 29, usageRate: 0.2 },
  'sixth-man': { rotationRank: 3, projectedMinutes: 24, usageRate: 0.18 },
  rotation: { rotationRank: 4, projectedMinutes: 16, usageRate: 0.12 },
  development: { rotationRank: 5, projectedMinutes: 14, usageRate: 0.1 },
};

export function roleFromPromise(promise: {
  readonly role: HotSeatRoleExpectation;
  readonly minutes?: number;
}): ProjectedRole {
  const template = ROLE_PROMISE_TEMPLATES[promise.role];
  if (promise.minutes === undefined) return template;
  const minutes = Math.max(4, Math.min(40, Math.round(promise.minutes)));
  return {
    rotationRank: template.rotationRank,
    projectedMinutes: minutes,
    usageRate: Math.max(0.08, Math.min(0.32, 0.06 + minutes * 0.006)),
  };
}

export interface FreeAgentOfferTeam {
  readonly teamId: string;
  readonly displayName?: string;
  readonly wins: number;
  readonly role: ProjectedRole;
  readonly pitch?: FreeAgentPitch;
}

export interface FreeAgentEvaluationPlayer {
  readonly playerId: string;
  readonly displayName: string;
  readonly age: number;
  readonly overall: number;
  readonly motivation: OffseasonMotivation;
  readonly incumbentTeamId: string | null;
  readonly franchisePatience?: number;
  readonly expectedAnnualSalaryDollars?: number;
}

export interface FreeAgentOfferCandidate {
  readonly offer: OffseasonContractOffer;
  readonly team: FreeAgentOfferTeam;
}

export interface OfferScoreBreakdown {
  readonly moneyScore: number;
  readonly yearsScore: number;
  readonly titleScore: number;
  readonly roleScore: number;
  readonly loyaltyScore: number;
  readonly developmentScore: number;
  readonly cityScore: number;
  readonly moneyFloorPenalty: number;
  readonly totalScore: number;
  readonly titleOdds: number;
  readonly roleUtility: number;
  readonly effectiveRole: ProjectedRole;
  readonly promisedMinutes: number | null;
  readonly loyaltyApplied: boolean;
  readonly isIncumbent: boolean;
  readonly weights: MotivationWeights;
}

export interface EvaluatedFreeAgentOffer {
  readonly offer: OffseasonContractOffer;
  readonly team: FreeAgentOfferTeam;
  readonly score: OfferScoreBreakdown;
}

export interface FreeAgentOfferEvaluation {
  readonly winningOffer: OffseasonContractOffer | null;
  readonly runnerUpOffer: OffseasonContractOffer | null;
  readonly winningTeamId: string | null;
  readonly runnerUpTeamId: string | null;
  readonly winningTeamName: string | null;
  readonly runnerUpTeamName: string | null;
  readonly winningScore: OfferScoreBreakdown | null;
  readonly runnerUpScore: OfferScoreBreakdown | null;
  readonly reason: string;
  readonly evaluated: readonly EvaluatedFreeAgentOffer[];
  readonly motivation: OffseasonMotivation;
}

function teamNameOf(team: FreeAgentOfferTeam): string {
  return team.displayName ?? team.teamId;
}

export function discountToleranceForAge(age: number): number {
  if (age >= 34) return 0;
  if (age >= 32) return 0.3;
  if (age >= 30) return 0.5;
  return 0.6;
}

export function primeStarMoneyFloorPenalty(
  player: {
    readonly age: number;
    readonly overall: number;
    readonly expectedAnnualSalaryDollars?: number;
  },
  offer: {
    readonly firstYearSalaryDollars: number;
    readonly years: number;
  },
  moneyWeight: number,
): number {
  const expected = player.expectedAnnualSalaryDollars;
  if (expected === undefined || expected <= 0 || player.overall < 82) return 0;
  const tolerance = discountToleranceForAge(player.age);
  if (tolerance <= 0) return 0;
  const floorAnnualDollars = tolerance * expected;
  if (offer.firstYearSalaryDollars >= floorAnnualDollars) return 0;
  const shortfallGuaranteedMillions =
    ((floorAnnualDollars - offer.firstYearSalaryDollars) * offer.years) / 1_000_000;
  return round2(shortfallGuaranteedMillions * Math.max(moneyWeight, 0.4) * 3);
}

function scoreOffer(
  player: FreeAgentEvaluationPlayer,
  candidate: FreeAgentOfferCandidate,
): OfferScoreBreakdown {
  const weights = OFFSEASON_MOTIVATION_WEIGHTS[player.motivation];
  const guaranteedMillions = candidate.offer.guaranteedDollars / 1_000_000;
  const securityYears = candidate.offer.years - (candidate.offer.option === 'none' ? 0 : 0.5);
  const titleOdds = championshipOddsFromWins(candidate.team.wins);
  const pitch = candidate.team.pitch;
  const effectiveRole =
    pitch?.role !== undefined
      ? roleFromPromise({
          role: pitch.role,
          ...(pitch.minutes === undefined ? {} : { minutes: pitch.minutes }),
        })
      : candidate.team.role;
  const roleUtility = roleUtilityFor(effectiveRole);
  const isIncumbent = candidate.team.teamId === player.incumbentTeamId;
  const patience = player.franchisePatience ?? 100;
  const loyaltyApplied = isIncumbent && patience >= STAR_PATIENCE_CONTENT_MIN;
  const moneyScore = round2(guaranteedMillions * weights.moneyWeight);
  const yearsScore = round2(securityYears * weights.yearsWeight);
  const titleScore = round2(titleOdds * weights.titleWeightMillions);
  const ageRoleScale = player.age <= 30 ? 1 : player.age <= 32 ? 0.55 : 0.22;
  const roleScore = round2((roleUtility / 100) * weights.roleWeightMillions * ageRoleScale);
  const loyaltyScore = loyaltyApplied ? weights.loyaltyBonusMillions : 0;
  // Development/city only move the score when the caller actually pitched
  // them, so pitch-free market runs keep their historical seeded totals.
  const developmentAgeScale =
    player.age >= 32 ? 0 : Math.max(0, Math.min(1, (32 - player.age) / 10));
  const developmentPitch =
    pitch?.development === undefined
      ? 0
      : pitch.role === 'development'
        ? Math.max(pitch.development, 75)
        : pitch.development;
  const developmentScore =
    pitch === undefined
      ? 0
      : round2((developmentPitch / 100) * weights.developmentWeightMillions * developmentAgeScale);
  const cityScore =
    pitch?.city === undefined ? 0 : round2((pitch.city / 100) * weights.cityWeightMillions);
  const moneyFloorPenalty = primeStarMoneyFloorPenalty(
    player,
    candidate.offer,
    weights.moneyWeight,
  );
  return {
    moneyScore,
    yearsScore,
    titleScore,
    roleScore,
    loyaltyScore,
    developmentScore,
    cityScore,
    moneyFloorPenalty,
    totalScore: round2(
      moneyScore +
        yearsScore +
        titleScore +
        roleScore +
        loyaltyScore +
        developmentScore +
        cityScore -
        moneyFloorPenalty,
    ),
    titleOdds,
    roleUtility,
    effectiveRole,
    promisedMinutes: pitch?.minutes ?? null,
    loyaltyApplied,
    isIncumbent,
    weights,
  };
}

function compareEvaluated(left: EvaluatedFreeAgentOffer, right: EvaluatedFreeAgentOffer): number {
  if (right.score.totalScore !== left.score.totalScore) {
    return right.score.totalScore - left.score.totalScore;
  }
  if (right.offer.guaranteedDollars !== left.offer.guaranteedDollars) {
    return right.offer.guaranteedDollars - left.offer.guaranteedDollars;
  }
  if (right.offer.years !== left.offer.years) return right.offer.years - left.offer.years;
  if (right.offer.firstYearSalaryDollars !== left.offer.firstYearSalaryDollars) {
    return right.offer.firstYearSalaryDollars - left.offer.firstYearSalaryDollars;
  }
  const teamCompare = compareStrings(left.team.teamId, right.team.teamId);
  if (teamCompare !== 0) return teamCompare;
  return compareStrings(left.offer.offerId, right.offer.offerId);
}

function truncateReason(text: string): string {
  return text.length <= 320 ? text : `${text.slice(0, 317)}...`;
}

function moneyMillions(dollars: number): string {
  return `$${(dollars / 1_000_000).toFixed(1)}M`;
}

export function describeSigningReason(
  player: FreeAgentEvaluationPlayer,
  winner: EvaluatedFreeAgentOffer,
  runnerUp: EvaluatedFreeAgentOffer | null,
): string {
  const winnerTeam = teamNameOf(winner.team);
  const runnerTeam = runnerUp === null ? null : teamNameOf(runnerUp.team);
  const winnerGuaranteed = moneyMillions(winner.offer.guaranteedDollars);
  const patience = player.franchisePatience ?? 100;
  const incumbentName =
    player.incumbentTeamId === null
      ? null
      : winner.team.teamId === player.incumbentTeamId
        ? winnerTeam
        : runnerUp?.team.teamId === player.incumbentTeamId
          ? runnerTeam
          : player.incumbentTeamId;

  if (player.motivation === 'bag-chaser') {
    const runnerGuaranteed =
      runnerUp === null
        ? ''
        : ` (${moneyMillions(runnerUp.offer.guaranteedDollars)} was the next best)`;
    return truncateReason(
      `Bag Chaser took the highest guaranteed check: ${winnerGuaranteed} from ${winnerTeam}${runnerGuaranteed}.`,
    );
  }

  if (player.motivation === 'ring-chaser') {
    const pct = (winner.score.titleOdds * 100).toFixed(0);
    if (
      winner.score.titleOdds >= 0.2 &&
      (runnerUp === null || winner.score.titleOdds > runnerUp.score.titleOdds + 0.05)
    ) {
      const runnerNote =
        runnerUp === null
          ? ''
          : ` instead of ${runnerTeam ?? 'the field'}'s ${moneyMillions(runnerUp.offer.guaranteedDollars)}`;
      return truncateReason(
        `Ring Chaser chased a ${pct}% title shot with ${winnerTeam} (${String(winner.team.wins)} wins)${runnerNote}.`,
      );
    }
    return truncateReason(
      `Ring Chaser chose ${winnerTeam} (${String(winner.team.wins)} wins, ${pct}% title odds) on ${winnerGuaranteed} guaranteed.`,
    );
  }

  if (player.motivation === 'spotlight-seeker') {
    const winnerRole = roleLabelFor(winner.score.effectiveRole.rotationRank);
    const winnerUsage = (winner.score.effectiveRole.usageRate * 100).toFixed(0);
    if (
      runnerUp !== null &&
      winner.score.effectiveRole.rotationRank < runnerUp.score.effectiveRole.rotationRank
    ) {
      return truncateReason(
        `Spotlight Seeker chose a ${winnerRole} with ${winnerTeam} (${winnerUsage}% usage) over ${runnerTeam ?? 'the field'}'s ${roleLabelFor(runnerUp.score.effectiveRole.rotationRank)} role.`,
      );
    }
    return truncateReason(
      `Spotlight Seeker picked ${winnerTeam}'s ${winnerRole} (${winnerUsage}% usage) and ${winnerGuaranteed} guaranteed.`,
    );
  }

  if (incumbentName !== null && winner.team.teamId === player.incumbentTeamId) {
    if (winner.score.loyaltyApplied) {
      return truncateReason(
        `Loyalist stayed with ${winnerTeam} on a home-team discount (patience ${String(patience)}).`,
      );
    }
    return truncateReason(
      `Loyalist stayed with ${winnerTeam} on ${winnerGuaranteed} guaranteed (patience ${String(patience)}).`,
    );
  }
  if (incumbentName !== null && patience < STAR_PATIENCE_CONTENT_MIN) {
    return truncateReason(
      `Loyalist left ${incumbentName} after patience broke (patience ${String(patience)}) for ${winnerTeam}'s ${winnerGuaranteed}.`,
    );
  }
  return truncateReason(
    `Loyalist chose ${winnerTeam} on ${winnerGuaranteed} guaranteed over ${incumbentName ?? 'the field'}.`,
  );
}

export function evaluateFreeAgentOffers(input: {
  readonly player: FreeAgentEvaluationPlayer;
  readonly offers: readonly FreeAgentOfferCandidate[];
}): FreeAgentOfferEvaluation {
  const { player } = input;
  const evaluated = input.offers
    .map((candidate) => ({
      offer: candidate.offer,
      team: candidate.team,
      score: scoreOffer(player, candidate),
    }))
    .sort(compareEvaluated);
  const winner = evaluated[0] ?? null;
  const runnerUp = evaluated[1] ?? null;
  const reason =
    winner === null
      ? 'No offers were on the table.'
      : describeSigningReason(player, winner, runnerUp);
  return {
    winningOffer: winner?.offer ?? null,
    runnerUpOffer: runnerUp?.offer ?? null,
    winningTeamId: winner?.team.teamId ?? null,
    runnerUpTeamId: runnerUp?.team.teamId ?? null,
    winningTeamName: winner === null ? null : teamNameOf(winner.team),
    runnerUpTeamName: runnerUp === null ? null : teamNameOf(runnerUp.team),
    winningScore: winner?.score ?? null,
    runnerUpScore: runnerUp?.score ?? null,
    reason,
    evaluated,
    motivation: player.motivation,
  };
}

/** The lever an agent meeting should lead with for this camp. */
export function agentFocusForMotivation(
  motivation: OffseasonMotivation,
): 'money' | 'role' | 'contender' | 'loyalty' {
  switch (motivation) {
    case 'bag-chaser':
      return 'money';
    case 'spotlight-seeker':
      return 'role';
    case 'ring-chaser':
      return 'contender';
    case 'loyalist':
      return 'loyalty';
  }
}

export interface FreeAgentCounterAsk {
  readonly salaryDollars: number;
  readonly years: number;
  readonly option: OffseasonContractOffer['option'];
  readonly role?: HotSeatRoleExpectation;
  readonly minutes?: number;
  readonly note: string;
}

function roundAskDollars(value: number): number {
  return Math.round(value / 100_000) * 100_000;
}

/**
 * Deterministic camp counter when a bid is not winning: beat the leading
 * rival's annual money (or lift the current bid), keep rival length unless
 * age argues shorter, and ask for a real role when the projected one is
 * thin. Pure function of the offers in front of the camp.
 */
export function counterOfferForFreeAgent(input: {
  readonly player: FreeAgentEvaluationPlayer;
  readonly currentOffer: OffseasonContractOffer;
  readonly rivalOffer: OffseasonContractOffer | null;
  readonly projectedRole: ProjectedRole;
  readonly promisedRole?: HotSeatRoleExpectation;
  readonly promisedMinutes?: number;
}): FreeAgentCounterAsk {
  const { player, currentOffer, rivalOffer, projectedRole } = input;
  const lift = player.motivation === 'bag-chaser' ? 1.1 : 1.06;
  const rivalAnnual = rivalOffer?.firstYearSalaryDollars ?? 0;
  const salaryDollars = Math.max(
    1,
    roundAskDollars(Math.max(currentOffer.firstYearSalaryDollars * lift, rivalAnnual)),
  );
  let years = Math.max(1, Math.min(5, rivalOffer?.years ?? currentOffer.years));
  if (player.age >= 34) years = Math.min(years, 2);
  else if (player.age >= 32) years = Math.min(years, 3);
  const option: OffseasonContractOffer['option'] =
    years >= 2 && player.motivation !== 'loyalist' && salaryDollars >= 15_000_000
      ? 'player'
      : currentOffer.option === 'player' && years >= 2
        ? 'player'
        : 'none';
  const asksRole =
    player.motivation === 'spotlight-seeker' &&
    projectedRole.rotationRank >= 3 &&
    input.promisedRole !== 'star';
  const role = asksRole ? 'star' : input.promisedRole;
  const minutes = asksRole ? Math.max(32, input.promisedMinutes ?? 0) : input.promisedMinutes;
  const rivalNote =
    rivalOffer === null
      ? ''
      : ` ${moneyMillions(rivalOffer.firstYearSalaryDollars)}/yr is the number to beat.`;
  const note =
    player.motivation === 'bag-chaser'
      ? `Camp wants guaranteed money first: ${moneyMillions(salaryDollars)}/yr on the table gets it done.${rivalNote}`
      : player.motivation === 'ring-chaser'
        ? `Camp needs a contender's deal: ${moneyMillions(salaryDollars)}/yr over ${String(years)} year${years === 1 ? '' : 's'} with a real path to June.${rivalNote}`
        : player.motivation === 'spotlight-seeker'
          ? `Camp wants the keys: feature role and ${String(minutes ?? 32)} minutes, plus ${moneyMillions(salaryDollars)}/yr.${rivalNote}`
          : `Camp is listening, but home matters: ${moneyMillions(salaryDollars)}/yr over ${String(years)} year${years === 1 ? '' : 's'} to leave.${rivalNote}`;
  return {
    salaryDollars,
    years,
    option,
    ...(role === undefined ? {} : { role }),
    ...(minutes === undefined ? {} : { minutes: Math.max(0, Math.min(48, Math.round(minutes))) }),
    note,
  };
}
