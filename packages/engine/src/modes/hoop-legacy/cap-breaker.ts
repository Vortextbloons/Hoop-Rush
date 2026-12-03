import {
  HOOP_LEGACY_CAP_BREAKER_RULES_VERSION,
  franchiseIdSchema,
  idSchema,
  playableSlotGroups,
  seasonDigestHex,
  type HoopLegacyCapBreakerGrant,
  type HoopLegacyCareerRole,
  type HoopLegacyEarnedCapBreakerActivity,
  type HoopLegacyPlayerSeasonSummary,
  type CommandId,
  type PlayerId,
  type Position,
  type Seed,
  type SeasonKey,
  type SimulationPlayer,
  type SlotGroup,
} from '@hoop-rush/data-contracts';
import { hoopLegacyPlayerOverall } from './roster-moves.ts';
import type { HoopLegacyRatingKey } from './prospect.ts';

/**
 * V1.5 career cap breakers. A standard capped career may earn at most one
 * breaker from a completed season's role-specific performance; an occasional
 * veteran offer can instead carry one explicit contract perk. Starting
 * breakers stay owned by the Rise and Origin Stories builders.
 */
export const HOOP_LEGACY_EARNED_CAP_BREAKER_RULES = Object.freeze({
  version: HOOP_LEGACY_CAP_BREAKER_RULES_VERSION,
  /** A season needs a real rotation sample before it can award a breaker. */
  minimumRegularSeasonGames: 18,
  minimumMinutesPerGame: 12,
  maximumEarnedPerCareer: 1,
  absoluteRatingMaximum: 99,
  pointsPerBreaker: 1,
});

export interface HoopLegacyEarnedCapBreakerQualificationInput {
  readonly summary: HoopLegacyPlayerSeasonSummary;
  readonly positions: readonly Position[];
  readonly role: HoopLegacyCareerRole | null;
}

export interface HoopLegacyEarnedCapBreakerQualification {
  readonly activity: HoopLegacyEarnedCapBreakerActivity | null;
  readonly label: string | null;
  readonly gamesPlayed: number;
  readonly minutesPerGame: number;
  readonly reason: string;
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function primaryGroupOf(positions: readonly Position[]): SlotGroup {
  return playableSlotGroups(positions)[0] ?? 'F';
}

function perGame(total: number, gamesPlayed: number): number {
  return gamesPlayed <= 0 ? 0 : total / gamesPlayed;
}

/**
 * One role-specific qualifying activity per position group. Every group keeps a
 * credible defensive path that does not require scoring, so a low-scoring
 * stopper or rim protector can earn the same career breaker as a scorer.
 */
function activityFor(input: {
  readonly group: SlotGroup;
  readonly gamesPlayed: number;
  readonly points: number;
  readonly rebounds: number;
  readonly assists: number;
  readonly steals: number;
  readonly blocks: number;
  readonly tpm: number;
  readonly tpa: number;
  readonly fgm: number;
  readonly fga: number;
}): { readonly activity: HoopLegacyEarnedCapBreakerActivity; readonly label: string } | null {
  const steals = perGame(input.steals, input.gamesPlayed);
  const blocks = perGame(input.blocks, input.gamesPlayed);
  if (input.group === 'G') {
    if (steals >= 1.2 || steals + blocks >= 1.8) {
      return {
        activity: 'perimeter-defense',
        label: `Perimeter defense: ${String(round(steals))} steals and ${String(round(blocks))} blocks per game.`,
      };
    }
    const assists = perGame(input.assists, input.gamesPlayed);
    if (assists >= 5.5) {
      return {
        activity: 'playmaking',
        label: `Playmaking: ${String(round(assists))} assists per game.`,
      };
    }
    const points = perGame(input.points, input.gamesPlayed);
    if (points >= 18) {
      return {
        activity: 'scoring',
        label: `Scoring load: ${String(round(points))} points per game.`,
      };
    }
    return null;
  }
  if (input.group === 'C') {
    if (blocks >= 1.4) {
      return {
        activity: 'rim-protection',
        label: `Rim protection: ${String(round(blocks))} blocks per game.`,
      };
    }
    const rebounds = perGame(input.rebounds, input.gamesPlayed);
    if (rebounds >= 9.5) {
      return {
        activity: 'rebounding',
        label: `Glass work: ${String(round(rebounds))} rebounds per game.`,
      };
    }
    const points = perGame(input.points, input.gamesPlayed);
    const accuracy = input.fga > 0 ? input.fgm / input.fga : 0;
    if (points >= 15 && accuracy >= 0.54) {
      return {
        activity: 'interior-scoring',
        label: `Interior scoring: ${String(round(points))} points per game on ${String(round(accuracy * 100, 1))}% shooting.`,
      };
    }
    return null;
  }
  if (steals + blocks >= 1.6 || steals >= 1.1) {
    return {
      activity: 'perimeter-defense',
      label: `Wing defense: ${String(round(steals))} steals and ${String(round(blocks))} blocks per game.`,
    };
  }
  const tpm = perGame(input.tpm, input.gamesPlayed);
  const tpa = perGame(input.tpa, input.gamesPlayed);
  if (tpm >= 2 && tpa >= 5) {
    return {
      activity: 'spacing',
      label: `Spacing: ${String(round(tpm))} threes on ${String(round(tpa))} attempts per game.`,
    };
  }
  const points = perGame(input.points, input.gamesPlayed);
  if (points >= 16) {
    return {
      activity: 'scoring',
      label: `Scoring load: ${String(round(points))} points per game.`,
    };
  }
  return null;
}

/** Recomputes the earned breaker from the saved season line and live role. */
export function hoopLegacyEarnedCapBreakerQualification(
  input: HoopLegacyEarnedCapBreakerQualificationInput,
): HoopLegacyEarnedCapBreakerQualification {
  const totals = input.summary.regularSeason;
  const gamesPlayed = totals.gamesPlayed;
  const minutesPerGame = gamesPlayed <= 0 ? 0 : totals.seconds / 60 / gamesPlayed;
  if (input.role === null || input.role.assignment === 'reserve') {
    return {
      activity: null,
      label: null,
      gamesPlayed,
      minutesPerGame,
      reason: 'The season did not include a rotation role.',
    };
  }
  if (gamesPlayed < HOOP_LEGACY_EARNED_CAP_BREAKER_RULES.minimumRegularSeasonGames) {
    return {
      activity: null,
      label: null,
      gamesPlayed,
      minutesPerGame,
      reason: `At least ${String(HOOP_LEGACY_EARNED_CAP_BREAKER_RULES.minimumRegularSeasonGames)} games are needed.`,
    };
  }
  if (minutesPerGame < HOOP_LEGACY_EARNED_CAP_BREAKER_RULES.minimumMinutesPerGame) {
    return {
      activity: null,
      label: null,
      gamesPlayed,
      minutesPerGame,
      reason: `At least ${String(HOOP_LEGACY_EARNED_CAP_BREAKER_RULES.minimumMinutesPerGame)} minutes per game are needed.`,
    };
  }
  const qualified = activityFor({
    group: primaryGroupOf(input.positions),
    gamesPlayed,
    points: totals.points,
    rebounds: totals.rebounds,
    assists: totals.assists,
    steals: totals.steals,
    blocks: totals.blocks,
    tpm: totals.tpm,
    tpa: totals.tpa,
    fgm: totals.fgm,
    fga: totals.fga,
  });
  return qualified === null
    ? {
        activity: null,
        label: null,
        gamesPlayed,
        minutesPerGame,
        reason: 'The role-specific qualifying activity was not reached.',
      }
    : {
        activity: qualified.activity,
        label: qualified.label,
        gamesPlayed,
        minutesPerGame,
        reason: qualified.label,
      };
}

/** Stable identity for the one earned breaker a career can hold. */
export function hoopLegacyEarnedCapBreakerGrantId(input: {
  readonly universeId: string;
  readonly careerId: string;
  readonly seasonKey: SeasonKey;
  readonly activity: HoopLegacyEarnedCapBreakerActivity;
}): HoopLegacyCapBreakerGrant['grantId'] {
  return idSchema.parse(
    `hl-cap-breaker-earned-${seasonDigestHex(
      `hoop-legacy-earned-cap-breaker-v1\u0000${input.universeId}\u0000${input.careerId}\u0000${input.seasonKey}\u0000${input.activity}`,
    )}`,
  );
}

export function createHoopLegacyEarnedCapBreakerGrant(input: {
  readonly universeId: string;
  readonly careerId: string;
  readonly seasonKey: SeasonKey;
  readonly activity: HoopLegacyEarnedCapBreakerActivity;
  readonly label: string;
  readonly grantedAtIso: string;
}): HoopLegacyCapBreakerGrant {
  return {
    grantId: hoopLegacyEarnedCapBreakerGrantId(input),
    source: { kind: 'earned', seasonKey: input.seasonKey, activity: input.activity },
    label: input.label,
    grantedAtIso: input.grantedAtIso,
    spent: null,
  };
}

/** Stable identity for the breaker carried by one real contract offer. */
export function hoopLegacyContractCapBreakerGrantId(
  offerId: string,
): HoopLegacyCapBreakerGrant['grantId'] {
  return idSchema.parse(
    `hl-cap-breaker-contract-${seasonDigestHex(
      `hoop-legacy-contract-cap-breaker-v1\u0000${offerId}`,
    )}`,
  );
}

export function createHoopLegacyContractCapBreakerGrant(input: {
  readonly offerId: string;
  readonly franchiseId: string;
  readonly seasonKey: SeasonKey;
  readonly grantedAtIso: string;
}): HoopLegacyCapBreakerGrant {
  return {
    grantId: hoopLegacyContractCapBreakerGrantId(input.offerId),
    source: {
      kind: 'contract',
      seasonKey: input.seasonKey,
      offerId: idSchema.parse(input.offerId),
      franchiseId: franchiseIdSchema.parse(input.franchiseId),
    },
    label: 'Rare contract perk: one-time cap breaker.',
    grantedAtIso: input.grantedAtIso,
    spent: null,
  };
}

export interface HoopLegacyCappedPlayerState {
  readonly player: SimulationPlayer;
  readonly developmentCaps?: Readonly<Record<HoopLegacyRatingKey, number>>;
}

export type HoopLegacyCapBreakerSpendResult =
  | {
      readonly ok: true;
      readonly developmentCaps: Readonly<Record<HoopLegacyRatingKey, number>>;
      readonly grant: HoopLegacyCapBreakerGrant;
      readonly capBefore: number;
      readonly capAfter: number;
      readonly current: number;
      readonly overall: number;
    }
  | {
      readonly ok: false;
      readonly reason: 'unknown-grant' | 'already-spent' | 'uncapped-career' | 'at-ceiling';
    };

/**
 * Applies one breaker to one development cap. The current rating and the
 * effective overall are read but never written; only the stored cap moves.
 */
export function spendHoopLegacyCapBreaker(input: {
  readonly player: HoopLegacyCappedPlayerState;
  readonly grants: readonly HoopLegacyCapBreakerGrant[];
  readonly grantId: string;
  readonly rating: HoopLegacyRatingKey;
  readonly atIso: string;
  readonly commandId: CommandId;
  readonly revisionAfter: number;
}): HoopLegacyCapBreakerSpendResult {
  const caps = input.player.developmentCaps;
  if (caps === undefined) return { ok: false, reason: 'uncapped-career' };
  const grant = input.grants.find((candidate) => candidate.grantId === input.grantId);
  if (grant === undefined) return { ok: false, reason: 'unknown-grant' };
  if (grant.spent !== null) return { ok: false, reason: 'already-spent' };
  const capBefore = caps[input.rating];
  if (capBefore >= HOOP_LEGACY_EARNED_CAP_BREAKER_RULES.absoluteRatingMaximum) {
    return { ok: false, reason: 'at-ceiling' };
  }
  const capAfter = capBefore + HOOP_LEGACY_EARNED_CAP_BREAKER_RULES.pointsPerBreaker;
  return {
    ok: true,
    developmentCaps: { ...caps, [input.rating]: capAfter },
    grant: {
      ...grant,
      spent: {
        rating: input.rating,
        atIso: input.atIso,
        commandId: input.commandId,
        revisionAfter: input.revisionAfter,
        capBefore,
        capAfter,
      },
    },
    capBefore,
    capAfter,
    current: input.player.player.ratings[input.rating],
    overall: hoopLegacyPlayerOverall(input.player.player),
  };
}

/**
 * One free-agent market in eight carries the explicit cap-breaker perk. The
 * market identity fixes both the rarity draw and the single offer that carries
 * it, so a reload never re-rolls either.
 */
export const HOOP_LEGACY_FREE_AGENCY_CAP_BREAKER_PERK_ONE_IN = 8;

export function hoopLegacyFreeAgentMarketCarriesCapBreakerPerk(input: {
  readonly seed: Seed;
  readonly seasonKey: SeasonKey;
  readonly playerId: PlayerId;
}): boolean {
  const digest = seasonDigestHex(
    `hoop-legacy-free-agency-cap-breaker-v1\u0000${input.seed}\u0000${input.seasonKey}\u0000${input.playerId}`,
  );
  return (
    Number.parseInt(digest.slice(0, 8), 16) % HOOP_LEGACY_FREE_AGENCY_CAP_BREAKER_PERK_ONE_IN === 0
  );
}
