import type { FranchiseId, UniverseCareerEvent, UniverseCareerEventKind, UniversePlayer, UniverseState } from '@hoop-rush/data-contracts';

/**
 * Player career memory: small, factual beats recorded on the player at the
 * moment they happen (drafted, traded, champion, major injury, promise
 * concluded). Presentation (profile, GameDay storylines) reads these back
 * so the universe visibly remembers; the simulation never reads them for
 * outcomes, so recording is determinism-neutral.
 */
export const UNIVERSE_CAREER_EVENT_CAP = 16;

export function recordUniverseCareerEvent(
  state: UniverseState,
  player: UniversePlayer,
  kind: UniverseCareerEventKind,
  teamId: FranchiseId | null,
  summary: string,
): void {
  const event: UniverseCareerEvent = {
    seasonKey: state.seasonKey,
    seasonYear: state.seasonYear,
    kind,
    teamId,
    summary: summary.slice(0, 160),
  };
  const existing = player.careerEvents ?? [];
  const last = existing[existing.length - 1];
  // Consecutive duplicates (same kind/team/summary in a season) are noise.
  if (
    last !== undefined &&
    last.kind === event.kind &&
    last.teamId === event.teamId &&
    last.seasonKey === event.seasonKey &&
    last.summary === event.summary
  ) {
    return;
  }
  player.careerEvents = [...existing, event].slice(-UNIVERSE_CAREER_EVENT_CAP);
}

export function teamDisplayName(state: UniverseState, teamId: string | null): string {
  if (teamId === null) return 'the league';
  return state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
}

/** Record a trade move for every player changing teams in a proposal side. */
export function recordUniverseTradeCareerEvents(
  state: UniverseState,
  moves: readonly { readonly playerId: string; readonly fromTeamId: string; readonly toTeamId: string }[],
): void {
  for (const move of moves) {
    if (move.fromTeamId === move.toTeamId) continue;
    const player = state.players.find((entry) => entry.playerId === move.playerId);
    if (player === undefined) continue;
    recordUniverseCareerEvent(
      state,
      player,
      'traded',
      move.toTeamId as FranchiseId,
      `Traded from ${teamDisplayName(state, move.fromTeamId)} to ${teamDisplayName(state, move.toTeamId)}`,
    );
  }
}

/** Most recent team (other than the current one) a player has belonged to. */
export function previousTeamIdOf(player: UniversePlayer): string | null {
  const events = player.careerEvents ?? [];
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event === undefined) continue;
    if (
      (event.kind === 'traded' || event.kind === 'signed' || event.kind === 'drafted') &&
      event.teamId !== null &&
      event.teamId !== player.teamId
    ) {
      return event.teamId;
    }
  }
  return null;
}
