import {
  type HoopLegacyFreeAgentOffer,
  type HoopLegacyRiseRatingKeyFacts,
  type Seed,
  type SeasonKey,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { clamp } from '../../domain/math.ts';
import { createRng } from '../../sim/rng.ts';
import {
  createHoopLegacyFreeAgentOffers,
  hoopLegacyFreeAgencyTeamFit,
  type HoopLegacyFreeAgentCandidate,
  type HoopLegacyFreeAgentTeam,
} from './free-agency.ts';
import { hoopLegacyPlayerOverall } from './roster-moves.ts';

/** Unsigned tryouts an athlete may take in one NBA season before the calendar moves on. */
export const HOOP_LEGACY_UNSIGNED_RECOVERY_MAX_ATTEMPTS_PER_SEASON = 3;

export interface HoopLegacyUnsignedTryoutInput {
  readonly seed: Seed;
  readonly seasonKey: SeasonKey;
  readonly player: HoopLegacyFreeAgentCandidate & {
    readonly developmentCaps?: Readonly<Partial<Record<HoopLegacyRiseRatingKeyFacts, number>>>;
  };
  readonly team: HoopLegacyFreeAgentTeam;
  readonly focusRating: HoopLegacyRiseRatingKeyFacts;
}

export interface HoopLegacyUnsignedTryoutResult {
  readonly outcome: 'offer' | 'declined';
  readonly fit: number;
  readonly evidenceScore: number;
  readonly bar: number;
  readonly ratingBefore: number;
  readonly ratingAfter: number;
  readonly cap: number;
  readonly overallBefore: number;
  readonly overallAfter: number;
  /** The athlete after the specialist work, with the new overall. */
  readonly playerAfter: SimulationPlayer;
  /** Present only when the tryout earned a real, signable offer. */
  readonly offer: HoopLegacyFreeAgentOffer | null;
  readonly reason: string;
}

function agePenalty(age: number): number {
  if (age > 34) return (age - 34) * 2;
  if (age > 31) return age - 31;
  return 0;
}

function barFor(input: HoopLegacyUnsignedTryoutInput): number {
  const rng = createRng(
    `hoop-legacy-recovery-bar-v1:${input.seed}:${input.seasonKey}:${input.player.player.playerId}:${input.team.franchiseId}`,
  );
  return 64 + Math.floor(rng.next() * 7);
}

function declineReason(input: {
  readonly fit: number;
  readonly focusAfter: number;
  readonly overallAfter: number;
  readonly evidenceScore: number;
  readonly bar: number;
  readonly playersAhead: number;
}): string {
  if (input.fit < 55) {
    return `No convincing opening: ${String(input.playersAhead)} healthier players sit ahead at your position(s), so the club passed.`;
  }
  if (input.focusAfter < 70) {
    return 'The specialist skill is not yet convincing at NBA speed; the work is banked, but the club passed.';
  }
  if (input.overallAfter < 68) {
    return 'The overall résumé is still below what this bench spot demands; the club passed.';
  }
  return `The evidence (${String(input.evidenceScore)}) landed just under this club's bar (${String(input.bar)}); the work is banked for the next opening.`;
}

/**
 * Evaluates one saved unsigned tryout. The specialist work always banks its
 * one point toward the focus cap; the team then decides on the honest
 * evidence — fit at its real depth, the worked skill, the overall, and age —
 * against its own seeded bar. An earned offer is the same deterministic
 * contract the veteran market builds for that team.
 */
export function evaluateHoopLegacyUnsignedTryout(
  input: HoopLegacyUnsignedTryoutInput,
): HoopLegacyUnsignedTryoutResult {
  const player = input.player.player;
  const ratingBefore = player.ratings[input.focusRating];
  const cap = clamp(input.player.developmentCaps?.[input.focusRating] ?? 99, 0, 100);
  const ratingAfter = Math.min(cap, ratingBefore + 1);
  const playerAfter: SimulationPlayer = {
    ...player,
    ratings: { ...player.ratings, [input.focusRating]: ratingAfter },
  };
  const overallBefore = hoopLegacyPlayerOverall(player);
  const overallAfter = hoopLegacyPlayerOverall(playerAfter);
  playerAfter.overall = overallAfter;

  const fit = hoopLegacyFreeAgencyTeamFit(input.team, input.player);
  const evidenceScore = clamp(
    Math.round(0.4 * ratingAfter + 0.35 * overallAfter + 0.25 * fit) - agePenalty(input.player.age),
    0,
    100,
  );
  const bar = barFor(input);
  const outcome = evidenceScore >= bar ? 'offer' : 'declined';

  let offer: HoopLegacyFreeAgentOffer | null = null;
  if (outcome === 'offer') {
    const offers = createHoopLegacyFreeAgentOffers({
      seed: input.seed,
      seasonKey: input.seasonKey,
      player: { player: playerAfter, age: input.player.age },
      teams: [input.team],
      limit: 1,
    });
    offer = offers[0] ?? null;
    if (offer === null) {
      throw new Error('hoop legacy: an accepted tryout produced no offer for its team');
    }
  }

  const primary = player.positions[0];
  const playersAhead =
    primary === undefined
      ? 0
      : input.team.roster.filter(
          (candidate) =>
            candidate.player.playerId !== player.playerId &&
            candidate.player.positions.includes(primary) &&
            hoopLegacyPlayerOverall(candidate.player) > overallAfter,
        ).length;

  return {
    outcome,
    fit,
    evidenceScore,
    bar,
    ratingBefore,
    ratingAfter,
    cap,
    overallBefore,
    overallAfter,
    playerAfter,
    offer,
    reason:
      offer === null
        ? declineReason({
            fit,
            focusAfter: ratingAfter,
            overallAfter,
            evidenceScore,
            bar,
            playersAhead,
          })
        : `The club saw a real opening and the worked skill convinced them (${String(evidenceScore)} against a bar of ${String(bar)}); the offer below is theirs to sign.`,
  };
}

/**
 * Applies one tryout verdict to the saved market. The attempted team's old
 * terms never survive its own verdict: a decline removes that club for the
 * season, an acceptance replaces them with the earned offer.
 */
export function hoopLegacyUnsignedRecoveryOffers(input: {
  readonly currentOffers: readonly HoopLegacyFreeAgentOffer[];
  readonly franchiseId: string;
  readonly offer: HoopLegacyFreeAgentOffer | null;
}): readonly HoopLegacyFreeAgentOffer[] {
  const kept = input.currentOffers.filter((offer) => offer.franchiseId !== input.franchiseId);
  if (input.offer === null) return kept.slice(0, 5);
  return [input.offer, ...kept].slice(0, 5);
}
