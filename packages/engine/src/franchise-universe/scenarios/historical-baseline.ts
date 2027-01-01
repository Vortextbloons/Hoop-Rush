import type {
  FranchiseId,
  UniverseCareerSeasonLine,
  UniverseCareerStatLine,
  UniversePlayer,
  UniverseState,
} from '@hoop-rush/data-contracts';
import { blankUniverseCareerStatLine, blankUniverseCareerTotals } from '../career-history.ts';
import type { UniverseHistoricalCatalog } from './types.ts';

/**
 * Pre-save historical baseline seeded from catalog anchors at creation.
 *
 * Coverage audit (8077 catalog season rows): points, rebounds, assists,
 * field goals, and threes recover their exact integer totals from the
 * stored full-precision rates (rate × gamesPlayed is integral), as do
 * free throws via the attempt-rate product. Steals/blocks/turnovers/
 * offensive rebounds/minutes reconstruct to within rounding (≤0.5 per
 * season). Starts and fouls are not in the catalog at all (seeded 0), and
 * the catalog carries no awards, championships, or game records — those
 * remain recorded-in-this-save only. Seeded totals are flagged
 * `historicalBaseline` so presentation can say so honestly instead of
 * presenting a partial baseline as a complete one.
 */

function baselineLine(anchors: {
  readonly gamesPlayed: number;
  readonly minutesPerGame: number;
  readonly pointsPerGame: number;
  readonly fieldGoalAttemptsPerGame?: number;
  readonly reboundsPerGame: number;
  readonly offensiveReboundsPerGame: number;
  readonly assistsPerGame: number;
  readonly stealsPerGame: number;
  readonly blocksPerGame: number;
  readonly turnoversPerGame: number;
  readonly fieldGoalPct: number;
  readonly threePointPct: number | null;
  readonly freeThrowPct: number;
  readonly threePointAttemptRate: number | null;
  readonly freeThrowAttemptRate: number;
}): UniverseCareerStatLine {
  const gp = anchors.gamesPlayed;
  const fgaPerGame = anchors.fieldGoalAttemptsPerGame;
  const fga = fgaPerGame !== undefined ? Math.round(fgaPerGame * gp) : 0;
  const fgm = fgaPerGame !== undefined ? Math.round(anchors.fieldGoalPct * fgaPerGame * gp) : 0;
  const tpa =
    anchors.threePointPct !== null && anchors.threePointAttemptRate !== null && fgaPerGame !== undefined
      ? Math.round(anchors.threePointAttemptRate * fgaPerGame * gp)
      : 0;
  const tpm =
    anchors.threePointPct !== null && anchors.threePointAttemptRate !== null && fgaPerGame !== undefined
      ? Math.round(anchors.threePointPct * anchors.threePointAttemptRate * fgaPerGame * gp)
      : 0;
  const fta = fgaPerGame !== undefined ? Math.round(anchors.freeThrowAttemptRate * fgaPerGame * gp) : 0;
  const ftm = fgaPerGame !== undefined ? Math.round(anchors.freeThrowPct * anchors.freeThrowAttemptRate * fgaPerGame * gp) : 0;
  return {
    gamesPlayed: gp,
    starts: 0,
    seconds: Math.round(anchors.minutesPerGame * 60 * gp),
    points: Math.round(anchors.pointsPerGame * gp),
    rebounds: Math.round(anchors.reboundsPerGame * gp),
    offRebounds: Math.round(anchors.offensiveReboundsPerGame * gp),
    assists: Math.round(anchors.assistsPerGame * gp),
    steals: Math.round(anchors.stealsPerGame * gp),
    blocks: Math.round(anchors.blocksPerGame * gp),
    turnovers: Math.round(anchors.turnoversPerGame * gp),
    fouls: 0,
    fgm,
    fga,
    tpm,
    tpa,
    ftm,
    fta,
  };
}

const STAT_FIELDS = Object.keys(blankUniverseCareerStatLine()) as (keyof UniverseCareerStatLine)[];

/** Baseline season lines for one catalog identity strictly before the start year, oldest first. */
export function historicalBaselineSeasonLines(
  catalog: UniverseHistoricalCatalog,
  playerExternalId: string,
  startedSeasonYear: number,
): readonly UniverseCareerSeasonLine[] {
  const lines: UniverseCareerSeasonLine[] = [];
  for (const season of catalog.seasons) {
    if (season.seasonYear >= startedSeasonYear) continue;
    for (const team of season.teams) {
      for (const entry of team.roster) {
        if (entry.playerExternalId !== playerExternalId || entry.anchors === undefined) continue;
        const regular = baselineLine(entry.anchors);
        if (regular.gamesPlayed <= 0) continue;
        lines.push({
          seasonKey: season.seasonKey,
          teamId: (entry.franchiseId ?? team.teamId) as FranchiseId,
          regular,
          playoffs: blankUniverseCareerStatLine(),
          championships: 0,
        });
      }
    }
  }
  lines.sort((a, b) => a.seasonKey.localeCompare(b.seasonKey));
  return lines.slice(-30);
}

/**
 * Stamp catalog baselines onto freshly created historical players. Matching
 * is by start-season playerId/playerVersionId → catalog external identity;
 * generated/synthetic players and players absent from prior catalog seasons
 * are left untouched (their totals remain recorded-in-this-save).
 */
export function stampHistoricalCareerBaselines(state: UniverseState, catalog: UniverseHistoricalCatalog): void {
  const startedSeasonYear = state.header.startedSeasonYear;
  const externalByPlayerId = new Map<string, string>();
  const externalByVersionId = new Map<string, string>();
  for (const season of catalog.seasons) {
    if (season.seasonYear !== startedSeasonYear) continue;
    for (const team of season.teams) {
      for (const entry of team.roster) {
        externalByPlayerId.set(entry.playerId, entry.playerExternalId);
        externalByVersionId.set(entry.playerVersionId, entry.playerExternalId);
      }
    }
  }
  if (externalByPlayerId.size === 0) return;
  const stamp = (player: UniversePlayer): void => {
    if (player.careerTotals !== undefined && player.careerTotals.seasons.length > 0) return;
    const externalId = externalByPlayerId.get(player.playerId) ?? externalByVersionId.get(player.playerVersionId);
    if (externalId === undefined) return;
    const lines = historicalBaselineSeasonLines(catalog, externalId, startedSeasonYear);
    if (lines.length === 0) return;
    const totals = blankUniverseCareerTotals();
    for (const line of lines) {
      for (const field of STAT_FIELDS) totals.regular[field] += line.regular[field];
    }
    totals.seasons = [...lines];
    totals.historicalBaseline = true;
    player.careerTotals = totals;
  };
  for (const player of state.players) stamp(player);
  for (const player of state.freeAgentPlayers) stamp(player);
}
