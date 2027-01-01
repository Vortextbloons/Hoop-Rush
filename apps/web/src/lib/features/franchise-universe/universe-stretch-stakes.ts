import type { UniverseStandingRowView, UniverseState } from '@hoop-rush/data-contracts';
import { regularSeasonPacingOf } from './universe-presentation.js';

/**
 * Late-season stakes: the stretch-run math a fan actually tracks —
 * deadline distance, seed chases above and below, play-in buffer, the
 * magic number, and lottery positioning for the teams out of it. All
 * derived from the current standings rows and the recorded schedule.
 */

export interface StretchStakes {
  readonly headline: string;
  readonly lines: readonly string[];
  readonly deadlineIn: number | null;
  readonly gamesRemaining: number;
}

export function stretchStakesFor(
  run: UniverseState,
  standings: { readonly east: readonly UniverseStandingRowView[]; readonly west: readonly UniverseStandingRowView[] } | null,
): StretchStakes | null {
  if (run.phase !== 'regular-season' || standings === null) return null;
  const pacing = regularSeasonPacingOf(run);
  const completed = run.season.completedRegularSlots;
  const total = pacing.totalGames;
  const userPlayed = run.season.games.filter(
    (game) => game.phase === 'regular' && (game.homeTeamId === run.userTeamId || game.awayTeamId === run.userTeamId),
  ).length;
  const gamesRemaining = Math.max(0, total - userPlayed);
  const deadlineIn = Math.max(0, run.header.tradeDeadlineSlot - completed);
  if (completed < 40 && deadlineIn > 15) return null;

  const conference = run.teams.find((team) => team.teamId === run.userTeamId)?.conference ?? 'east';
  const rows = conference === 'east' ? standings.east : standings.west;
  const mine = rows.find((row) => row.teamId === run.userTeamId) ?? null;
  if (mine === null) return null;
  const bySeed = [...rows].sort((a, b) => a.seed - b.seed);
  const lines: string[] = [];

  // Standard games-behind: half the sum of the win and loss diffs.
  const gamesBehind = (ahead: UniverseStandingRowView, behind: UniverseStandingRowView): number =>
    (ahead.wins - behind.wins + (behind.losses - ahead.losses)) / 2;
  const formatGb = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(1));

  const above = bySeed.find((row) => row.seed === mine.seed - 1) ?? null;
  const below = bySeed.find((row) => row.seed === mine.seed + 1) ?? null;
  if (above !== null) {
    const gap = gamesBehind(above, mine);
    lines.push(
      gap > 0
        ? `Chasing #${String(above.seed)} (${above.displayName}): ${formatGb(gap)} games behind.`
        : `Level with #${String(above.seed)} ${above.displayName} — tiebreakers decide it.`,
    );
  }
  if (below !== null) {
    const gap = gamesBehind(mine, below);
    lines.push(
      gap > 0
        ? `Guarding #${String(below.seed)} (${below.displayName}): ${formatGb(gap)} games ahead.`
        : `Dead level with #${String(below.seed)} ${below.displayName} — every night moves.`,
    );
  }

  // Play-in / playoff buffers and magic numbers (seeds 6 and 10 are the cut lines in a 30-team shape;
  // in small test leagues the qualified flag is the honest boundary).
  const firstBelowCut = bySeed.find((row) => !row.qualified && row.seed > mine.seed) ?? null;
  const lastAboveCut = [...bySeed].reverse().find((row) => row.qualified && row.seed < mine.seed) ?? null;
  if (mine.qualified && firstBelowCut !== null) {
    // The chaser's ceiling uses THEIR remaining games, not ours.
    const chaserRemaining = Math.max(0, total - firstBelowCut.gamesPlayed);
    const magic = firstBelowCut.wins + chaserRemaining - mine.wins + 1;
    lines.push(
      magic <= 0
        ? `Clinch number against #${String(firstBelowCut.seed)} ${firstBelowCut.displayName}: already home.`
        : `Magic number over #${String(firstBelowCut.seed)} ${firstBelowCut.displayName}: ${String(magic)}.`,
    );
  } else if (!mine.qualified && lastAboveCut !== null) {
    const gap = gamesBehind(lastAboveCut, mine);
    lines.push(`Cut line is #${String(lastAboveCut.seed)} ${lastAboveCut.displayName}: ${formatGb(Math.max(0, gap))} games to make up.`);
  }

  // Lottery positioning when the dream is out of reach but ping-pong balls are not.
  if (!mine.qualified && mine.seed >= 11) {
    const worstFirst = [...bySeed].sort((a, b) => a.wins - b.wins || a.losses - b.losses)[0];
    if (worstFirst !== undefined) {
      lines.push(
        worstFirst.teamId === mine.teamId
          ? `Worst record in the ${conference === 'east' ? 'East' : 'West'} — the lottery queue starts with you.`
          : `Lottery watch: ${worstFirst.displayName} owns the conference's worst mark — your odds climb with every loss.`,
      );
    }
  }

  if (deadlineIn > 0 && deadlineIn <= 15) {
    lines.push(`Trade deadline in ${String(deadlineIn)} slot${deadlineIn === 1 ? '' : 's'}${deadlineIn <= 6 ? ' — phones are hot' : ''}.`);
  } else if (deadlineIn === 0 && completed < total) {
    lines.push('Deadline has passed — this roster is the roster for the stretch run.');
  }

  const headline =
    mine.seed <= 4
      ? `Home-court chase · #${String(mine.seed)}`
      : mine.qualified
        ? `Playoff race · #${String(mine.seed)}`
        : mine.seed <= 10
          ? `Play-in fight · #${String(mine.seed)}`
          : `The other race · #${String(mine.seed)}`;

  return { headline, lines: lines.slice(0, 4), deadlineIn, gamesRemaining };
}
