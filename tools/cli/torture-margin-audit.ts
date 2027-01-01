/**
 * Margin-variance audit engine (read-only diagnostic).
 *
 * Question: what lever actually moves 20+ blowout rate from ~32% into the
 * real-NBA 19–23% band? Anchors-only prep compression was dose-flat
 * (0.6→0.38: 31–32%), and the calibrate-league isolation suite shows
 * identical teams already run 21.5% (SD 15.6) — so the excess is matchup
 * talent spread. This sweep compresses player RATINGS toward league means
 * (input-side, no shipped code changes) across a full round-robin and
 * measures margin SD / blowout rates / PPG per compression factor.
 */
import { createEngineContext } from '@hoop-rush/engine';
import { simulateLeagueGame, toSimulationPlayer } from '../../packages/engine/src/league/season.ts';
import { seedFromString, seedSchema, type UniversePlayer } from '@hoop-rush/data-contracts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './src/commands/lab-franchise-universe.ts';
import { createPackagedData, eraIdForSeasonYear, resolveEraProfile } from './src/commands/data-loader.ts';

const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('torture-fast'), teamCount: 30, years: 5, variant: 'franchise' });
const state = built.state;
const packaged = createPackagedData();
const profile = resolveEraProfile(packaged, undefined, eraIdForSeasonYear(packaged, state.seasonYear));
const context = createEngineContext();

// League rating means over the full player pool (top-10 per team rosters below use the same pool).
const pool = state.players;
const ratingKeys = Object.keys(pool[0]!.detailedRatings) as (keyof UniversePlayer['detailedRatings'])[];
const means = new Map<string, number>();
for (const key of ratingKeys) {
  means.set(key, pool.reduce((s, p) => s + (p.detailedRatings[key] as number), 0) / pool.length);
}

const clamp100 = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

function teamInput(teamId: string, k: number) {
  const roster = state.players
    .filter((p) => (p.teamId as string) === teamId)
    .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)
    .slice(0, 10)
    .map((p) => {
      const sim = toSimulationPlayer(p as never);
      if (k >= 0.999) return sim;
      const ratings: Record<string, number> = { ...(sim.ratings as Record<string, number>) };
      for (const key of ratingKeys) {
        const mean = means.get(key) ?? 0;
        ratings[key] = clamp100(mean + ((sim.ratings[key] as number) - mean) * k);
      }
      return { ...sim, ratings: ratings as never };
    });
  return { teamId, displayName: state.teams.find((t) => (t.teamId as string) === teamId)?.displayName ?? teamId, roster };
}

const teamIds = state.teams.map((t) => t.teamId as string);
const matchups: Array<[string, string]> = [];
for (let i = 0; i < teamIds.length; i += 1) {
  for (let j = i + 1; j < teamIds.length; j += 1) matchups.push([teamIds[i]!, teamIds[j]!]);
}

for (const k of [1.0, 0.85, 0.7, 0.55, 0.4]) {
  const inputs = new Map(teamIds.map((id) => [id, teamInput(id, k)]));
  let marginSum = 0,
    marginSq = 0,
    blow20 = 0,
    blow30 = 0,
    pts = 0,
    homeWins = 0;
  matchups.forEach(([homeId, awayId], idx) => {
    const { result } = simulateLeagueGame({
      descriptor: {
        gameId: `margin-audit-${idx}`,
        phase: 'regular',
        slot: 1,
        round: null,
        seriesId: null,
        gameOrdinal: null,
        dayOffset: 0,
        homeTeamId: homeId as never,
        awayTeamId: awayId as never,
      },
      seed: seedSchema.parse(seedFromString(`margin-audit:${idx}`)),
      gameNumber: idx + 1,
      profile,
      home: inputs.get(homeId)!,
      away: inputs.get(awayId)!,
      context,
      label: 'margin-audit',
    });
    const margin = result.homePoints - result.awayPoints;
    marginSum += margin;
    marginSq += margin * margin;
    if (Math.abs(margin) >= 20) blow20 += 1;
    if (Math.abs(margin) >= 30) blow30 += 1;
    if (margin > 0) homeWins += 1;
    pts += result.homePoints + result.awayPoints;
  });
  const n = matchups.length;
  const mean = marginSum / n;
  const sd = Math.sqrt(Math.max(0, marginSq / n - mean * mean));
  const avgAbs = matchups.length ? undefined : undefined;
  void avgAbs;
  console.log(
    `k=${k} (ratings keep): games=${n} PPG/team=${(pts / n / 2).toFixed(1)} marginSD=${sd.toFixed(2)} 20+=${((blow20 / n) * 100).toFixed(1)}% 30+=${((blow30 / n) * 100).toFixed(1)}% homeWin=${((homeWins / n) * 100).toFixed(1)}%`,
  );
}
console.log('MARGIN AUDIT COMPLETE');
