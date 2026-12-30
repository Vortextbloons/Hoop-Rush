import type { SimulationRatings, SimulationTendencies } from '@hoop-rush/data-contracts';
import type { PlayerProfileTrait, RatingKey, TendencyKey } from './player-profile-constants.ts';

export interface TraitContext {
  readonly ratings: Readonly<SimulationRatings>;
  readonly tendencies: Readonly<SimulationTendencies>;
  rating(key: RatingKey): number;
  tendency(key: TendencyKey): number;
}

export interface TraitRule {
  readonly label: string;
  readonly phrase: string;
  /** Keys whose strongest percentile sets the row's bar. */
  readonly signal: {
    readonly ratings?: readonly RatingKey[];
    readonly tendencies?: readonly TendencyKey[];
  };
  readonly test: (context: TraitContext) => boolean;
}

export const STRENGTH_RULES: readonly TraitRule[] = [
  {
    label: 'Perimeter pickpocket',
    phrase: 'steals',
    signal: { ratings: ['steal'], tendencies: ['stealAttemptRate'] },
    test: (c) =>
      c.rating('steal') >= 0.85 && c.tendency('stealAttemptRate') >= 0.65 && c.ratings.steal >= 72,
  },
  {
    label: 'Table-setting passer',
    phrase: 'passing',
    signal: { ratings: ['passing'] },
    test: (c) =>
      c.rating('passing') >= 0.85 && c.tendency('passRate') >= 0.55 && c.ratings.passing >= 75,
  },
  {
    label: 'Perimeter stopper',
    phrase: 'perimeter defense',
    signal: { ratings: ['perimeterDefense'] },
    test: (c) =>
      c.rating('perimeterDefense') >= 0.85 &&
      c.rating('defensiveIq') >= 0.6 &&
      c.ratings.perimeterDefense >= 70,
  },
  {
    label: 'Rim protector',
    phrase: 'rim protection',
    signal: { ratings: ['block', 'interiorDefense'] },
    test: (c) =>
      c.rating('block') >= 0.85 &&
      c.rating('interiorDefense') >= 0.75 &&
      c.ratings.block >= 70 &&
      c.ratings.interiorDefense >= 72,
  },
  {
    label: 'Owns the glass',
    phrase: 'rebounding',
    signal: { ratings: ['defensiveRebound', 'offensiveRebound'] },
    test: (c) =>
      (c.rating('defensiveRebound') >= 0.9 || c.rating('offensiveRebound') >= 0.9) &&
      (c.ratings.defensiveRebound >= 85 || c.ratings.offensiveRebound >= 80),
  },
  {
    label: 'Unlimited range',
    phrase: 'three-point range',
    signal: { ratings: ['threePoint'], tendencies: ['threePointRate'] },
    test: (c) =>
      c.rating('threePoint') >= 0.93 &&
      c.tendency('threePointRate') >= 0.75 &&
      c.ratings.threePoint >= 85,
  },
  {
    label: 'High-volume shooter',
    phrase: 'three-point volume',
    signal: { ratings: ['threePoint'], tendencies: ['threePointRate'] },
    test: (c) =>
      c.rating('threePoint') >= 0.85 &&
      c.tendency('threePointRate') >= 0.6 &&
      c.ratings.threePoint >= 70,
  },
  {
    label: 'Floor spacer',
    phrase: 'off-ball shooting',
    signal: { ratings: ['threePoint'], tendencies: ['threePointRate'] },
    test: (c) =>
      c.rating('threePoint') >= 0.7 &&
      c.tendency('threePointRate') >= 0.45 &&
      c.ratings.threePoint >= 63,
  },
  {
    label: 'Post scorer',
    phrase: 'post scoring',
    signal: { tendencies: ['postUpRate'], ratings: ['insideScoring'] },
    test: (c) =>
      c.tendency('postUpRate') >= 0.85 &&
      c.rating('insideScoring') >= 0.85 &&
      c.tendencies.postUpRate >= 7 &&
      c.ratings.insideScoring >= 70,
  },
  {
    label: 'Rim finisher',
    phrase: 'finishing inside',
    signal: { ratings: ['insideScoring'], tendencies: ['rimFrequency'] },
    test: (c) =>
      c.rating('insideScoring') >= 0.85 &&
      c.tendency('rimFrequency') >= 0.5 &&
      c.ratings.insideScoring >= 75,
  },
  {
    label: 'Downhill driver',
    phrase: 'driving',
    signal: { tendencies: ['driveRate'] },
    test: (c) =>
      c.tendency('driveRate') >= 0.85 &&
      c.tendency('rimFrequency') >= 0.5 &&
      c.tendencies.driveRate >= 15,
  },
  {
    label: 'Lives at the line',
    phrase: 'drawing fouls',
    signal: { tendencies: ['freeThrowRate'] },
    test: (c) =>
      c.tendency('freeThrowRate') >= 0.85 &&
      c.ratings.freeThrow >= 70 &&
      c.tendencies.freeThrowRate >= 25,
  },
  {
    label: 'High-usage engine',
    phrase: 'shot volume',
    signal: { tendencies: ['usageRate'] },
    test: (c) =>
      c.tendency('usageRate') >= 0.8 &&
      (c.rating('offensiveIq') >= 0.6 || c.tendency('shotRate') >= 0.9) &&
      c.tendencies.usageRate >= 22,
  },
  {
    label: 'Isolation scorer',
    phrase: 'isolation scoring',
    signal: { tendencies: ['isolationRate'] },
    test: (c) =>
      c.tendency('isolationRate') >= 0.85 &&
      c.tendency('shotRate') >= 0.6 &&
      c.tendencies.isolationRate >= 6,
  },
  {
    label: 'Transition weapon',
    phrase: 'open-floor play',
    signal: { tendencies: ['transitionRate'] },
    test: (c) => c.tendency('transitionRate') >= 0.9 && c.tendencies.transitionRate >= 12,
  },
  {
    label: 'Strong upper body',
    phrase: 'strength',
    signal: { ratings: ['strength'] },
    test: (c) => c.rating('strength') >= 0.9 && c.ratings.strength >= 70,
  },
  {
    label: 'Midrange maestro',
    phrase: 'midrange pull-ups',
    signal: { ratings: ['midrange'], tendencies: ['shortMidFrequency', 'longMidFrequency'] },
    test: (c) =>
      c.rating('midrange') >= 0.85 &&
      (c.tendency('shortMidFrequency') >= 0.5 || c.tendency('longMidFrequency') >= 0.5) &&
      c.ratings.midrange >= 70,
  },
  {
    label: 'Paint enforcer',
    phrase: 'interior deterrence',
    signal: { ratings: ['interiorDefense', 'strength'] },
    test: (c) =>
      c.rating('interiorDefense') >= 0.85 &&
      c.rating('strength') >= 0.8 &&
      c.ratings.interiorDefense >= 72 &&
      c.ratings.strength >= 65,
  },
  {
    label: 'Pick-and-roll maestro',
    phrase: 'pick-and-roll creation',
    signal: { tendencies: ['pickAndRollBallHandlerRate'] },
    test: (c) =>
      c.tendency('pickAndRollBallHandlerRate') >= 0.85 &&
      (c.rating('passing') >= 0.75 || c.rating('offensiveIq') >= 0.75) &&
      c.tendencies.pickAndRollBallHandlerRate >= 18,
  },
  {
    label: 'Off-ball cutter',
    phrase: 'off-ball cutting',
    signal: { tendencies: ['cutRate'], ratings: ['insideScoring'] },
    test: (c) =>
      c.tendency('cutRate') >= 0.85 &&
      c.rating('insideScoring') >= 0.75 &&
      c.tendencies.cutRate >= 8 &&
      c.ratings.insideScoring >= 70,
  },
  {
    label: 'Roll-man threat',
    phrase: 'roll-man finishing',
    signal: { tendencies: ['pickAndRollRollManRate'], ratings: ['insideScoring'] },
    test: (c) =>
      c.tendency('pickAndRollRollManRate') >= 0.85 &&
      c.rating('insideScoring') >= 0.75 &&
      c.tendencies.pickAndRollRollManRate >= 12 &&
      c.ratings.insideScoring >= 70,
  },
  {
    label: 'Explosive athlete',
    phrase: 'vertical athleticism',
    signal: { ratings: ['vertical', 'speed'] },
    test: (c) =>
      c.rating('vertical') >= 0.9 &&
      c.rating('speed') >= 0.75 &&
      c.ratings.vertical >= 75 &&
      c.ratings.speed >= 60,
  },
];

export const WEAKNESS_RULES: readonly TraitRule[] = [
  {
    label: 'No shooting range',
    phrase: 'shooting range',
    signal: { tendencies: ['threePointRate'] },
    test: (c) => c.tendency('threePointRate') <= 0.08,
  },
  {
    label: 'Shaky at the line',
    phrase: 'free-throw shooting',
    signal: { ratings: ['freeThrow'] },
    test: (c) => c.ratings.freeThrow <= 66 && c.tendency('freeThrowRate') >= 0.3,
  },
  {
    label: 'Turnover-prone',
    phrase: 'ball security',
    signal: { tendencies: ['turnoverRate'] },
    test: (c) => c.tendency('turnoverRate') >= 0.85 && c.tendencies.turnoverRate >= 15,
  },
  {
    label: 'Foul trouble',
    phrase: 'foul discipline',
    signal: { tendencies: ['foulRate'] },
    test: (c) => c.tendency('foulRate') >= 0.85 && c.tendencies.foulRate >= 9,
  },
  {
    label: 'Cannot guard the perimeter',
    phrase: 'foot speed on the perimeter',
    signal: { ratings: ['perimeterDefense'] },
    test: (c) => c.rating('perimeterDefense') <= 0.12 && c.ratings.perimeterDefense <= 62,
  },
  {
    label: 'Gets pushed off his spot',
    phrase: 'lower-body strength',
    signal: { ratings: ['strength'] },
    test: (c) => c.rating('strength') <= 0.15 && c.ratings.strength <= 48,
  },
  {
    label: 'Below-average jump shot',
    phrase: 'jump shooting',
    signal: { ratings: ['threePoint', 'midrange'] },
    test: (c) =>
      c.rating('threePoint') <= 0.45 &&
      c.rating('midrange') <= 0.45 &&
      c.ratings.threePoint <= 60 &&
      c.ratings.midrange <= 60,
  },
  {
    label: 'Passive on offense',
    phrase: 'scoring aggression',
    signal: { tendencies: ['usageRate'] },
    test: (c) => c.tendency('usageRate') <= 0.15 && c.tendencies.usageRate <= 16,
  },
  {
    label: 'Ignores the glass',
    phrase: 'the defensive glass',
    signal: { ratings: ['defensiveRebound'] },
    test: (c) => c.rating('defensiveRebound') <= 0.12 && c.ratings.defensiveRebound <= 50,
  },
  {
    label: 'Rarely blocks shots',
    phrase: 'shot blocking',
    signal: { ratings: ['block'] },
    test: (c) => c.rating('block') <= 0.12 && c.ratings.block <= 55,
  },
  {
    label: 'Tunnel vision',
    phrase: 'playmaking vision',
    signal: { ratings: ['passing'], tendencies: ['passRate'] },
    test: (c) =>
      c.rating('passing') <= 0.2 &&
      c.tendency('passRate') <= 0.25 &&
      c.tendency('usageRate') >= 0.5 &&
      c.ratings.passing <= 55,
  },
  {
    label: 'Interior liability',
    phrase: 'interior defense',
    signal: { ratings: ['interiorDefense'] },
    test: (c) => c.rating('interiorDefense') <= 0.15 && c.ratings.interiorDefense <= 50,
  },
  {
    label: 'Lacks burst',
    phrase: 'foot speed',
    signal: { ratings: ['speed'] },
    test: (c) => c.rating('speed') <= 0.12 && c.ratings.speed <= 55,
  },
  {
    label: 'Loose handle',
    phrase: 'ball handling',
    signal: { ratings: ['ballHandling'], tendencies: ['turnoverRate'] },
    test: (c) =>
      c.rating('ballHandling') <= 0.12 &&
      c.tendency('turnoverRate') >= 0.6 &&
      c.ratings.ballHandling <= 55,
  },
  {
    label: 'Struggles inside',
    phrase: 'finishing at the rim',
    signal: { ratings: ['insideScoring'] },
    test: (c) =>
      c.rating('insideScoring') <= 0.15 &&
      c.tendency('rimFrequency') >= 0.4 &&
      c.ratings.insideScoring <= 55,
  },
  {
    label: 'Misses rotations',
    phrase: 'defensive awareness',
    signal: { ratings: ['defensiveIq'] },
    test: (c) => c.rating('defensiveIq') <= 0.12 && c.ratings.defensiveIq <= 55,
  },
];

export const HABIT_RULES: readonly TraitRule[] = [
  {
    label: 'Gambles for steals',
    phrase: 'steal attempts',
    signal: { tendencies: ['stealAttemptRate'] },
    test: (c) => c.tendency('stealAttemptRate') >= 0.8,
  },
  {
    label: 'Chases blocks',
    phrase: 'block attempts',
    signal: { tendencies: ['blockAttemptRate'] },
    test: (c) => c.tendency('blockAttemptRate') >= 0.8,
  },
  {
    label: 'Crashes the glass',
    phrase: 'offensive rebounding',
    signal: { tendencies: ['crashOffensiveGlassRate'] },
    test: (c) => c.tendency('crashOffensiveGlassRate') >= 0.8,
  },
  {
    label: 'Picks up fouls',
    phrase: 'fouls',
    signal: { tendencies: ['foulRate'] },
    test: (c) => c.tendency('foulRate') >= 0.8,
  },
  {
    label: 'Runs in transition',
    phrase: 'transition',
    signal: { tendencies: ['transitionRate'] },
    test: (c) => c.tendency('transitionRate') >= 0.8,
  },
  {
    label: 'Posts up',
    phrase: 'post-ups',
    signal: { tendencies: ['postUpRate'] },
    test: (c) => c.tendency('postUpRate') >= 0.8,
  },
  {
    label: 'Lives in isolation',
    phrase: 'isolation',
    signal: { tendencies: ['isolationRate'] },
    test: (c) => c.tendency('isolationRate') >= 0.8,
  },
  {
    label: 'Spots up from deep',
    phrase: 'spot-ups',
    signal: { tendencies: ['spotUpRate'] },
    test: (c) => c.tendency('spotUpRate') >= 0.8,
  },
  {
    label: 'Cuts hard',
    phrase: 'cuts',
    signal: { tendencies: ['cutRate'] },
    test: (c) => c.tendency('cutRate') >= 0.8,
  },
  {
    label: 'Runs the pick-and-roll',
    phrase: 'pick-and-roll reps',
    signal: { tendencies: ['pickAndRollBallHandlerRate'] },
    test: (c) => c.tendency('pickAndRollBallHandlerRate') >= 0.8,
  },
];

/**
 * Weakness bars read backwards: a low percentile is the point, so the bar shows
 * the value's own standing rather than how far below average it falls.
 */
function traitOf(rule: TraitRule, context: TraitContext): PlayerProfileTrait {
  let signal = 0;
  for (const key of rule.signal.ratings ?? []) signal = Math.max(signal, context.rating(key));
  for (const key of rule.signal.tendencies ?? []) signal = Math.max(signal, context.tendency(key));
  return { label: rule.label, phrase: rule.phrase, percentile: signal };
}

export const MAX_STRENGTHS = 4;
export const MAX_WEAKNESSES = 3;
export const MAX_HABITS = 4;

export function traitsOf(
  rules: readonly TraitRule[],
  context: TraitContext,
  limit: number,
  reverse: boolean,
): PlayerProfileTrait[] {
  const matched = rules.filter((rule) => rule.test(context)).map((rule) => traitOf(rule, context));
  matched.sort((left, right) =>
    reverse ? left.percentile - right.percentile : right.percentile - left.percentile,
  );
  return matched.slice(0, limit);
}

export function allTraitsOf(
  rules: readonly TraitRule[],
  context: TraitContext,
): PlayerProfileTrait[] {
  return rules.filter((rule) => rule.test(context)).map((rule) => traitOf(rule, context));
}

export function summaryOf(
  strengths: readonly PlayerProfileTrait[],
  weaknesses: readonly PlayerProfileTrait[],
): string {
  if (strengths.length === 0 && weaknesses.length === 0) {
    return 'No standout strengths or weaknesses at this position.';
  }
  const parts: string[] = [];
  const good = strengths.map((trait) => trait.phrase);
  if (good.length > 0) parts.push(`Leans on ${joinPhrases(good)}.`);
  const bad = weaknesses.map((trait) => trait.phrase);
  if (bad.length > 0) parts.push(`Limited by ${joinPhrases(bad)}.`);
  return parts.join(' ');
}

function joinPhrases(phrases: readonly string[]): string {
  const [first, second, ...rest] = phrases;
  if (first === undefined) return '';
  if (second === undefined) return first;
  if (rest.length === 0) return `${first} and ${second}`;
  const last = phrases[phrases.length - 1] ?? second;
  return `${first}, ${second}${rest.length > 1 ? `, ${rest.slice(0, -1).join(', ')}` : ''}, and ${last}`;
}
