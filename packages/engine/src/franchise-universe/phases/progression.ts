import type {
  UniversePlayer,
  UniverseRetirementRecord,
  UniverseState,
  UniverseTrainingFocus,
  UniverseTrainingIntensity,
  ProgressionMentorship,
  ProgressionRole,
  SimulationRatings,
} from '@hoop-rush/data-contracts';
import type { ProgressionSkillFamily } from '@hoop-rush/data-contracts';
import {
  SKILL_FAMILY_RATINGS,
  progressionRoleOf,
  progressionSummaryOf,
  resolveCareerTrajectoryProfile,
  simulatePlayerProgression,
  type CareerTrajectoryProfile,
} from '../../progression/index.ts';
import { createRng } from '../../sim/rng.ts';
import { minutesBaselineOf } from '../../league/rotation.ts';
import { ensureUniverseAwardsLocks, universeRegularStatsRows } from '../awards.ts';
import { buildUniverseDevelopmentStats } from '../development-history.ts';
import { buildUniverseLeagueImpact } from '../impact.ts';
import { ensureHealthForRoster } from './game-sim.ts';
import { UNIVERSE_FREE_AGENT_HEALTH_KEY } from '../roster.ts';
import { computeUniverseStandings } from '../projections.ts';
import { buildUniverseMoraleContext, evaluateUniverseMoraleWithContext, type PlayerMoraleAssessment } from '../morale.ts';
import { universeProgressionCareerSeed } from '../seeds.ts';
import { syncUniverseCoaching } from '../state.ts';
import { coachabilityFor, workEthicGrowthMultiplier } from '../prospect-identity.ts';
import type { UniverseRuntimeHooks } from '../runtime-hooks.ts';
import { clamp, compareIds } from '../util.ts';

const FOCUS_FAMILY: Readonly<Record<UniverseTrainingFocus, ProgressionSkillFamily>> = {
  shooting: 'shooting',
  defense: 'defense',
  playmaking: 'iq',
  rebounding: 'rebounding',
  athleticism: 'athleticism',
  iq: 'iq',
};

export interface UniverseTrainingModifiers {
  readonly growth: number;
  readonly decline: number;
  readonly focusFamily: ProgressionSkillFamily | null;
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
  readonly focusFamily: ProgressionSkillFamily | null;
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

  let growth = intensity === 'heavy' ? 1.45 : intensity === 'light' ? 0.7 : 1;
  let decline = intensity === 'heavy' ? 1.25 : intensity === 'light' ? 0.8 : 1;

  // Development reps only pay when the minutes are actually there; a
  // benched development focus creates tension instead of growth.
  if (input.developmentFocus) {
    growth *= input.developmentMinutes >= 10 ? 1.5 : 0.85;
  }

  // Morale / chemistry: happy, well-placed players absorb coaching better;
  // disgruntled or promise-burned players stall.
  let moraleFactor = 1;
  if (assessment !== null) {
    if (assessment.morale >= 70) moraleFactor = 1.12;
    else if (assessment.morale < 30) moraleFactor = 0.7;
    else if (assessment.morale < 45) moraleFactor = 0.85;
    if (broken) moraleFactor *= 0.75;
    if (input.offseasonProgram === 'chemistry') {
      moraleFactor = 1 + (moraleFactor - 1) * 0.5;
    }
  }
  growth *= moraleFactor;
  growth = clamp(growth, 0.35, 2.4);

  let focusGrowth = 1;
  if (focusFamily !== null) focusGrowth = 1.5;
  if (input.offseasonProgram === 'skills') {
    // handled per-family in applyTrainingToRatings via focus-family check
    focusGrowth = Math.max(focusGrowth, 1.25);
  }
  if (input.offseasonProgram === 'recovery') decline *= 0.65;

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

function applyTrainingToRatings(input: {
  readonly ratings: SimulationRatings;
  readonly familyDeltas: Readonly<Record<ProgressionSkillFamily, number>>;
  readonly modifiers: UniverseTrainingModifiers;
  readonly offseasonProgram: UniverseState['coaching']['offseasonProgram'];
  readonly developmentFocus: boolean;
  readonly developmentMinutes: number;
  readonly age: number;
  readonly seedKey: string;
}): SimulationRatings {
  const { modifiers } = input;
  if (!modifiers.active) return input.ratings;
  const extraFamilies: readonly ProgressionSkillFamily[] =
    input.offseasonProgram === 'skills' ? ['shooting', 'iq'] : input.offseasonProgram === 'strength' ? ['athleticism', 'rebounding'] : [];
  const next: Record<string, number> = { ...(input.ratings as Record<string, number>) };
  for (const family of Object.keys(SKILL_FAMILY_RATINGS) as ProgressionSkillFamily[]) {
    const delta = input.familyDeltas[family];
    let multiplier = delta >= 0 ? modifiers.growth : modifiers.decline;
    if (delta >= 0) {
      if (modifiers.focusFamily === family) multiplier *= modifiers.focusGrowth;
      else if (extraFamilies.includes(family)) multiplier *= 1.25;
    }
    const extra = delta * (multiplier - 1);
    for (const key of SKILL_FAMILY_RATINGS[family]) {
      const current = next[key] ?? 0;
      next[key] = clamp(applyFractionalDelta(current, extra, `${input.seedKey}:training:${family}:${key}`), 0, 100);
    }
  }
  // Development focus with real minutes earns a visible rep bonus in the
  // trained family (shooting when no focus is chosen).
  if (input.developmentFocus && input.developmentMinutes >= 10 && input.age < 30 && modifiers.focusFamily !== null) {
    for (const key of SKILL_FAMILY_RATINGS[modifiers.focusFamily]) {
      next[key] = clamp((next[key] ?? 0) + 1, 0, 100);
    }
  }
  return next as SimulationRatings;
}

/**
 * Prospect identity in development: work ethic scales realized growth
 * (gym work compounds; low-motor players stall), coachability gates how
 * much mentorship a player can absorb. Identity-free players are neutral,
 * preserving their seeded progression exactly.
 */
function applyIdentityToRatings(input: {
  readonly ratings: SimulationRatings;
  readonly familyDeltas: Readonly<Record<ProgressionSkillFamily, number>>;
  readonly identity: UniversePlayer['identity'];
  readonly seedKey: string;
}): SimulationRatings {
  const growth = workEthicGrowthMultiplier(input.identity);
  if (growth === 1) return input.ratings;
  const decline = clamp(2 - growth, 0.75, 1.25);
  const next: Record<string, number> = { ...(input.ratings as Record<string, number>) };
  for (const family of Object.keys(SKILL_FAMILY_RATINGS) as ProgressionSkillFamily[]) {
    const delta = input.familyDeltas[family];
    const multiplier = delta >= 0 ? growth : decline;
    const extra = delta * (multiplier - 1);
    if (extra === 0) continue;
    for (const key of SKILL_FAMILY_RATINGS[family]) {
      next[key] = clamp(applyFractionalDelta(next[key] ?? 0, extra, `${input.seedKey}:identity:${family}:${key}`), 0, 100);
    }
  }
  return next as SimulationRatings;
}

function mentorshipFor(state: UniverseState, player: UniversePlayer): ProgressionMentorship {
  const teammates = state.players.filter((entry) => entry.teamId === player.teamId && entry.playerId !== player.playerId);
  if (teammates.some((entry) => entry.age >= 30 && entry.summaryRatings.overallRating >= 80 && minutesBaselineOf(entry) >= 24)) {
    // Uncoachable prospects cannot cash in elite mentorship.
    return coachabilityFor(player.identity) < 38 ? 'standard' : 'elite';
  }
  if (teammates.some((entry) => entry.age >= 27 && entry.summaryRatings.overallRating >= 75)) {
    return 'standard';
  }
  return 'none';
}

function aiTrainingPlanFor(
  state: UniverseState,
  teamId: string,
  player: UniversePlayer,
): { intensity: UniverseTrainingIntensity; focusFamily: ProgressionSkillFamily | null; developmentFocus: boolean } {
  const team = state.teams.find((entry) => entry.teamId === teamId);
  const personality = team?.gmPersonality ?? 'balanced';
  if (personality === 'tank-commander') {
    const youngTop = [...state.players]
      .filter((entry) => entry.teamId === teamId && entry.age <= 22)
      .sort(
        (left, right) =>
          right.potentialOverall - left.potentialOverall ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      )[0];
    return {
      intensity: 'standard',
      focusFamily: player.age <= 23 ? 'shooting' : null,
      developmentFocus: youngTop?.playerId === player.playerId,
    };
  }
  if (personality === 'win-now-desperate') {
    return { intensity: 'heavy', focusFamily: null, developmentFocus: false };
  }
  if (personality === 'analytics-lab') {
    return { intensity: 'standard', focusFamily: player.age <= 25 ? 'defense' : 'shooting', developmentFocus: false };
  }
  if (personality === 'chaos-gm') {
    const rng = createRng(`${state.runSeed}:ai-train:${teamId}:${String(state.seasonYear)}`);
    const intensity = rng.pick(['light', 'standard', 'heavy'] as const);
    return { intensity, focusFamily: null, developmentFocus: false };
  }
  return { intensity: 'standard', focusFamily: null, developmentFocus: false };
}

/**
 * Controlled-chaos season shift applied on top of baseline progression so
 * leagues experience genuine breakout leaps, sophomore slumps, aging cliffs,
 * and rare late-career bounces without destroying determinism.
 */
function controlledChaosRatingShift(input: {
  readonly state: UniverseState;
  readonly seasonIndex: number;
  readonly player: UniversePlayer;
  readonly ratings: SimulationRatings;
  readonly minutesPerGame: number;
  readonly overall: number;
}): { ratings: SimulationRatings; deltaApplied: number } {
  const rng = createRng(
    `${universeProgressionCareerSeed(input.state.runSeed, input.player.playerId)}:hs-chaos:${String(input.seasonIndex)}`,
  );
  const { player, minutesPerGame } = input;
  const age = player.age + 1;
  const workEthic = player.identity?.workEthicScore ?? 60;
  let shift = 0;

  if (age <= 25 && minutesPerGame >= 12) {
    let breakoutChance = 0.045;
    if (player.trajectory === 'Prodigy') breakoutChance += 0.05;
    else if (player.trajectory === 'Boom-or-Bust') breakoutChance += 0.055;
    else if (player.trajectory === 'Late Bloomer' && age >= 22) breakoutChance += 0.05;
    if (workEthic >= 75) breakoutChance += 0.03;
    if (minutesPerGame >= 26) breakoutChance += 0.025;
    const slumpChance = player.trajectory === 'Boom-or-Bust' ? 0.065 : workEthic < 42 ? 0.06 : 0.025;
    const roll = rng.next();
    if (roll < breakoutChance) {
      shift = rng.nextInt(3, 6);
    } else if (roll < breakoutChance + slumpChance) {
      shift = -rng.nextInt(2, 5);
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
    } else if (roll < cliffChance + renaissanceChance) {
      shift = rng.nextInt(1, 2);
    } else {
      shift = -Math.round(scaledSlide * (0.6 + rng.next() * 0.8));
    }
  }

  if (shift === 0) return { ratings: input.ratings, deltaApplied: 0 };
  const next: Record<string, number> = { ...(input.ratings as Record<string, number>) };
  for (const key of Object.keys(next)) {
    const isAthletic = key === 'speed' || key === 'vertical' || key === 'strength';
    const isIq = key === 'offensiveIq' || key === 'defensiveIq' || key === 'passing';
    const weight = shift < 0 && age >= 32 ? (isAthletic ? 1.35 : isIq ? 0.45 : 0.9) : 1;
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
export function dynamicPotentialAfterSeason(input: {
  readonly runSeed: UniverseState['runSeed'];
  readonly seasonYear: number;
  readonly player: UniversePlayer;
  readonly profile: CareerTrajectoryProfile;
  readonly previousOverall: number;
  readonly finalOverall: number;
  readonly nextAge: number;
  readonly resultPotentialOverall: number;
  readonly resultPeakOverall: number;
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
  } else if (input.nextAge < profile.peakEndAge) {
    const roomNow = Math.max(0, potential - input.finalOverall);
    potential = input.finalOverall + roomNow * 0.65;
  } else {
    potential = Math.max(input.finalOverall, input.resultPeakOverall);
  }
  return Math.round(clamp(potential, input.finalOverall, 99));
}

export interface LeagueTalentThermostat {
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
export function leagueTalentThermostat(players: readonly UniversePlayer[]): LeagueTalentThermostat {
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
 * Father-Time attrition on top of the engine retirement roll: declining
 * players (sub-80 or well off their peak) from 32 on face a rising chance
 * to simply be done each summer. Healthy stars are exempt — they exit via
 * the normal engine roll, not random quitting.
 */
export function lateCareerAttritionChance(input: { readonly age: number; readonly overall: number; readonly peakOverall: number }): number {
  if (input.age < 32) return 0;
  if (input.overall >= 80 && input.peakOverall - input.overall < 5) return 0;
  const table: Readonly<Record<number, number>> = {
    32: 0.02,
    33: 0.05,
    34: 0.09,
    35: 0.14,
    36: 0.2,
    37: 0.27,
    38: 0.34,
    39: 0.41,
    40: 0.48,
  };
  return input.age >= 41 ? 0.58 : (table[input.age] ?? 0.16);
}

/** Scales positive family growth (touch squeeze, wrong environment, lost
 * summer, thermostat) with the same fractional rounding as training. */
function applyGrowthScaleToRatings(input: {
  readonly ratings: SimulationRatings;
  readonly familyDeltas: Readonly<Record<ProgressionSkillFamily, number>>;
  readonly scale: number;
  readonly seedKey: string;
}): SimulationRatings {
  if (input.scale === 1) return input.ratings;
  const next: Record<string, number> = { ...(input.ratings as Record<string, number>) };
  for (const family of Object.keys(SKILL_FAMILY_RATINGS) as ProgressionSkillFamily[]) {
    const delta = input.familyDeltas[family];
    if (delta <= 0) continue;
    const extra = delta * (input.scale - 1);
    for (const key of SKILL_FAMILY_RATINGS[family]) {
      next[key] = clamp(applyFractionalDelta(next[key] ?? 0, extra, `${input.seedKey}:growthscale:${family}:${key}`), 0, 100);
    }
  }
  return next as SimulationRatings;
}

export function advanceUniverseProgression(
  state: UniverseState,
  options?: { readonly experiment?: UniverseRuntimeHooks },
): { progressed: number; retirements: UniverseRetirementRecord[] } {
  ensureUniverseAwardsLocks(state);
  const regularStatsRows = universeRegularStatsRows(state);
  const regularStatsByPlayer = new Map(regularStatsRows.map((row) => [row.playerId, row] as const));
  const hasRegularStatsSnapshot = regularStatsRows.length > 0;
  const regularGamesByTeam = new Map<string, number>();
  for (const game of state.season.games) {
    if (game.phase !== 'regular') continue;
    regularGamesByTeam.set(game.homeTeamId, (regularGamesByTeam.get(game.homeTeamId) ?? 0) + 1);
    regularGamesByTeam.set(game.awayTeamId, (regularGamesByTeam.get(game.awayTeamId) ?? 0) + 1);
  }
  const regularMaxGamesByTeam = new Map<string, number>();
  for (const row of regularStatsRows) {
    regularMaxGamesByTeam.set(row.teamId, Math.max(regularMaxGamesByTeam.get(row.teamId) ?? 0, row.gamesPlayed));
  }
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
  const teamRegularGamesFor = (teamId: string): number => {
    const scheduled = regularGamesByTeam.get(teamId);
    if (scheduled !== undefined && scheduled > 0) return Math.min(82, scheduled);
    const maxFromStats = regularMaxGamesByTeam.get(teamId);
    if (maxFromStats !== undefined && maxFromStats > 0) return Math.min(82, maxFromStats);
    return 0;
  };
  const thermostat = leagueTalentThermostat(state.players);
  const isUserTeam = (player: UniversePlayer): boolean => player.teamId === state.userTeamId;

  for (const player of [...state.players].sort((left, right) => compareIds(left.playerId, right.playerId))) {
    const healthEntry = state.season.health[player.teamId]?.players[player.playerId];
    if (healthEntry?.careerEnding === true) {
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
    const isNewlyDrafted = player.isRookie && player.draftYear !== null && player.draftYear === state.seasonYear + 1;
    if (isNewlyDrafted) {
      nextPlayers.push(player);
      continue;
    }
    const regularStats = regularStatsByPlayer.get(player.playerId);
    const teamRegularGames = teamRegularGamesFor(player.teamId);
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
    const gamesMissedThisSeason =
      hasRegularStatsSnapshot && teamRegularGames > 0 ? Math.max(0, teamRegularGames - (regularStats?.gamesPlayed ?? 0)) : 0;
    const role: ProgressionRole = progressionRoleOf(player.summaryRatings.overallRating, minutesPerGame);
    const careerSeed = universeProgressionCareerSeed(state.runSeed, player.playerId);
    const mentorshipLevel = mentorshipFor(state, player);
    const result = simulatePlayerProgression({
      seed: careerSeed,
      years: 1,
      yearOffset: seasonIndex,
      player: {
        playerId: player.playerId,
        displayName: player.displayName,
        positions: player.positions.playable,
        age: player.age,
        ratings: player.detailedRatings,
        tendencies: player.tendencies,
        minutesPerGame,
        mentorship: mentorshipLevel,
        trajectory: player.trajectory,
        ...(player.boomOrBustOutcome === undefined ? {} : { boomOrBustOutcome: player.boomOrBustOutcome }),
        role,
        peakOverall: player.peakOverall,
        potentialOverall: player.potentialOverall,
        baselineSummary: player.summaryRatings,
      },
    });
    const last = result.rows[result.rows.length - 1];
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
        ? (labPlan.focusFamily ?? null)
        : userPlan
          ? state.coaching.trainingFocus !== undefined && state.coaching.trainingFocus !== null
            ? FOCUS_FAMILY[state.coaching.trainingFocus]
            : null
          : (cpuPlan?.focusFamily ?? null);
    let modifiers = universeTrainingModifiers({
      intensity,
      focusFamily,
      offseasonProgram: userPlan ? state.coaching.offseasonProgram : undefined,
      developmentFocus,
      developmentMinutes,
      assessment,
    });
    if (labPlan?.growthMultiplier !== undefined && labPlan.growthMultiplier !== 1) {
      modifiers = { ...modifiers, growth: clamp(modifiers.growth * labPlan.growthMultiplier, 0.35, 2.4), active: true };
    }
    const fractionalSeedKey = `${state.runSeed}:hs-fractional:${String(state.seasonYear)}:${player.playerId}`;
    const trainingAdjusted = applyTrainingToRatings({
      ratings: last.ratings,
      familyDeltas: last.familyDeltas,
      modifiers,
      offseasonProgram: userPlan ? state.coaching.offseasonProgram : undefined,
      developmentFocus,
      developmentMinutes,
      age: player.age,
      seedKey: fractionalSeedKey,
    });
    const identityRatings = applyIdentityToRatings({
      ratings: trainingAdjusted,
      familyDeltas: last.familyDeltas,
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
    if (player.age <= 26 && gamesMissedThisSeason >= 18) growthScale *= 0.55;
    const growthScaledRatings = applyGrowthScaleToRatings({
      ratings: identityRatings,
      familyDeltas: last.familyDeltas,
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
        const familyAvg = (family: ProgressionSkillFamily): number => {
          const keys = SKILL_FAMILY_RATINGS[family];
          return keys.reduce((sum, key) => sum + (ratingsRecord[key] ?? 0), 0) / keys.length;
        };
        const topFamilies = (Object.keys(SKILL_FAMILY_RATINGS) as ProgressionSkillFamily[])
          .sort((a, b) => familyAvg(b) - familyAvg(a))
          .slice(0, 2);
        const bumped: Record<string, number> = { ...ratingsRecord };
        for (const family of topFamilies) {
          for (const key of SKILL_FAMILY_RATINGS[family]) {
            bumped[key] = clamp((bumped[key] ?? 0) + 2, 0, 99);
          }
        }
        finalRatings = bumped as unknown as SimulationRatings;
      }
    }
    // Keep the seeded baseline anchoring: apply only the training/chaos delta
    // between the raw summaries to the anchored seeded summary.
    const summary =
      finalRatings === last.ratings
        ? { overall: last.overall, offense: last.offense, defense: last.defense }
        : (() => {
            const before = progressionSummaryOf(last.ratings, last.tendencies, player.positions.playable);
            const after = progressionSummaryOf(finalRatings, last.tendencies, player.positions.playable);
            return {
              overall: clamp(last.overall + (after.overall - before.overall), 40, 99),
              offense: clamp(last.offense + (after.offense - before.offense), 40, 99),
              defense: clamp(last.defense + (after.defense - before.defense), 40, 99),
            };
          })();

    const finalOverall = Math.round(summary.overall);
    const peakDrop = Math.max(0, result.peakOverall - finalOverall);
    const stillEliteStarter = finalOverall >= 84 && last.age <= 38 && peakDrop <= 8 && minutesPerGame >= 22;
    const attritionChance = lateCareerAttritionChance({ age: last.age, overall: finalOverall, peakOverall: result.peakOverall });
    const attrited =
      attritionChance > 0 &&
      createRng(`${state.runSeed}:late-attrition:${String(state.seasonYear)}:${player.playerId}`).next() < attritionChance;
    if ((result.retirement !== null && !stillEliteStarter) || (attrited && !stillEliteStarter) || last.age > 45) {
      retirements.push({
        playerId: player.playerId,
        displayName: player.displayName,
        teamId: player.teamId,
        age: Math.min(60, last.age),
        overall: finalOverall,
        seasonKey: state.seasonKey,
        ...(attrited && result.retirement === null ? { reason: 'Late-career attrition' } : {}),
      });
      continue;
    }

    const isIronman = player.identity?.traits.includes('iron-man') === true;
    const durabilityLoss =
      (last.age >= 32 && !(isIronman && last.age <= 35 && last.age % 2 === 1) ? 1 : 0) +
      (gamesMissedThisSeason >= 25 && last.age <= 30 ? 1 : 0);
    const nextDurability = { ...player.durability, rating: clamp(Math.round(player.durability.rating - durabilityLoss), 45, 95) };

    progressed += 1;
    // Snapshot the season just played before ratings are overwritten, so the
    // profile can show season-by-season gains/losses. Purely additive:
    // recording history never feeds back into progression math or seeds.
    const statsSnapshot = buildUniverseDevelopmentStats(
      regularStatsByPlayer.get(player.playerId),
      impactByPlayer.get(player.playerId) ?? null,
    );
    const developmentEntry = {
      seasonYear: state.seasonYear,
      seasonKey: state.seasonKey,
      age: clamp(player.age, 18, 45),
      overall: Math.round(player.summaryRatings.overallRating),
      offense: Math.round(player.summaryRatings.offenseRating),
      defense: Math.round(player.summaryRatings.defenseRating),
      potentialOverall: Math.round(player.potentialOverall),
      ...(statsSnapshot === null ? {} : { stats: statsSnapshot }),
    };
    const nextPotentialOverall = dynamicPotentialAfterSeason({
      runSeed: state.runSeed,
      seasonYear: state.seasonYear,
      player,
      profile: resolveCareerTrajectoryProfile(careerSeed, player.playerId, player.trajectory),
      previousOverall: Math.round(player.summaryRatings.overallRating),
      finalOverall,
      nextAge: last.age,
      resultPotentialOverall: result.potentialOverall,
      resultPeakOverall: result.peakOverall,
    });
    nextPlayers.push({
      ...player,
      developmentHistory: [...(player.developmentHistory ?? []), developmentEntry].slice(-20),
      age: clamp(last.age, 18, 45),
      detailedRatings: finalRatings,
      tendencies: last.tendencies,
      durability: nextDurability,
      summaryRatings: {
        overallRating: finalOverall,
        offenseRating: Math.round(summary.offense),
        defenseRating: Math.round(summary.defense),
      },
      peakOverall: Math.max(player.peakOverall, result.peakOverall, finalOverall),
      potentialOverall: nextPotentialOverall,
      trajectory: result.trajectory,
    });
  }
  state.players = nextPlayers.sort((left, right) => compareIds(left.playerId, right.playerId));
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
      if (poolHealth !== undefined) {
        poolHealth.players = Object.fromEntries(Object.entries(poolHealth.players).filter(([entryId]) => entryId !== player.playerId));
      }
      continue;
    }
    const faMinutes = player.age <= 24 ? 6 : 2;
    const careerSeed = universeProgressionCareerSeed(state.runSeed, player.playerId);
    const result = simulatePlayerProgression({
      seed: careerSeed,
      years: 1,
      yearOffset: seasonIndex,
      player: {
        playerId: player.playerId,
        displayName: player.displayName,
        positions: player.positions.playable,
        age: player.age,
        ratings: player.detailedRatings,
        tendencies: player.tendencies,
        minutesPerGame: faMinutes,
        mentorship: 'none',
        trajectory: player.trajectory,
        ...(player.boomOrBustOutcome === undefined ? {} : { boomOrBustOutcome: player.boomOrBustOutcome }),
        role: progressionRoleOf(player.summaryRatings.overallRating, faMinutes),
        peakOverall: player.peakOverall,
        potentialOverall: player.potentialOverall,
        baselineSummary: player.summaryRatings,
      },
    });
    const last = result.rows[result.rows.length - 1];
    if (last === undefined) {
      nextFreeAgents.push({ ...player, age: clamp(player.age + 1, 18, 45) });
      continue;
    }
    const finalOverall = Math.round(last.overall);
    const attritionChance = lateCareerAttritionChance({ age: last.age, overall: finalOverall, peakOverall: result.peakOverall });
    const attrited =
      attritionChance > 0 &&
      createRng(`${state.runSeed}:fa-late-attrition:${String(state.seasonYear)}:${player.playerId}`).next() < attritionChance;
    if (result.retirement !== null || attrited || last.age > 42 || (last.age >= 36 && finalOverall < 66)) {
      retirements.push({
        playerId: player.playerId,
        displayName: player.displayName,
        teamId: player.teamId,
        age: Math.min(60, last.age),
        overall: finalOverall,
        seasonKey: state.seasonKey,
        reason: 'Retired from free agency',
      });
      if (poolHealth !== undefined) {
        poolHealth.players = Object.fromEntries(Object.entries(poolHealth.players).filter(([entryId]) => entryId !== player.playerId));
      }
      continue;
    }
    const durabilityLoss = last.age >= 32 ? 1 : 0;
    const nextDurability = { ...player.durability, rating: clamp(Math.round(player.durability.rating - durabilityLoss), 45, 95) };
    const nextPotentialOverall = dynamicPotentialAfterSeason({
      runSeed: state.runSeed,
      seasonYear: state.seasonYear,
      player,
      profile: resolveCareerTrajectoryProfile(careerSeed, player.playerId, player.trajectory),
      previousOverall: Math.round(player.summaryRatings.overallRating),
      finalOverall,
      nextAge: last.age,
      resultPotentialOverall: result.potentialOverall,
      resultPeakOverall: result.peakOverall,
    });
    nextFreeAgents.push({
      ...player,
      age: clamp(last.age, 18, 45),
      detailedRatings: last.ratings,
      tendencies: last.tendencies,
      durability: nextDurability,
      summaryRatings: { overallRating: finalOverall, offenseRating: Math.round(last.offense), defenseRating: Math.round(last.defense) },
      peakOverall: Math.max(player.peakOverall, result.peakOverall, finalOverall),
      potentialOverall: nextPotentialOverall,
      trajectory: result.trajectory,
    });
  }
  nextFreeAgents.sort(
    (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
  );
  state.freeAgentPlayers = nextFreeAgents.slice(0, 400);
  state.progression = { completed: true, retirements };
  syncUniverseCoaching(state);
  ensureHealthForRoster(state);
  return { progressed, retirements };
}
