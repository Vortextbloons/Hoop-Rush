import type {
  FranchiseId,
  UniverseCareerEvent,
  UniverseCareerEventKind,
  UniverseCareerHonor,
  UniverseCareerStatLine,
  UniversePlayer,
  UniversePlayerCareerTotals,
  UniversePlayerSeasonStats,
  UniverseState,
} from '@hoop-rush/data-contracts';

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

const CAREER_STAT_FIELDS = [
  'gamesPlayed',
  'starts',
  'seconds',
  'points',
  'rebounds',
  'offRebounds',
  'assists',
  'steals',
  'blocks',
  'turnovers',
  'fouls',
  'fgm',
  'fga',
  'tpm',
  'tpa',
  'ftm',
  'fta',
] as const satisfies readonly (keyof UniverseCareerStatLine)[];

export function blankUniverseCareerStatLine(): UniverseCareerStatLine {
  return {
    gamesPlayed: 0,
    starts: 0,
    seconds: 0,
    points: 0,
    rebounds: 0,
    offRebounds: 0,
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

export function blankUniverseCareerTotals(): UniversePlayerCareerTotals {
  return { regular: blankUniverseCareerStatLine(), playoffs: blankUniverseCareerStatLine(), championships: 0, seasons: [], honors: [] };
}

function addStatLine(target: UniverseCareerStatLine, row: UniverseCareerStatLine | null): void {
  if (row === null) return;
  for (const field of CAREER_STAT_FIELDS) target[field] += row[field];
}

function statLineOf(row: UniversePlayerSeasonStats | null | undefined): UniverseCareerStatLine | null {
  if (row === undefined || row === null) return null;
  const line = blankUniverseCareerStatLine();
  for (const field of CAREER_STAT_FIELDS) line[field] = row[field];
  return line;
}

/**
 * Fold one completed season into a player's permanent career totals.
 * Idempotent per season (`lastFoldedSeasonKey`): re-running progression or
 * a retried command can never double-count. Regular-season and playoff
 * lines stay separate; honors and the championship flag fold alongside the
 * counting stats so a veteran's first title never scrolls away.
 */
export function foldUniverseCareerSeason(
  state: UniverseState,
  player: UniversePlayer,
  input: {
    readonly regular: UniversePlayerSeasonStats | null;
    readonly playoffs: UniversePlayerSeasonStats | null;
    readonly honors: readonly UniverseCareerHonor[];
    readonly champion: boolean;
  },
): void {
  const existing = player.careerTotals;
  if (existing?.lastFoldedSeasonKey === state.seasonKey) return;
  const totals: UniversePlayerCareerTotals = existing ?? blankUniverseCareerTotals();
  const regularLine = statLineOf(input.regular);
  const playoffLine = statLineOf(input.playoffs);
  addStatLine(totals.regular, regularLine);
  addStatLine(totals.playoffs, playoffLine);
  if (input.champion) totals.championships += 1;
  for (const honor of input.honors) {
    const duplicate = totals.honors.some((entry) => entry.seasonKey === honor.seasonKey && entry.awardId === honor.awardId);
    if (!duplicate) totals.honors = [...totals.honors, honor].slice(-48);
  }
  const playedRegular = regularLine !== null && regularLine.gamesPlayed > 0;
  const playedPlayoffs = playoffLine !== null && playoffLine.gamesPlayed > 0;
  if (playedRegular || playedPlayoffs) {
    totals.seasons = [
      ...totals.seasons,
      {
        seasonKey: state.seasonKey,
        teamId: (input.playoffs?.teamId ?? input.regular?.teamId ?? player.teamId) as FranchiseId,
        regular: regularLine ?? blankUniverseCareerStatLine(),
        playoffs: playoffLine ?? blankUniverseCareerStatLine(),
      },
    ].slice(-30);
  }
  totals.lastFoldedSeasonKey = state.seasonKey;
  player.careerTotals = totals;
}

/**
 * Preserve a compact record for a retiring player before progression drops
 * the full object from the active pool, so retired legends stay in career
 * leaderboards and former-player lists. Deduped by player id.
 */
export function recordUniverseRetiredPlayer(state: UniverseState, player: UniversePlayer): void {
  state.retiredPlayers ??= [];
  if (state.retiredPlayers.some((entry) => entry.playerId === player.playerId)) return;
  state.retiredPlayers = [
    ...state.retiredPlayers,
    {
      playerId: player.playerId,
      displayName: player.displayName,
      teamId: player.teamId,
      overall: Math.min(100, Math.max(0, Math.round(player.summaryRatings.overallRating))),
      age: Math.min(60, Math.max(18, player.age)),
      positionLabel: player.positions.playable.join('/').slice(0, 16),
      retiredSeasonKey: state.seasonKey,
      careerTotals: player.careerTotals ?? blankUniverseCareerTotals(),
    },
  ].slice(-1000);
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
