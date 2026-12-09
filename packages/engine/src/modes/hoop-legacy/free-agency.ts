import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  franchiseIdSchema,
  idSchema,
  seasonDigestHex,
  type HoopLegacyCareerRole,
  type HoopLegacyFreeAgentOffer,
  type PlayerId,
  type Position,
  type Seed,
  type SeasonKey,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { clamp, compareStrings } from '../../domain/math.ts';
import { createRng, shuffle } from '../../sim/rng.ts';
import { hoopLegacyFreeAgentMarketCarriesCapBreakerPerk } from './cap-breaker.ts';
import { hoopLegacyPlayerOverall } from './roster-moves.ts';

export const HOOP_LEGACY_FREE_AGENCY_OFFER_LIMIT = 5;
export const HOOP_LEGACY_FREE_AGENCY_MINIMUM_SALARY = 1_000_000;

export interface HoopLegacyFreeAgentCandidate {
  readonly player: SimulationPlayer;
  readonly age: number;
}

export interface HoopLegacyFreeAgentTeam {
  readonly franchiseId: string;
  readonly roster: readonly HoopLegacyFreeAgentCandidate[];
}

export interface HoopLegacyFreeAgentOfferInput {
  readonly seed: Seed;
  readonly seasonKey: SeasonKey;
  readonly player: HoopLegacyFreeAgentCandidate;
  readonly teams: readonly HoopLegacyFreeAgentTeam[];
  readonly limit?: number;
}

function positionNeed(roster: readonly HoopLegacyFreeAgentCandidate[], position: Position): number {
  const atPosition = roster.filter((candidate) => candidate.player.positions.includes(position));
  const depth = atPosition.length;
  const best = atPosition.reduce(
    (top, candidate) => Math.max(top, hoopLegacyPlayerOverall(candidate.player)),
    0,
  );
  const depthScore = clamp(100 - depth * 18, 0, 100);
  const qualityScore = clamp(100 - Math.max(0, best - 62) * 2.5, 0, 100);
  return Math.round(depthScore * 0.6 + qualityScore * 0.4);
}

function teamFit(team: HoopLegacyFreeAgentTeam, player: HoopLegacyFreeAgentCandidate): number {
  if (player.player.positions.length === 0) return 50;
  const total = player.player.positions.reduce(
    (sum, position) => sum + positionNeed(team.roster, position),
    0,
  );
  return Math.round(total / player.player.positions.length);
}

/** Honest depth-fit of an unsigned candidate on one team (0–100). */
export function hoopLegacyFreeAgencyTeamFit(
  team: HoopLegacyFreeAgentTeam,
  player: HoopLegacyFreeAgentCandidate,
): number {
  return teamFit(team, player);
}

/** The role the offered team can credibly promise right now. */
function roleFor(input: {
  readonly roster: readonly HoopLegacyFreeAgentCandidate[];
  readonly player: HoopLegacyFreeAgentCandidate;
}): HoopLegacyCareerRole {
  const overall = hoopLegacyPlayerOverall(input.player.player);
  const better = input.roster.filter((candidate) => {
    if (candidate.player.playerId === input.player.player.playerId) return false;
    const other = hoopLegacyPlayerOverall(candidate.player);
    return (
      other > overall ||
      (other === overall && candidate.player.playerId < input.player.player.playerId)
    );
  }).length;
  if (better < 5) return { assignment: 'starter', minutesPerGame: 30 };
  if (better < 9) return { assignment: 'rotation', minutesPerGame: 22 };
  if (better < 12) return { assignment: 'bench', minutesPerGame: 14 };
  return { assignment: 'reserve', minutesPerGame: 7 };
}

function salaryFor(overall: number, fit: number): number {
  const base =
    overall >= 84
      ? 10_000_000
      : overall >= 79
        ? 7_000_000
        : overall >= 74
          ? 4_500_000
          : overall >= 69
            ? 3_000_000
            : overall >= 64
              ? 2_000_000
              : HOOP_LEGACY_FREE_AGENCY_MINIMUM_SALARY;
  const fitAdjustment = Math.round(((fit - 50) * 10_000) / 100_000) * 100_000;
  return Math.max(HOOP_LEGACY_FREE_AGENCY_MINIMUM_SALARY, base + fitAdjustment);
}

function yearsFor(player: HoopLegacyFreeAgentCandidate): number {
  const overall = hoopLegacyPlayerOverall(player.player);
  if (player.age <= 25 || overall >= 79) return 3;
  if (player.age <= 31) return 2;
  return 1;
}

function offerIdOf(input: {
  readonly seed: Seed;
  readonly seasonKey: SeasonKey;
  readonly playerId: PlayerId;
  readonly franchiseId: string;
}): HoopLegacyFreeAgentOffer['offerId'] {
  return idSchema.parse(
    `hl-fa-offer-${seasonDigestHex(
      `hoop-legacy-free-agent-offer-v1\u0000${input.seed}\u0000${input.seasonKey}\u0000${input.playerId}\u0000${input.franchiseId}`,
    )}`,
  );
}

/**
 * Builds the deterministic veteran market for one unsigned controlled player.
 * Only teams with an open roster spot can offer; fit, a seeded tie order, and
 * the franchise id break ties so a reload cannot re-roll the list.
 */
export function createHoopLegacyFreeAgentOffers(
  input: HoopLegacyFreeAgentOfferInput,
): readonly HoopLegacyFreeAgentOffer[] {
  const limit = input.limit ?? HOOP_LEGACY_FREE_AGENCY_OFFER_LIMIT;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error(
      `hoop legacy: free-agent offer limit must be a positive integer (got ${String(limit)})`,
    );
  }
  const eligible = input.teams.filter(
    (team) => team.roster.length < HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  );
  const rng = createRng(
    `hoop-legacy-free-agency-v1:${input.seed}:${input.seasonKey}:${input.player.player.playerId}`,
  );
  const tieOrder = new Map(
    shuffle(
      eligible.map((team) => team.franchiseId),
      rng,
    ).map((franchiseId, index) => [franchiseId, index]),
  );
  const carriesCapBreakerPerk = hoopLegacyFreeAgentMarketCarriesCapBreakerPerk({
    seed: input.seed,
    seasonKey: input.seasonKey,
    playerId: input.player.player.playerId,
  });
  return eligible
    .map((team) => ({ team, fit: teamFit(team, input.player) }))
    .sort((left, right) => {
      if (left.fit !== right.fit) return right.fit - left.fit;
      const leftRank = tieOrder.get(left.team.franchiseId) ?? 0;
      const rightRank = tieOrder.get(right.team.franchiseId) ?? 0;
      if (leftRank !== rightRank) return leftRank - rightRank;
      return compareStrings(left.team.franchiseId, right.team.franchiseId);
    })
    .slice(0, limit)
    .map(({ team, fit }, index) => ({
      offerId: offerIdOf({
        seed: input.seed,
        seasonKey: input.seasonKey,
        playerId: input.player.player.playerId,
        franchiseId: team.franchiseId,
      }),
      franchiseId: franchiseIdSchema.parse(team.franchiseId),
      yearsRemaining: yearsFor(input.player),
      annualSalary: salaryFor(hoopLegacyPlayerOverall(input.player.player), fit),
      role: roleFor({ roster: team.roster, player: input.player }),
      ...(carriesCapBreakerPerk && index === 0 ? { perk: 'cap-breaker' as const } : {}),
    }));
}
