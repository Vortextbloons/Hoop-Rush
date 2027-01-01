import type {
  FranchiseId,
  UniversePlayer,
  UniversePlayerSeasonStats,
  UniverseRetirementRecord,
  UniverseState,
  UniverseTrainingFocus,
  UniverseTrainingIntensity,
  PlayerProgressionResult,
  ProgressionMentorship,
  ProgressionYearRow,
  Seed,
  SimulationAnchors,
  SimulationRatings,
  SimulationTendencies,
} from '@hoop-rush/data-contracts';
import type { ProgressionSkillFamily } from '@hoop-rush/data-contracts';
import {
  GROWTH_FAMILY_RATINGS,
  growthFamilyScores,
  progressionRoleOf,
  resolveCareerTrajectoryProfile,
  simulatePlayerProgression,
  type CareerTrajectoryProfile,
  type GrowthFamily,
} from '../../progression/index.ts';
import { trueShootingAttempts, trueShootingRate } from '../../basketball/statistics/metrics.ts';
import {
  currentAbilityForPlayer,
  evaluateUniverseOverall,
  leaguePerformanceContextOf,
  priorQualifyingSeasonsOf,
  rawSkillSummaryFor,
  type LeaguePerformanceContext,
} from '../overall.ts';
import { createRng } from '../../sim/rng.ts';
import { minutesBaselineOf } from '../../league/rotation.ts';
import { buildUniverseAwardsView, ensureUniverseAwardsLocks, universeRegularStatsRows } from '../awards.ts';
import { championshipPlayerIdsOf, foldUniverseCareerSeason, recordUniverseRetiredPlayer } from '../career-history.ts';
import { mergeUniverseStatsRows, universeRegularStatsStintRows } from '../stats-rows.ts';
import { buildUniverseDevelopmentStats, type UniverseDevelopmentImpactSnapshot } from '../development-history.ts';
import { buildUniverseLeagueImpact } from '../impact.ts';
import { ensureHealthForRoster } from './game-sim.ts';
import { UNIVERSE_FREE_AGENT_HEALTH_KEY } from '../roster.ts';
import { computeUniverseStandings } from '../projections.ts';
import { buildUniverseMoraleContext, evaluateUniverseMoraleWithContext, type PlayerMoraleAssessment } from '../morale.ts';
import { universeProgressionCareerSeed } from '../seeds.ts';
import { syncUniverseCoaching } from '../state.ts';
import { resolveUniverseSettings, universeGrowthScale } from '../universe-settings.ts';
import { coachabilityFor, workEthicGrowthMultiplier } from '../prospect-identity.ts';
import type { UniverseRuntimeHooks } from '../runtime-hooks.ts';
import { clamp, compareIds } from '../util.ts';
import { isRebuildRushProtectedPlayer } from '../variants/rebuild-rush/protection.ts';

const FOCUS_FAMILY: Readonly<Record<UniverseTrainingFocus, GrowthFamily>> = {
  shooting: 'shooting',
  defense: 'perimeterDefense',
  playmaking: 'playmaking',
  rebounding: 'rebounding',
  athleticism: 'athleticism',
  iq: 'playmaking',
};

/** Lab/experiment plans still speak in legacy families; map onto growth families at the boundary. */
function legacyFocusToGrowth(family: ProgressionSkillFamily | null | undefined): GrowthFamily | null {
  if (family === null || family === undefined) return null;
  switch (family) {
    case 'shooting':
      return 'shooting';
    case 'iq':
      return 'playmaking';
    case 'defense':
      return 'perimeterDefense';
    case 'athleticism':
      return 'athleticism';
    case 'rebounding':
      return 'rebounding';
  }
}

export interface UniverseTrainingModifiers {
  readonly growth: number;
  readonly decline: number;
  readonly focusFamily: GrowthFamily | null;
  readonly focusGrowth: number;
  readonly active: boolean;
}

/**
 * Growth/decline multipliers from the coaching plan. Standard intensity with
 * no focus/program/development player and no promise is exactly neutral, so
 * legacy seeded progression results are preserved unless the player invests
 * in a training lever. Heavy grows faster but wears harder; light grows
 * slower and recovers (decline dampened). Morale and broken promises only
 * move growth while a lever is active, except a broken promise always
 * suppresses growth. Fatigue itself stays owned by game-sim health.
 * `developmentMinutes` must be minutes actually played (0 for a player who
 * never appeared) — projections never earn development growth.
 */
export function universeTrainingModifiers(input: {
  readonly intensity: UniverseTrainingIntensity;
  readonly focusFamily: GrowthFamily | null;
  readonly offseasonProgram: UniverseState['coaching']['offseasonProgram'];
  readonly developmentFocus: boolean;
  readonly developmentMinutes: number;
  readonly assessment: PlayerMoraleAssessment | null;
}): UniverseTrainingModifiers {
  const { intensity, focusFamily } = input;
  const assessment = input.assessment;
  const broken = assessment?.brokenPromise === true;
  const active =
    intensity !== 'standard' ||
    focusFamily !== null ||
    (input.offseasonProgram !== undefined && input.offseasonProgram !== null) ||
    input.developmentFocus ||
    broken;
  if (!active) return { growth: 1, decline: 1, focusFamily: null, focusGrowth: 1, active: false };

  let growth = intensity === 'heavy' ? 1.25 : intensity === 'light' ? 0.75 : 1;
  let decline = intensity === 'heavy' ? 1.18 : intensity === 'light' ? 0.85 : 1;

  // Development reps only pay when the minutes are actually there; a
  // benched development focus creates tension instead of growth.
  if (input.developmentFocus) {
    growth *= input.developmentMinutes >= 10 ? 1.22 : 0.9;
  }

  // Morale / chemistry: happy, well-placed players absorb coaching better;
  // disgruntled or promise-burned players stall.
  let moraleFactor = 1;
  if (assessment !== null) {
    if (assessment.morale >= 70) moraleFactor = 1.05;
    else if (assessment.morale < 30) moraleFactor = 0.78;
    else if (assessment.morale < 45) moraleFactor = 0.88;
    if (broken) moraleFactor *= 0.8;
    if (input.offseasonProgram === 'chemistry') {
      moraleFactor = 1 + (moraleFactor - 1) * 0.5;
    }
  }
  growth *= moraleFactor;
  // Diminishing returns keep coaching levers meaningful without letting
  // stacked bonuses multiply into runaway development.
  if (growth > 1) growth = 1 + (growth - 1) * 0.75;
  growth = clamp(growth, 0.35, 1.5);

  let focusGrowth = 1;
  if (focusFamily !== null) focusGrowth = 1.22;
  if (input.offseasonProgram === 'skills') {
    // handled per-family in applyTrainingToRatings via focus-family check
    focusGrowth = Math.max(focusGrowth, 1.12);
  }
  if (input.offseasonProgram === 'recovery') decline *= 0.7;

  return { growth, decline, focusFamily, focusGrowth, active: true };
}

/**
 * Fractional extras (training, work ethic) on integer ratings: deterministic
 * seeded rounding keeps the expected value, so a +0.3 extra pays off roughly
 * 30% of seasons instead of rounding away to nothing every single year.
 */
function applyFractionalDelta(current: number, extra: number, seedKey: string): number {
  const exact = current + extra;
  const floor = Math.floor(exact);
  const fraction = exact - floor;
  if (fraction <= 0) return floor;
  return createRng(seedKey).next() < fraction ? floor + 1 : floor;
}

/**
 * Distribute family-level growth/decline deltas back onto individual ratings.
 * Every progression adjustment (training, identity, environment scaling) goes
 * through this one owner so fractional rounding stays deterministic and each
 * adjustment only has to describe its multipliers.
 */
function applyFamilyMultipliers(input: {
  readonly ratings: SimulationRatings;
  readonly familyDeltas: Readonly<Record<GrowthFamily, number>>;
  readonly seedKey: string;
  readonly growthTag: string;
  readonly declineTag?: string;
  readonly growthMultiplier: (family: GrowthFamily) => number;
  readonly declineMultiplier: (family: GrowthFamily) => number;
}): SimulationRatings {
  const next: Record<string, number> = { ...(input.ratings as Record<string, number>) };
  for (const family of Object.keys(GROWTH_FAMILY_RATINGS) as GrowthFamily[]) {
    const delta = input.familyDeltas[family];
    if (delta === 0) continue;
    const multiplier = delta > 0 ? input.growthMultiplier(family) : input.declineMultiplier(family);
    const extra = delta * (multiplier - 1);
    if (extra === 0) continue;
    const seedTag = delta > 0 ? input.growthTag : (input.declineTag ?? input.growthTag);
    for (const key of GROWTH_FAMILY_RATINGS[family]) {
      next[key] = clamp(applyFractionalDelta(next[key] ?? 0, extra, `${input.seedKey}:${seedTag}:${family}:${key}`), 0, 100);
    }
  }
  return next as SimulationRatings;
}

function applyTrainingToRatings(input: {
  readonly ratings: SimulationRatings;
  readonly familyDeltas: Readonly<Record<GrowthFamily, number>>;
  readonly modifiers: UniverseTrainingModifiers;
  readonly offseasonProgram: UniverseState['coaching']['offseasonProgram'];
  readonly developmentFocus: boolean;
  readonly developmentMinutes: number;
  readonly age: number;
  readonly seedKey: string;
}): SimulationRatings {
  const { modifiers } = input;
  if (!modifiers.active) return input.ratings;
  const extraFamilies: readonly GrowthFamily[] =
    input.offseasonProgram === 'skills'
      ? ['shooting', 'playmaking']
      : input.offseasonProgram === 'strength'
        ? ['athleticism', 'rebounding']
        : [];
  return applyFamilyMultipliers({
    ratings: input.ratings,
    familyDeltas: input.familyDeltas,
    seedKey: input.seedKey,
    growthTag: 'training',
    growthMultiplier: (family) =>
      modifiers.growth * (modifiers.focusFamily === family ? modifiers.focusGrowth : extraFamilies.includes(family) ? 1.25 : 1),
    declineMultiplier: () => modifiers.decline,
  });
}

/**
 * Prospect identity in development: work ethic scales realized growth
 * (gym work compounds; low-motor players stall), coachability gates how
 * much mentorship a player can absorb. Identity-free players are neutral,
 * preserving their seeded progression exactly.
 */
function applyIdentityToRatings(input: {
  readonly ratings: SimulationRatings;
  readonly familyDeltas: Readonly<Record<GrowthFamily, number>>;
  readonly identity: UniversePlayer['identity'];
  readonly seedKey: string;
}): SimulationRatings {
  const growth = workEthicGrowthMultiplier(input.identity);
  if (growth === 1) return input.ratings;
  const decline = clamp(2 - growth, 0.75, 1.25);
  return applyFamilyMultipliers({
    ratings: input.ratings,
    familyDeltas: input.familyDeltas,
    seedKey: input.seedKey,
    growthTag: 'identity',
    growthMultiplier: () => growth,
    declineMultiplier: () => decline,
  });
}

/**
 * Mentorship tier a player receives from `roster` (his own team, e.g. a
 * hypothetical post-trade roster). This is the one owner of the thresholds
 * progression pays out on, so trade previews can price the same
 * development environment without re-deriving the rule.
 */
export function universityMentorshipForRoster(roster: readonly UniversePlayer[], player: UniversePlayer): ProgressionMentorship {
  const teammates = roster.filter((entry) => entry.playerId !== player.playerId);
  if (teammates.some((entry) => entry.age >= 30 && entry.summaryRatings.overallRating >= 80 && minutesBaselineOf(entry) >= 24)) {
    // Uncoachable prospects cannot cash in elite mentorship.
    return coachabilityFor(player.identity) < 38 ? 'standard' : 'elite';
  }
  if (teammates.some((entry) => entry.age >= 27 && entry.summaryRatings.overallRating >= 75)) {
    return 'standard';
  }
  // Coach-favorite prospects earn standard mentorship from any older pro.
  if (player.identity?.traits.includes('coach-favorite') === true && teammates.some((entry) => entry.age >= 28)) {
    return 'standard';
  }
  return 'none';
}

/**
 * Young frontcourt-capable players grow into additional playable positions
 * (strength + size thresholds); positions were previously frozen for life.
 */
function evolvedPositionsFor(player: UniversePlayer, ratings: SimulationRatings): UniversePlayer['positions'] {
  const playable = new Set<string>(player.positions.playable);
  const height = player.heightInches ?? 0;
  if (player.age <= 24 && ratings.strength >= 72) {
    if (height >= 79 && (player.positions.primary === 'SF' || player.positions.primary === 'PF')) playable.add('PF');
    if (height >= 81 && (player.positions.primary === 'PF' || player.positions.primary === 'C')) playable.add('C');
    if (height >= 81 && player.positions.primary === 'SF') playable.add('C');
  }
  if (playable.size === player.positions.playable.length) return player.positions;
  const sorted = [...playable].sort() as UniversePlayer['positions']['playable'];
  return {
    primary: player.positions.primary,
    secondary: sorted.filter((pos) => pos !== player.positions.primary).slice(0, 4),
    playable: sorted,
  };
}

function mentorshipFor(state: UniverseState, player: UniversePlayer): ProgressionMentorship {
  return universityMentorshipForRoster(
    state.players.filter((entry) => entry.teamId === player.teamId),
    player,
  );
}

interface CpuTrainingPlan {
  readonly intensity: UniverseTrainingIntensity;
  readonly focusFamily: GrowthFamily | null;
  readonly developmentFocus: boolean;
  readonly offseasonProgram: UniverseState['coaching']['offseasonProgram'];
}

function cpuDevelopmentPlayerId(state: UniverseState, teamId: string): string | null {
  const candidate = [...state.players]
    .filter((entry) => entry.teamId === teamId && entry.age <= 24 && entry.potentialOverall - entry.summaryRatings.overallRating >= 2)
    .sort(
      (left, right) =>
        right.potentialOverall - right.summaryRatings.overallRating - (left.potentialOverall - left.summaryRatings.overallRating) ||
        right.potentialOverall - left.potentialOverall ||
        compareIds(left.playerId, right.playerId),
    )[0];
  return candidate?.playerId ?? null;
}

function aiTrainingPlanFor(state: UniverseState, teamId: string, player: UniversePlayer): CpuTrainingPlan {
  const team = state.teams.find((entry) => entry.teamId === teamId);
  const personality = team?.gmPersonality ?? 'balanced';
  const devId = cpuDevelopmentPlayerId(state, teamId);
  const developmentFocus = devId === player.playerId;
  if (personality === 'tank-commander') {
    return { intensity: 'standard', focusFamily: player.age <= 24 ? 'shooting' : null, developmentFocus, offseasonProgram: 'skills' };
  }
  if (personality === 'win-now-desperate') {
    return { intensity: 'heavy', focusFamily: null, developmentFocus: false, offseasonProgram: 'recovery' };
  }
  if (personality === 'analytics-lab') {
    return {
      intensity: 'standard',
      focusFamily: player.age <= 25 ? 'perimeterDefense' : 'shooting',
      developmentFocus,
      offseasonProgram: 'skills',
    };
  }
  if (personality === 'chaos-gm') {
    const rng = createRng(`${state.runSeed}:ai-train:${teamId}:${String(state.seasonYear)}`);
    const intensity = rng.pick(['light', 'standard', 'heavy'] as const);
    const offseasonProgram = rng.pick(['skills', 'strength', 'recovery', 'chemistry'] as const);
    return { intensity, focusFamily: null, developmentFocus, offseasonProgram };
  }
  return { intensity: 'standard', focusFamily: player.age <= 24 ? 'shooting' : null, developmentFocus, offseasonProgram: 'chemistry' };
}

/**
 * Prior-season performance signal for progression: true-shooting efficiency
 * and lineup impact versus role expectation, shrunk by sample reliability.
 * Deterministic and purely a function of already-recorded season stats, so
 * no-stats seeded paths (tests, first-season fixtures) stay neutral.
 */
export interface UniversePerformanceContext {
  readonly efficiencyTerm: number;
  readonly earnedRole: boolean;
  readonly gamesPlayed: number;
}

export function universePerformanceContextOf(input: {
  readonly stats: UniversePlayerSeasonStats | undefined;
  readonly impactIndex: number | undefined;
  readonly baselineMinutes: number;
  readonly trueShootingBaseline?: number;
}): UniversePerformanceContext {
  const { stats } = input;
  if (stats === undefined || stats.gamesPlayed <= 0) {
    return { efficiencyTerm: 0, earnedRole: false, gamesPlayed: 0 };
  }
  const minutesPerGame = stats.seconds / 60 / stats.gamesPlayed;
  const ts = trueShootingRate(stats.points, stats.fga, stats.fta) ?? 0;
  const baseline = input.trueShootingBaseline ?? 0.555;
  const reliability = clamp(Math.min(stats.gamesPlayed / 40, 1) * Math.min(1, stats.fga / 200 + 0.25), 0, 1);
  // Relative to the league's own efficiency environment rather than a fixed
  // 55.5% benchmark; the upper band extends far enough to reward elite 63-65%
  // seasons instead of flattening everything above ~62.5%.
  const tsTerm = clamp((ts - baseline) / 0.08, -1, 1);
  const impactTerm = input.impactIndex === undefined ? 0 : clamp(input.impactIndex / 7, -1, 1);
  const efficiencyTerm = clamp((0.55 * tsTerm + 0.45 * impactTerm) * reliability, -1, 1);
  return {
    efficiencyTerm,
    earnedRole: stats.gamesPlayed >= 20 && minutesPerGame - input.baselineMinutes >= 4,
    gamesPlayed: stats.gamesPlayed,
  };
}

function leagueTrueShootingBaselineOf(rows: readonly UniversePlayerSeasonStats[]): number {
  let points = 0;
  let tsa = 0;
  for (const row of rows) {
    if (row.gamesPlayed < 10) continue;
    points += row.points;
    tsa += trueShootingAttempts(row.fga, row.fta);
  }
  if (tsa <= 0) return 0.555;
  return clamp(points / (2 * tsa), 0.5, 0.62);
}

/** Seeded pick of 2–3 signature skills from the player's strongest-rated pool. */
function signatureSkillKeys(ratings: SimulationRatings, rng: ReturnType<typeof createRng>, count = 3): string[] {
  const record = ratings as unknown as Record<string, number>;
  const pool = Object.keys(record)
    .sort((a, b) => (record[b] ?? 0) - (record[a] ?? 0))
    .slice(0, 7);
  const bag = [...pool];
  const picked: string[] = [];
  while (picked.length < count && bag.length > 0) {
    picked.push(bag.splice(rng.nextInt(0, bag.length - 1), 1)[0]!);
  }
  return picked;
}

/**
 * Controlled-chaos season shift applied on top of baseline progression so
 * leagues experience genuine breakout leaps, sophomore slumps, aging cliffs,
 * and rare late-career bounces without destroying determinism. Breakouts,
 * slumps, and renaissances are *targeted* at 2–3 signature skills instead
 * of a flat shift across every rating; the broad veteran slide stays broad
 * (aging is systemic) but cliffs spare non-signature skills half damage.
 * Prior-season efficiency/earned role nudges the odds so breakouts are
 * partly played into rather than purely rolled.
 */
function controlledChaosRatingShift(input: {
  readonly state: UniverseState;
  readonly seasonIndex: number;
  readonly player: UniversePlayer;
  readonly ratings: SimulationRatings;
  readonly minutesPerGame: number;
  readonly overall: number;
  readonly performance?: UniversePerformanceContext;
}): { ratings: SimulationRatings; deltaApplied: number } {
  const rng = createRng(
    `${universeProgressionCareerSeed(input.state.runSeed, input.player.playerId)}:hs-chaos:${String(input.seasonIndex)}`,
  );
  const { player, minutesPerGame } = input;
  const age = player.age + 1;
  const workEthic = player.identity?.workEthicScore ?? 60;
  const efficiencyTerm = input.performance?.efficiencyTerm ?? 0;
  let shift = 0;
  let targeted = false;
  let cliff = false;

  if (age <= 25 && minutesPerGame >= 12) {
    let breakoutChance = 0.045;
    if (player.trajectory === 'Prodigy') breakoutChance += 0.05;
    else if (player.trajectory === 'Boom-or-Bust') breakoutChance += 0.055;
    else if (player.trajectory === 'Late Bloomer' && age >= 22) breakoutChance += 0.05;
    if (workEthic >= 75) breakoutChance += 0.03;
    if (player.identity?.traits.includes('early-bloomer') === true) breakoutChance += 0.03;
    if (minutesPerGame >= 26) breakoutChance += 0.025;
    if (efficiencyTerm > 0) breakoutChance += 0.04 * efficiencyTerm;
    else breakoutChance *= 1 + efficiencyTerm * 0.5;
    if (input.performance?.earnedRole === true) breakoutChance += 0.02;
    breakoutChance = clamp(breakoutChance, 0.005, 0.4);
    let slumpChance = player.trajectory === 'Boom-or-Bust' ? 0.065 : workEthic < 42 ? 0.06 : 0.025;
    if (efficiencyTerm < 0) slumpChance += 0.045 * -efficiencyTerm;
    const roll = rng.next();
    if (roll < breakoutChance) {
      shift = rng.nextInt(3, 6);
      targeted = true;
    } else if (roll < breakoutChance + slumpChance) {
      shift = -rng.nextInt(2, 5);
      targeted = true;
    }
  } else if (age >= 27 && age <= 31 && player.summaryRatings.overallRating < 84) {
    // Mid-career maintenance: role players losing minutes or efficiency
    // slide a point (targeted at signature skills) instead of camping in
    // the low-80s until the 32+ aging cliff below.
    const losingRole = minutesPerGame < 20 || efficiencyTerm < -0.2;
    if (losingRole && rng.next() < (minutesPerGame < 14 ? 0.55 : 0.4)) {
      shift = -1;
      targeted = true;
    }
  } else if (age >= 32) {
    // Realistic mid-30s aging slide + occasional cliff year; Ageless Ironmen
    // resist the worst of it, low durability / bigs feel it sooner.
    const isIronman = player.trajectory === 'Ageless Ironman' || player.identity?.traits.includes('iron-man') === true;
    const isBig = player.positions.primary === 'C' || player.positions.primary === 'PF';
    const baseSlide = age >= 37 ? 2.6 : age >= 35 ? 1.8 : age >= 33 ? 1.1 : 0.5;
    const durabilityFactor = player.durability.rating < 60 ? 1.35 : 1;
    // Father Time hits hardest for explosive athletes with heavy mileage:
    // tracked minutes from development history plus veteran age.
    const athleticismAvg = (player.detailedRatings.speed + player.detailedRatings.vertical) / 2;
    const isExplosive = athleticismAvg >= player.summaryRatings.overallRating + 4;
    const trackedMinutes = (player.developmentHistory ?? []).reduce(
      (sum, entry) => sum + (entry.stats ? entry.stats.gamesPlayed * entry.stats.minutesPerGame : 0),
      0,
    );
    const mileageHigh = trackedMinutes >= 9000 || age >= 36;
    const mileageFactor = 1 + (isExplosive ? 0.35 : 0) + (mileageHigh ? 0.4 : 0);
    const scaledSlide = baseSlide * durabilityFactor * mileageFactor * (isIronman ? 0.45 : isBig ? 1.15 : 1);
    const cliffChance = Math.min(
      0.45,
      (age >= 36 ? 0.24 : age >= 34 ? 0.14 : 0.07) *
        (isIronman ? 0.4 : 1) *
        durabilityFactor *
        (1 + (isExplosive ? 0.4 : 0) + (mileageHigh ? 0.5 : 0)),
    );
    const renaissanceChance = age <= 34 ? 0.03 : 0.015;
    const roll = rng.next();
    if (roll < cliffChance) {
      shift = isExplosive && mileageHigh ? -rng.nextInt(4, 7) : -rng.nextInt(3, 6);
      cliff = true;
    } else if (roll < cliffChance + renaissanceChance) {
      shift = rng.nextInt(1, 2);
      targeted = true;
    } else {
      shift = -Math.round(scaledSlide * (0.6 + rng.next() * 0.8));
      if (efficiencyTerm < -0.3) shift -= 1;
    }
  }

  if (shift === 0) return { ratings: input.ratings, deltaApplied: 0 };
  const next: Record<string, number> = { ...(input.ratings as Record<string, number>) };
  const signature = targeted || cliff ? new Set(signatureSkillKeys(input.ratings, rng)) : null;
  for (const key of Object.keys(next)) {
    const isAthletic =
      key === 'speed' ||
      key === 'vertical' ||
      key === 'strength' ||
      key === 'lateralQuickness' ||
      key === 'acceleration' ||
      key === 'drivingDunk';
    const isIq =
      key === 'offensiveIq' ||
      key === 'defensiveIq' ||
      key === 'passing' ||
      key === 'courtVision' ||
      key === 'shotSelection' ||
      key === 'passAccuracy' ||
      key === 'helpDefense';
    const isSkillTouch = key === 'catchAndShootThree' || key === 'cornerThree' || key === 'freeThrow' || key === 'threePoint';
    let weight = shift < 0 && age >= 32 ? (isAthletic ? 1.35 : isIq ? 0.45 : isSkillTouch ? 0.7 : 0.9) : 1;
    if (targeted) {
      weight = signature?.has(key) === true ? 1 : 0;
    } else if (cliff && signature !== null && !signature.has(key) && !isAthletic) {
      weight *= 0.5;
    }
    if (weight === 0) continue;
    next[key] = clamp(Math.round((next[key] ?? 0) + shift * weight), 20, 99);
  }
  return { ratings: next as SimulationRatings, deltaApplied: shift };
}

/**
 * 2K-style living potential: before peak start, a player behind the pace
 * needed to reach his ceiling by his peak age gets marked down toward his
 * current overall (buried/injured prospects lose ceiling), while hitting
 * the ceiling early can nudge it up. During the peak plateau potential
 * converges to overall; after peak end it reflects the historical peak.
 */
function dynamicPotentialAfterSeason(input: {
  readonly runSeed: UniverseState['runSeed'];
  readonly seasonYear: number;
  readonly player: UniversePlayer;
  readonly profile: CareerTrajectoryProfile;
  readonly previousOverall: number;
  readonly finalOverall: number;
  readonly nextAge: number;
  readonly resultPotentialOverall: number;
  readonly resultPeakOverall: number;
  /** True when this offseason's controlled-chaos roll was a targeted breakout. */
  readonly breakoutSeason?: boolean;
  /** Minutes actually played last season (ceiling-shatter gate). */
  readonly actualMpg?: number | null;
  /** Lineup-impact index for the season just played (ceiling-shatter gate). */
  readonly impactIndex?: number | null;
  /** Strong true-shooting efficiency fallback when no impact read exists. */
  readonly strongEfficiency?: boolean;
}): number {
  const { player, profile } = input;
  let potential = Math.max(input.resultPotentialOverall, input.finalOverall);
  if (input.nextAge < profile.peakStartAge) {
    const roomBefore = Math.max(0, player.potentialOverall - input.previousOverall);
    const yearsToPeak = Math.max(1, profile.peakStartAge - player.age);
    const paceNeeded = roomBefore / yearsToPeak;
    const gained = Math.max(0, input.finalOverall - input.previousOverall);
    const shortfall = Math.max(0, paceNeeded - gained);
    potential = clamp(potential - shortfall * 0.6, input.finalOverall, 99);
    // Already exceeded the seeded ceiling (chaos/noise): rarely extend it a
    // little further so the new level sticks instead of snapping back.
    if (input.finalOverall > player.potentialOverall && roomBefore > 0) {
      const roll = createRng(`${input.runSeed}:hs-potential-boom:${String(input.seasonYear)}:${player.playerId}`).next();
      potential = clamp(potential + (roll < 0.08 ? 2 : roll < 0.3 ? 1 : 0), input.finalOverall, 99);
    }
    // Star-density tail: a lottery-grade prospect (86+ ceiling) who is
    // tracking his ceiling and just had a breakout summer can earn a small
    // seeded ceiling extension (+1/+2), so long saves keep minting the
    // ~90+ superstars that catalog Year 1 starts with. Generation curves
    // are unchanged; the extension must be re-earned near the new ceiling
    // each season and never stacks with the exceeded-ceiling branch above.
    if (
      input.breakoutSeason === true &&
      input.finalOverall <= player.potentialOverall &&
      player.potentialOverall >= 86 &&
      input.finalOverall >= player.potentialOverall - 2
    ) {
      const roll = createRng(`${input.runSeed}:hs-potential-tail:${String(input.seasonYear)}:${player.playerId}`).next();
      potential = clamp(potential + (roll < 0.18 ? 2 : roll < 0.5 ? 1 : 0), input.finalOverall, 99);
    }
    // Ceiling shatter: a young player (≤24) on a mid-tier ceiling (76–86)
    // who just earned real minutes, produced strong lineup impact (or
    // strong shooting efficiency), and had a breakout summer can jump
    // +4 to +6 ceiling — the Butler/Brunson late bloomer who was never
    // projected as a 90+ star at 19. Seeded roll on top of the
    // already-rare conjunction of gates.
    if (
      input.breakoutSeason === true &&
      input.nextAge <= 24 &&
      player.potentialOverall >= 76 &&
      player.potentialOverall <= 86 &&
      (input.actualMpg ?? 0) >= 12 &&
      ((input.impactIndex ?? -99) >= 3.5 || input.strongEfficiency === true)
    ) {
      const shatterRng = createRng(`${input.runSeed}:hs-ceiling-shatter:${String(input.seasonYear)}:${player.playerId}`);
      if (shatterRng.next() < 0.25) {
        potential = clamp(potential + 4 + shatterRng.nextInt(0, 2), input.finalOverall, 99);
      }
    }
  } else if (input.nextAge < profile.peakEndAge) {
    const roomNow = Math.max(0, potential - input.finalOverall);
    potential = input.finalOverall + roomNow * 0.65;
  } else {
    potential = Math.max(input.finalOverall, input.resultPeakOverall);
  }
  return Math.round(clamp(potential, input.finalOverall, 99));
}

interface LeagueTalentThermostat {
  readonly meanOverall: number;
  readonly elite85Share: number;
  readonly elite90Count: number;
  readonly growthScale: number;
}

/**
 * Soft league-wide talent thermostat: when incoming cohorts and slow
 * veteran decline drift the league mean / elite share upward, next
 * offseason's young growth is gently tightened (and loosened when the
 * league runs thin), keeping 85+ genuinely rare over long saves.
 */
function leagueTalentThermostat(players: readonly UniversePlayer[]): LeagueTalentThermostat {
  if (players.length === 0) {
    return { meanOverall: 0, elite85Share: 0, elite90Count: 0, growthScale: 1 };
  }
  let total = 0;
  let elite85 = 0;
  let elite90 = 0;
  for (const player of players) {
    const overall = player.summaryRatings.overallRating;
    total += overall;
    if (overall >= 85) elite85 += 1;
    if (overall >= 90) elite90 += 1;
  }
  const meanOverall = total / players.length;
  const elite85Share = elite85 / players.length;
  const growthScale =
    meanOverall >= 80 || elite85Share >= 0.18
      ? 0.85
      : meanOverall >= 78 || elite85Share >= 0.14
        ? 0.92
        : meanOverall <= 73 && elite85Share <= 0.06
          ? 1.05
          : 1;
  return {
    meanOverall: Math.round(meanOverall * 10) / 10,
    elite85Share: Math.round(elite85Share * 1000) / 1000,
    elite90Count: elite90,
    growthScale,
  };
}

/**
 * Post-learning league talent thermostat: runs AFTER all per-player
 * progression + ability-anchor learning for the season. When the rostered
 * league's elite density exceeds Year-1-catalog rails (~26.5% at 80+ OVR,
 * ~3.4% at 90+), every rating compresses toward its league mean by the
 * smallest factor that restores the rails — so 80+/90+ populations stay
 * scarce the way a real 30-team league's are, instead of compounding
 * upward year over year. Downward-only; thin leagues are untouched (the
 * growth-scale thermostat above handles loosening).
 */
const TALENT_THERMOSTAT_80_SHARE = 0.265;
const TALENT_THERMOSTAT_90_SHARE = 0.034;

function applyLeagueTalentThermostat(players: readonly UniversePlayer[]): void {
  if (players.length === 0) return;
  const overalls = players.map((p) => p.summaryRatings.overallRating);
  const mean = overalls.reduce((a, b) => a + b, 0) / overalls.length;
  // Pivot at the catalog-era league mean (~74), NOT the current mean: once
  // the mean itself drifts to ~80, compressing around it can never restore
  // the rails (half the league sits above 80 by construction). Anchoring
  // to a fixed pivot lets the search reach the targets at any drift level.
  const pivot = Math.min(mean, 74);
  const meetsRails = (k: number): boolean => {
    let n80 = 0;
    let n90 = 0;
    for (const ovr of overalls) {
      const scaled = pivot + (ovr - pivot) * k;
      if (scaled >= 80) n80 += 1;
      if (scaled >= 90) n90 += 1;
    }
    return n80 / players.length <= TALENT_THERMOSTAT_80_SHARE && n90 / players.length <= TALENT_THERMOSTAT_90_SHARE;
  };
  if (meetsRails(1)) return;
  let lo = 0.3;
  let hi = 1;
  for (let iter = 0; iter < 28; iter += 1) {
    const mid = (lo + hi) / 2;
    if (meetsRails(mid)) hi = mid;
    else lo = mid;
  }
  const k = hi;
  if (k >= 0.999) return;
  // Detail ratings scale around each key's own league mean; the summary
  // overall scales around the fixed pivot so it matches meetsRails above.
  const keys = Object.keys(players[0]!.detailedRatings) as (keyof UniversePlayer['detailedRatings'])[];
  const keyMeans = new Map<string, number>();
  for (const key of keys) {
    keyMeans.set(key, players.reduce((sum, p) => sum + (p.detailedRatings[key] as number), 0) / players.length);
  }
  const offMean = players.reduce((s, p) => s + p.summaryRatings.offenseRating, 0) / players.length;
  const defMean = players.reduce((s, p) => s + p.summaryRatings.defenseRating, 0) / players.length;
  const scaleToward = (value: number, center: number): number => clamp(Math.round(center + (value - center) * k), 0, 100);
  for (const player of players) {
    const scaled: Record<string, number> = {};
    for (const key of keys) {
      scaled[key] = scaleToward(player.detailedRatings[key] as number, keyMeans.get(key) ?? 0);
    }
    player.detailedRatings = scaled as UniversePlayer['detailedRatings'];
    player.summaryRatings = {
      overallRating: scaleToward(player.summaryRatings.overallRating, pivot),
      offenseRating: scaleToward(player.summaryRatings.offenseRating, offMean),
      defenseRating: scaleToward(player.summaryRatings.defenseRating, defMean),
    };
  }
}

/** Scales positive family growth (touch squeeze, wrong environment, lost
 * summer, thermostat) with the same fractional rounding as training.
 * `declineScale` is separate on purpose and stays 1: the run-rule growth
 * slider scopes to positive development only, so cranking it up speeds
 * breakouts without pulling veteran cliffs or retirements forward. At the
 * neutral setting both scales are 1 and seeded progression is untouched. */
function applyGrowthScaleToRatings(input: {
  readonly ratings: SimulationRatings;
  readonly familyDeltas: Readonly<Record<GrowthFamily, number>>;
  readonly scale: number;
  readonly declineScale?: number;
  readonly seedKey: string;
}): SimulationRatings {
  const declineScale = input.declineScale ?? 1;
  if (input.scale === 1 && declineScale === 1) return input.ratings;
  return applyFamilyMultipliers({
    ratings: input.ratings,
    familyDeltas: input.familyDeltas,
    seedKey: input.seedKey,
    growthTag: 'growthscale',
    declineTag: 'growthdecline',
    growthMultiplier: () => input.scale,
    declineMultiplier: () => declineScale,
  });
}

/**
 * Training-focus tendency nudges: ratings work without a matching shot-diet
 * change is invisible in the box score, so a focus also leans the player's
 * tendencies toward the trained skill (shooting focus raises 3PA/spot-up
 * diet, playmaking focus raises creation load, etc.), scaled by real reps.
 */
function applyFocusTendencies(input: {
  readonly tendencies: SimulationTendencies;
  readonly modifiers: UniverseTrainingModifiers;
  readonly developmentFocus: boolean;
  readonly developmentMinutes: number;
  readonly age: number;
}): SimulationTendencies {
  const { modifiers } = input;
  if (!modifiers.active && !input.developmentFocus) return input.tendencies;
  const scale = input.developmentMinutes >= 10 ? 1 : 0.35;
  const changes: Partial<Record<keyof SimulationTendencies, number>> = {};
  const add = (key: keyof SimulationTendencies, amount: number): void => {
    changes[key] = (changes[key] ?? 0) + amount * scale;
  };
  switch (modifiers.focusFamily) {
    case 'shooting':
      add('threePointRate', 0.9);
      add('spotUpRate', 0.7);
      add('cornerThreeFrequency', 0.3);
      add('aboveBreakThreeFrequency', 0.4);
      break;
    case 'playmaking':
      add('usageRate', 0.7);
      add('isolationRate', 0.6);
      add('pickAndRollBallHandlerRate', 0.7);
      add('passRate', 0.5);
      break;
    case 'perimeterDefense':
      add('stealAttemptRate', 0.5);
      add('foulRate', -0.2);
      break;
    case 'rimProtection':
      add('blockAttemptRate', 0.5);
      break;
    case 'athleticism':
      add('transitionRate', 0.5);
      add('driveRate', 0.5);
      break;
    case 'rebounding':
      add('crashOffensiveGlassRate', 0.6);
      break;
    case null:
      break;
  }
  // Development reps with real minutes expand the young player's role.
  if (input.developmentFocus && input.developmentMinutes >= 10 && input.age < 30) {
    add('usageRate', 0.6);
    add('shotRate', 0.5);
  }
  if (Object.keys(changes).length === 0) return input.tendencies;
  const next: Record<string, number> = { ...(input.tendencies as unknown as Record<string, number>) };
  for (const [key, amount] of Object.entries(changes)) {
    next[key] = clamp((next[key] ?? 0) + amount, 0, 100);
  }
  // Keep the shot-zone budget: renormalize zone frequencies to their prior sum.
  const zoneKeys = ['rimFrequency', 'shortMidFrequency', 'longMidFrequency', 'cornerThreeFrequency', 'aboveBreakThreeFrequency'];
  const beforeSum = zoneKeys.reduce((sum, key) => sum + (input.tendencies[key as keyof SimulationTendencies] ?? 0), 0);
  const afterSum = zoneKeys.reduce((sum, key) => sum + (next[key] ?? 0), 0);
  if (beforeSum > 0 && afterSum > 0 && Math.abs(afterSum - beforeSum) > 0.01) {
    for (const key of zoneKeys) next[key] = clamp((next[key] ?? 0) * (beforeSum / afterSum), 0, 100);
  }
  return next as unknown as SimulationTendencies;
}

/** Rating-implied shooting expectations used to thaw imported anchors toward current profile. */
function ratingImpliedTargets(ratings: SimulationRatings, tendencies: SimulationTendencies) {
  const exp3P = clamp(0.355 + (ratings.threePoint - 75) * 0.0045, 0.22, 0.46);
  const exp2P = clamp(0.52 + ((ratings.insideScoring + ratings.closeShot + ratings.midrange) / 3 - 75) * 0.004, 0.36, 0.64);
  const expFT = clamp(0.75 + (ratings.freeThrow - 75) * 0.008, 0.45, 0.97);
  let target3paRate = clamp(0.65 * 0.36 + 0.35 * (tendencies.threePointRate / 100), 0, 0.6);
  // Unlock: a developed jumper with real 3PT diet is no longer locked at ~0.
  if (ratings.threePoint >= 78 && tendencies.threePointRate >= 38) target3paRate = Math.max(target3paRate, 0.2);
  const tendencyFga36 = clamp(tendencies.shotRate * 0.36 * 0.65 + tendencies.usageRate * 0.5 * 0.35, 0.5, 30);
  return {
    exp3P,
    exp2P,
    expFT,
    expFG: target3paRate * exp3P + (1 - target3paRate) * exp2P,
    target3paRate,
    tendencyFga36,
    targetFtaRate: clamp(tendencies.freeThrowRate / 100, 0.04, 0.55),
  };
}

function blendAnchor(prior: number, actual: number | null, target: number, wActual: number, wTarget: number): number {
  const a = actual === null ? 0 : wActual;
  return prior * (1 - a - wTarget) + (actual ?? prior) * a + target * wTarget;
}

/**
 * Thaw a player's imported anchors toward (a) the season just played and
 * (b) what his current ratings/tendencies imply. Season 1 is untouched
 * (no thaw runs before a season is played); with ~0.4–0.45 rating weight
 * plus actuals, the frozen deviations shrink geometrically and imported
 * stars converge to the same physics as generated rookies by ~Year 3–4.
 * Anchorless (synthetic) players stay anchorless.
 */
function thawedAnchorsFor(input: {
  readonly anchors: UniversePlayer['anchors'];
  readonly reconstructed: UniversePlayer['reconstructedThreePoint'];
  readonly ratings: SimulationRatings;
  readonly tendencies: SimulationTendencies;
  readonly stats: UniversePlayerSeasonStats | undefined;
  readonly newBaselineMpg: number;
}): { readonly anchors: SimulationAnchors | undefined; readonly reconstructed: UniversePlayer['reconstructedThreePoint'] } {
  const prior = input.anchors;
  if (prior === undefined) return { anchors: undefined, reconstructed: input.reconstructed };
  const { ratings, tendencies, stats } = input;
  const targets = ratingImpliedTargets(ratings, tendencies);
  const played = stats !== undefined && stats.gamesPlayed > 0 ? stats : undefined;
  const mpgA = played === undefined ? null : played.seconds / 60 / played.gamesPlayed;
  const wA = played === undefined ? 0 : played.gamesPlayed >= 30 ? 0.45 : played.gamesPlayed >= 10 ? 0.3 : 0.15;
  const fgA = played !== undefined && played.fga >= 100 ? played.fgm / played.fga : null;
  const tpA = played !== undefined && played.tpa >= 40 ? played.tpm / played.tpa : null;
  const ftA = played !== undefined && played.fta >= 30 ? played.ftm / played.fta : null;
  const tpaRateA = played !== undefined && played.fga >= 100 ? played.tpa / played.fga : null;
  const ftaRateA = played !== undefined && played.fga >= 100 ? played.fta / played.fga : null;
  const fgaPerGA = played === undefined ? null : played.fga / played.gamesPlayed;
  const perGameAt = (value: number): number | null => {
    if (played === undefined || mpgA === null || mpgA <= 0) return null;
    const ratio = clamp(input.newBaselineMpg / mpgA, 0.5, 1.8);
    return (value / played.gamesPlayed) * ratio;
  };
  const threePointPct =
    prior.threePointPct === null
      ? ratings.threePoint >= 70 && tendencies.threePointRate >= 28
        ? blendAnchor(targets.exp3P, tpA, targets.exp3P, wA, 0.4)
        : tpA === null
          ? null
          : blendAnchor(targets.exp3P, tpA, targets.exp3P, wA, 0.4)
      : clamp(blendAnchor(prior.threePointPct, tpA, targets.exp3P, wA, 0.4), 0, 1);
  const anchors: SimulationAnchors = {
    ...prior,
    gamesPlayed: played === undefined ? prior.gamesPlayed : played.gamesPlayed,
    minutesPerGame: clamp(input.newBaselineMpg, 0, 48),
    pointsPerGame: perGameAt(played?.points ?? 0) === null ? prior.pointsPerGame : (perGameAt(played!.points) ?? prior.pointsPerGame),
    fieldGoalAttemptsPerGame: clamp(
      blendAnchor(
        prior.fieldGoalAttemptsPerGame ?? prior.pointsPerGame * 2,
        fgaPerGA,
        (targets.tendencyFga36 * input.newBaselineMpg) / 36,
        wA + 0.05,
        0.3,
      ),
      0,
      60,
    ),
    reboundsPerGame:
      perGameAt(played?.rebounds ?? 0) === null ? prior.reboundsPerGame : (perGameAt(played!.rebounds) ?? prior.reboundsPerGame),
    offensiveReboundsPerGame:
      perGameAt(played?.offRebounds ?? 0) === null
        ? prior.offensiveReboundsPerGame
        : (perGameAt(played!.offRebounds) ?? prior.offensiveReboundsPerGame),
    defensiveReboundsPerGame:
      perGameAt(played?.rebounds ?? 0) === null
        ? prior.defensiveReboundsPerGame
        : clamp(
            ((played!.rebounds - played!.offRebounds) / played!.gamesPlayed) *
              clamp(input.newBaselineMpg / Math.max(1, mpgA ?? 1), 0.5, 1.8),
            0,
            30,
          ),
    assistsPerGame: perGameAt(played?.assists ?? 0) === null ? prior.assistsPerGame : (perGameAt(played!.assists) ?? prior.assistsPerGame),
    stealsPerGame: perGameAt(played?.steals ?? 0) === null ? prior.stealsPerGame : (perGameAt(played!.steals) ?? prior.stealsPerGame),
    blocksPerGame: perGameAt(played?.blocks ?? 0) === null ? prior.blocksPerGame : (perGameAt(played!.blocks) ?? prior.blocksPerGame),
    turnoversPerGame:
      perGameAt(played?.turnovers ?? 0) === null ? prior.turnoversPerGame : (perGameAt(played!.turnovers) ?? prior.turnoversPerGame),
    fieldGoalPct: clamp(blendAnchor(prior.fieldGoalPct, fgA, targets.expFG, wA, 0.4), 0, 1),
    threePointPct: threePointPct === null ? null : clamp(threePointPct, 0, 1),
    freeThrowPct: clamp(blendAnchor(prior.freeThrowPct, ftA, targets.expFT, wA, 0.4), 0, 1),
    threePointAttemptRate: clamp(
      blendAnchor(prior.threePointAttemptRate ?? targets.target3paRate, tpaRateA, targets.target3paRate, wA, 0.45),
      0,
      1,
    ),
    freeThrowAttemptRate: clamp(blendAnchor(prior.freeThrowAttemptRate, ftaRateA, targets.targetFtaRate, wA, 0.3), 0, 1),
  };
  const reconstructed =
    input.reconstructed === undefined
      ? undefined
      : {
          ...input.reconstructed,
          accuracyConservative: clamp(blendAnchor(input.reconstructed.accuracyConservative, tpA, targets.exp3P, wA * 0.8, 0.4), 0, 1),
          accuracyMean: clamp(blendAnchor(input.reconstructed.accuracyMean, tpA, targets.exp3P, wA * 0.8, 0.4), 0, 1),
          attemptRateConservative: clamp(
            blendAnchor(input.reconstructed.attemptRateConservative, tpaRateA, targets.target3paRate, wA, 0.45),
            0,
            1,
          ),
          attemptRateMean: clamp(blendAnchor(input.reconstructed.attemptRateMean, tpaRateA, targets.target3paRate, wA, 0.45), 0, 1),
        };
  return { anchors, reconstructed };
}

/**
 * Minutes baseline thaw: blend toward actual MPG played and an OVR-based
 * prior so future auto rotations and development minutes reflect the
 * player he became, not his import/creation day workload. This is what
 * lets breakouts steal minutes and decliners lose them on CPU teams.
 */
function thawedMinutesBaseline(input: {
  readonly priorBaseline: number;
  readonly actualMpg: number | null;
  readonly finalOverall: number;
}): number {
  const ovrPrior = clamp(14 + (input.finalOverall - 60) * 0.55, 8, 38);
  const target = input.actualMpg === null ? ovrPrior : 0.65 * input.actualMpg + 0.35 * ovrPrior;
  const w = input.actualMpg === null ? 0.3 : 0.5;
  return Math.round(clamp(input.priorBaseline * (1 - w) + target * w, 0, 40) * 10) / 10;
}

function growthFamilyDeltasOf(before: SimulationRatings, after: SimulationRatings): Record<GrowthFamily, number> {
  const b = growthFamilyScores(before);
  const a = growthFamilyScores(after);
  return {
    athleticism: a.athleticism - b.athleticism,
    shooting: a.shooting - b.shooting,
    playmaking: a.playmaking - b.playmaking,
    perimeterDefense: a.perimeterDefense - b.perimeterDefense,
    rimProtection: a.rimProtection - b.rimProtection,
    rebounding: a.rebounding - b.rebounding,
  };
}

function removeFreeAgentHealth(poolHealth: UniverseState['season']['health'][string] | undefined, playerId: string): void {
  if (poolHealth === undefined) return;
  poolHealth.players = Object.fromEntries(Object.entries(poolHealth.players).filter(([entryId]) => entryId !== playerId));
}

function simulatePlayerYear(input: {
  readonly state: UniverseState;
  readonly player: UniversePlayer;
  readonly seasonIndex: number;
  readonly minutesPerGame: number;
  readonly mentorship: ProgressionMentorship;
  readonly recentProduction?: number;
  readonly contractYearsRemaining: number;
}): {
  readonly careerSeed: Seed;
  readonly startAbility: number;
  readonly startOffense: number;
  readonly startDefense: number;
  readonly result: PlayerProgressionResult;
  readonly last: ProgressionYearRow | undefined;
} {
  const { player } = input;
  const careerSeed = universeProgressionCareerSeed(input.state.runSeed, player.playerId);
  const startAbility = currentAbilityForPlayer(player);
  const startOffense = Math.round(player.summaryRatings.offenseRating);
  const startDefense = Math.round(player.summaryRatings.defenseRating);
  const result = simulatePlayerProgression({
    seed: careerSeed,
    years: 1,
    yearOffset: input.seasonIndex,
    player: {
      playerId: player.playerId,
      displayName: player.displayName,
      positions: player.positions.playable,
      age: player.age,
      ratings: player.detailedRatings,
      tendencies: player.tendencies,
      minutesPerGame: input.minutesPerGame,
      mentorship: input.mentorship,
      trajectory: player.trajectory,
      ...(player.boomOrBustOutcome === undefined ? {} : { boomOrBustOutcome: player.boomOrBustOutcome }),
      role: progressionRoleOf(startAbility, input.minutesPerGame),
      peakOverall: player.peakOverall,
      potentialOverall: player.potentialOverall,
      baselineSummary: { overallRating: Math.round(startAbility), offenseRating: startOffense, defenseRating: startDefense },
      ...(input.recentProduction === undefined ? {} : { recentProduction: input.recentProduction }),
      contractYearsRemaining: input.contractYearsRemaining,
    },
  });
  return { careerSeed, startAbility, startOffense, startDefense, result, last: result.rows[result.rows.length - 1] };
}

function finishProgressionYear(input: {
  readonly state: UniverseState;
  readonly player: UniversePlayer;
  readonly result: PlayerProgressionResult;
  readonly last: ProgressionYearRow;
  readonly careerSeed: Seed;
  readonly startAbility: number;
  readonly startOffense: number;
  readonly startDefense: number;
  readonly finalRatings: SimulationRatings;
  readonly finalTendencies: SimulationTendencies;
  readonly mode: 'offseason' | 'free-agent';
  readonly durabilityLoss: number;
  readonly regularStats: UniversePlayerSeasonStats | undefined;
  readonly impactSnapshot?: UniverseDevelopmentImpactSnapshot;
  readonly protectedPlayer: boolean;
  readonly retirementReason?: string;
  readonly actualMpg: number | null;
  readonly recordDevelopmentHistory: boolean;
  readonly breakoutSeason?: boolean;
  /** League-relative performance grading context for the offseason review. */
  readonly leaguePerformance?: LeaguePerformanceContext;
}):
  | { readonly kind: 'retired'; readonly retirement: UniverseRetirementRecord }
  | { readonly kind: 'progressed'; readonly player: UniversePlayer } {
  const { state, player, result, last, finalRatings, finalTendencies } = input;
  const rawBefore = rawSkillSummaryFor({
    ratings: player.detailedRatings,
    tendencies: player.tendencies,
    positions: player.positions.playable,
  });
  const rawAfter = rawSkillSummaryFor({ ratings: finalRatings, tendencies: finalTendencies, positions: player.positions.playable });
  const abilityAfter = clamp(input.startAbility + (rawAfter.overall - rawBefore.overall), 0, 100);
  const offenseAfter = clamp(input.startOffense + (rawAfter.offense - rawBefore.offense), 0, 100);
  const defenseAfter = clamp(input.startDefense + (rawAfter.defense - rawBefore.defense), 0, 100);
  if ((result.retirement !== null || last.age > 45) && !input.protectedPlayer) {
    return {
      kind: 'retired',
      retirement: {
        playerId: player.playerId,
        displayName: player.displayName,
        teamId: player.teamId,
        age: Math.min(60, last.age),
        overall: Math.round(abilityAfter),
        seasonKey: state.seasonKey,
        ...(input.retirementReason === undefined ? {} : { reason: input.retirementReason }),
      },
    };
  }
  const review = evaluateUniverseOverall({
    ratings: finalRatings,
    tendencies: finalTendencies,
    positions: player.positions.playable,
    age: last.age,
    currentOverall: player.summaryRatings.overallRating,
    seasonKey: state.seasonKey,
    stats: input.regularStats,
    ...(input.impactSnapshot === undefined ? {} : { impactIndex: input.impactSnapshot.index }),
    priorSeasons: priorQualifyingSeasonsOf(player),
    mode: input.mode,
    ...(player.overallReview === undefined ? {} : { previousReview: player.overallReview }),
    abilityOverride: Math.round(abilityAfter),
    offenseAbilityOverride: Math.round(offenseAfter),
    defenseAbilityOverride: Math.round(defenseAfter),
    ...(input.leaguePerformance === undefined ? {} : { leaguePerformance: input.leaguePerformance }),
  });
  const finalOverall = review.overall;
  const nextDurability = { ...player.durability, rating: clamp(Math.round(player.durability.rating - input.durabilityLoss), 45, 95) };
  const statsSnapshot = input.recordDevelopmentHistory
    ? buildUniverseDevelopmentStats(input.regularStats, input.impactSnapshot ?? null)
    : null;
  const developmentEntry = input.recordDevelopmentHistory
    ? {
        seasonYear: state.seasonYear,
        seasonKey: state.seasonKey,
        age: clamp(player.age, 18, 45),
        overall: Math.round(player.summaryRatings.overallRating),
        offense: Math.round(player.summaryRatings.offenseRating),
        defense: Math.round(player.summaryRatings.defenseRating),
        potentialOverall: Math.round(player.potentialOverall),
        ...(statsSnapshot === null ? {} : { stats: statsSnapshot }),
      }
    : null;
  const regularStats = input.regularStats;
  const tsaForEfficiency = regularStats === undefined ? 0 : regularStats.fga + 0.44 * regularStats.fta;
  const strongEfficiency =
    regularStats !== undefined &&
    regularStats.gamesPlayed >= 20 &&
    tsaForEfficiency > 0 &&
    regularStats.points / (2 * tsaForEfficiency) >= 0.58;
  const nextPotentialOverall = dynamicPotentialAfterSeason({
    runSeed: state.runSeed,
    seasonYear: state.seasonYear,
    player,
    profile: resolveCareerTrajectoryProfile(input.careerSeed, player.playerId, player.trajectory),
    previousOverall: Math.round(input.startAbility),
    finalOverall: Math.round(abilityAfter),
    nextAge: last.age,
    resultPotentialOverall: result.potentialOverall,
    resultPeakOverall: result.peakOverall,
    ...(input.breakoutSeason === undefined ? {} : { breakoutSeason: input.breakoutSeason }),
    actualMpg: input.actualMpg ?? null,
    impactIndex: input.impactSnapshot?.index ?? null,
    strongEfficiency,
  });
  const newBaselineMpg = thawedMinutesBaseline({ priorBaseline: minutesBaselineOf(player), actualMpg: input.actualMpg, finalOverall });
  const thawed = thawedAnchorsFor({
    anchors: player.anchors,
    reconstructed: player.reconstructedThreePoint,
    ratings: finalRatings,
    tendencies: finalTendencies,
    stats: input.regularStats,
    newBaselineMpg,
  });
  return {
    kind: 'progressed',
    player: {
      ...player,
      ...(thawed.anchors === undefined ? {} : { anchors: thawed.anchors }),
      ...(thawed.reconstructed === undefined ? {} : { reconstructedThreePoint: thawed.reconstructed }),
      positions: evolvedPositionsFor(player, finalRatings),
      stamina: {
        ...player.stamina,
        historicalMpg: newBaselineMpg,
        rating: clamp(player.stamina.rating - (last.age >= 34 ? 1 : 0) - (last.age >= 38 ? 1 : 0), 40, 95),
      },
      ...(developmentEntry === null ? {} : { developmentHistory: [...(player.developmentHistory ?? []), developmentEntry].slice(-20) }),
      age: clamp(last.age, 18, 45),
      detailedRatings: finalRatings,
      tendencies: finalTendencies,
      durability: nextDurability,
      summaryRatings: { overallRating: finalOverall, offenseRating: review.offenseAbility, defenseRating: review.defenseAbility },
      overallReview: review.review,
      peakOverall: Math.max(player.peakOverall, result.peakOverall, finalOverall, Math.round(abilityAfter)),
      potentialOverall: nextPotentialOverall,
      trajectory: result.trajectory,
    },
  };
}

export function advanceUniverseProgression(
  state: UniverseState,
  options?: { readonly experiment?: UniverseRuntimeHooks },
): { progressed: number; retirements: UniverseRetirementRecord[] } {
  ensureUniverseAwardsLocks(state);
  const regularStatsRows = universeRegularStatsRows(state);
  const regularStatsByPlayer = new Map(regularStatsRows.map((row) => [row.playerId, row] as const));
  // League-relative performance grading: this season's qualified population
  // defines the mean/SD, so environment-wide scoring inflation cannot lift
  // every performance grade (and ability anchor) together.
  const leaguePerformance = leaguePerformanceContextOf(regularStatsByPlayer.values());
  // Permanent career accounting: fold the completed season (exact regular
  // and playoff lines, honors, championship) into every pool player's
  // durable totals exactly once, before progression can retire anyone.
  // Playoff lines are the season totals minus the regular-season snapshot.
  const careerPoolBefore = [...state.players, ...state.freeAgentPlayers];
  {
    const totalByPlayer = new Map(mergeUniverseStatsRows(state.season.playerStats).map((row) => [row.playerId, row] as const));
    const awardsView = buildUniverseAwardsView(state);
    const honorsByPlayer = new Map<string, { seasonKey: string; awardId: string; title: string }[]>();
    const addHonor = (playerId: string | null, awardId: string, title: string): void => {
      if (playerId === null) return;
      const list = honorsByPlayer.get(playerId) ?? [];
      list.push({ seasonKey: state.seasonKey, awardId, title });
      honorsByPlayer.set(playerId, list);
    };
    for (const winner of awardsView.winners) addHonor(winner.playerId, winner.awardId, winner.title);
    for (const team of awardsView.teams) {
      for (const winner of team.players) addHonor(winner.playerId, team.id, team.title);
    }
    const statFields = [
      'gamesPlayed',
      'starts',
      'seconds',
      'points',
      'rebounds',
      'offRebounds',
      'assists',
      'steals',
      'blocks',
      'turnovers',
      'fouls',
      'fgm',
      'fga',
      'tpm',
      'tpa',
      'ftm',
      'fta',
    ] as const;
    // Per-team stints (midseason trades keep production attributed to the
    // franchise where it was actually recorded) and the immutable Finals
    // championship roster captured before offseason transactions.
    const championIds = championshipPlayerIdsOf(state);
    const stintsByPlayer = new Map<
      string,
      Map<string, { regular: UniversePlayerSeasonStats | null; total: UniversePlayerSeasonStats | null }>
    >();
    const addStintRow = (row: UniversePlayerSeasonStats, kind: 'regular' | 'total'): void => {
      let byTeam = stintsByPlayer.get(row.playerId);
      if (byTeam === undefined) {
        byTeam = new Map();
        stintsByPlayer.set(row.playerId, byTeam);
      }
      const entry = byTeam.get(row.teamId) ?? { regular: null, total: null };
      entry[kind] = row;
      byTeam.set(row.teamId, entry);
    };
    for (const row of universeRegularStatsStintRows(state)) addStintRow(row, 'regular');
    for (const row of state.season.playerStats) addStintRow(row, 'total');
    for (const player of careerPoolBefore) {
      const regular = regularStatsByPlayer.get(player.playerId) ?? null;
      const total = totalByPlayer.get(player.playerId) ?? null;
      let playoffs: UniversePlayerSeasonStats | null = null;
      if (total !== null) {
        playoffs = { ...total };
        if (regular !== null) {
          for (const field of statFields) playoffs[field] = Math.max(0, total[field] - regular[field]);
        }
        if (playoffs.gamesPlayed === 0) playoffs = null;
      }
      const stints = [...(stintsByPlayer.get(player.playerId)?.entries() ?? [])].map(([teamId, stint]) => {
        let stintPlayoffs: UniversePlayerSeasonStats | null = null;
        if (stint.total !== null) {
          stintPlayoffs = { ...stint.total };
          if (stint.regular !== null) {
            for (const field of statFields) stintPlayoffs[field] = Math.max(0, stint.total[field] - stint.regular[field]);
          }
          if (stintPlayoffs.gamesPlayed === 0) stintPlayoffs = null;
        }
        return { teamId: teamId as FranchiseId, regular: stint.regular, playoffs: stintPlayoffs };
      });
      foldUniverseCareerSeason(state, player, {
        regular,
        playoffs,
        honors: honorsByPlayer.get(player.playerId) ?? [],
        champion:
          championIds !== null
            ? championIds.has(player.playerId)
            : state.playoffs?.championTeamId !== null && state.playoffs?.championTeamId === player.teamId,
        stints,
      });
    }
  }
  const hasRegularStatsSnapshot = regularStatsRows.length > 0;
  const trueShootingBaseline = leagueTrueShootingBaselineOf(regularStatsRows);
  const impactByPlayer = new Map(buildUniverseLeagueImpact(state).rows.map((row) => [row.player.playerId, row] as const));
  const seasonIndex = Math.max(0, state.seasonYear - state.header.startedSeasonYear);
  const retirements: UniverseRetirementRecord[] = [];
  const nextPlayers: UniversePlayer[] = [];
  let progressed = 0;

  // Morale is evaluated once per team before anyone ages, so every player
  // is judged on the season that was actually played.
  const moraleByPlayer = new Map<string, PlayerMoraleAssessment>();
  const moraleContext = buildUniverseMoraleContext(state);
  for (const team of state.teams) {
    for (const assessment of evaluateUniverseMoraleWithContext(moraleContext, team.teamId).players) {
      moraleByPlayer.set(assessment.playerId, assessment);
    }
  }
  const standings = computeUniverseStandings(state);
  const winPctByTeam = new Map<string, number>();
  for (const row of [...standings.east, ...standings.west]) winPctByTeam.set(row.teamId, row.winPct);
  const youngBallDominantByTeam = new Map<string, number>();
  const usageLeaderByTeam = new Map<string, UniversePlayer['playerId']>();
  const usageLeaderValue = new Map<string, number>();
  for (const entry of state.players) {
    if (entry.age <= 23 && minutesBaselineOf(entry) >= 24 && entry.tendencies.usageRate >= 26) {
      youngBallDominantByTeam.set(entry.teamId, (youngBallDominantByTeam.get(entry.teamId) ?? 0) + 1);
    }
    if (minutesBaselineOf(entry) >= 24 && entry.tendencies.usageRate > (usageLeaderValue.get(entry.teamId) ?? -1)) {
      usageLeaderValue.set(entry.teamId, entry.tendencies.usageRate);
      usageLeaderByTeam.set(entry.teamId, entry.playerId);
    }
  }
  const thermostat = leagueTalentThermostat(state.players);
  // Run-rule growth slider: scales realized positive growth for every
  // rostered player (the unsigned pool keeps its lean path); decline and
  // retirement curves stay at 1x. Exactly 1 at the neutral stop, so
  // default saves keep their seeded progression.
  const growthSettingScale = universeGrowthScale(resolveUniverseSettings(state).values.playerGrowth);
  const isUserTeam = (player: UniversePlayer): boolean => player.teamId === state.userTeamId;

  for (const player of [...state.players].sort((left, right) => compareIds(left.playerId, right.playerId))) {
    const healthEntry = state.season.health[player.teamId]?.players[player.playerId];
    const protectedPlayer = isRebuildRushProtectedPlayer(state, player.playerId);
    if (healthEntry?.careerEnding === true) {
      if (protectedPlayer) {
        // Legacy saves or direct state edits can carry a career-ending flag;
        // clear it so a mandatory retained player keeps progressing instead
        // of vanishing from the roster.
        delete healthEntry.careerEnding;
      } else {
        const label = healthEntry.injuryLabel ?? 'catastrophic injury';
        retirements.push({
          playerId: player.playerId,
          displayName: player.displayName,
          teamId: player.teamId,
          age: Math.min(60, player.age),
          overall: Math.round(player.summaryRatings.overallRating),
          seasonKey: state.seasonKey,
          reason: `Career-ending ${label}`.slice(0, 120),
        });
        continue;
      }
    }
    const isNewlyDrafted = player.isRookie && player.draftYear !== null && player.draftYear === state.seasonYear + 1;
    if (isNewlyDrafted) {
      nextPlayers.push(player);
      continue;
    }
    const regularStats = regularStatsByPlayer.get(player.playerId);
    // Minutes actually played drive development. A zero-appearance season
    // (including a player omitted by the box-score accumulator when a
    // regular-season snapshot exists) earns only capped practice reps.
    const minutes =
      regularStats === undefined
        ? hasRegularStatsSnapshot
          ? clamp(minutesBaselineOf(player) * 0.35, 0, 8)
          : minutesBaselineOf(player)
        : regularStats.gamesPlayed > 0
          ? regularStats.seconds / 60 / regularStats.gamesPlayed
          : clamp(minutesBaselineOf(player) * 0.35, 0, 8);
    const minutesPerGame = clamp(Math.round(minutes * 10) / 10, 0, 48);
    // Physical injury absences (from the medical record) drive lost-summer
    // growth penalties and durability loss — healthy coach DNPs do not.
    const injuryGamesMissed = Math.max(0, healthEntry?.gamesMissed ?? 0);
    // Prior-season performance (efficiency + impact, sample-shrunk): plays
    // into growth/chaos odds instead of purely blind seeded rolls.
    const performance = universePerformanceContextOf({
      stats: regularStats,
      impactIndex: impactByPlayer.get(player.playerId)?.index,
      baselineMinutes: minutesBaselineOf(player),
      trueShootingBaseline,
    });
    const mentorshipLevel = mentorshipFor(state, player);
    const { careerSeed, startAbility, startOffense, startDefense, result, last } = simulatePlayerYear({
      state,
      player,
      seasonIndex,
      minutesPerGame,
      mentorship: mentorshipLevel,
      recentProduction: performance.efficiencyTerm,
      contractYearsRemaining: player.contract.yearsRemaining,
    });
    if (last === undefined) {
      nextPlayers.push(player);
      continue;
    }

    // Training & coaching plan (user team uses saved plan; CPU uses GM personality).
    const assessment = moraleByPlayer.get(player.playerId) ?? null;
    const userPlan = isUserTeam(player);
    const labPlan = options?.experiment?.trainingPlanFor?.({ state, teamId: player.teamId, player, isUser: userPlan }) ?? null;
    const cpuPlan = userPlan ? null : aiTrainingPlanFor(state, player.teamId, player);
    const developmentFocus =
      labPlan?.developmentFocus ?? (userPlan ? state.coaching.developmentPlayerId === player.playerId : cpuPlan?.developmentFocus === true);
    // Development reps are earned by playing, not by a projection: a
    // zero-appearance player gets zero development minutes, however the
    // rotation plan (or his baseline) rates him.
    const developmentMinutes = assessment?.minutesSource === 'actual' ? assessment.actualMinutes : 0;
    const intensity =
      labPlan?.intensity ?? (userPlan ? (state.coaching.trainingIntensity ?? 'standard') : (cpuPlan?.intensity ?? 'standard'));
    const focusFamily =
      labPlan !== null && 'focusFamily' in labPlan
        ? legacyFocusToGrowth(labPlan.focusFamily ?? null)
        : userPlan
          ? state.coaching.trainingFocus !== undefined && state.coaching.trainingFocus !== null
            ? FOCUS_FAMILY[state.coaching.trainingFocus]
            : null
          : (cpuPlan?.focusFamily ?? null);
    const offseasonProgram = userPlan ? state.coaching.offseasonProgram : cpuPlan?.offseasonProgram;
    let modifiers = universeTrainingModifiers({
      intensity,
      focusFamily,
      offseasonProgram,
      developmentFocus,
      developmentMinutes,
      assessment,
    });
    if (labPlan?.growthMultiplier !== undefined && labPlan.growthMultiplier !== 1) {
      modifiers = { ...modifiers, growth: clamp(modifiers.growth * labPlan.growthMultiplier, 0.35, 1.5), active: true };
    }
    const fractionalSeedKey = `${state.runSeed}:hs-fractional:${String(state.seasonYear)}:${player.playerId}`;
    const growthDeltas = growthFamilyDeltasOf(player.detailedRatings, last.ratings);
    const trainingAdjusted = applyTrainingToRatings({
      ratings: last.ratings,
      familyDeltas: growthDeltas,
      modifiers,
      offseasonProgram,
      developmentFocus,
      developmentMinutes,
      age: player.age,
      seedKey: fractionalSeedKey,
    });
    const identityRatings = applyIdentityToRatings({
      ratings: trainingAdjusted,
      familyDeltas: growthDeltas,
      identity: player.identity,
      seedKey: fractionalSeedKey,
    });
    // Development environment: touch squeeze (too many raw ball-dominant
    // youngsters splitting reps), wrong-environment (#1-option teenager on
    // a bad, mentor-less team), lost summers to injury, and the league
    // talent thermostat all scale realized growth — minutes alone no
    // longer guarantee a leap.
    let growthScale = thermostat.growthScale;
    if (player.age <= 23 && minutesPerGame >= 22 && player.tendencies.usageRate >= 24) {
      const cooks = youngBallDominantByTeam.get(player.teamId) ?? 1;
      if (cooks >= 3) growthScale *= Math.max(0.55, 1 - 0.15 * (cooks - 2));
    }
    if (
      player.age <= 21 &&
      minutesPerGame >= 30 &&
      player.tendencies.usageRate >= 28 &&
      usageLeaderByTeam.get(player.teamId) === player.playerId &&
      (winPctByTeam.get(player.teamId) ?? 0.5) < 0.35 &&
      mentorshipLevel === 'none'
    ) {
      growthScale *= 0.65;
    }
    if (player.age <= 26 && injuryGamesMissed >= 18) growthScale *= 0.55;
    // Raw prospects lag early, then polish fast once the picture slows down.
    if (player.identity?.traits.includes('raw') === true) {
      if (player.age <= 22) growthScale *= 0.85;
      else if (player.age <= 27) growthScale *= 1.12;
    }
    // Played into it: efficient, high-impact seasons (and minutes earned
    // above baseline) grow a little faster; struggles dampen growth.
    growthScale *= 1 + 0.16 * performance.efficiencyTerm;
    if (performance.earnedRole) growthScale *= 1.05;
    // Diminish stacked bonuses above 1x while keeping penalties sharp, then
    // apply the run-rule growth slider (positive deltas only; the decline
    // scale stays 1 so veteran aging and retirements are untouched).
    if (growthScale > 1) growthScale = 1 + (growthScale - 1) * 0.65;
    growthScale = clamp(growthScale, 0.3, 1.4) * growthSettingScale;
    const growthScaledRatings = applyGrowthScaleToRatings({
      ratings: identityRatings,
      familyDeltas: growthDeltas,
      scale: growthScale,
      seedKey: fractionalSeedKey,
    });
    const chaos = controlledChaosRatingShift({
      state,
      seasonIndex,
      player,
      ratings: growthScaledRatings,
      minutesPerGame,
      overall: last.overall,
      performance,
    });
    const adjustedRatings = chaos.ratings;
    // Contract-year spike: a rare one-summer overperformance in his two
    // best skill families on a final-year deal — tempting, and the pinned
    // ceiling means he settles back afterward instead of keeping it.
    let finalRatings = adjustedRatings;
    if (
      player.contract.yearsRemaining === 1 &&
      player.age >= 23 &&
      player.age <= 29 &&
      player.potentialOverall - player.summaryRatings.overallRating >= 4
    ) {
      const spikeRoll = createRng(`${state.runSeed}:contract-spike:${String(state.seasonYear)}:${player.playerId}`).next();
      if (spikeRoll < 0.08) {
        const ratingsRecord = adjustedRatings as unknown as Record<string, number>;
        const familyAvg = (family: GrowthFamily): number => {
          const keys = GROWTH_FAMILY_RATINGS[family];
          return keys.reduce((sum, key) => sum + (ratingsRecord[key] ?? 0), 0) / keys.length;
        };
        const topFamilies = (Object.keys(GROWTH_FAMILY_RATINGS) as GrowthFamily[]).sort((a, b) => familyAvg(b) - familyAvg(a)).slice(0, 2);
        const bumped: Record<string, number> = { ...ratingsRecord };
        for (const family of topFamilies) {
          for (const key of GROWTH_FAMILY_RATINGS[family]) {
            bumped[key] = clamp((bumped[key] ?? 0) + 2, 0, 99);
          }
        }
        finalRatings = bumped as unknown as SimulationRatings;
      }
    }
    const finalTendencies = applyFocusTendencies({
      tendencies: last.tendencies,
      modifiers,
      developmentFocus,
      developmentMinutes,
      age: player.age,
    });
    const impactRow = impactByPlayer.get(player.playerId);
    const isIronman = player.identity?.traits.includes('iron-man') === true;
    const durabilityLoss =
      (last.age >= 32 && !(isIronman && last.age <= 35 && last.age % 2 === 1) ? 1 : 0) +
      (injuryGamesMissed >= 25 && last.age <= 30 ? 1 : 0);
    const finished = finishProgressionYear({
      state,
      player,
      result,
      last,
      careerSeed,
      startAbility,
      startOffense,
      startDefense,
      finalRatings,
      finalTendencies,
      mode: 'offseason',
      durabilityLoss,
      regularStats,
      ...(impactRow === undefined ? {} : { impactSnapshot: impactRow }),
      protectedPlayer,
      actualMpg: regularStats !== undefined && regularStats.gamesPlayed > 0 ? minutesPerGame : null,
      recordDevelopmentHistory: true,
      breakoutSeason: chaos.deltaApplied >= 2,
      ...(leaguePerformance === undefined ? {} : { leaguePerformance }),
    });
    if (finished.kind === 'retired') {
      retirements.push(finished.retirement);
      continue;
    }
    progressed += 1;
    nextPlayers.push(finished.player);
  }
  state.players = nextPlayers.sort((left, right) => compareIds(left.playerId, right.playerId));
  // Post-learning thermostat: compress elite density back to catalog rails
  // after every per-player update above has landed (see applyLeagueTalentThermostat).
  applyLeagueTalentThermostat(state.players);
  // Age, regress/develop, and retire unsigned free agents so the pool never
  // freezes veterans at their release-day age or overall.
  const nextFreeAgents: UniversePlayer[] = [];
  const poolHealth = state.season.health[UNIVERSE_FREE_AGENT_HEALTH_KEY];
  for (const player of [...state.freeAgentPlayers].sort((left, right) => compareIds(left.playerId, right.playerId))) {
    const healthEntry = poolHealth?.players[player.playerId];
    if (healthEntry?.careerEnding === true) {
      retirements.push({
        playerId: player.playerId,
        displayName: player.displayName,
        teamId: player.teamId,
        age: Math.min(60, player.age),
        overall: Math.round(player.summaryRatings.overallRating),
        seasonKey: state.seasonKey,
        reason: `Career-ending ${healthEntry.injuryLabel ?? 'catastrophic injury'}`.slice(0, 120),
      });
      removeFreeAgentHealth(poolHealth, player.playerId);
      continue;
    }
    const faMinutes = player.age <= 24 ? 6 : 2;
    const { careerSeed, startAbility, startOffense, startDefense, result, last } = simulatePlayerYear({
      state,
      player,
      seasonIndex,
      minutesPerGame: faMinutes,
      mentorship: 'none',
      contractYearsRemaining: 0,
    });
    if (last === undefined) {
      nextFreeAgents.push({ ...player, age: clamp(player.age + 1, 18, 45) });
      continue;
    }
    const finished = finishProgressionYear({
      state,
      player,
      result,
      last,
      careerSeed,
      startAbility,
      startOffense,
      startDefense,
      finalRatings: last.ratings,
      finalTendencies: last.tendencies,
      mode: 'free-agent',
      durabilityLoss: last.age >= 32 ? 1 : 0,
      regularStats: undefined,
      protectedPlayer: false,
      retirementReason: 'Retired from free agency',
      actualMpg: null,
      recordDevelopmentHistory: false,
    });
    if (finished.kind === 'retired') {
      retirements.push(finished.retirement);
      removeFreeAgentHealth(poolHealth, player.playerId);
      continue;
    }
    nextFreeAgents.push(finished.player);
  }
  nextFreeAgents.sort(
    (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
  );
  state.freeAgentPlayers = nextFreeAgents.slice(0, 400);
  // Keep compact career records for everyone who retired this summer so
  // retired legends remain in career leaderboards after leaving the pool.
  for (const retirement of retirements) {
    const original = careerPoolBefore.find((player) => player.playerId === retirement.playerId);
    if (original !== undefined) recordUniverseRetiredPlayer(state, original);
  }
  state.progression = { completed: true, retirements };
  syncUniverseCoaching(state);
  ensureHealthForRoster(state);
  return { progressed, retirements };
}
