import {
  applyHoopLegacyApproach,
  hoopLegacyPlayoffGameSeed,
  resolveHoopLegacyGameDayRoster,
  type HoopLegacyPlayoffFixture,
} from '@hoop-rush/engine';
import type {
  HoopLegacyAppliedApproach,
  HoopLegacyPregameDecision,
  HoopLegacyUniverse,
  SimulationPlayer,
} from '@hoop-rush/data-contracts';
import type { HoopLegacyFixtureSimulationRequest } from '@hoop-rush/application/hoop-legacy';
import type { GamecastPlayer } from '#lib/gamecast/gamecast-types.js';

/**
 * Resolves the engine's applied pregame plan from the exact worker request.
 * The watched worker returns the game tape and facts, not the applied plan, so
 * the commit path recomputes that plan from the same validated input.
 */
export function hoopLegacyAppliedApproachForRequest(
  request: HoopLegacyFixtureSimulationRequest,
): HoopLegacyAppliedApproach | null {
  const home = request.input.home;
  const away = request.input.away;
  const controlled = home.controlledAthlete ?? away.controlledAthlete ?? null;
  if (controlled === null) return null;
  const team = home.controlledAthlete === undefined ? away : home;
  const opponent = team === home ? away : home;
  const gameDay = resolveHoopLegacyGameDayRoster({
    teamId: team.teamId,
    roster: team.roster,
    ...(team.availability === undefined ? {} : { availability: team.availability }),
    ...(team.activePlayerIds === undefined ? {} : { activePlayerIds: team.activePlayerIds }),
  });
  const opponentGameDay = resolveHoopLegacyGameDayRoster({
    teamId: opponent.teamId,
    roster: opponent.roster,
    ...(opponent.availability === undefined ? {} : { availability: opponent.availability }),
    ...(opponent.activePlayerIds === undefined
      ? {}
      : { activePlayerIds: opponent.activePlayerIds }),
  });
  const plan = applyHoopLegacyApproach({
    athlete: controlled,
    roster: gameDay.players,
    availability: gameDay.availability,
    opponent: { teamId: opponent.teamId, roster: opponentGameDay.players },
  });
  return {
    playerId: plan.playerId,
    approach: plan.approach,
    applied: plan.applied,
    note: plan.note,
    requestedMinutes: plan.requestedMinutes,
    assignedOpponentPlayerId: plan.assignedOpponentPlayerId ?? null,
  };
}

/**
 * Rebuilds the application's playoff plan from the persisted decision. The
 * decision stores every series identity field; no re-derived bracket state is
 * involved in the watched path.
 */
export function hoopLegacyPlayoffPlanOfDecision(
  universe: HoopLegacyUniverse,
  decision: HoopLegacyPregameDecision,
): HoopLegacyPlayoffFixture {
  if (decision.round === null || decision.seriesSlot === null || decision.gameOrdinal === null) {
    throw new Error('hoop legacy: a postseason decision is missing its series identity');
  }
  return {
    seriesId: `hlp-${String(decision.round)}-${String(decision.seriesSlot)}`,
    round: decision.round,
    seriesSlot: decision.seriesSlot,
    gameOrdinal: decision.gameOrdinal,
    gameId: decision.fixtureId,
    homeTeamId: decision.homeFranchiseId,
    awayTeamId: decision.awayFranchiseId,
    homeSeed: 1,
    awaySeed: 2,
    userSide: decision.side,
    isFinals: decision.round === 4,
    seed: hoopLegacyPlayoffGameSeed(
      universe.seed,
      decision.round,
      decision.seriesSlot,
      decision.gameOrdinal,
    ),
  };
}

export function hoopLegacyGamecastPlayersOf(
  universe: HoopLegacyUniverse,
): Readonly<Record<string, GamecastPlayer>> {
  const players: Record<string, GamecastPlayer> = {};
  for (const franchise of universe.pinnedRoster.franchises) {
    for (const player of franchise.players) {
      players[player.playerId] = {
        playerId: player.playerId,
        displayName: player.displayName,
        franchiseId: franchise.franchiseId,
        playerExternalId: player.playerExternalId,
      };
    }
  }
  for (const entry of hoopLegacyLeaguePlayerEntries(universe)) {
    players[entry.player.playerId] = {
      ...players[entry.player.playerId],
      playerId: entry.player.playerId,
      displayName: entry.player.displayName,
      seasonKey: universe.seasonKey,
      franchiseId: entry.franchiseId,
    };
  }
  return players;
}

/** Reads the live league overlay without assuming which league version is saved. */
export function hoopLegacyLeaguePlayerEntries(
  universe: HoopLegacyUniverse,
): readonly { readonly franchiseId: string; readonly player: SimulationPlayer }[] {
  const league = universe.league ?? null;
  if (league === null) return [];
  if ('additions' in league) {
    return league.additions.map((addition) => ({
      franchiseId: addition.franchiseId,
      player: addition.player,
    }));
  }
  return league.teams.flatMap((team) =>
    team.roster.map((entry) => ({
      franchiseId: team.franchiseId,
      player: entry.player,
    })),
  );
}
