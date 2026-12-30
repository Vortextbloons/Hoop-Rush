import {
  FULL_COURT_HEALTH_PROFILE_VERSION,
  type FullCourtHealthProfileSet,
  type Seed,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { hexSeed } from '../../challenge/seeds.ts';
import { clamp } from '../../domain/math.ts';
import type { EngineContext } from '../../sim/kernel.ts';
import type { Rng } from '../../sim/rng.ts';
import type { FullCourtPlayerLine } from './game.ts';

export const FULL_COURT_INJURY_VERSION = 'full-court-injury-v1';

const APPEARANCES_PER_RATE = 10_000;

const MIN_EXPOSURE_FACTOR = 0.5;
const MAX_EXPOSURE_FACTOR = 2;

const OPEN_DURATION_MIN = 14;
const OPEN_DURATION_MAX = 27;

const MIN_RETURN_SPACING_DAYS = 2;

export interface FullCourtInjuryEvent {
  readonly teamId: string;
  readonly playerId: SimulationPlayer['playerId'];
  readonly playerVersionId: string;
  readonly cohortId: string;
  readonly onsetDay: number;
  readonly gamesMissed: number;
  readonly availableFromDay: number;
  readonly projected: boolean;
  readonly inGame?: boolean;
  readonly period?: number;
  readonly clockSeconds?: number;
}

export interface FullCourtInjuryParticipant {
  readonly playerId: SimulationPlayer['playerId'];
  readonly playerVersionId: string | undefined;
  readonly historicalMpg: number | null;
  readonly workloadRiskMultiplier?: number;
  readonly seconds: number;
  readonly available: boolean;
}

export interface FullCourtInjuryFallbackProfile {
  readonly cohortId: string;
  readonly episodesPer10kAppearances: number;
}

export interface FullCourtInjuryDrawInput {
  readonly seed: Seed;
  readonly dayOffset: number;
  readonly teamId: string;
  readonly participants: readonly FullCourtInjuryParticipant[];
  readonly profiles: FullCourtHealthProfileSet;
  readonly futureDays?: readonly number[] | undefined;
  readonly context: EngineContext;
  readonly rateScale?: number;
  readonly excludePlayerIds?: readonly string[];
  readonly fallback?: FullCourtInjuryFallbackProfile;
}

export interface FullCourtInjuryReturnProjection {
  readonly availableFromDay: number;
  readonly projected: boolean;
}

export function fullCourtInjurySeed(seed: Seed, teamId: string, playerVersionId: string): Seed {
  return hexSeed(`hoop-rush:${FULL_COURT_INJURY_VERSION}:${seed}:${teamId}:${playerVersionId}`);
}

export function fullCourtInjuryParticipants(
  roster: readonly SimulationPlayer[],
  lines: readonly Pick<FullCourtPlayerLine, 'playerId' | 'seconds' | 'available'>[],
): readonly FullCourtInjuryParticipant[] {
  const byPlayerId = new Map(roster.map((player) => [player.playerId, player]));
  return lines.map((line) => {
    const player = byPlayerId.get(line.playerId);
    if (player === undefined) {
      throw new Error(`Full Court injury line references unknown player ${line.playerId}`);
    }
    return {
      playerId: line.playerId,
      playerVersionId: player.playerVersionId,
      historicalMpg: player.anchors?.minutesPerGame ?? null,
      seconds: line.seconds,
      available: line.available,
    };
  });
}

export function fullCourtInjuryExposureFactor(
  seconds: number,
  historicalMpg: number | null,
): number {
  if (historicalMpg === null || !Number.isFinite(historicalMpg) || historicalMpg <= 0) return 1;
  return clamp(seconds / (historicalMpg * 60), MIN_EXPOSURE_FACTOR, MAX_EXPOSURE_FACTOR);
}

export function projectFullCourtInjuryReturn(
  dayOffset: number,
  futureDays: readonly number[],
  gamesMissed: number,
): FullCourtInjuryReturnProjection {
  if (!Number.isSafeInteger(gamesMissed) || gamesMissed < 1) {
    throw new Error(`Full Court injury games missed must be a positive integer`);
  }
  validateFullCourtFutureDays(futureDays, dayOffset);
  if (gamesMissed <= futureDays.length) {
    const missedThrough = futureDays[gamesMissed - 1];
    if (missedThrough === undefined) throw new Error('Full Court injury calendar is incomplete');
    return { availableFromDay: missedThrough + 1, projected: false };
  }
  const covered = futureDays.length;
  const lastCovered = futureDays[covered - 1] ?? dayOffset;
  const spacing = returnSpacingDays(dayOffset, futureDays);
  return {
    availableFromDay: lastCovered + (gamesMissed - covered) * spacing + 1,
    projected: true,
  };
}

export function validateFullCourtFutureDays(
  futureDays: readonly number[],
  dayOffset: number,
): void {
  if (!Number.isSafeInteger(dayOffset) || dayOffset < 0) {
    throw new Error('Full Court injury day must be a nonnegative integer');
  }
  let previous = dayOffset;
  for (const day of futureDays) {
    if (!Number.isSafeInteger(day) || day <= previous) {
      throw new Error('Full Court future game days must be increasing integers after the game');
    }
    previous = day;
  }
}

function returnSpacingDays(dayOffset: number, futureDays: readonly number[]): number {
  let spacing = MIN_RETURN_SPACING_DAYS;
  let previous = dayOffset;
  for (const day of futureDays) {
    spacing = Math.max(spacing, day - previous);
    previous = day;
  }
  return spacing;
}

export function sampleGamesMissed(
  rng: Rng,
  durationCounts: readonly [number, number, number, number],
): number {
  const episodes = durationCounts.reduce((sum, count) => sum + count, 0);
  if (episodes <= 0) {
    throw new Error('Full Court injury cohort has no duration evidence');
  }
  const bucket = rng.weightedPick([0, 1, 2, 3] as const, durationCounts);
  if (bucket === 0) return 1;
  if (bucket === 1) return rng.nextInt(2, 3);
  if (bucket === 2) return rng.nextInt(4, 13);
  return rng.nextInt(OPEN_DURATION_MIN, OPEN_DURATION_MAX);
}

export function drawFullCourtInjuries(
  input: FullCourtInjuryDrawInput,
): readonly FullCourtInjuryEvent[] {
  const profileVersion: string = input.profiles.version;
  if (profileVersion !== FULL_COURT_HEALTH_PROFILE_VERSION) {
    throw new Error(`Unsupported Full Court health profile ${profileVersion}`);
  }
  const futureDays = input.futureDays ?? [];
  validateFullCourtFutureDays(futureDays, input.dayOffset);
  const rateScale = input.rateScale ?? 1;
  const excluded = new Set(input.excludePlayerIds ?? []);
  const events: FullCourtInjuryEvent[] = [];
  for (const participant of input.participants) {
    if (excluded.has(participant.playerId)) continue;
    if (!participant.available || participant.seconds <= 0) continue;
    const playerVersionId = participant.playerVersionId;
    const profile =
      playerVersionId === undefined ? undefined : input.profiles.players[playerVersionId];
    const fallback = input.fallback;
    const episodesPer10kAppearances =
      profile?.episodesPer10kAppearances ?? fallback?.episodesPer10kAppearances;
    const cohortId = profile?.cohortId ?? fallback?.cohortId;
    if (episodesPer10kAppearances === undefined || cohortId === undefined) continue;
    const cohort = input.profiles.cohorts[cohortId];
    if (cohort === undefined) {
      throw new Error(`Full Court injury profile references unknown cohort ${cohortId}`);
    }
    const probability = Math.min(
      1,
      (episodesPer10kAppearances / APPEARANCES_PER_RATE) *
        fullCourtInjuryExposureFactor(participant.seconds, participant.historicalMpg) *
        (participant.workloadRiskMultiplier ?? 1) *
        rateScale,
    );
    if (probability <= 0) continue;
    const profileKey = playerVersionId ?? participant.playerId;
    const rng = input.context.rngFactory(fullCourtInjurySeed(input.seed, input.teamId, profileKey));
    if (!rng.chance(probability)) continue;
    const gamesMissed = sampleGamesMissed(rng, cohort.durationCounts);
    const projection = projectFullCourtInjuryReturn(input.dayOffset, futureDays, gamesMissed);
    events.push({
      teamId: input.teamId,
      playerId: participant.playerId,
      playerVersionId: profileKey,
      cohortId,
      onsetDay: input.dayOffset,
      gamesMissed,
      availableFromDay: projection.availableFromDay,
      projected: projection.projected,
    });
  }
  return events;
}
