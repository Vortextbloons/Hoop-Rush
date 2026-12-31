import type { UniverseState } from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import { scheduleForState } from './phases/game-sim.ts';
import { computeUniverseStandings, playoffTeamsPerConferenceFor } from './projections.ts';
import { round1 } from './util.ts';

const POWER_SIMULATIONS = 1000;
const HOME_COURT_EDGE = 2.4;
const LOGISTIC_SCALE = 8.5;

export type UniversePowerTier = 'contender' | 'playoff' | 'bubble' | 'lottery';

export interface UniversePowerRankRow {
  readonly rank: number;
  readonly teamId: string;
  readonly displayName: string;
  readonly abbreviation: string;
  readonly conference: 'east' | 'west';
  readonly gamesPlayed: number;
  readonly wins: number;
  readonly losses: number;
  readonly winPct: number;
  readonly pointDifferential: number;
  readonly pointDifferentialPerGame: number;
  readonly last10Wins: number;
  readonly last10Losses: number;
  readonly streak: number;
  readonly talent: number;
  readonly powerScore: number;
  readonly tier: UniversePowerTier;
  readonly tierLabel: string;
  readonly currentSeed: number;
  readonly currentQualified: boolean;
}

export interface UniversePlayoffOddsRow {
  readonly teamId: string;
  readonly displayName: string;
  readonly abbreviation: string;
  readonly conference: 'east' | 'west';
  readonly wins: number;
  readonly losses: number;
  readonly projectedWins: number;
  readonly projectedLosses: number;
  readonly playoffOdds: number;
  readonly currentSeed: number;
  readonly currentQualified: boolean;
}

export interface FranchiseUniversePowerBoard {
  readonly rows: readonly UniversePowerRankRow[];
  readonly odds: readonly UniversePlayoffOddsRow[];
  readonly remainingGames: number;
  readonly simulations: number;
  readonly regularSeasonComplete: boolean;
}

const TIER_LABELS: Readonly<Record<UniversePowerTier, string>> = {
  contender: 'Contender',
  playoff: 'Playoff tier',
  bubble: 'Bubble',
  lottery: 'Lottery',
};

function tierForRank(rank: number, teamCount: number): UniversePowerTier {
  const contenderCutoff = Math.max(1, Math.round(teamCount * 0.17));
  const playoffCutoff = Math.max(2, Math.round(teamCount * 0.4));
  const bubbleCutoff = Math.max(3, Math.round(teamCount * 0.74));
  if (rank <= contenderCutoff) return 'contender';
  if (rank <= playoffCutoff) return 'playoff';
  if (rank <= bubbleCutoff) return 'bubble';
  return 'lottery';
}

function rosterTalentOf(state: UniverseState, teamId: string): number {
  const ratings = state.players
    .filter((player) => player.teamId === teamId)
    .map((player) => player.summaryRatings.overallRating)
    .sort((left, right) => right - left)
    .slice(0, 8);
  if (ratings.length === 0) return 70;
  return ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length;
}

function recentFormOf(
  state: UniverseState,
  teamId: string,
): { readonly wins: number; readonly losses: number } {
  const regular = state.season.games
    .filter(
      (game) =>
        game.phase === 'regular' && (game.homeTeamId === teamId || game.awayTeamId === teamId),
    )
    .sort(
      (left, right) =>
        left.dayOffset - right.dayOffset ||
        left.slot - right.slot ||
        left.gameId.localeCompare(right.gameId),
    );
  const last10 = regular.slice(-10);
  let wins = 0;
  for (const game of last10) {
    const home = game.homeTeamId === teamId;
    const won = home ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
    if (won) wins += 1;
  }
  return { wins, losses: last10.length - wins };
}

function powerScoreOf(input: {
  readonly talent: number;
  readonly gamesPlayed: number;
  readonly winPct: number;
  readonly diffPerGame: number;
  readonly last10WinPct: number | null;
}): number {
  const reliability = Math.min(1, input.gamesPlayed / 20);
  const talentScore = (input.talent - 75) * 0.9;
  const resultScore = (input.winPct - 0.5) * 60 + input.diffPerGame * 2.6;
  const recentScore =
    input.last10WinPct === null
      ? 0
      : (input.last10WinPct - input.winPct) * 15 * Math.min(1, input.gamesPlayed / 10);
  const raw = 50 + talentScore * (1 - 0.55 * reliability) + resultScore * reliability + recentScore;
  return round1(Math.max(0, Math.min(100, raw)));
}

interface FixtureProbability {
  readonly homeIndex: number;
  readonly awayIndex: number;
  readonly homeWinProbability: number;
}

interface PlayoffOddsProjection {
  readonly projectedWins: number;
  readonly projectedLosses: number;
  readonly odds: number;
}

function simulatePlayoffOdds(input: {
  readonly rows: readonly {
    readonly teamId: string;
    readonly conference: 'east' | 'west';
    readonly wins: number;
    readonly losses: number;
    readonly pointDifferential: number;
    readonly currentSeed: number;
    readonly currentQualified: boolean;
    readonly strength: number;
  }[];
  readonly remainingFixtures: readonly {
    readonly homeTeamId: string;
    readonly awayTeamId: string;
  }[];
  readonly seed: string;
  readonly qualifiedPerConference: number;
}): Map<string, PlayoffOddsProjection> {
  const indexByTeam = new Map(input.rows.map((row, index) => [row.teamId, index]));
  const fixtures: FixtureProbability[] = [];
  for (const fixture of input.remainingFixtures) {
    const homeIndex = indexByTeam.get(fixture.homeTeamId);
    const awayIndex = indexByTeam.get(fixture.awayTeamId);
    if (homeIndex === undefined || awayIndex === undefined) continue;
    const home = input.rows[homeIndex];
    const away = input.rows[awayIndex];
    if (home === undefined || away === undefined) continue;
    const diff = home.strength - away.strength + HOME_COURT_EDGE;
    const probability = Math.max(0.03, Math.min(0.97, 1 / (1 + Math.exp(-diff / LOGISTIC_SCALE))));
    fixtures.push({ homeIndex, awayIndex, homeWinProbability: probability });
  }

  const count = input.rows.length;
  if (fixtures.length === 0) {
    return new Map(
      input.rows.map((row) => [
        row.teamId,
        {
          projectedWins: row.wins,
          projectedLosses: row.losses,
          odds: row.currentQualified ? 1 : 0,
        },
      ]),
    );
  }

  const rng = createRng(input.seed);
  const winsSum = new Float64Array(count);
  const playoffCounts = new Int32Array(count);
  const conferences: readonly ('east' | 'west')[] = ['east', 'west'];
  const conferenceIndices = new Map<'east' | 'west', number[]>();
  for (const conference of conferences) {
    conferenceIndices.set(
      conference,
      input.rows.flatMap((row, index) => (row.conference === conference ? [index] : [])),
    );
  }

  for (let simulation = 0; simulation < POWER_SIMULATIONS; simulation += 1) {
    const wins = new Int32Array(count);
    for (let index = 0; index < count; index += 1) {
      wins[index] = input.rows[index]?.wins ?? 0;
    }
    for (const fixture of fixtures) {
      if (rng.next() < fixture.homeWinProbability)
        wins[fixture.homeIndex] = (wins[fixture.homeIndex] ?? 0) + 1;
      else wins[fixture.awayIndex] = (wins[fixture.awayIndex] ?? 0) + 1;
    }
    for (let index = 0; index < count; index += 1) {
      winsSum[index] = (winsSum[index] ?? 0) + (wins[index] ?? 0);
    }
    for (const conference of conferences) {
      const indices = conferenceIndices.get(conference) ?? [];
      const ranked = [...indices].sort((left, right) => {
        const winDiff = (wins[right] ?? 0) - (wins[left] ?? 0);
        if (winDiff !== 0) return winDiff;
        const currentDiff = (input.rows[right]?.wins ?? 0) - (input.rows[left]?.wins ?? 0);
        if (currentDiff !== 0) return currentDiff;
        const pointDiff =
          (input.rows[right]?.pointDifferential ?? 0) - (input.rows[left]?.pointDifferential ?? 0);
        if (pointDiff !== 0) return pointDiff;
        return (input.rows[left]?.teamId ?? '').localeCompare(input.rows[right]?.teamId ?? '');
      });
      for (const index of ranked.slice(0, input.qualifiedPerConference)) {
        playoffCounts[index] = (playoffCounts[index] ?? 0) + 1;
      }
    }
  }

  return new Map(
    input.rows.map((row, index) => {
      const projectedWins = Math.round((winsSum[index] ?? 0) / POWER_SIMULATIONS);
      const projectedLosses = Math.max(0, 82 - projectedWins);
      return [
        row.teamId,
        {
          odds: (playoffCounts[index] ?? 0) / POWER_SIMULATIONS,
          projectedWins,
          projectedLosses,
        },
      ];
    }),
  );
}

export function buildUniversePowerBoard(state: UniverseState): FranchiseUniversePowerBoard {
  const standings = computeUniverseStandings(state);
  const standingRows = new Map(
    [...standings.east, ...standings.west].map((row) => [row.teamId, row] as const),
  );
  const talentByTeam = new Map(
    state.teams.map((team) => [team.teamId, rosterTalentOf(state, team.teamId)]),
  );
  const strengthByTeam = new Map<string, number>();
  for (const team of state.teams) {
    const row = standingRows.get(team.teamId);
    const games = row === undefined ? 0 : row.wins + row.losses;
    const diffPerGame = games > 0 && row !== undefined ? row.pointDifferential / games : 0;
    const talent = talentByTeam.get(team.teamId) ?? 70;
    const reliability = Math.min(1, games / 20);
    strengthByTeam.set(
      team.teamId,
      (talent - 75) * 0.9 * (1 - 0.4 * reliability) + diffPerGame * reliability,
    );
  }

  const completedRegularSlots = Math.min(82, state.season.completedRegularSlots);
  const remainingFixtures = scheduleForState(state).filter(
    (fixture) => fixture.slot > completedRegularSlots,
  );
  const oddsRowsInput = state.teams.map((team) => {
    const row = standingRows.get(team.teamId);
    return {
      teamId: team.teamId,
      displayName: team.displayName,
      abbreviation: team.abbreviation,
      conference: team.conference,
      wins: row?.wins ?? 0,
      losses: row?.losses ?? 0,
      pointDifferential: row?.pointDifferential ?? 0,
      currentSeed: row?.seed ?? 0,
      currentQualified: row?.qualified ?? false,
      strength: strengthByTeam.get(team.teamId) ?? 0,
    };
  });
  const oddsByTeam = simulatePlayoffOdds({
    rows: oddsRowsInput,
    remainingFixtures,
    seed: `hot-seat-power:${state.runId}:${String(state.seasonYear)}:${String(completedRegularSlots)}`,
    qualifiedPerConference: playoffTeamsPerConferenceFor(state.teams),
  });

  const powers = state.teams.map((team) => {
    const row = standingRows.get(team.teamId);
    const gamesPlayed = row === undefined ? 0 : row.wins + row.losses;
    const winPct = row?.winPct ?? 0;
    const diffPerGame =
      gamesPlayed > 0 && row !== undefined ? row.pointDifferential / gamesPlayed : 0;
    const recent = recentFormOf(state, team.teamId);
    const talent = talentByTeam.get(team.teamId) ?? 70;
    const powerScore = powerScoreOf({
      talent,
      gamesPlayed,
      winPct,
      diffPerGame,
      last10WinPct:
        recent.wins + recent.losses > 0 ? recent.wins / (recent.wins + recent.losses) : null,
    });
    const odds = oddsByTeam.get(team.teamId);
    return {
      teamId: team.teamId,
      displayName: team.displayName,
      abbreviation: team.abbreviation,
      conference: team.conference,
      gamesPlayed,
      wins: row?.wins ?? 0,
      losses: row?.losses ?? 0,
      winPct,
      pointDifferential: row?.pointDifferential ?? 0,
      pointDifferentialPerGame: round1(diffPerGame),
      last10Wins: recent.wins,
      last10Losses: recent.losses,
      streak: row?.streak ?? 0,
      talent: round1(talent),
      powerScore,
      tier: 'lottery' as const,
      tierLabel: TIER_LABELS.lottery,
      currentSeed: row?.seed ?? 0,
      currentQualified: row?.qualified ?? false,
      projectedWins: odds?.projectedWins ?? row?.wins ?? 0,
      projectedLosses: odds?.projectedLosses ?? row?.losses ?? 0,
      playoffOdds: odds?.odds ?? 0,
    };
  });

  powers.sort(
    (left, right) =>
      right.powerScore - left.powerScore ||
      right.wins - left.wins ||
      right.pointDifferential - left.pointDifferential ||
      left.teamId.localeCompare(right.teamId),
  );
  const rows: UniversePowerRankRow[] = powers.map((entry, index) => {
    const rank = index + 1;
    const tier = tierForRank(rank, powers.length);
    return {
      rank,
      teamId: entry.teamId,
      displayName: entry.displayName,
      abbreviation: entry.abbreviation,
      conference: entry.conference,
      gamesPlayed: entry.gamesPlayed,
      wins: entry.wins,
      losses: entry.losses,
      winPct: entry.winPct,
      pointDifferential: entry.pointDifferential,
      pointDifferentialPerGame: entry.pointDifferentialPerGame,
      last10Wins: entry.last10Wins,
      last10Losses: entry.last10Losses,
      streak: entry.streak,
      talent: entry.talent,
      powerScore: entry.powerScore,
      tier,
      tierLabel: TIER_LABELS[tier],
      currentSeed: entry.currentSeed,
      currentQualified: entry.currentQualified,
    };
  });

  const odds: UniversePlayoffOddsRow[] = powers
    .map((entry) => ({
      teamId: entry.teamId,
      displayName: entry.displayName,
      abbreviation: entry.abbreviation,
      conference: entry.conference,
      wins: entry.wins,
      losses: entry.losses,
      projectedWins: entry.projectedWins,
      projectedLosses: entry.projectedLosses,
      playoffOdds: entry.playoffOdds,
      currentSeed: entry.currentSeed,
      currentQualified: entry.currentQualified,
    }))
    .sort(
      (left, right) =>
        left.conference.localeCompare(right.conference) ||
        right.projectedWins - left.projectedWins ||
        right.playoffOdds - left.playoffOdds ||
        left.teamId.localeCompare(right.teamId),
    );

  return {
    rows,
    odds,
    remainingGames: remainingFixtures.length,
    simulations: POWER_SIMULATIONS,
    regularSeasonComplete: remainingFixtures.length === 0,
  };
}
