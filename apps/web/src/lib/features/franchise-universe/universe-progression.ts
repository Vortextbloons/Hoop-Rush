import type { UniversePlayer, UniverseRetirementRecord, UniverseState } from '@hoop-rush/data-contracts';

/**
 * Pure presenters for the progression desk: a pre-run watchlist (who is at
 * risk of decline/retirement, who could break out) and a post-run recap
 * (who gained, who fell, who retired). All facts come from state the engine
 * already persists — `developmentHistory` snapshots written before ratings
 * are overwritten, plus `progression.retirements` — so the recap needs no
 * new simulation surface.
 */

type ProgressionRunView = Pick<UniverseState, 'players' | 'teams' | 'season' | 'userTeamId' | 'phase' | 'progression'>;

export type ProgressionWatchKind = 'retire' | 'breakout' | 'decline' | 'veteran';

export interface ProgressionWatchEntry {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly teamAbbreviation: string;
  readonly position: string;
  readonly age: number;
  readonly overall: number;
  readonly reason: string;
  readonly userTeam: boolean;
  readonly careerEnding: boolean;
  readonly kind: ProgressionWatchKind;
  /** Projected ceiling for breakout candidates; null for other kinds. */
  readonly potentialOverall: number | null;
  /** Injury label for career-ending entries; null for other kinds. */
  readonly injuryLabel: string | null;
}

const DECLINE_AGE = 33;
const LEAGUE_STAR_AGE = 36;
const LEAGUE_STAR_OVERALL = 82;
const BREAKOUT_GAP = 8;
const WATCHLIST_USER_LIMIT = 8;
const WATCHLIST_LEAGUE_LIMIT = 4;

function abbreviationOf(run: ProgressionRunView, teamId: string): string {
  return run.teams.find((team) => team.teamId === teamId)?.abbreviation ?? teamId.toUpperCase();
}

function entryOf(
  run: ProgressionRunView,
  player: UniversePlayer,
  kind: ProgressionWatchKind,
  reason: string,
  options: { readonly careerEnding?: boolean; readonly potentialOverall?: number; readonly injuryLabel?: string } = {},
): ProgressionWatchEntry {
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    teamId: player.teamId,
    teamAbbreviation: abbreviationOf(run, player.teamId),
    position: player.positions.playable[0] ?? '',
    age: player.age,
    overall: Math.round(player.summaryRatings.overallRating),
    reason,
    userTeam: player.teamId === run.userTeamId,
    careerEnding: options.careerEnding ?? false,
    kind,
    potentialOverall: options.potentialOverall ?? null,
    injuryLabel: options.injuryLabel ?? null,
  };
}

/**
 * Players to watch before pressing "Run progression": career-ending
 * injuries (certain retirements), aging decline risks on your roster,
 * breakout candidates with real headroom, and notable league veterans.
 * Your players come first; the list is empty outside the progression phase
 * (or once progression has already run).
 */
export function progressionWatchlistOf(run: ProgressionRunView): readonly ProgressionWatchEntry[] {
  if (run.phase !== 'progression-and-retirements' || run.progression?.completed === true) {
    return [];
  }
  const healthByTeam = run.season.health;
  const userEntries: ProgressionWatchEntry[] = [];
  const leagueEntries: ProgressionWatchEntry[] = [];

  for (const player of run.players) {
    const overall = Math.round(player.summaryRatings.overallRating);
    const health = healthByTeam[player.teamId]?.players[player.playerId];
    const isUser = player.teamId === run.userTeamId;
    if (health?.careerEnding === true) {
      const label = health.injuryLabel ?? 'injury';
      (isUser ? userEntries : leagueEntries).push(
        entryOf(run, player, 'retire', `Career-ending ${label} — retires at progression`, {
          careerEnding: true,
          injuryLabel: label,
        }),
      );
      continue;
    }
    if (isUser) {
      if (player.age >= DECLINE_AGE) {
        userEntries.push(entryOf(run, player, 'decline', `Age ${String(player.age)} — decline risk`));
      } else if (player.age <= 23 && Math.round(player.potentialOverall) - overall >= BREAKOUT_GAP) {
        userEntries.push(
          entryOf(
            run,
            player,
            'breakout',
            `Breakout candidate — ${String(overall)} OVR, ${String(Math.round(player.potentialOverall))} potential`,
            { potentialOverall: Math.round(player.potentialOverall) },
          ),
        );
      }
    } else if (player.age >= LEAGUE_STAR_AGE && overall >= LEAGUE_STAR_OVERALL) {
      leagueEntries.push(entryOf(run, player, 'veteran', `Age ${String(player.age)} — veteran star`));
    }
  }

  const byUrgency = (left: ProgressionWatchEntry, right: ProgressionWatchEntry): number =>
    Number(right.careerEnding) - Number(left.careerEnding) ||
    right.age - left.age ||
    right.overall - left.overall ||
    left.displayName.localeCompare(right.displayName);
  userEntries.sort(byUrgency);
  leagueEntries.sort(byUrgency);
  return [...userEntries.slice(0, WATCHLIST_USER_LIMIT), ...leagueEntries.slice(0, WATCHLIST_LEAGUE_LIMIT)];
}

export interface ProgressionRecapRow {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly teamAbbreviation: string;
  readonly overall: number;
  readonly delta: number;
  readonly offenseDelta: number;
  readonly defenseDelta: number;
  readonly userTeam: boolean;
}

export interface ProgressionRecap {
  readonly completed: boolean;
  readonly gainers: readonly ProgressionRecapRow[];
  readonly losers: readonly ProgressionRecapRow[];
  readonly leagueMovers: readonly ProgressionRecapRow[];
  readonly userRetirements: readonly UniverseRetirementRecord[];
  readonly leagueRetirements: readonly UniverseRetirementRecord[];
  /** Full counts before the per-tile caps, so headers can say "top 5 of N". */
  readonly gainerTotal: number;
  readonly loserTotal: number;
  readonly leagueMoverTotal: number;
}

const RECAP_SIDE_LIMIT = 5;
const LEAGUE_MOVER_THRESHOLD = 4;
const LEAGUE_MOVER_LIMIT = 6;

function recapRowOf(run: ProgressionRunView, player: UniversePlayer): ProgressionRecapRow | null {
  const last = player.developmentHistory?.at(-1);
  if (last === undefined) return null;
  const overall = Math.round(player.summaryRatings.overallRating);
  const offense = Math.round(player.summaryRatings.offenseRating);
  const defense = Math.round(player.summaryRatings.defenseRating);
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    teamId: player.teamId,
    teamAbbreviation: abbreviationOf(run, player.teamId),
    overall,
    delta: overall - Math.round(last.overall),
    offenseDelta: offense - Math.round(last.offense),
    defenseDelta: defense - Math.round(last.defense),
    userTeam: player.teamId === run.userTeamId,
  };
}

/**
 * What the just-completed progression did: your biggest risers and fallers,
 * notable league-wide swings, and the retirement list. Deltas compare the
 * live ratings against the snapshot recorded just before this offseason's
 * progression overwrote them. Empty (but `completed: true`) before the
 * first progression run or when nobody moved.
 */
export function progressionRecapOf(run: ProgressionRunView): ProgressionRecap {
  const retirements = run.progression?.retirements ?? [];
  const rows = run.players.map((player) => recapRowOf(run, player)).filter((row): row is ProgressionRecapRow => row !== null);
  const byName = (left: ProgressionRecapRow, right: ProgressionRecapRow): number => left.displayName.localeCompare(right.displayName);
  const gainerRows = rows
    .filter((row) => row.userTeam && row.delta > 0)
    .sort((left, right) => right.delta - left.delta || right.overall - left.overall || byName(left, right));
  const loserRows = rows
    .filter((row) => row.userTeam && row.delta < 0)
    .sort((left, right) => left.delta - right.delta || left.overall - right.overall || byName(left, right));
  const leagueMoverRows = rows
    .filter((row) => !row.userTeam && Math.abs(row.delta) >= LEAGUE_MOVER_THRESHOLD)
    .sort((left, right) => Math.abs(right.delta) - Math.abs(left.delta) || right.overall - left.overall || byName(left, right));
  return {
    completed: run.progression?.completed === true,
    gainers: gainerRows.slice(0, RECAP_SIDE_LIMIT),
    losers: loserRows.slice(0, RECAP_SIDE_LIMIT),
    leagueMovers: leagueMoverRows.slice(0, LEAGUE_MOVER_LIMIT),
    userRetirements: retirements.filter((record) => record.teamId === run.userTeamId),
    leagueRetirements: retirements.filter((record) => record.teamId !== run.userTeamId),
    gainerTotal: gainerRows.length,
    loserTotal: loserRows.length,
    leagueMoverTotal: leagueMoverRows.length,
  };
}
