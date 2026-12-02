import {
  hoopLegacyDevelopmentOfferSchema,
  hoopLegacyDevelopmentRecapSchema,
  idSchema,
  seasonDigestHex,
  seedSchema,
  type HoopLegacyDevelopmentOffer,
  type HoopLegacyDevelopmentRecap,
  type HoopLegacyDevelopmentSelection,
  type HoopLegacyGameFacts,
  type HoopLegacyPlayerTotals,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacyUniverse,
  type FranchiseId,
  type PlayerId,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  applyHoopLegacyDevelopmentBlock,
  hoopLegacyInSeasonDevelopmentOffer,
  hoopLegacyIsInSeasonDevelopmentGame,
  hoopLegacyRegularSeasonDayOffset,
  type HoopLegacyRatingKey,
} from '@hoop-rush/engine';
import { hoopLegacyControlledGameNumber } from './season-game.ts';
import type { HoopLegacySeasonRepositoryPort } from './ports.ts';

interface ControlledDevelopmentState {
  readonly player: SimulationPlayer;
  readonly developmentCaps?: Readonly<Record<HoopLegacyRatingKey, number>>;
}

function developmentConflict(message: string): Error {
  return Object.assign(new Error(message), { name: 'SaveConflictError' });
}

export function hoopLegacyControlledDevelopmentState(
  universe: HoopLegacyUniverse,
): ControlledDevelopmentState | null {
  const career = universe.career ?? null;
  if (career === null || career.status !== 'active') return null;
  if (universe.league?.version === 2) {
    for (const team of universe.league.teams) {
      const state = team.roster.find(
        (candidate) => candidate.player.playerId === career.controlledPlayerId,
      );
      if (state !== undefined) {
        return {
          player: state.player,
          ...(state.developmentCaps === undefined
            ? {}
            : { developmentCaps: state.developmentCaps }),
        };
      }
    }
    return null;
  }
  const addition = (universe.league?.version === 1 ? universe.league.additions : []).find(
    (candidate) => candidate.player.playerId === career.controlledPlayerId,
  );
  if (addition === undefined) return null;
  return {
    player: addition.player,
    ...(addition.developmentCaps === undefined
      ? {}
      : { developmentCaps: addition.developmentCaps }),
  };
}

function zeroTotals(): HoopLegacyPlayerTotals {
  return {
    gamesPlayed: 0,
    gamesStarted: 0,
    seconds: 0,
    points: 0,
    rebounds: 0,
    offRebounds: 0,
    defRebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
  };
}

/** Adds only the committed boxes that credit one athlete. */
export function hoopLegacyControlledSeasonTotals(
  facts: readonly HoopLegacyGameFacts[],
  playerId: string,
): HoopLegacyPlayerTotals {
  let totals = zeroTotals();
  for (const game of facts) {
    for (const side of ['home', 'away'] as const) {
      const line = game.playerStats[side].find((candidate) => candidate.playerId === playerId);
      if (line === undefined) continue;
      totals = {
        gamesPlayed: totals.gamesPlayed + (line.seconds > 0 ? 1 : 0),
        gamesStarted: totals.gamesStarted + (line.started ? 1 : 0),
        seconds: totals.seconds + line.seconds,
        points: totals.points + line.points,
        rebounds: totals.rebounds + line.rebounds,
        offRebounds: totals.offRebounds + line.offRebounds,
        defRebounds: totals.defRebounds + line.defRebounds,
        assists: totals.assists + line.assists,
        steals: totals.steals + line.steals,
        blocks: totals.blocks + line.blocks,
        turnovers: totals.turnovers + line.turnovers,
        fouls: totals.fouls + line.fouls,
        fgm: totals.fgm + line.fgm,
        fga: totals.fga + line.fga,
        tpm: totals.tpm + line.tpm,
        tpa: totals.tpa + line.tpa,
        ftm: totals.ftm + line.ftm,
        fta: totals.fta + line.fta,
      };
    }
  }
  return totals;
}

function availableAtFixture(input: {
  readonly universe: HoopLegacyUniverse;
  readonly checkpoint: HoopLegacySeasonCheckpoint;
  readonly franchiseId: string;
  readonly playerId: PlayerId;
  readonly scheduleOrder: number;
}): boolean {
  const health = input.checkpoint.health?.[input.franchiseId as FranchiseId];
  const entry = health?.players[input.playerId];
  if (entry === undefined || entry.availableFromDay === null) return true;
  const day = hoopLegacyRegularSeasonDayOffset(
    input.universe.seasonNumber ?? 1,
    input.scheduleOrder,
  );
  return entry.availableFromDay <= day;
}

function developmentOfferId(input: {
  readonly universeId: string;
  readonly seasonKey: string;
  readonly fixtureId: string;
  readonly playerId: string;
}): string {
  return idSchema.parse(
    `hl-development-${seasonDigestHex(
      `hoop-legacy-development-v1\u0000${input.universeId}\u0000${input.seasonKey}\u0000${input.fixtureId}\u0000${input.playerId}`,
    )}`,
  );
}

/**
 * Queues the in-season skill offer for one already-queued meaningful game.
 * The offer is created only at the sparse development windows, so the career
 * keeps its current number of stops or fewer.
 */
export async function hoopLegacyDevelopmentOfferFor(input: {
  readonly universe: HoopLegacyUniverse;
  readonly checkpoint: HoopLegacySeasonCheckpoint;
  readonly decision: { readonly scheduleOrder: number | null; readonly playerId: string };
  readonly createdAtIso: string;
  /** Facts simulated immediately before this commit but not yet stored. */
  readonly pendingFacts?: readonly HoopLegacyGameFacts[];
  readonly repository: Pick<HoopLegacySeasonRepositoryPort, 'listGameFactsForPlayer'>;
}): Promise<HoopLegacyDevelopmentOffer | null> {
  const { decision, universe } = input;
  if (decision.scheduleOrder === null) return null;
  const controlled = universe.career ?? null;
  if (controlled === null || controlled.status !== 'active' || controlled.placement === null) {
    return null;
  }
  const gameNumber = hoopLegacyControlledGameNumber(
    universe,
    controlled.placement.franchiseId,
    decision.scheduleOrder,
  );
  if (gameNumber === null || !hoopLegacyIsInSeasonDevelopmentGame(gameNumber)) return null;
  const state = hoopLegacyControlledDevelopmentState(universe);
  if (state === null || state.player.playerId !== decision.playerId) return null;
  const storedFacts = await input.repository.listGameFactsForPlayer(
    universe.universeId,
    state.player.playerId,
    universe.seasonKey,
  );
  const facts = new Map(storedFacts.map((game) => [game.fixtureId, game]));
  for (const game of input.pendingFacts ?? []) facts.set(game.fixtureId, game);
  const offer = hoopLegacyInSeasonDevelopmentOffer({
    player: state.player,
    role: controlled.role,
    seasonStats: hoopLegacyControlledSeasonTotals(
      [...facts.values()].sort((left, right) => left.scheduleOrder - right.scheduleOrder),
      state.player.playerId,
    ),
    available: availableAtFixture({
      universe,
      checkpoint: input.checkpoint,
      franchiseId: controlled.placement.franchiseId,
      playerId: state.player.playerId,
      scheduleOrder: decision.scheduleOrder,
    }),
    seed: seedSchema.parse(
      seasonDigestHex(
        `hoop-legacy-development-offer-v1\u0000${universe.seed}\u0000${state.player.playerId}\u0000${String(gameNumber)}`,
      ),
    ),
    ...(state.developmentCaps === undefined ? {} : { developmentCaps: state.developmentCaps }),
  });
  if (offer === null) return null;
  const fixture = universe.fixtures[decision.scheduleOrder];
  if (fixture === undefined) return null;
  return hoopLegacyDevelopmentOfferSchema.parse({
    offerId: developmentOfferId({
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      fixtureId: fixture.fixtureId,
      playerId: state.player.playerId,
    }),
    playerId: state.player.playerId,
    franchiseId: controlled.placement.franchiseId,
    seasonKey: universe.seasonKey,
    fixtureId: fixture.fixtureId,
    scheduleOrder: decision.scheduleOrder,
    gameNumber,
    available: offer.available,
    options: offer.options.map((option) => ({ ...option })),
    createdAtIso: input.createdAtIso,
  });
}

function universeWithControlledRatings(
  universe: HoopLegacyUniverse,
  player: SimulationPlayer,
): HoopLegacyUniverse {
  if (universe.league?.version === 2) {
    const league = universe.league;
    const target = league.teams
      .flatMap((team) => team.roster)
      .find((state) => state.player.playerId === player.playerId);
    if (target === undefined) {
      throw new Error('hoop legacy: the controlled athlete is missing from the live league');
    }
    const teams = league.teams.map((team) => ({
      ...team,
      roster: team.roster.map((state) =>
        state === target
          ? {
              ...state,
              player: { ...state.player, ratings: player.ratings, overall: player.overall },
            }
          : state,
      ),
    }));
    return { ...universe, league: { ...league, teams } };
  }
  if (universe.league?.version === 1) {
    const league = universe.league;
    const target = league.additions.find(
      (addition) => addition.player.playerId === player.playerId,
    );
    if (target === undefined) {
      throw new Error('hoop legacy: the controlled athlete is missing from the league additions');
    }
    const additions = league.additions.map((addition) =>
      addition === target ? { ...addition, player } : addition,
    );
    return { ...universe, league: { ...league, additions } };
  }
  throw new Error('hoop legacy: the controlled athlete has no live league record');
}

/**
 * Applies one queued selection after the chosen fixture. The ratings and the
 * position-weighted overall move together, so the next fixture reads both.
 */
export function resolveHoopLegacyDevelopmentSelection(input: {
  readonly universe: HoopLegacyUniverse;
  readonly offer: HoopLegacyDevelopmentOffer;
  readonly selection: HoopLegacyDevelopmentSelection;
  readonly committedAtIso: string;
}): { readonly universe: HoopLegacyUniverse; readonly recap: HoopLegacyDevelopmentRecap } {
  if (input.selection.offerId !== input.offer.offerId) {
    throw developmentConflict('hoop legacy: the skill choice does not match the queued offer');
  }
  const option = input.offer.options.find(
    (candidate) => candidate.rating === input.selection.rating,
  );
  if (option === undefined) {
    throw developmentConflict('hoop legacy: the chosen skill is not one of the queued options');
  }
  const state = hoopLegacyControlledDevelopmentState(input.universe);
  if (state === null || state.player.playerId !== input.offer.playerId) {
    throw developmentConflict('hoop legacy: the queued skill offer lost its athlete');
  }
  if (state.player.ratings[input.selection.rating] !== option.current) {
    throw developmentConflict('hoop legacy: the queued skill offer is stale');
  }
  const result = applyHoopLegacyDevelopmentBlock({
    player: state.player,
    rating: input.selection.rating,
    points: option.points,
    ...(state.developmentCaps === undefined ? {} : { developmentCaps: state.developmentCaps }),
  });
  const recap = hoopLegacyDevelopmentRecapSchema.parse({
    offerId: input.offer.offerId,
    playerId: input.offer.playerId,
    rating: result.rating,
    before: result.before,
    after: result.after,
    cap: result.cap,
    points: result.points,
    overallBefore: result.overallBefore,
    overallAfter: result.overallAfter,
    applied: result.applied,
    reason: result.reason,
    scheduleOrder: input.offer.scheduleOrder,
    committedAtIso: input.committedAtIso,
  });
  return {
    universe: result.applied
      ? universeWithControlledRatings(input.universe, result.player)
      : input.universe,
    recap,
  };
}
