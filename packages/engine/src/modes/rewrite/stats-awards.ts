import type { RewritePlayer, RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
import {
  computeRewriteStandings,
  overallOf,
  playerById,
  realMinutesPerGame,
  realPointsPerGame,
  round1,
  round2,
  seriesWinner,
} from './internal.ts';
import {
  formatPerGame,
  gamesQualification,
  perGame,
  rewritePlayerAggregates,
  rewriteTeamStats,
  trueShooting,
  type PlayerAggregate,
  type RewriteStandingRow,
} from './stats-aggregates.ts';

export interface RewriteAwardCandidate {
  playerId: string | null;
  displayName: string;
  teamId: string;
  teamName: string;
  isUserTeam: boolean;
  score: number;
  summary: string;
  statLine: string;
}

export interface RewriteAwardBoard {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  winner: RewriteAwardCandidate | null;
  finalists: RewriteAwardCandidate[];
  candidates: RewriteAwardCandidate[];
  decided: boolean;
}

function statLineOf(agg: PlayerAggregate): string {
  const line = (field: keyof PlayerAggregate): string => formatPerGame(perGame(agg, field));
  return `${line('points')} PTS · ${line('rebounds')} REB · ${line('assists')} AST · ${line('steals')} STL · ${line('blocks')} BLK`;
}

function candidateOf(
  scenario: RewriteScenario,
  agg: PlayerAggregate,
  score: number,
  summary: string,
  statLine = statLineOf(agg),
): RewriteAwardCandidate {
  return {
    playerId: agg.playerId,
    displayName: agg.displayName,
    teamId: agg.teamId,
    teamName: agg.teamName,
    isUserTeam: agg.teamId === scenario.teamId,
    score: round2(score),
    summary,
    statLine,
  };
}

function singleAwardBoard(
  scenario: RewriteScenario,
  standingsByTeam: ReadonlyMap<string, RewriteStandingRow>,
  input: {
    id: string;
    title: string;
    subtitle: string;
    description: string;
    candidates: RewriteAwardCandidate[];
    decided: boolean;
  },
): RewriteAwardBoard {
  void standingsByTeam;
  const candidates = input.candidates.slice(0, 5);
  return {
    id: input.id,
    title: input.title,
    subtitle: input.subtitle,
    description: input.description,
    winner: input.decided ? (candidates[0] ?? null) : null,
    finalists: candidates.slice(0, 3),
    candidates,
    decided: input.decided,
  };
}

function lineupAwardBoard(input: {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  picks: RewriteAwardCandidate[];
  decided: boolean;
}): RewriteAwardBoard {
  const candidates = input.picks.slice(0, 5);
  return {
    id: input.id,
    title: input.title,
    subtitle: input.subtitle,
    description: input.description,
    winner: input.decided ? (candidates[0] ?? null) : null,
    finalists: candidates.slice(0, 3),
    candidates,
    decided: input.decided,
  };
}

export function rewriteAwards(
  state: RewriteRunState,
  scenario: RewriteScenario,
): { awards: RewriteAwardBoard[] } {
  const aggregates = rewritePlayerAggregates(state, scenario, { phase: 'regular' });
  const qualGames = gamesQualification(state);
  const regularDecided = state.completedRegularSlots >= 82;
  const standings = computeRewriteStandings(state, scenario);
  const standingsByTeam = new Map(
    [...standings.east, ...standings.west].map((row) => [row.teamId, row]),
  );
  const qualified = aggregates.filter((agg) => agg.gamesPlayed > 0 && agg.gamesPlayed >= qualGames);
  const playerKnown = (agg: PlayerAggregate): RewritePlayer | undefined =>
    playerById(scenario, agg.playerId)?.player;
  const teamRecordText = (teamId: string): string => {
    const row = standingsByTeam.get(teamId);
    return row === undefined ? '' : ` ${String(row.wins)}-${String(row.losses)} team record.`;
  };
  const mvpScore = (agg: PlayerAggregate): number => {
    const row = standingsByTeam.get(agg.teamId);
    const winPct = row?.winPct ?? 0.5;
    return (
      perGame(agg, 'points') +
      perGame(agg, 'rebounds') * 0.8 +
      perGame(agg, 'assists') * 0.9 +
      perGame(agg, 'steals') +
      perGame(agg, 'blocks') * 1.2 +
      (winPct - 0.5) * 14 +
      trueShooting(agg) * 6
    );
  };
  const defensiveScore = (agg: PlayerAggregate): number => {
    const row = standingsByTeam.get(agg.teamId);
    const winPct = row?.winPct ?? 0.5;
    const teamDef = rewriteTeamStats(state, agg.teamId).defRtg;
    const known = playerKnown(agg);
    const ratings = known?.detailedRatings;
    const defenseRating =
      ratings !== undefined
        ? (ratings.perimeterDefense + ratings.interiorDefense) / 2
        : (known?.summaryRatings.defenseRating ?? 70);
    // Weighted toward disruption ratings and team defense so perimeter
    // stoppers (steals + elite defensive ratings on elite defenses) are not
    // buried by raw blocks and rebounds alone.
    return (
      perGame(agg, 'steals') * 1.8 +
      perGame(agg, 'blocks') * 1.7 +
      perGame(agg, 'rebounds') * 0.15 +
      (110 - (teamDef === 0 ? 108 : teamDef)) * 0.14 +
      defenseRating * 0.1 +
      winPct * 3
    );
  };
  const sortedCandidates = (
    pool: PlayerAggregate[],
    scoreOf: (agg: PlayerAggregate) => number,
    summaryOf: (agg: PlayerAggregate) => string,
  ): RewriteAwardCandidate[] =>
    [...pool]
      .sort(
        (left, right) =>
          scoreOf(right) - scoreOf(left) || (left.playerId < right.playerId ? -1 : 1),
      )
      .map((agg) => candidateOf(scenario, agg, scoreOf(agg), summaryOf(agg)));

  const mvpCandidates = sortedCandidates(
    qualified,
    mvpScore,
    (agg) => `Engine of the ${agg.teamName} attack.${teamRecordText(agg.teamId)}`,
  );
  const dpoyCandidates = sortedCandidates(
    qualified,
    defensiveScore,
    (agg) =>
      `Disrupts possessions at the point of attack and the rim.${teamRecordText(agg.teamId)}`,
  );
  // Sixth Man guard (mirrors Full Court): a starter miscast by rotation bugs
  // must not win on bench volume, so candidates also cannot be one of their
  // team's two heaviest minute loads.
  const minutesByTeam = new Map<string, Array<{ playerId: string; mpg: number }>>();
  for (const agg of aggregates) {
    if (agg.gamesPlayed <= 0) continue;
    const entry = { playerId: agg.playerId, mpg: agg.seconds / 60 / agg.gamesPlayed };
    const list = minutesByTeam.get(agg.teamId);
    if (list === undefined) minutesByTeam.set(agg.teamId, [entry]);
    else list.push(entry);
  }
  const topTwoMinutesByTeam = new Map<string, ReadonlySet<string>>();
  for (const [teamId, list] of minutesByTeam) {
    if (list.length < 5) continue;
    const topTwo = [...list]
      .sort((a, b) => b.mpg - a.mpg)
      .slice(0, 2)
      .map((entry) => entry.playerId);
    topTwoMinutesByTeam.set(teamId, new Set(topTwo));
  }
  const sixthEligible = (agg: PlayerAggregate): boolean =>
    agg.starts * 2 < agg.gamesPlayed &&
    !(topTwoMinutesByTeam.get(agg.teamId)?.has(agg.playerId) ?? false);
  const sixthPool = qualified.filter(sixthEligible);
  const sixthCandidates = sortedCandidates(
    sixthPool.length > 0 ? sixthPool : qualified.filter((agg) => agg.starts * 2 < agg.gamesPlayed),
    (agg) =>
      perGame(agg, 'points') + perGame(agg, 'rebounds') * 0.4 + perGame(agg, 'assists') * 0.4,
    (agg) =>
      `Relied on off the bench in ${String(agg.gamesPlayed - agg.starts)} of ${String(agg.gamesPlayed)} games.`,
  );
  const scoringCandidates = sortedCandidates(
    qualified,
    (agg) => perGame(agg, 'points'),
    (agg) => `Led qualified scorers at ${formatPerGame(perGame(agg, 'points'))} points per game.`,
  );
  const rookieCandidates = sortedCandidates(
    qualified.filter((agg) => playerKnown(agg)?.isRookie === true),
    mvpScore,
    (agg) => `Top rookie production in a ${String(agg.gamesPlayed)}-game debut season.`,
  );
  // Most Improved blends the raw scoring jump with a minutes-adjusted jump
  // (production above what the player's real per-minute rate predicts at his
  // simulated workload), so a bigger role alone cannot win it. True rookies,
  // short-baseline seasons (returning from a handful of real games), and the
  // league MVP are ineligible.
  const mvpWinnerId = mvpCandidates[0]?.playerId ?? null;
  const improvedCandidates = [...qualified]
    .flatMap((agg) => {
      const known = playerKnown(agg);
      if (known?.anchors === undefined || known.isRookie === true) return [];
      if (known.anchors.gamesPlayed < 20 || agg.playerId === mvpWinnerId) return [];
      const realPpg = realPointsPerGame(known);
      const simPpg = perGame(agg, 'points');
      const rawGap = simPpg - realPpg;
      const realMpg = realMinutesPerGame(known);
      const simMpg = agg.gamesPlayed > 0 ? agg.seconds / 60 / agg.gamesPlayed : 0;
      const minuteAdjustedGap = realMpg > 0 ? simPpg - realPpg * (simMpg / realMpg) : rawGap;
      if (rawGap <= 0 || minuteAdjustedGap <= 0) return [];
      const winPct = standingsByTeam.get(agg.teamId)?.winPct ?? 0.5;
      const score = 0.5 * rawGap + 0.5 * minuteAdjustedGap + (winPct - 0.5) * 6;
      return [{ agg, score }];
    })
    .sort(
      (left, right) =>
        right.score - left.score || (left.agg.playerId < right.agg.playerId ? -1 : 1),
    )
    .map(({ agg, score }) =>
      candidateOf(
        scenario,
        agg,
        score,
        `Up from ${formatPerGame(realPointsPerGame(playerKnown(agg) as RewritePlayer))} real points per game to ${formatPerGame(perGame(agg, 'points'))}.`,
      ),
    );
  const clutchCandidates = [...qualified]
    .filter((agg) => agg.clutchGames > 0)
    .sort(
      (left, right) =>
        right.clutchProduction / Math.max(1, right.clutchGames) -
          left.clutchProduction / Math.max(1, left.clutchGames) ||
        right.clutchPoints - left.clutchPoints,
    )
    .map((agg) =>
      candidateOf(
        scenario,
        agg,
        agg.clutchProduction / Math.max(1, agg.clutchGames),
        `Produced ${formatPerGame(agg.clutchProduction / Math.max(1, agg.clutchGames))} points+rebounds+assists per game in ${String(agg.clutchGames)} games decided by five or fewer.`,
        `${formatPerGame(agg.clutchProduction / Math.max(1, agg.clutchGames))} clutch PTS+REB+AST · ${formatPerGame(perGame(agg, 'points'))} PPG overall`,
      ),
    );

  // Coach of the year from roster-strength expectation.
  const strengths = new Map<string, number>();
  for (const team of scenario.teams) {
    let weighted = 0;
    let workload = 0;
    for (const player of team.roster) {
      const weight = realMinutesPerGame(player) + 1;
      weighted += overallOf(player) * weight;
      workload += weight;
    }
    strengths.set(team.teamId, workload === 0 ? 70 : weighted / workload);
  }
  const meanStrength =
    [...strengths.values()].reduce((sum, value) => sum + value, 0) / Math.max(1, strengths.size);
  const coachCandidates: RewriteAwardCandidate[] = scenario.teams
    .map((team) => {
      const stats = rewriteTeamStats(state, team.teamId);
      const expected = Math.round(
        Math.max(
          4,
          Math.min(78, 41 + ((strengths.get(team.teamId) ?? meanStrength) - meanStrength) * 2.4),
        ),
      );
      const paceWins = stats.games === 0 ? expected : round1((stats.wins / stats.games) * 82);
      return {
        team,
        stats,
        expected,
        paceWins,
        score: round1(paceWins - expected),
      };
    })
    .filter((row) => row.stats.games > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 5)
    .map((row) => ({
      playerId: null,
      displayName:
        row.team.coachName ??
        (row.team.teamId === scenario.teamId ? scenario.coachName : row.team.displayName),
      teamId: row.team.teamId,
      teamName: row.team.displayName,
      isUserTeam: row.team.teamId === scenario.teamId,
      score: row.score,
      summary: `${formatPerGame(row.paceWins)} pace wins against a ${String(row.expected)}-win roster-strength expectation.`,
      statLine: `${String(row.stats.wins)}-${String(row.stats.losses)} · ${formatPerGame(row.paceWins)} pace wins`,
    }));

  const pickPositional = (
    pool: PlayerAggregate[],
    scoreOf: (agg: PlayerAggregate) => number,
    summaryOf: (agg: PlayerAggregate) => string,
  ): RewriteAwardCandidate[] => {
    const groups = ['G', 'G', 'F', 'F', 'C'] as const;
    const remaining = [...pool];
    const picks: PlayerAggregate[] = [];
    const groupOf = (agg: PlayerAggregate): string[] => {
      const playable = playerKnown(agg)?.positions.playable ?? [];
      const groupsFound: string[] = [];
      if (playable.includes('PG') || playable.includes('SG')) groupsFound.push('G');
      if (playable.includes('SF') || playable.includes('PF')) groupsFound.push('F');
      if (playable.includes('C')) groupsFound.push('C');
      return groupsFound;
    };
    for (const group of groups) {
      remaining.sort((left, right) => scoreOf(right) - scoreOf(left));
      const index = remaining.findIndex((agg) => groupOf(agg).includes(group));
      const pick = index >= 0 ? remaining[index] : remaining[0];
      if (pick === undefined) break;
      picks.push(pick);
      remaining.splice(remaining.indexOf(pick), 1);
    }
    return picks.map((agg) => candidateOf(scenario, agg, scoreOf(agg), summaryOf(agg)));
  };

  const regularSummary = (agg: PlayerAggregate): string =>
    `${statLineOf(agg)} in ${String(agg.gamesPlayed)} games.${teamRecordText(agg.teamId)}`;
  const allLeaguePicks = pickPositional(qualified, mvpScore, regularSummary);
  const allDefensivePicks = pickPositional(qualified, defensiveScore, regularSummary);
  const allRookiePicks = pickPositional(
    qualified.filter((agg) => playerKnown(agg)?.isRookie === true),
    mvpScore,
    regularSummary,
  );

  const playoffAward = (
    id: string,
    title: string,
    subtitle: string,
    description: string,
    round: number,
    restrictTeamIds: ReadonlySet<string> | null,
    decided: boolean,
  ): RewriteAwardBoard => {
    if (!decided) {
      return {
        id,
        title,
        subtitle,
        description,
        winner: null,
        finalists: [],
        candidates: [],
        decided: false,
      };
    }
    const pool = rewritePlayerAggregates(state, scenario, {
      phase: 'playoff',
      round,
      ...(restrictTeamIds === null ? {} : { teamIds: restrictTeamIds }),
    }).filter((agg) => agg.gamesPlayed > 0);
    const candidates = [...pool]
      .sort(
        (left, right) =>
          right.points / Math.max(1, right.gamesPlayed) -
            left.points / Math.max(1, left.gamesPlayed) || right.assists - left.assists,
      )
      .slice(0, 5)
      .map((agg) =>
        candidateOf(
          scenario,
          agg,
          perGame(agg, 'points') + perGame(agg, 'rebounds') * 0.7 + perGame(agg, 'assists') * 0.7,
          `Best postseason production (${formatPerGame(perGame(agg, 'points'))} points per game) of the deciding round.${teamRecordText(agg.teamId)}`,
        ),
      );
    return {
      id,
      title,
      subtitle,
      description,
      winner: candidates[0] ?? null,
      finalists: candidates.slice(0, 3),
      candidates,
      decided: true,
    };
  };

  const eastFinalSeries = state.playoffs.series.find((series) => series.seriesId === 'r3-e0');
  const westFinalSeries = state.playoffs.series.find((series) => series.seriesId === 'r3-w0');
  const eastFinalWinner =
    eastFinalSeries === undefined ? null : seriesWinner(scenario, eastFinalSeries);
  const westFinalWinner =
    westFinalSeries === undefined ? null : seriesWinner(scenario, westFinalSeries);
  const champion = state.playoffs.championTeamId;

  return {
    awards: [
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'mvp',
        title: 'League MVP',
        subtitle: 'Most Valuable Player',
        description: 'The season\u2019s most valuable player by production and team success.',
        candidates: mvpCandidates,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'dpoy',
        title: 'Defensive Player of the Year',
        subtitle: 'Defensive Player of the Year',
        description: 'The league\u2019s top defender by stocks, rebounding, and team defense.',
        candidates: dpoyCandidates,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'sixth-man',
        title: 'Sixth Man of the Year',
        subtitle: 'Sixth Man of the Year',
        description: 'The most productive player who rarely starts.',
        candidates: sixthCandidates,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'scoring-champ',
        title: 'Scoring Champion',
        subtitle: 'Scoring title',
        description: 'Highest qualified points-per-game average in the league.',
        candidates: scoringCandidates,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'rookie-of-the-year',
        title: 'Rookie of the Year',
        subtitle: 'Rookie of the Year',
        description: 'Best debut season among true rookies.',
        candidates: rookieCandidates,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'most-improved',
        title: 'Most Improved Player',
        subtitle: 'Most Improved',
        description: 'Largest points-per-game jump over the player\u2019s real season.',
        candidates: improvedCandidates,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'coach-of-the-year',
        title: 'Coach of the Year',
        subtitle: 'Coach of the Year',
        description: 'Biggest overperformance against roster-strength expectation.',
        candidates: coachCandidates,
        decided: regularDecided,
      }),
      lineupAwardBoard({
        id: 'all-league',
        title: 'All-League Team',
        subtitle: 'All-League First Team',
        description: 'The two guards, two forwards, and center who defined the season.',
        picks: allLeaguePicks,
        decided: regularDecided,
      }),
      lineupAwardBoard({
        id: 'all-defensive',
        title: 'All-Defensive Team',
        subtitle: 'All-Defensive First Team',
        description: 'The two guards, two forwards, and center who anchored the defenses.',
        picks: allDefensivePicks,
        decided: regularDecided,
      }),
      lineupAwardBoard({
        id: 'all-rookie',
        title: 'All-Rookie Team',
        subtitle: 'All-Rookie Team',
        description: 'The five best true rookies, picked by position group.',
        picks: allRookiePicks,
        decided: regularDecided,
      }),
      singleAwardBoard(scenario, standingsByTeam, {
        id: 'clutch-player',
        title: 'Clutch Player of the Year',
        subtitle: 'Clutch Player',
        description: 'Best per-game production in games decided by five points or fewer.',
        candidates: clutchCandidates,
        decided: regularDecided,
      }),
      playoffAward(
        'conference-finals-mvp-east',
        'Eastern Conference Finals MVP',
        'East Finals MVP',
        'Most valuable player of the Eastern Conference Finals.',
        3,
        eastFinalWinner === null ? new Set() : new Set([eastFinalWinner]),
        eastFinalWinner !== null,
      ),
      playoffAward(
        'conference-finals-mvp-west',
        'Western Conference Finals MVP',
        'West Finals MVP',
        'Most valuable player of the Western Conference Finals.',
        3,
        westFinalWinner === null ? new Set() : new Set([westFinalWinner]),
        westFinalWinner !== null,
      ),
      playoffAward(
        'finals-mvp',
        'Finals MVP',
        'NBA Finals MVP',
        'Most valuable player of the Finals, from the championship team.',
        4,
        champion === null ? new Set() : new Set([champion]),
        champion !== null,
      ),
    ],
  };
}
