import type {
  HotSeatPlayer,
  HotSeatRetirementRecord,
  HotSeatState,
  HotSeatTrainingFocus,
  HotSeatTrainingIntensity,
  ProgressionMentorship,
  ProgressionRole,
  SimulationRatings,
} from '@hoop-rush/data-contracts';
import type { ProgressionSkillFamily } from '@hoop-rush/data-contracts';
import {
  SKILL_FAMILY_RATINGS,
  progressionRoleOf,
  progressionSummaryOf,
  simulatePlayerProgression,
} from '../../../progression/index.ts';
import { minutesBaselineOf } from '../../../league/rotation.ts';
import { ensureHotSeatAwardsLocks } from '../awards.ts';
import { ensureHealthForRoster, hotSeatPlayerStatsMap } from './game-sim.ts';
import { evaluateHotSeatMorale, type PlayerMoraleAssessment } from '../morale.ts';
import { hotSeatProgressionCareerSeed } from '../seeds.ts';
import { syncHotSeatCoaching } from '../state.ts';
import { coachabilityFor, workEthicGrowthMultiplier } from '../prospect-identity.ts';
import { clamp, compareIds } from '../util.ts';

const FOCUS_FAMILY: Readonly<Record<HotSeatTrainingFocus, ProgressionSkillFamily>> = {
  shooting: 'shooting',
  defense: 'defense',
  playmaking: 'iq',
  rebounding: 'rebounding',
  athleticism: 'athleticism',
  iq: 'iq',
};

export interface HotSeatTrainingModifiers {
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
export function hotSeatTrainingModifiers(input: {
  readonly intensity: HotSeatTrainingIntensity;
  readonly focusFamily: ProgressionSkillFamily | null;
  readonly offseasonProgram: HotSeatState['coaching']['offseasonProgram'];
  readonly developmentFocus: boolean;
  readonly developmentMinutes: number;
  readonly assessment: PlayerMoraleAssessment | null;
}): HotSeatTrainingModifiers {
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

function applyTrainingToRatings(input: {
  readonly ratings: SimulationRatings;
  readonly familyDeltas: Readonly<Record<ProgressionSkillFamily, number>>;
  readonly modifiers: HotSeatTrainingModifiers;
  readonly offseasonProgram: HotSeatState['coaching']['offseasonProgram'];
  readonly developmentFocus: boolean;
  readonly developmentMinutes: number;
  readonly age: number;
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
    const delta = input.familyDeltas[family] ?? 0;
    let multiplier = delta >= 0 ? modifiers.growth : modifiers.decline;
    if (delta >= 0) {
      if (modifiers.focusFamily === family) multiplier *= modifiers.focusGrowth;
      else if (extraFamilies.includes(family)) multiplier *= 1.25;
    }
    const extra = delta * (multiplier - 1);
    for (const key of SKILL_FAMILY_RATINGS[family]) {
      const current = next[key] ?? 0;
      next[key] = clamp(Math.round(current + extra), 0, 100);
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
  readonly identity: HotSeatPlayer['identity'];
}): SimulationRatings {
  const growth = workEthicGrowthMultiplier(input.identity);
  if (growth === 1) return input.ratings;
  const decline = clamp(2 - growth, 0.75, 1.25);
  const next: Record<string, number> = { ...(input.ratings as Record<string, number>) };
  for (const family of Object.keys(SKILL_FAMILY_RATINGS) as ProgressionSkillFamily[]) {
    const delta = input.familyDeltas[family] ?? 0;
    const multiplier = delta >= 0 ? growth : decline;
    const extra = delta * (multiplier - 1);
    if (extra === 0) continue;
    for (const key of SKILL_FAMILY_RATINGS[family]) {
      next[key] = clamp(Math.round((next[key] ?? 0) + extra), 0, 100);
    }
  }
  return next as SimulationRatings;
}

function mentorshipFor(state: HotSeatState, player: HotSeatPlayer): ProgressionMentorship {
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

export function advanceHotSeatProgression(state: HotSeatState): {
  progressed: number;
  retirements: HotSeatRetirementRecord[];
} {
  ensureHotSeatAwardsLocks(state);
  const statsByPlayer = hotSeatPlayerStatsMap(state);
  const seasonIndex = Math.max(0, state.seasonYear - state.header.startedSeasonYear);
  const retirements: HotSeatRetirementRecord[] = [];
  const nextPlayers: HotSeatPlayer[] = [];
  let progressed = 0;

  // Morale is evaluated once per team before anyone ages, so every player
  // is judged on the season that was actually played.
  const moraleByPlayer = new Map<string, PlayerMoraleAssessment>();
  for (const team of state.teams) {
    for (const assessment of evaluateHotSeatMorale(state, team.teamId).players) {
      moraleByPlayer.set(assessment.playerId, assessment);
    }
  }
  const isUserTeam = (player: HotSeatPlayer): boolean => player.teamId === state.userTeamId;

  for (const player of [...state.players].sort((left, right) =>
    compareIds(left.playerId, right.playerId),
  )) {
    const isNewlyDrafted =
      player.isRookie && player.draftYear !== null && player.draftYear === state.seasonYear + 1;
    if (isNewlyDrafted) {
      nextPlayers.push(player);
      continue;
    }
    const stats = statsByPlayer.get(player.playerId);
    const minutes =
      stats !== undefined && stats.gamesPlayed > 0
        ? stats.seconds / 60 / stats.gamesPlayed
        : minutesBaselineOf(player);
    const minutesPerGame = clamp(Math.round(minutes * 10) / 10, 0, 48);
    const role: ProgressionRole = progressionRoleOf(
      player.summaryRatings.overallRating,
      minutesPerGame,
    );
    const result = simulatePlayerProgression({
      seed: hotSeatProgressionCareerSeed(state.runSeed, player.playerId),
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
    const peakDrop = Math.max(0, result.peakOverall - last.overall);
    const stillEliteStarter =
      last.overall >= 82 && last.age <= 36 && peakDrop <= 5 && minutesPerGame >= 24;
    if ((result.retirement !== null && !stillEliteStarter) || last.age > 45) {
      retirements.push({
        playerId: player.playerId,
        displayName: player.displayName,
        teamId: player.teamId,
        age: Math.min(60, last.age),
        overall: Math.round(last.overall),
        seasonKey: state.seasonKey,
      });
      continue;
    }

    // Training & coaching plan (user team only; CPU teams train standard).
    const assessment = moraleByPlayer.get(player.playerId) ?? null;
    const userPlan = isUserTeam(player);
    const developmentFocus = userPlan && state.coaching.developmentPlayerId === player.playerId;
    // Development reps are earned by playing, not by a projection: a
    // zero-appearance player gets zero development minutes, however the
    // rotation plan (or his baseline) rates him.
    const developmentMinutes =
      assessment?.minutesSource === 'actual' ? assessment.actualMinutes : 0;
    const modifiers = hotSeatTrainingModifiers({
      intensity: userPlan ? (state.coaching.trainingIntensity ?? 'standard') : 'standard',
      focusFamily:
        userPlan &&
        state.coaching.trainingFocus !== undefined &&
        state.coaching.trainingFocus !== null
          ? FOCUS_FAMILY[state.coaching.trainingFocus]
          : null,
      offseasonProgram: userPlan ? state.coaching.offseasonProgram : undefined,
      developmentFocus,
      developmentMinutes,
      assessment,
    });
    const trainingAdjusted = applyTrainingToRatings({
      ratings: last.ratings,
      familyDeltas: last.familyDeltas,
      modifiers,
      offseasonProgram: userPlan ? state.coaching.offseasonProgram : undefined,
      developmentFocus,
      developmentMinutes,
      age: player.age,
    });
    const adjustedRatings = applyIdentityToRatings({
      ratings: trainingAdjusted,
      familyDeltas: last.familyDeltas,
      identity: player.identity,
    });
    // Keep the seeded baseline anchoring: apply only the training delta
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
              overall: clamp(last.overall + (after.overall - before.overall), 0, 100),
              offense: clamp(last.offense + (after.offense - before.offense), 0, 100),
              defense: clamp(last.defense + (after.defense - before.defense), 0, 100),
            };
          })();

    progressed += 1;
    nextPlayers.push({
      ...player,
      age: clamp(last.age, 18, 45),
      detailedRatings: adjustedRatings,
      tendencies: last.tendencies,
      summaryRatings: {
        overallRating: Math.round(summary.overall),
        offenseRating: Math.round(summary.offense),
        defenseRating: Math.round(summary.defense),
      },
      peakOverall: Math.max(player.peakOverall, result.peakOverall, Math.round(summary.overall)),
      potentialOverall: result.potentialOverall,
      trajectory: result.trajectory,
    });
  }
  state.players = nextPlayers.sort((left, right) => compareIds(left.playerId, right.playerId));
  state.progression = { completed: true, retirements };
  syncHotSeatCoaching(state);
  ensureHealthForRoster(state);
  return { progressed, retirements };
}
