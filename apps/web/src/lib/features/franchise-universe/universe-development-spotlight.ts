import type { UniverseState } from '@hoop-rush/data-contracts';

/**
 * In-season development visibility: the overall-review reconciliations
 * the engine already runs every ten games, plus the summer-to-now
 * slope from recorded development history. Facts only — who is actually
 * moving, and why the review said so.
 */

export interface DevelopmentSpotlightLine {
  readonly playerId: string;
  readonly playerName: string;
  readonly teamName: string | null;
  readonly headline: string;
  readonly detail: string;
}

export function developmentSpotlightForRun(run: UniverseState, limit = 4): DevelopmentSpotlightLine[] {
  const teamNameOf = (teamId: string): string | null => run.teams.find((team) => team.teamId === teamId)?.displayName ?? null;
  const lines: DevelopmentSpotlightLine[] = [];

  for (const player of run.players) {
    const review = player.overallReview;
    if (review !== undefined && review.seasonKey === run.seasonKey && review.delta >= 2) {
      lines.push({
        playerId: player.playerId,
        playerName: player.displayName,
        teamName: teamNameOf(player.teamId),
        headline: `+${String(review.delta)} OVR this season`,
        detail: review.reasons[0] ?? `Reconciled at ${String(review.overall)} overall.`,
      });
      continue;
    }
    const history = player.developmentHistory ?? [];
    const last = history.at(-1);
    if (last === undefined) continue;
    const slope = Math.round(player.summaryRatings.overallRating) - Math.round(last.overall);
    if (slope >= 3 && player.age <= 26) {
      lines.push({
        playerId: player.playerId,
        playerName: player.displayName,
        teamName: teamNameOf(player.teamId),
        headline: `+${String(slope)} since last summer`,
        detail: `Climbing at age ${String(player.age)} — the growth is showing up in games.`,
      });
    }
  }

  const magnitude = (line: DevelopmentSpotlightLine): number => Number.parseInt(line.headline.replace('+', ''), 10) || 0;
  return lines.sort((a, b) => magnitude(b) - magnitude(a) || a.playerName.localeCompare(b.playerName)).slice(0, Math.max(1, limit));
}
