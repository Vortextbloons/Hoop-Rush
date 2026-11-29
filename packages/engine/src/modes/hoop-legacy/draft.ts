import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  type PlayerId,
  type Position,
  type Seed,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { clamp, compareStrings } from '../../domain/math.ts';
import { createRng, fnv1a32, hex32, shuffle } from '../../sim/rng.ts';
import {
  HOOP_LEGACY_CREATION_RULES_VERSION,
  hoopLegacyOverallOf,
  type HoopLegacyProspect,
} from './prospect.ts';
import {
  assertHoopLegacyPreDraftProspect,
  hoopLegacyPreDraftAdjustmentForTeam,
  type HoopLegacyPreDraftReport,
} from './pre-draft.ts';

export const HOOP_LEGACY_DRAFT_RULES_VERSION = 'hoop-legacy-draft-v1';

export interface HoopLegacyDraftTeam {
  readonly franchiseId: string;
  /** Active roster before the draft; drafted prospects are appended as picks are made. */
  readonly roster: readonly SimulationPlayer[];
}

export interface HoopLegacyDraftOrderEntry {
  /** One-based overall pick number. */
  readonly pick: number;
  /** One-based round number. */
  readonly round: number;
  readonly franchiseId: string;
}

export interface HoopLegacyDraftEvaluation {
  readonly prospectId: PlayerId;
  readonly franchiseId: string;
  /** Current overall; how ready the prospect is to help now. */
  readonly readiness: number;
  /** Hidden ceiling gap, normalized to 0..100. */
  readonly upside: number;
  /** Positional need and current depth at the prospect's positions. */
  readonly teamFit: number;
  /** Weighted board score: 45% readiness, 30% fit, 25% upside. */
  readonly score: number;
  /** Present only when a pre-draft report was supplied; bounded to -2..2. */
  readonly preDraftAdjustment?: number;
}

export interface HoopLegacyDraftPick extends HoopLegacyDraftEvaluation {
  readonly pick: number;
  readonly round: number;
}

export type HoopLegacyDraftOutcome =
  | {
      readonly kind: 'drafted';
      readonly pick: number;
      readonly round: number;
      readonly franchiseId: string;
    }
  | { readonly kind: 'undrafted' };

export type HoopLegacyUndraftedContractKind = 'two-way' | 'training-camp';

export interface HoopLegacyUndraftedOffer {
  readonly franchiseId: string;
  readonly prospectId: PlayerId;
  readonly contractKind: HoopLegacyUndraftedContractKind;
  readonly teamFit: number;
}

export interface HoopLegacyUndraftedSigning {
  readonly franchiseId: string;
  readonly prospectId: PlayerId;
  readonly contractKind: HoopLegacyUndraftedContractKind;
  readonly player: SimulationPlayer;
}

export interface HoopLegacyDraftResult {
  readonly draftId: string;
  readonly seed: Seed;
  readonly order: readonly HoopLegacyDraftOrderEntry[];
  /** The complete class, so a reload can rebuild boards and scouting reports. */
  readonly prospects: readonly HoopLegacyProspect[];
  readonly picks: readonly HoopLegacyDraftPick[];
  readonly userProspectId: PlayerId;
  readonly userOutcome: HoopLegacyDraftOutcome;
  /** Empty when the user was drafted. */
  readonly undraftedOffers: readonly HoopLegacyUndraftedOffer[];
}

export interface HoopLegacyDraftFacts {
  readonly factsVersion: 1;
  readonly rulesVersion: typeof HOOP_LEGACY_DRAFT_RULES_VERSION;
  readonly creationRulesVersion: typeof HOOP_LEGACY_CREATION_RULES_VERSION;
  readonly draftId: string;
  readonly seed: Seed;
  readonly order: readonly HoopLegacyDraftOrderEntry[];
  readonly picks: readonly {
    readonly pick: number;
    readonly round: number;
    readonly franchiseId: string;
    readonly prospectId: PlayerId;
  }[];
  readonly prospects: readonly HoopLegacyProspect[];
  readonly userProspectId: PlayerId;
  readonly userOutcome: HoopLegacyDraftOutcome;
  readonly undraftedOffers: readonly {
    readonly franchiseId: string;
    readonly prospectId: PlayerId;
    readonly contractKind: HoopLegacyUndraftedContractKind;
    readonly teamFit: number;
  }[];
  readonly signedFranchiseId: string | null;
  readonly signedContractKind: HoopLegacyUndraftedContractKind | null;
}

export interface HoopLegacyDraftInput {
  readonly seed: Seed;
  readonly teams: readonly HoopLegacyDraftTeam[];
  readonly prospects: readonly HoopLegacyProspect[];
  readonly userProspectId: PlayerId;
  /** Optional persisted pre-draft read for the controlled prospect. */
  readonly preDraftReport?: HoopLegacyPreDraftReport;
  /** Defaults to the NBA's two rounds. */
  readonly rounds?: number;
  readonly undraftedOfferLimit?: number;
}

function playerOverall(player: SimulationPlayer): number {
  return (
    player.overall ??
    player.ratingProfile?.canonicalOverall ??
    hoopLegacyOverallOf(player.ratings, player.positions)
  );
}

function positionFit(roster: readonly SimulationPlayer[], position: Position): number {
  const atPosition = roster.filter((player) => player.positions.includes(position));
  const depth = atPosition.length;
  const best = atPosition.reduce((top, player) => Math.max(top, playerOverall(player)), 0);
  const depthScore = clamp(100 - depth * 18, 0, 100);
  const qualityScore = clamp(100 - Math.max(0, best - 62) * 2.5, 0, 100);
  return Math.round(depthScore * 0.6 + qualityScore * 0.4);
}

/**
 * Team fit asks whether the roster needs this position now. A position with no
 * bodies scores highest; a deep, established position scores lowest.
 */
export function hoopLegacyTeamFit(team: HoopLegacyDraftTeam, prospect: HoopLegacyProspect): number {
  const positions = prospect.player.positions;
  if (positions.length === 0) return 50;
  const total = positions.reduce((sum, position) => sum + positionFit(team.roster, position), 0);
  return Math.round(total / positions.length);
}

/** One team's board read for one prospect; deterministic and seed-independent. */
export function evaluateHoopLegacyDraftProspect(input: {
  readonly team: HoopLegacyDraftTeam;
  readonly prospect: HoopLegacyProspect;
  readonly preDraftReport?: HoopLegacyPreDraftReport;
}): HoopLegacyDraftEvaluation {
  const readiness = input.prospect.overall;
  const upside = Math.round(
    clamp((input.prospect.truePotentialOverall - input.prospect.overall) * 4, 0, 100),
  );
  const teamFit = hoopLegacyTeamFit(input.team, input.prospect);
  const baseScore = Math.round(readiness * 0.45 + teamFit * 0.3 + upside * 0.25);
  if (
    input.preDraftReport !== undefined &&
    input.preDraftReport.prospectId === input.prospect.prospectId
  ) {
    assertHoopLegacyPreDraftProspect(input.preDraftReport, input.prospect);
  }
  const preDraftAdjustment =
    input.preDraftReport === undefined ||
    input.preDraftReport.prospectId !== input.prospect.prospectId
      ? undefined
      : hoopLegacyPreDraftAdjustmentForTeam(input.preDraftReport, input.team.franchiseId);
  return {
    prospectId: input.prospect.prospectId,
    franchiseId: input.team.franchiseId,
    readiness,
    upside,
    teamFit,
    score: baseScore + (preDraftAdjustment ?? 0),
    ...(preDraftAdjustment === undefined ? {} : { preDraftAdjustment }),
  };
}

/**
 * Builds the first-draft order. V1 starts at a draft boundary without a prior
 * simulated season, so the order is a seeded permutation of the franchise ids
 * sorted lexicographically. Each later round repeats that same order; it is not
 * a snake draft. Persist the returned order with the universe.
 */
export function buildHoopLegacyDraftOrder(input: {
  readonly seed: Seed;
  readonly teams: readonly HoopLegacyDraftTeam[];
  readonly rounds?: number;
}): readonly HoopLegacyDraftOrderEntry[] {
  const rounds = input.rounds ?? 2;
  if (!Number.isInteger(rounds) || rounds < 1) {
    throw new Error(`hoop legacy: draft rounds must be a positive integer (got ${String(rounds)})`);
  }
  const franchiseIds = input.teams.map((team) => team.franchiseId);
  if (franchiseIds.length === 0) {
    throw new Error('hoop legacy: a draft requires at least one franchise');
  }
  if (new Set(franchiseIds).size !== franchiseIds.length) {
    throw new Error('hoop legacy: draft franchises must be unique');
  }
  const sorted = [...franchiseIds].sort(compareStrings);
  const rng = createRng(`hoop-legacy-draft-order-v1:${input.seed}`);
  const roundOrder = shuffle(sorted, rng);
  const order: HoopLegacyDraftOrderEntry[] = [];
  for (let round = 1; round <= rounds; round += 1) {
    for (const franchiseId of roundOrder) {
      order.push({ pick: order.length + 1, round, franchiseId });
    }
  }
  return order;
}

/** Stable id for the persisted draft. */
export function hoopLegacyDraftId(seed: Seed): string {
  return `hl-draft-${hex32(fnv1a32(`hoop-legacy-draft-v1:${seed}`))}`;
}

function assertUniqueProspects(prospects: readonly HoopLegacyProspect[]): void {
  const ids = new Set<string>();
  for (const prospect of prospects) {
    if (ids.has(prospect.prospectId)) {
      throw new Error(`hoop legacy: draft class repeats prospect ${prospect.prospectId}`);
    }
    ids.add(prospect.prospectId);
  }
}

function pickBestAvailable(input: {
  readonly team: HoopLegacyDraftTeam;
  readonly available: readonly HoopLegacyProspect[];
  readonly preDraftReport?: HoopLegacyPreDraftReport;
}): { readonly prospect: HoopLegacyProspect; readonly evaluation: HoopLegacyDraftEvaluation } {
  const ranked = input.available
    .map((prospect) => ({
      prospect,
      evaluation: evaluateHoopLegacyDraftProspect({
        team: input.team,
        prospect,
        ...(input.preDraftReport === undefined ? {} : { preDraftReport: input.preDraftReport }),
      }),
    }))
    .sort((left, right) => {
      if (left.evaluation.score !== right.evaluation.score) {
        return right.evaluation.score - left.evaluation.score;
      }
      if (left.evaluation.readiness !== right.evaluation.readiness) {
        return right.evaluation.readiness - left.evaluation.readiness;
      }
      if (left.evaluation.upside !== right.evaluation.upside) {
        return right.evaluation.upside - left.evaluation.upside;
      }
      return compareStrings(left.prospect.prospectId, right.prospect.prospectId);
    });
  const best = ranked[0];
  if (best === undefined) throw new Error('hoop legacy: no prospect remains for this pick');
  return best;
}

/**
 * Deterministic undrafted route. Teams with roster room are ranked by need for
 * the prospect's positions; a seeded shuffle breaks exact fit ties. The list is
 * persisted so a reload cannot re-roll offers.
 */
export function createHoopLegacyUndraftedOffers(input: {
  readonly seed: Seed;
  readonly teams: readonly HoopLegacyDraftTeam[];
  readonly prospect: HoopLegacyProspect;
  readonly limit?: number;
}): readonly HoopLegacyUndraftedOffer[] {
  const limit = input.limit ?? 3;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error(`hoop legacy: offer limit must be a positive integer (got ${String(limit)})`);
  }
  const eligible = input.teams.filter(
    (team) => team.roster.length < HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  );
  const rng = createRng(`hoop-legacy-undrafted-v1:${input.seed}:${input.prospect.prospectId}`);
  const tieOrder = new Map(
    shuffle(
      eligible.map((team) => team.franchiseId),
      rng,
    ).map((franchiseId, index) => [franchiseId, index]),
  );
  return eligible
    .map((team) => ({
      team,
      fit: hoopLegacyTeamFit(team, input.prospect),
    }))
    .sort((left, right) => {
      if (left.fit !== right.fit) return right.fit - left.fit;
      const leftRank = tieOrder.get(left.team.franchiseId) ?? 0;
      const rightRank = tieOrder.get(right.team.franchiseId) ?? 0;
      if (leftRank !== rightRank) return leftRank - rightRank;
      return compareStrings(left.team.franchiseId, right.team.franchiseId);
    })
    .slice(0, limit)
    .map(({ team, fit }) => ({
      franchiseId: team.franchiseId,
      prospectId: input.prospect.prospectId,
      contractKind: fit >= 55 ? 'two-way' : 'training-camp',
      teamFit: fit,
    }));
}

/** Signs one undrafted offer. The caller appends the returned player to the roster. */
export function signHoopLegacyUndraftedProspect(input: {
  readonly offer: HoopLegacyUndraftedOffer;
  readonly prospect: HoopLegacyProspect;
}): HoopLegacyUndraftedSigning {
  if (input.offer.prospectId !== input.prospect.prospectId) {
    throw new Error('hoop legacy: the signing offer belongs to a different prospect');
  }
  return {
    franchiseId: input.offer.franchiseId,
    prospectId: input.prospect.prospectId,
    contractKind: input.offer.contractKind,
    player: input.prospect.player,
  };
}

/**
 * Runs the first draft. Every team picks the best available prospect on its own
 * board: readiness 45%, team fit 30%, upside 25%, with stable tie-breaks. If the
 * user is never selected, deterministic undrafted offers are returned.
 */
export function runHoopLegacyDraft(input: HoopLegacyDraftInput): HoopLegacyDraftResult {
  assertUniqueProspects(input.prospects);
  const userProspect = input.prospects.find(
    (prospect) => prospect.prospectId === input.userProspectId,
  );
  if (userProspect === undefined) {
    throw new Error(`hoop legacy: draft class is missing user prospect ${input.userProspectId}`);
  }
  if (input.preDraftReport !== undefined) {
    assertHoopLegacyPreDraftProspect(input.preDraftReport, userProspect);
  }
  const teamById = new Map(input.teams.map((team) => [team.franchiseId, team]));
  const order = buildHoopLegacyDraftOrder({
    seed: input.seed,
    teams: input.teams,
    ...(input.rounds === undefined ? {} : { rounds: input.rounds }),
  });
  const workingRosters = new Map(input.teams.map((team) => [team.franchiseId, [...team.roster]]));
  const available = [...input.prospects];
  const picks: HoopLegacyDraftPick[] = [];

  for (const entry of order) {
    if (available.length === 0) break;
    const team = teamById.get(entry.franchiseId);
    if (team === undefined) {
      throw new Error(`hoop legacy: draft order names unknown franchise ${entry.franchiseId}`);
    }
    const workingTeam: HoopLegacyDraftTeam = {
      franchiseId: team.franchiseId,
      roster: workingRosters.get(team.franchiseId) ?? [],
    };
    const best = pickBestAvailable({
      team: workingTeam,
      available,
      ...(input.preDraftReport === undefined ? {} : { preDraftReport: input.preDraftReport }),
    });
    const availableIndex = available.findIndex(
      (prospect) => prospect.prospectId === best.prospect.prospectId,
    );
    if (availableIndex < 0) throw new Error('hoop legacy: draft pick lost its prospect');
    available.splice(availableIndex, 1);
    picks.push({
      ...best.evaluation,
      pick: entry.pick,
      round: entry.round,
    });
    workingRosters.get(team.franchiseId)?.push(best.prospect.player);
  }

  const userPick = picks.find((pick) => pick.prospectId === input.userProspectId);
  const userOutcome: HoopLegacyDraftOutcome =
    userPick === undefined
      ? { kind: 'undrafted' }
      : {
          kind: 'drafted',
          pick: userPick.pick,
          round: userPick.round,
          franchiseId: userPick.franchiseId,
        };
  const undraftedOffers =
    userPick === undefined
      ? createHoopLegacyUndraftedOffers({
          seed: input.seed,
          teams: input.teams.map((team) => ({
            franchiseId: team.franchiseId,
            roster: workingRosters.get(team.franchiseId) ?? [],
          })),
          prospect: userProspect,
          ...(input.undraftedOfferLimit === undefined ? {} : { limit: input.undraftedOfferLimit }),
        })
      : [];

  return {
    draftId: hoopLegacyDraftId(input.seed),
    seed: input.seed,
    order,
    prospects: input.prospects,
    picks,
    userProspectId: input.userProspectId,
    userOutcome,
    undraftedOffers,
  };
}

/**
 * Proposed durable draft facts. The class is stored once with the draft so the
 * drafted or signed players can be recreated without the original worker result.
 */
export function hoopLegacyDraftFactsFromResult(
  result: HoopLegacyDraftResult,
  signing: HoopLegacyUndraftedSigning | null = null,
): HoopLegacyDraftFacts {
  return {
    factsVersion: 1,
    rulesVersion: HOOP_LEGACY_DRAFT_RULES_VERSION,
    creationRulesVersion: HOOP_LEGACY_CREATION_RULES_VERSION,
    draftId: result.draftId,
    seed: result.seed,
    order: result.order.map((entry) => ({ ...entry })),
    picks: result.picks.map((pick) => ({
      pick: pick.pick,
      round: pick.round,
      franchiseId: pick.franchiseId,
      prospectId: pick.prospectId,
    })),
    prospects: result.prospects,
    userProspectId: result.userProspectId,
    userOutcome: result.userOutcome,
    undraftedOffers: result.undraftedOffers.map((offer) => ({
      franchiseId: offer.franchiseId,
      prospectId: offer.prospectId,
      contractKind: offer.contractKind,
      teamFit: offer.teamFit,
    })),
    signedFranchiseId: signing?.franchiseId ?? null,
    signedContractKind: signing?.contractKind ?? null,
  };
}
