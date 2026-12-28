import type {
  HoopLegacyDevelopmentCaps,
  HoopLegacyPlayerState,
  HoopLegacyUniverse,
  SimulationPlayer,
  SimulationTendencies,
} from '@hoop-rush/data-contracts';

export interface HoopLegacyLivePlayerState {
  readonly player: SimulationPlayer;
  readonly developmentCaps?: HoopLegacyDevelopmentCaps;
}

export interface HoopLegacyLiveOptions {
  readonly includeFreeAgents?: boolean;
}

interface ControlledLiveState {
  readonly player: SimulationPlayer;
  readonly developmentCaps?: HoopLegacyDevelopmentCaps;
}

function liveStateFor(
  universe: HoopLegacyUniverse,
  playerId: string,
  includeFreeAgents: boolean,
): HoopLegacyLivePlayerState | null {
  const league = universe.league ?? null;
  if (league === null) return null;
  if (league.version === 1) {
    const addition = league.additions.find((candidate) => candidate.player.playerId === playerId);
    if (addition === undefined) return null;
    return {
      player: addition.player,
      ...(addition.developmentCaps === undefined
        ? {}
        : { developmentCaps: addition.developmentCaps }),
    };
  }
  const state =
    league.teams
      .flatMap((team) => team.roster)
      .find((candidate) => candidate.player.playerId === playerId) ??
    (includeFreeAgents
      ? league.freeAgents.find((candidate) => candidate.player.playerId === playerId)
      : undefined);
  if (state === undefined) return null;
  return {
    player: state.player,
    ...(state.developmentCaps === undefined ? {} : { developmentCaps: state.developmentCaps }),
  };
}

/** Resolves the live roster or free-agent state for one player in a saved league. */
export function hoopLegacyLiveStateOf(
  universe: HoopLegacyUniverse,
  playerId: string,
  options: HoopLegacyLiveOptions = {},
): HoopLegacyLivePlayerState | null {
  return liveStateFor(universe, playerId, options.includeFreeAgents ?? true);
}

export function hoopLegacyLivePlayerOf(
  universe: HoopLegacyUniverse,
  playerId: string,
): SimulationPlayer | null {
  return hoopLegacyLiveStateOf(universe, playerId)?.player ?? null;
}

export function hoopLegacyFreeAgentStateOf(
  universe: HoopLegacyUniverse,
  playerId: string,
): HoopLegacyPlayerState | null {
  if (universe.league?.version !== 2) return null;
  return (
    universe.league.freeAgents.find((candidate) => candidate.player.playerId === playerId) ?? null
  );
}

function withControlledLiveState(
  universe: HoopLegacyUniverse,
  playerId: string,
  options: HoopLegacyLiveOptions,
  update: <State extends ControlledLiveState>(state: State) => State,
): HoopLegacyUniverse | null {
  const league = universe.league ?? null;
  if (league === null) return null;
  if (league.version === 1) {
    const target = league.additions.find((addition) => addition.player.playerId === playerId);
    if (target === undefined) return null;
    return {
      ...universe,
      league: {
        ...league,
        additions: league.additions.map((addition) =>
          addition === target ? update(addition) : addition,
        ),
      },
    };
  }
  const includeFreeAgents = options.includeFreeAgents ?? true;
  const target =
    league.teams
      .flatMap((team) => team.roster)
      .find((state) => state.player.playerId === playerId) ??
    (includeFreeAgents
      ? league.freeAgents.find((state) => state.player.playerId === playerId)
      : undefined);
  if (target === undefined) return null;
  const updateState = (state: HoopLegacyPlayerState): HoopLegacyPlayerState =>
    state === target ? update(state) : state;
  return {
    ...universe,
    league: {
      ...league,
      teams: league.teams.map((team) => ({
        ...team,
        roster: team.roster.map(updateState),
      })),
      ...(includeFreeAgents ? { freeAgents: league.freeAgents.map(updateState) } : {}),
    },
  };
}

/** Replaces only the matching live player's `player` record on either league shape. */
export function hoopLegacyWithControlledPlayer(
  universe: HoopLegacyUniverse,
  playerId: string,
  update: (player: SimulationPlayer) => SimulationPlayer,
  options: HoopLegacyLiveOptions = {},
): HoopLegacyUniverse | null {
  return withControlledLiveState(universe, playerId, options, (state) => ({
    ...state,
    player: update(state.player),
  }));
}

/** Replaces only the controlled player's development caps on whichever live roster holds them. */
export function hoopLegacyWithControlledDevelopmentCaps(
  universe: HoopLegacyUniverse,
  playerId: string,
  developmentCaps: HoopLegacyDevelopmentCaps,
): HoopLegacyUniverse | null {
  return withControlledLiveState(universe, playerId, {}, (state) => ({
    ...state,
    developmentCaps,
  }));
}

/** Replaces only the controlled player's named tendencies on whichever live roster holds them. */
export function hoopLegacyWithControlledTendencies(
  universe: HoopLegacyUniverse,
  playerId: string,
  tendencies: Readonly<Partial<SimulationTendencies>>,
): HoopLegacyUniverse | null {
  return hoopLegacyWithControlledPlayer(universe, playerId, (player) => ({
    ...player,
    tendencies: { ...player.tendencies, ...tendencies },
  }));
}
