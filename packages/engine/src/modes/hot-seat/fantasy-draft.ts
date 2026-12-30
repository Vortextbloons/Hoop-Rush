import {
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  LINEUP_STRUCTURE,
  canPlay,
  hotSeatStateSchema,
  type FranchiseId,
  type MyNbaFantasyDraftSetup,
  type HotSeatPlayer,
  type HotSeatState,
  type PlayerId,
  type Position,
  type Seed,
} from '@hoop-rush/data-contracts';
import { createRng, shuffle } from '../../sim/rng.ts';
import { createHotSeatReplacementPlayer } from './replacement-player.ts';
import { historicalSeasonOf } from './scenarios/catalog.ts';
import { toHotSeatHistoricalPlayer } from './scenarios/players.ts';
import type {
  HotSeatHistoricalCatalog,
  HotSeatHistoricalPlayer,
  HotSeatHistoricalSeason,
  HotSeatHistoricalTeam,
} from './scenarios/types.ts';
import { createHotSeatState, type HotSeatInitialTeam } from './state.ts';
import { compareIds } from './util.ts';

/**
 * MyNBA Fantasy Draft: the player drafts a legal 12-man roster from one
 * historical season's players onto a chosen team; every other league team
 * is filled from the remaining pool (seeded snake rounds, best available
 * at each slot first), padding with deterministic depth players when the
 * season pool runs short — the same treatment scenario rosters get.
 * Fantasy Draft is ungraded open-ended play like Franchise, so the run is
 * built without a scenario clock and carries top-level
 * `variant: 'fantasy-draft'`; lifecycle handling keys off that field.
 */

export const FANTASY_DRAFT_ROSTER_SIZE = HOT_SEAT_MIN_ROSTER_SIZE;

/** The shared MyNBA setup shape for this variant (data-contracts). */
export type FantasyDraftSetupInput = MyNbaFantasyDraftSetup;

export interface BuildFantasyDraftStateInput {
  readonly setup: FantasyDraftSetupInput;
  readonly catalog: HotSeatHistoricalCatalog;
  readonly runId: string;
  readonly runSeed: Seed;
  readonly nowIso: string;
}

/** A validated fantasy state: schema-valid, always tagged with its variant. */
export type FantasyDraftState = HotSeatState & { readonly variant: 'fantasy-draft' };

export interface FantasyDraftValidation {
  readonly ok: boolean;
  readonly issues: readonly string[];
}

interface DraftPoolPlayer {
  readonly candidate: HotSeatHistoricalPlayer;
  readonly sourceTeamId: FranchiseId;
}

function playableOf(player: HotSeatHistoricalPlayer): readonly Position[] {
  return player.positions.playable;
}

/**
 * Whether the picked players can field five distinct starters, one per
 * slot in LINEUP_STRUCTURE order, using each player's playable positions.
 */
export function fantasyDraftCanFieldStartingFive(
  players: readonly { readonly positions: { readonly playable: readonly Position[] } }[],
): boolean {
  const assigned = new Array<boolean>(players.length).fill(false);
  const place = (slotIndex: number): boolean => {
    if (slotIndex >= LINEUP_STRUCTURE.length) return true;
    const slot = LINEUP_STRUCTURE[slotIndex];
    if (slot === undefined) return false;
    for (let index = 0; index < players.length; index += 1) {
      if (assigned[index] === true) continue;
      const player = players[index];
      if (player === undefined || !canPlay(player.positions.playable, slot)) continue;
      assigned[index] = true;
      if (place(slotIndex + 1)) return true;
      assigned[index] = false;
    }
    return false;
  };
  return place(0);
}

/**
 * Validate a fantasy selection against a season pool: exactly
 * FANTASY_DRAFT_ROSTER_SIZE unique picks, every pick in the pool, and a
 * legal starting five. Pure — shared by the builder and its tests.
 */
export function validateFantasyDraftSelection(
  pool: readonly {
    readonly playerId: string;
    readonly positions: { readonly playable: readonly Position[] };
  }[],
  playerIds: readonly string[],
): FantasyDraftValidation {
  const issues: string[] = [];
  if (playerIds.length !== FANTASY_DRAFT_ROSTER_SIZE) {
    issues.push(
      `fantasy draft needs exactly ${String(FANTASY_DRAFT_ROSTER_SIZE)} players (got ${String(playerIds.length)})`,
    );
  }
  const seen = new Set<string>();
  for (const playerId of playerIds) {
    if (seen.has(playerId)) issues.push(`duplicate pick ${playerId}`);
    seen.add(playerId);
  }
  const poolById = new Map(pool.map((player) => [player.playerId as string, player]));
  const picked: { positions: { playable: readonly Position[] } }[] = [];
  for (const playerId of seen) {
    const entry = poolById.get(playerId);
    if (entry === undefined) {
      issues.push(`player ${playerId} is not in this season's pool`);
    } else {
      picked.push(entry);
    }
  }
  if (
    issues.length === 0 &&
    picked.length === FANTASY_DRAFT_ROSTER_SIZE &&
    !fantasyDraftCanFieldStartingFive(picked)
  ) {
    issues.push(
      'picked roster cannot field a legal starting five (needs a distinct playable PG, SG, SF, PF and C)',
    );
  }
  return { ok: issues.length === 0, issues };
}

function seasonPool(season: HotSeatHistoricalSeason): DraftPoolPlayer[] {
  const byPlayerId = new Map<string, DraftPoolPlayer>();
  const teams = [...season.teams].sort((a, b) => compareIds(a.teamId, b.teamId));
  for (const team of teams) {
    for (const candidate of team.roster) {
      if (byPlayerId.has(candidate.playerId)) continue;
      byPlayerId.set(candidate.playerId, { candidate, sourceTeamId: team.teamId });
    }
  }
  return [...byPlayerId.values()];
}

function rankDraftValue(left: DraftPoolPlayer, right: DraftPoolPlayer): number {
  return (
    right.candidate.summaryRatings.overallRating - left.candidate.summaryRatings.overallRating ||
    (right.candidate.anchors?.minutesPerGame ?? 0) -
      (left.candidate.anchors?.minutesPerGame ?? 0) ||
    compareIds(left.candidate.playerId, right.candidate.playerId)
  );
}

function takeBest(
  remaining: DraftPoolPlayer[],
  focusSlot: Position | null,
): DraftPoolPlayer | null {
  if (remaining.length === 0) return null;
  let bestIndex = -1;
  if (focusSlot !== null) {
    let bestRank: DraftPoolPlayer | null = null;
    for (let index = 0; index < remaining.length; index += 1) {
      const entry = remaining[index];
      if (entry === undefined || !canPlay(playableOf(entry.candidate), focusSlot)) continue;
      if (bestRank === null || rankDraftValue(entry, bestRank) < 0) {
        bestRank = entry;
        bestIndex = index;
      }
    }
  }
  if (bestIndex < 0) {
    bestIndex = 0;
    for (let index = 1; index < remaining.length; index += 1) {
      const entry = remaining[index];
      const best = remaining[bestIndex];
      if (entry !== undefined && best !== undefined && rankDraftValue(entry, best) < 0) {
        bestIndex = index;
      }
    }
  }
  const [picked] = remaining.splice(bestIndex, 1);
  return picked ?? null;
}

export function buildFantasyDraftState(input: BuildFantasyDraftStateInput): FantasyDraftState {
  const { setup, catalog, runId, runSeed, nowIso } = input;
  if (setup.kind !== 'fantasy-draft') {
    throw new Error(`fantasy draft: unsupported setup kind ${String(setup.kind)}`);
  }
  const season = historicalSeasonOf(catalog, setup.seasonKey);
  if (season === undefined) {
    throw new Error(
      `fantasy draft: historical catalog has no ${setup.seasonKey} season (available: ${catalog.seasons.map((entry) => entry.seasonKey).join(', ') || 'none'})`,
    );
  }
  if (season.teams.length < 2) {
    throw new Error(`fantasy draft: season ${setup.seasonKey} needs at least 2 teams`);
  }
  const userTeamId = setup.userTeamId as FranchiseId;
  if (!season.teams.some((team) => team.teamId === userTeamId)) {
    throw new Error(`fantasy draft: user team ${setup.userTeamId} is not in ${setup.seasonKey}`);
  }

  const pool = seasonPool(season);
  const validation = validateFantasyDraftSelection(
    pool.map((entry) => entry.candidate),
    setup.playerIds,
  );
  if (!validation.ok) {
    throw new Error(`fantasy draft: ${validation.issues.join('; ')}`);
  }

  const pickedIds = new Set<string>(setup.playerIds);
  const remaining = pool.filter((entry) => !pickedIds.has(entry.candidate.playerId));
  const playersByTeam = new Map<FranchiseId, DraftPoolPlayer[]>();
  for (const team of season.teams) playersByTeam.set(team.teamId, []);
  for (const entry of pool) {
    if (pickedIds.has(entry.candidate.playerId)) {
      playersByTeam.get(userTeamId)?.push(entry);
    }
  }

  // Seeded snake rounds for the AI teams: the first five rounds fill the
  // starting slots by best available playable player, the rest are bench
  // value picks. The pool drains in a fixed order, so no playerId can be
  // assigned twice; leftovers become free agents below.
  const aiTeams: HotSeatHistoricalTeam[] = season.teams.filter(
    (team) => team.teamId !== userTeamId,
  );
  const draftOrder = shuffle(
    aiTeams,
    createRng(`${runSeed}:fantasy-draft:order:${setup.seasonKey}`),
  );
  for (let round = 0; round < FANTASY_DRAFT_ROSTER_SIZE; round += 1) {
    const sequence = round % 2 === 1 ? [...draftOrder].reverse() : draftOrder;
    const focusSlot = round < LINEUP_STRUCTURE.length ? (LINEUP_STRUCTURE[round] ?? null) : null;
    for (const team of sequence) {
      const picked = takeBest(remaining, focusSlot);
      if (picked === null) break;
      playersByTeam.get(team.teamId)?.push(picked);
    }
    if (remaining.length === 0) break;
  }

  const takenNames = new Set<string>(pool.map((entry) => entry.candidate.displayName));
  const players: HotSeatPlayer[] = [];
  const rosteredIds = new Set<string>();
  const convert = (entry: DraftPoolPlayer, teamId: FranchiseId): HotSeatPlayer => {
    rosteredIds.add(entry.candidate.playerId);
    return toHotSeatHistoricalPlayer(entry.candidate, {
      teamId,
      seasonYear: season.seasonYear,
      seasonKey: season.seasonKey,
      runSeed,
      specs: [],
    });
  };
  const teamsSorted = [...season.teams].sort((a, b) => compareIds(a.teamId, b.teamId));
  for (const team of teamsSorted) {
    const roster = playersByTeam.get(team.teamId) ?? [];
    for (const entry of roster) players.push(convert(entry, team.teamId));
    let depthIndex = 0;
    let depthAdded = 0;
    while (roster.length + depthAdded < FANTASY_DRAFT_ROSTER_SIZE) {
      depthIndex += 1;
      const playerId =
        `hs-fantasy-depth-${String(season.seasonYear)}-${team.teamId}-${String(depthIndex)}` as PlayerId;
      if (rosteredIds.has(playerId)) continue;
      depthAdded += 1;
      const depth = createHotSeatReplacementPlayer({
        runSeed,
        seasonYear: season.seasonYear,
        seasonKey: season.seasonKey,
        teamId: team.teamId,
        index: depthIndex,
        playerId,
        takenNames,
        baseSeasonYear: season.seasonYear,
        capSeasonYear: season.seasonYear,
      });
      rosteredIds.add(depth.playerId);
      takenNames.add(depth.displayName);
      players.push(depth);
    }
  }

  // Surplus pool players stay available as free agents, best first, capped
  // by the state schema. Their teamId keeps the source team (a known team)
  // so signings move a real player instead of inventing one.
  const freeAgentPlayers: HotSeatPlayer[] = [...remaining]
    .sort(rankDraftValue)
    .slice(0, 400)
    .filter((entry) => !rosteredIds.has(entry.candidate.playerId))
    .map((entry) => convert(entry, entry.sourceTeamId));

  const initialTeams: HotSeatInitialTeam[] = teamsSorted.map((team) => ({
    teamId: team.teamId,
    displayName: team.displayName,
    abbreviation: team.abbreviation,
    conference: team.conference,
  }));
  const base = createHotSeatState({
    runId,
    runSeed,
    nowIso,
    seasonYear: season.seasonYear,
    userTeamId,
    teams: initialTeams,
    players,
  });
  const withFreeAgents: HotSeatState = { ...base, freeAgentPlayers };
  // The variant field is owned by the MyNBA setup contract; attach it
  // before parsing so the returned state is schema-valid with or without
  // the field landed in hotSeatStateSchema yet.
  const parsed = hotSeatStateSchema.parse({
    ...withFreeAgents,
    variant: 'fantasy-draft',
  }) as HotSeatState;
  const tagged: FantasyDraftState = {
    ...parsed,
    variant: 'fantasy-draft',
  } as FantasyDraftState;
  if (tagged.players.length === 0) {
    throw new Error('fantasy draft: built state has no rostered players');
  }
  // Every AI roster is filled to the shared minimum by construction; the
  // guard keeps a future pool change from silently shipping short rosters.
  for (const team of teamsSorted) {
    const count = tagged.players.filter((player) => player.teamId === team.teamId).length;
    if (count < FANTASY_DRAFT_ROSTER_SIZE || count > HOT_SEAT_MAX_ROSTER_SIZE) {
      throw new Error(
        `fantasy draft: team ${team.teamId} has ${String(count)} players after the draft`,
      );
    }
  }
  return tagged;
}

/** Alias matching the createMyNbaState delegation naming. */
export const createMyNbaFantasyDraftState = buildFantasyDraftState;
