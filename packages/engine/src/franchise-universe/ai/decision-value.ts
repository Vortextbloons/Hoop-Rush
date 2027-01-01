import type { TradeGmPersonality, UniversePlayer } from '@hoop-rush/data-contracts';
import type { UniverseTeamTimeline } from './types.ts';

export interface TimelineDecisionWeights {
  readonly currentAbility: number;
  readonly potential: number;
  readonly youthUpside: number;
  readonly veteranPenalty: number;
  readonly primeBonus: number;
  readonly youngPenalty: number;
  readonly contenderUrgency: number;
}

/**
 * One table for how every team timeline values a player. Roster need,
 * rotation preference, free-agent signing, and trade acquisition all read
 * their strategic bias from here instead of spelling out timeline branches.
 */
export const TIMELINE_DECISION_WEIGHTS: Readonly<Record<UniverseTeamTimeline, TimelineDecisionWeights>> = {
  'all-in-contender': {
    currentAbility: 0,
    potential: 0,
    youthUpside: 0,
    veteranPenalty: 0,
    primeBonus: 4,
    youngPenalty: 3,
    contenderUrgency: 8,
  },
  'playoff-hopeful': {
    currentAbility: 0,
    potential: 0,
    youthUpside: 0,
    veteranPenalty: 0,
    primeBonus: 4,
    youngPenalty: 3,
    contenderUrgency: 0,
  },
  'stuck-in-the-middle': {
    currentAbility: 0,
    potential: 0,
    youthUpside: 0,
    veteranPenalty: 0,
    primeBonus: 0,
    youngPenalty: 0,
    contenderUrgency: 0,
  },
  'soft-retool': {
    currentAbility: 0,
    potential: 0.45,
    youthUpside: 1.15,
    veteranPenalty: 1.4,
    primeBonus: 0,
    youngPenalty: 0,
    contenderUrgency: 0,
  },
  'full-tank': {
    currentAbility: 0,
    potential: 0.45,
    youthUpside: 1.15,
    veteranPenalty: 1.4,
    primeBonus: 0,
    youngPenalty: 0,
    contenderUrgency: 0,
  },
};

export function gmDecisionWeightsFor(personality: TradeGmPersonality): {
  readonly currentAbility: number;
  readonly winNowUrgency: number;
  readonly youthBonus: number;
  readonly analyticsSkillWeight: number;
  readonly analyticsYouthBonus: number;
} {
  switch (personality) {
    case 'win-now-desperate':
      return { currentAbility: 0.06, winNowUrgency: 6, youthBonus: 0, analyticsSkillWeight: 0, analyticsYouthBonus: 0 };
    case 'tank-commander':
      return { currentAbility: 0, winNowUrgency: 0, youthBonus: 4, analyticsSkillWeight: 0, analyticsYouthBonus: 0 };
    case 'analytics-lab':
      return { currentAbility: 0, winNowUrgency: 0, youthBonus: 0, analyticsSkillWeight: 0.02, analyticsYouthBonus: 2 };
    case 'chaos-gm':
    case 'balanced':
      return { currentAbility: 0, winNowUrgency: 0, youthBonus: 0, analyticsSkillWeight: 0, analyticsYouthBonus: 0 };
  }
}

export interface PlayerDecisionValueInput {
  readonly player: UniversePlayer;
  readonly skillFit: number;
  readonly positionalFit: number;
  readonly timeline: UniverseTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
  readonly acquisitionCost?: number;
  readonly risk?: number;
  readonly needUrgency?: number;
  readonly demandUrgency?: number;
}

/**
 * Common player utility: immediate contribution + future value + roster fit
 * + GM preference, less acquisition cost and risk. Exact legality stays in
 * the trade/roster rules; this only ranks legal options.
 */
export function playerDecisionValue(input: PlayerDecisionValueInput): number {
  const { player } = input;
  const overall = player.summaryRatings.overallRating;
  const timeline = TIMELINE_DECISION_WEIGHTS[input.timeline];
  const gm = gmDecisionWeightsFor(input.gmPersonality);
  const age = player.age;

  let score = input.skillFit * 0.72 + overall * 0.18 + input.positionalFit * 14;
  score += overall * timeline.currentAbility;
  score += overall * gm.currentAbility;
  score += Math.max(0, 27 - age) * timeline.youthUpside;
  score += Math.max(0, player.potentialOverall - overall) * timeline.potential;
  score -= Math.max(0, age - 28) * timeline.veteranPenalty;
  if (age >= 25 && age <= 33) score += timeline.primeBonus;
  if (age <= 20) score -= timeline.youngPenalty;
  if (input.gmPersonality === 'win-now-desperate' && age >= 26 && age <= 33) score += 3;
  if (input.gmPersonality === 'tank-commander' && age <= 24) score += gm.youthBonus;
  if (input.gmPersonality === 'analytics-lab') {
    score += (player.detailedRatings.threePoint + player.detailedRatings.perimeterDefense) * gm.analyticsSkillWeight;
    if (age <= 25) score += gm.analyticsYouthBonus;
  }
  score -= input.acquisitionCost ?? 0;
  score -= input.risk ?? 0;
  return score;
}

export function acquisitionDecisionValue(input: {
  readonly player: UniversePlayer;
  readonly roleFit: number;
  readonly timeline: UniverseTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
  readonly cost: number;
  readonly risk: number;
  readonly needUrgency?: number;
  readonly demandUrgency?: number;
}): { readonly total: number; readonly immediate: number; readonly cost: number; readonly risk: number } {
  const timeline = TIMELINE_DECISION_WEIGHTS[input.timeline];
  const gm = gmDecisionWeightsFor(input.gmPersonality);
  const immediate = input.player.summaryRatings.overallRating + input.roleFit * 0.35;
  let total = immediate;
  total += timeline.contenderUrgency;
  total += gm.winNowUrgency;
  total += input.demandUrgency ?? 0;
  total += input.needUrgency ?? 0;
  total -= input.cost;
  total -= input.risk;
  return { total, immediate, cost: input.cost, risk: input.risk };
}
