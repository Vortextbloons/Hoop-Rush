import type {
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
  /** 1 = first option, 4 = fourth option, 5 = fifth option or deeper bench. */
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

/**
 * Approximate championship equity from regular-season wins. A 58-win team
 * lands around 35% title odds, while a 28-win team sits near 1%.
 */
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
  // Ring-chasing is a veteran story: prime stars (85+ under 32) rarely roll it, and the
  // money floor in scoreOffer stops the rare roll from becoming a minimum-salary contract.
  const ringBase = round2(1.2 + Math.max(0, age - 27) * 1.7 + (overall >= 80 ? 0.5 : 0));
  const ringChaser = age < 24 ? 0 : overall >= 85 && age < 32 ? round2(ringBase * 0.3) : ringBase;
  return {
    // Young players chase money/role/loyalty first; ring chasing starts once entering prime vet years.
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
}

/**
 * Utility weights in "guaranteed-million equivalents" so each motivation's
 * decision math is explicit and inspectable.
 *
 * - Ring Chaser: title odds are worth up to ~$147M equivalent, enough for a
 *   veteran to take a Taxpayer MLE or minimum to join a true contender.
 * - Bag Chaser: only guaranteed money matters.
 * - Spotlight Seeker: role/usage is worth up to ~$130M equivalent, so a
 *   starring role beats a 4th-option role even on a great team.
 * - Loyalist: the current franchise gets a ~$55M-equivalent home bonus while
 *   patience is Content (>= 65).
 */
export const OFFSEASON_MOTIVATION_WEIGHTS: Readonly<
  Record<OffseasonMotivation, MotivationWeights>
> = {
  'ring-chaser': {
    moneyWeight: 0.4,
    yearsWeight: 0.4,
    titleWeightMillions: 320,
    roleWeightMillions: 20,
    loyaltyBonusMillions: 6,
  },
  'bag-chaser': {
    moneyWeight: 1,
    yearsWeight: 0,
    titleWeightMillions: 0,
    roleWeightMillions: 0,
    loyaltyBonusMillions: 0,
  },
  'spotlight-seeker': {
    moneyWeight: 0.62,
    yearsWeight: 0.35,
    titleWeightMillions: 18,
    roleWeightMillions: 130,
    loyaltyBonusMillions: 5,
  },
  loyalist: {
    moneyWeight: 0.75,
    yearsWeight: 0.45,
    titleWeightMillions: 10,
    roleWeightMillions: 25,
    loyaltyBonusMillions: 55,
  },
};

export interface FreeAgentOfferTeam {
  readonly teamId: string;
  readonly displayName?: string;
  readonly wins: number;
  readonly role: ProjectedRole;
}

export interface FreeAgentEvaluationPlayer {
  readonly playerId: string;
  readonly displayName: string;
  readonly age: number;
  readonly overall: number;
  readonly motivation: OffseasonMotivation;
  readonly incumbentTeamId: string | null;
  /** Incumbent-team patience; below Content (65) breaks the Loyalist discount. */
  readonly franchisePatience?: number;
  /** Market-expected first-year salary; primes the money floor for prime stars (see scoreOffer). */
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
  /** Prime-star money-floor penalty subtracted from the total (0 when no floor applies). */
  readonly moneyFloorPenalty: number;
  readonly totalScore: number;
  readonly titleOdds: number;
  readonly roleUtility: number;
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

/**
 * Fraction of expected annual salary a player insists on before non-financial
 * motives (title, role, loyalty) can outweigh money. Prime stars demand real
 * money; veterans 34+ may chase a ring for a minimum.
 */
export function discountToleranceForAge(age: number): number {
  if (age >= 34) return 0;
  if (age >= 32) return 0.3;
  if (age >= 30) return 0.5;
  return 0.6;
}

/**
 * Score penalty (in guaranteed-million equivalents) for offers below the
 * prime-star money floor. Only applies to 82+ OVR players when the market
 * expected salary is known; the penalty scales with the guaranteed-dollar
 * shortfall so a veteran-minimum cannot outscore a market offer on title
 * odds alone, while a 55%-of-market contender deal still can.
 */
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
  const roleUtility = roleUtilityFor(candidate.team.role);
  const isIncumbent = candidate.team.teamId === player.incumbentTeamId;
  const patience = player.franchisePatience ?? 100;
  const loyaltyApplied = isIncumbent && patience >= STAR_PATIENCE_CONTENT_MIN;
  const moneyScore = round2(guaranteedMillions * weights.moneyWeight);
  const yearsScore = round2(securityYears * weights.yearsWeight);
  const titleScore = round2(titleOdds * weights.titleWeightMillions);
  // Dampen role/usage premiums for older veterans so they don't take 50% pay cuts to lead a team.
  const ageRoleScale = player.age <= 30 ? 1 : player.age <= 32 ? 0.55 : 0.22;
  const roleScore = round2((roleUtility / 100) * weights.roleWeightMillions * ageRoleScale);
  const loyaltyScore = loyaltyApplied ? weights.loyaltyBonusMillions : 0;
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
    moneyFloorPenalty,
    totalScore: round2(
      moneyScore + yearsScore + titleScore + roleScore + loyaltyScore - moneyFloorPenalty,
    ),
    titleOdds,
    roleUtility,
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
    const winnerRole = roleLabelFor(winner.team.role.rotationRank);
    const winnerUsage = (winner.team.role.usageRate * 100).toFixed(0);
    if (runnerUp !== null && winner.team.role.rotationRank < runnerUp.team.role.rotationRank) {
      return truncateReason(
        `Spotlight Seeker chose a ${winnerRole} with ${winnerTeam} (${winnerUsage}% usage) over ${runnerTeam ?? 'the field'}'s ${roleLabelFor(runnerUp.team.role.rotationRank)} role.`,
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

/**
 * Evaluates competing free-agent offers with the player's motivation weights
 * and returns the winner, runner-up, full score breakdowns, and a one-line
 * factual reason. Ties break deterministically (guaranteed money, years, AAV,
 * team id, offer id).
 */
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
