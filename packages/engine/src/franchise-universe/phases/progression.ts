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
import { ensureHealthForRoster, universePlayerStatsMap } from './game-sim.ts';
import {
  buildUniverseMoraleContext,
  evaluateUniverseMoraleWithContext,
  type PlayerMoraleAssessment,
} from '../morale.ts';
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

  return {
    growth,
    decline,
    focusFamily,
    focusGrowth,
    active: true,
  };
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
    input.offseasonProgram === 'skills'
      ? ['shooting', 'iq']
      : input.offseasonProgram === 'strength'
        ? ['athleticism', 'rebounding']
        : [];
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
      next[key] = clamp(
        applyFractionalDelta(current, extra, `${input.seedKey}:training:${family}:${key}`),
        0,
        100,
      );
    }
  }
  // Development focus with real minutes earns a visible rep bonus in the
  // trained family (shooting when no focus is chosen).
  if (
    input.developmentFocus &&
    input.developmentMinutes >= 10 &&
    input.age < 30 &&
    modifiers.focusFamily !== null
  ) {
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
      next[key] = clamp(
        applyFractionalDelta(next[key] ?? 0, extra, `${input.seedKey}:identity:${family}:${key}`),
        0,
        100,
      );
    }
  }
  return next as SimulationRatings;
}

function mentorshipFor(state: UniverseState, player: UniversePlayer): ProgressionMentorship {
  const teammates = state.players.filter(
    (entry) => entry.teamId === player.teamId && entry.playerId !== player.playerId,
  );
  if (
    teammates.some(
      (entry) =>
        entry.age >= 30 &&
        entry.summaryRatings.overallRating >= 80 &&
        minutesBaselineOf(entry) >= 24,
    )
  ) {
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
): {
  intensity: UniverseTrainingIntensity;
  focusFamily: ProgressionSkillFamily | null;
  developmentFocus: boolean;
} {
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
    return {
      intensity: 'standard',
      focusFamily: player.age <= 25 ? 'defense' : 'shooting',
      developmentFocus: false,
    };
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
    const slumpChance =
      player.trajectory === 'Boom-or-Bust' ? 0.065 : workEthic < 42 ? 0.06 : 0.025;
    const roll = rng.next();
    if (roll < breakoutChance) {
      shift = rng.nextInt(3, 6);
    } else if (roll < breakoutChance + slumpChance) {
      shift = -rng.nextInt(2, 5);
    }
  } else if (age >= 32) {
    // Realistic mid-30s aging slide + occasional cliff year; Ageless Ironmen
    // resist the worst of it, low durability / bigs feel it sooner.
    const isIronman =
      player.trajectory === 'Ageless Ironman' ||
      player.identity?.traits.includes('iron-man') === true;
    const isBig = player.positions.primary === 'C' || player.positions.primary === 'PF';
    const baseSlide = age >= 37 ? 2.6 : age >= 35 ? 1.8 : age >= 33 ? 1.1 : 0.5;
    const durabilityFactor = player.durability.rating < 60 ? 1.35 : 1;
    const scaledSlide = baseSlide * durabilityFactor * (isIronman ? 0.45 : isBig ? 1.15 : 1);
    const cliffChance =
      (age >= 36 ? 0.24 : age >= 34 ? 0.14 : 0.07) * (isIronman ? 0.4 : 1) * durabilityFactor;
    const renaissanceChance = age <= 34 ? 0.03 : 0.015;
    const roll = rng.next();
    if (roll < cliffChance) {
      shift = -rng.nextInt(3, 6);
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
      const roll = createRng(
        `${input.runSeed}:hs-potential-boom:${String(input.seasonYear)}:${player.playerId}`,
      ).next();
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

export function advanceUniverseProgression(
  state: UniverseState,
  options?: { readonly experiment?: UniverseRuntimeHooks },
): {
  progressed: number;
  retirements: UniverseRetirementRecord[];
} {
  ensureUniverseAwardsLocks(state);
  const statsByPlayer = universePlayerStatsMap(state);
  const regularStatsByPlayer = new Map(
    universeRegularStatsRows(state).map((row) => [row.playerId, row] as const),
  );
  const impactByPlayer = new Map(
    buildUniverseLeagueImpact(state).rows.map((row) => [row.player.playerId, row] as const),
  );
  const seasonIndex = Math.max(0, state.seasonYear - state.header.startedSeasonYear);
  const retirements: UniverseRetirementRecord[] = [];
  const nextPlayers: UniversePlayer[] = [];
  let progressed = 0;

  // Morale is evaluated once per team before anyone ages, so every player
  // is judged on the season that was actually played.
  const moraleByPlayer = new Map<string, PlayerMoraleAssessment>();
  const moraleContext = buildUniverseMoraleContext(state);
  for (const team of state.teams) {
    for (const assessment of evaluateUniverseMoraleWithContext(moraleContext, team.teamId)
      .players) {
      moraleByPlayer.set(assessment.playerId, assessment);
    }
  }
  const isUserTeam = (player: UniversePlayer): boolean => player.teamId === state.userTeamId;

  for (const player of [...state.players].sort((left, right) =>
    compareIds(left.playerId, right.playerId),
  )) {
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
    const isNewlyDrafted =
      player.isRookie && player.draftYear !== null && player.draftYear === state.seasonYear + 1;
    if (isNewlyDrafted) {
      nextPlayers.push(player);
      continue;
    }
    const stats = statsByPlayer.get(player.playerId);
    // Minutes actually played drive development. A zero-appearance season
    // earns only capped practice reps, not full baseline-minutes credit —
    // sitting behind veterans cannot out-develop playing 8 MPG.
    const minutes =
      stats === undefined
        ? minutesBaselineOf(player)
        : stats.gamesPlayed > 0
          ? stats.seconds / 60 / stats.gamesPlayed
          : clamp(minutesBaselineOf(player) * 0.35, 0, 8);
    const minutesPerGame = clamp(Math.round(minutes * 10) / 10, 0, 48);
    const role: ProgressionRole = progressionRoleOf(
      player.summaryRatings.overallRating,
      minutesPerGame,
    );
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
        minutesPerGame,
        mentorship: mentorshipFor(state, player),
        trajectory: player.trajectory,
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
    const labPlan =
      options?.experiment?.trainingPlanFor?.({
        state,
        teamId: player.teamId,
        player,
        isUser: userPlan,
      }) ?? null;
    const cpuPlan = userPlan ? null : aiTrainingPlanFor(state, player.teamId, player);
    const developmentFocus =
      labPlan?.developmentFocus ??
      (userPlan
        ? state.coaching.developmentPlayerId === player.playerId
        : cpuPlan?.developmentFocus === true);
    // Development reps are earned by playing, not by a projection: a
    // zero-appearance player gets zero development minutes, however the
    // rotation plan (or his baseline) rates him.
    const developmentMinutes =
      assessment?.minutesSource === 'actual' ? assessment.actualMinutes : 0;
    const intensity =
      labPlan?.intensity ??
      (userPlan
        ? (state.coaching.trainingIntensity ?? 'standard')
        : (cpuPlan?.intensity ?? 'standard'));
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
      modifiers = {
        ...modifiers,
        growth: clamp(modifiers.growth * labPlan.growthMultiplier, 0.35, 2.4),
        active: true,
      };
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
    const chaos = controlledChaosRatingShift({
      state,
      seasonIndex,
      player,
      ratings: identityRatings,
      minutesPerGame,
      overall: last.overall,
    });
    const adjustedRatings = chaos.ratings;
    // Keep the seeded baseline anchoring: apply only the training/chaos delta
    // between the raw summaries to the anchored seeded summary.
    const summary =
      adjustedRatings === last.ratings
        ? { overall: last.overall, offense: last.offense, defense: last.defense }
        : (() => {
            const before = progressionSummaryOf(
              last.ratings,
              last.tendencies,
              player.positions.playable,
            );
            const after = progressionSummaryOf(
              adjustedRatings,
              last.tendencies,
              player.positions.playable,
            );
            return {
              overall: clamp(last.overall + (after.overall - before.overall), 40, 99),
              offense: clamp(last.offense + (after.offense - before.offense), 40, 99),
              defense: clamp(last.defense + (after.defense - before.defense), 40, 99),
            };
          })();

    const finalOverall = Math.round(summary.overall);
    const peakDrop = Math.max(0, result.peakOverall - finalOverall);
    const stillEliteStarter =
      finalOverall >= 84 && last.age <= 38 && peakDrop <= 8 && minutesPerGame >= 22;
    if ((result.retirement !== null && !stillEliteStarter) || last.age > 45) {
      retirements.push({
        playerId: player.playerId,
        displayName: player.displayName,
        teamId: player.teamId,
        age: Math.min(60, last.age),
        overall: finalOverall,
        seasonKey: state.seasonKey,
      });
      continue;
    }

    const isIronman = player.identity?.traits.includes('iron-man') === true;
    const durabilityLoss =
      last.age >= 32 && !(isIronman && last.age <= 35 && last.age % 2 === 1) ? 1 : 0;
    const nextDurability = {
      ...player.durability,
      rating: clamp(Math.round(player.durability.rating - durabilityLoss), 45, 95),
    };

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
      detailedRatings: adjustedRatings,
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
  state.progression = { completed: true, retirements };
  syncUniverseCoaching(state);
  ensureHealthForRoster(state);
  return { progressed, retirements };
}
