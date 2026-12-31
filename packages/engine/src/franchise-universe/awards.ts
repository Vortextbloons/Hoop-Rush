import type {
  FranchiseId,
  UniverseAwardRace,
  UniverseAwardWinner,
  UniverseHonorTeam,
  UniversePlayer,
  UniversePlayerSeasonStats,
  UniverseState,
  FranchiseUniverseTeam,
  PlayerId,
} from '@hoop-rush/data-contracts';
import { computeUniverseStandings } from './projections.ts';
import { formatStatLine } from './phases/game-sim.ts';
import { compareIds } from './util.ts';
import { createRng } from '../sim/rng.ts';

export const UNIVERSE_ALL_STAR_SLOT = 41;

const FINALS_MVP_ID = 'finals-mvp';
const FINALS_MVP_TITLE = 'Finals MVP';

const AWARD_TITLES = {
  mvp: 'League MVP',
  dpoy: 'Defensive Player of the Year',
  rookie: 'Rookie of the Year',
  sixth: 'Sixth Man of the Year',
  mip: 'Most Improved Player',
} as const;

export interface UniverseAwardRaceView {
  awardId: string;
  title: string;
  candidates: UniverseAwardWinner[];
  reason?: string;
}

export interface UniverseHonorTeamView {
  id: string;
  title: string;
  players: UniverseAwardWinner[];
}

export interface UniverseAwardsView {
  races: UniverseAwardRaceView[];
  teams: UniverseHonorTeamView[];
  regularFinal: boolean;
  allStarsFinal: boolean;
  winners: UniverseAwardWinner[];
}

interface AwardRow {
  readonly stats: UniversePlayerSeasonStats;
  readonly player: UniversePlayer | undefined;
  readonly playerId: PlayerId;
  readonly displayName: string;
  readonly teamId: FranchiseId;
  readonly teamName: string;
  readonly conference: 'east' | 'west' | null;
  readonly isRookie: boolean;
  readonly positions: readonly string[];
  readonly winPct: number;
}

interface AwardProjection {
  readonly races: UniverseAwardRaceView[];
  readonly winners: UniverseAwardWinner[];
  readonly regularTeams: UniverseHonorTeam[];
  readonly allStarTeams: UniverseHonorTeam[];
}

const STAT_FIELDS = [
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
] as const;

function mergeStatsRows(rows: readonly UniversePlayerSeasonStats[]): UniversePlayerSeasonStats[] {
  const merged = new Map<string, UniversePlayerSeasonStats>();
  for (const row of rows) {
    const existing = merged.get(row.playerId);
    if (existing === undefined) {
      merged.set(row.playerId, { ...row });
      continue;
    }
    for (const field of STAT_FIELDS) existing[field] += row[field];
    existing.teamId = row.teamId;
  }
  return [...merged.values()].sort((left, right) => compareIds(left.playerId, right.playerId));
}

export function universeRegularStatsRows(state: UniverseState): UniversePlayerSeasonStats[] {
  if (state.season.regularPlayerStats !== undefined) {
    return mergeStatsRows(state.season.regularPlayerStats);
  }
  return mergeStatsRows(state.season.playerStats);
}

function perGame(row: UniversePlayerSeasonStats, value: number): number {
  return row.gamesPlayed > 0 ? value / row.gamesPlayed : 0;
}

function gameScorePg(row: UniversePlayerSeasonStats): number {
  if (row.gamesPlayed <= 0) return 0;
  const defRebounds = Math.max(0, row.rebounds - row.offRebounds);
  const total =
    row.points +
    0.4 * row.fgm -
    0.7 * row.fga -
    0.4 * (row.fta - row.ftm) +
    0.7 * row.offRebounds +
    0.3 * defRebounds +
    row.steals +
    0.7 * row.assists +
    0.7 * row.blocks -
    0.4 * row.fouls -
    row.turnovers;
  return total / row.gamesPlayed;
}

function trueShooting(row: UniversePlayerSeasonStats): number {
  const denominator = 2 * (row.fga + 0.44 * row.fta);
  return denominator > 0 ? row.points / denominator : 0.54;
}

/**
 * Seeded voter-panel jitter: real ballots are cast by humans with blind spots,
 * so near-tied award races break differently from run to run instead of always
 * crowning the formula's exact argmax. The ±1.5% band only flips near-ties —
 * a clear statistical winner still wins every time. The jitter is a pure
 * function of (runSeed, seasonYear, awardKey, playerId), so a locked/frozen
 * awards snapshot stays stable across rebuilds of the same save.
 */
function voterJitter(key: string, seasonYear: number, runSeed: string, playerId: string): number {
  return createRng(`awards-voters:${runSeed}:${String(seasonYear)}:${key}:${playerId}`).next();
}

function jitteredScore(
  key: string,
  seasonYear: number,
  runSeed: string,
  candidate: AwardRow,
  score: number,
): number {
  const jitter = voterJitter(key, seasonYear, runSeed, candidate.playerId);
  return score * (1 + (jitter - 0.5) * 0.03);
}

function mvpScore(candidate: AwardRow): number {
  const ts = trueShooting(candidate.stats);
  return gameScorePg(candidate.stats) * 1.45 + candidate.winPct * 18 + (ts * 100 - 54) * 0.25;
}

function defensiveScore(candidate: AwardRow): number {
  const player = candidate.player;
  const defenseRating =
    player === undefined
      ? 70
      : (player.detailedRatings.perimeterDefense + player.detailedRatings.interiorDefense) / 2;
  const defensiveRebounds = Math.max(0, candidate.stats.rebounds - candidate.stats.offRebounds);
  return (
    perGame(candidate.stats, candidate.stats.steals) * 4.8 +
    perGame(candidate.stats, candidate.stats.blocks) * 4.8 +
    perGame(candidate.stats, defensiveRebounds) * 0.85 +
    defenseRating * 0.08 +
    candidate.winPct * 6
  );
}

function sixthManScore(candidate: AwardRow): number {
  return (
    perGame(candidate.stats, candidate.stats.points) * 1.15 +
    perGame(candidate.stats, candidate.stats.assists) * 0.8 +
    perGame(candidate.stats, candidate.stats.rebounds) * 0.5 +
    gameScorePg(candidate.stats) * 0.6 +
    candidate.winPct * 5
  );
}

function awardWinnerOf(candidate: AwardRow, awardId: string, title: string): UniverseAwardWinner {
  return {
    awardId,
    title,
    playerId: candidate.playerId,
    displayName: candidate.displayName,
    teamId: candidate.teamId,
    teamName: candidate.teamName,
    statLine: formatStatLine(candidate.stats),
  };
}

function rankedRows(
  pool: readonly AwardRow[],
  scoreOf: (candidate: AwardRow) => number,
): AwardRow[] {
  return [...pool].sort(
    (left, right) => scoreOf(right) - scoreOf(left) || compareIds(left.playerId, right.playerId),
  );
}

function buildRace(input: {
  awardId: string;
  title: string;
  pool: readonly AwardRow[];
  scoreOf: (candidate: AwardRow) => number;
  emptyReason: string;
}): UniverseAwardRaceView {
  const candidates = rankedRows(input.pool, input.scoreOf)
    .slice(0, 5)
    .map((candidate) => awardWinnerOf(candidate, input.awardId, input.title));
  return {
    awardId: input.awardId,
    title: input.title,
    candidates,
    ...(candidates.length === 0 ? { reason: input.emptyReason } : {}),
  };
}

function positionGroupsOf(candidate: AwardRow): string[] {
  const positions = candidate.positions;
  const groups: string[] = [];
  if (positions.includes('PG') || positions.includes('SG')) groups.push('G');
  if (positions.includes('SF') || positions.includes('PF')) groups.push('F');
  if (positions.includes('C')) groups.push('C');
  return groups;
}

function pickPositional(
  remaining: AwardRow[],
  groups: readonly string[],
  scoreOf: (candidate: AwardRow) => number,
): AwardRow[] {
  const picks: AwardRow[] = [];
  for (const group of groups) {
    if (remaining.length === 0) break;
    remaining.sort(
      (left, right) => scoreOf(right) - scoreOf(left) || compareIds(left.playerId, right.playerId),
    );
    let index = remaining.findIndex((candidate) => positionGroupsOf(candidate).includes(group));
    if (index < 0) index = 0;
    const [pick] = remaining.splice(index, 1);
    if (pick !== undefined) picks.push(pick);
  }
  return picks;
}

const POSITIONAL_SLOTS = ['G', 'G', 'F', 'F', 'C'] as const;

interface RegularTeamSpec {
  readonly id: string;
  readonly title: string;
  readonly group: 'all-nba' | 'all-defense' | 'all-rookie';
  readonly score: 'mvp' | 'defense';
}

const REGULAR_TEAM_SPECS: readonly RegularTeamSpec[] = [
  { id: 'all-nba-first', title: 'All-NBA First Team', group: 'all-nba', score: 'mvp' },
  { id: 'all-nba-second', title: 'All-NBA Second Team', group: 'all-nba', score: 'mvp' },
  { id: 'all-nba-third', title: 'All-NBA Third Team', group: 'all-nba', score: 'mvp' },
  {
    id: 'all-defense-first',
    title: 'All-Defensive First Team',
    group: 'all-defense',
    score: 'defense',
  },
  {
    id: 'all-defense-second',
    title: 'All-Defensive Second Team',
    group: 'all-defense',
    score: 'defense',
  },
  { id: 'all-rookie-first', title: 'All-Rookie First Team', group: 'all-rookie', score: 'mvp' },
  { id: 'all-rookie-second', title: 'All-Rookie Second Team', group: 'all-rookie', score: 'mvp' },
];

function buildRegularTeams(
  state: UniverseState,
  qualified: readonly AwardRow[],
): UniverseHonorTeam[] {
  const pools: Record<RegularTeamSpec['group'], AwardRow[]> = {
    'all-nba': [...qualified],
    'all-defense': [...qualified],
    'all-rookie': qualified.filter((candidate) => candidate.isRookie),
  };
  return REGULAR_TEAM_SPECS.map((spec) => {
    const scoreOf = (candidate: AwardRow) =>
      spec.score === 'defense'
        ? jitteredScore(
            'defense',
            state.seasonYear,
            state.runSeed,
            candidate,
            defensiveScore(candidate),
          )
        : jitteredScore('mvp', state.seasonYear, state.runSeed, candidate, mvpScore(candidate));
    const picks = pickPositional(pools[spec.group], POSITIONAL_SLOTS, scoreOf);
    return {
      id: spec.id,
      title: spec.title,
      players: picks.map((candidate) => awardWinnerOf(candidate, spec.id, spec.title)),
    };
  });
}

const ALL_STAR_TEAM_SPECS = [
  {
    id: 'all-star-east-starters',
    title: 'East All-Star Starters',
    conference: 'east',
    role: 'starters',
  },
  {
    id: 'all-star-east-reserves',
    title: 'East All-Star Reserves',
    conference: 'east',
    role: 'reserves',
  },
  {
    id: 'all-star-west-starters',
    title: 'West All-Star Starters',
    conference: 'west',
    role: 'starters',
  },
  {
    id: 'all-star-west-reserves',
    title: 'West All-Star Reserves',
    conference: 'west',
    role: 'reserves',
  },
] as const;

function buildAllStarTeams(
  state: UniverseState,
  qualified: readonly AwardRow[],
): UniverseHonorTeam[] {
  const mvpOf = (candidate: AwardRow) =>
    jitteredScore('mvp', state.seasonYear, state.runSeed, candidate, mvpScore(candidate));
  const used = new Set<string>();
  const picksByTeam = new Map<string, { starters: AwardRow[]; reserves: AwardRow[] }>();
  for (const conference of ['east', 'west'] as const) {
    const pool = qualified
      .filter((candidate) => candidate.conference === conference && !used.has(candidate.playerId))
      .sort(
        (left, right) => mvpOf(right) - mvpOf(left) || compareIds(left.playerId, right.playerId),
      );
    const remaining = [...pool];
    const starters = pickPositional(remaining, POSITIONAL_SLOTS, mvpOf);
    for (const pick of starters) used.add(pick.playerId);
    const reserves = [...remaining]
      .filter((candidate) => !used.has(candidate.playerId))
      .sort(
        (left, right) => mvpOf(right) - mvpOf(left) || compareIds(left.playerId, right.playerId),
      )
      .slice(0, 7);
    for (const pick of reserves) used.add(pick.playerId);
    picksByTeam.set(conference, { starters, reserves });
  }
  return ALL_STAR_TEAM_SPECS.map((spec) => {
    const picks = picksByTeam.get(spec.conference);
    const selected = spec.role === 'starters' ? (picks?.starters ?? []) : (picks?.reserves ?? []);
    return {
      id: spec.id,
      title: spec.title,
      players: selected.map((candidate) => awardWinnerOf(candidate, spec.id, spec.title)),
    };
  });
}

function priorBaselineFor(
  candidate: AwardRow,
  state: UniverseState,
  priorByPlayer: ReadonlyMap<string, UniversePlayerSeasonStats>,
  hasPriorSeasonData: boolean,
): {
  pointsPerGame: number;
  reboundsPerGame: number;
  assistsPerGame: number;
  minutesPerGame: number;
} | null {
  const prior = priorByPlayer.get(candidate.playerId);
  if (prior !== undefined && prior.gamesPlayed >= 20) {
    return {
      pointsPerGame: perGame(prior, prior.points),
      reboundsPerGame: perGame(prior, prior.rebounds),
      assistsPerGame: perGame(prior, prior.assists),
      minutesPerGame: perGame(prior, prior.seconds) / 60,
    };
  }
  const seasonIndex = state.seasonYear - state.header.startedSeasonYear;
  if (seasonIndex === 0 && !hasPriorSeasonData) {
    const anchors = candidate.player?.anchors;
    if (anchors !== undefined && anchors.gamesPlayed >= 20) {
      return {
        pointsPerGame: anchors.pointsPerGame,
        reboundsPerGame: anchors.reboundsPerGame,
        assistsPerGame: anchors.assistsPerGame,
        minutesPerGame: anchors.minutesPerGame,
      };
    }
  }
  return null;
}

function buildMipRace(state: UniverseState, qualified: readonly AwardRow[]): UniverseAwardRaceView {
  const priorRows = state.season.priorRegularStats ?? [];
  const priorByPlayer = new Map(
    mergeStatsRows(priorRows).map((row) => [row.playerId as string, row]),
  );
  const hasPriorSeasonData = priorRows.length > 0;
  const scored: Array<{ candidate: AwardRow; score: number }> = [];
  let hasReliableBaseline = false;
  for (const candidate of qualified) {
    if (candidate.isRookie) continue;
    const baseline = priorBaselineFor(candidate, state, priorByPlayer, hasPriorSeasonData);
    if (baseline === null) continue;
    hasReliableBaseline = true;
    const currentPpg = perGame(candidate.stats, candidate.stats.points);
    const currentRpg = perGame(candidate.stats, candidate.stats.rebounds);
    const currentApg = perGame(candidate.stats, candidate.stats.assists);
    const currentMpg = perGame(candidate.stats, candidate.stats.seconds) / 60;
    const rawGap = currentPpg - baseline.pointsPerGame;
    const minuteAdjustedGap =
      baseline.minutesPerGame > 0
        ? currentPpg - baseline.pointsPerGame * (currentMpg / baseline.minutesPerGame)
        : rawGap;
    if (rawGap <= 0 || minuteAdjustedGap <= 0) continue;
    const reboundsGap = currentRpg - baseline.reboundsPerGame;
    const assistsGap = currentApg - baseline.assistsPerGame;
    const rawScore =
      0.5 * rawGap +
      0.5 * minuteAdjustedGap +
      0.15 * reboundsGap +
      0.15 * assistsGap +
      (candidate.winPct - 0.5) * 6;
    const score = jitteredScore('mip', state.seasonYear, state.runSeed, candidate, rawScore);
    scored.push({ candidate, score });
  }
  scored.sort(
    (left, right) =>
      right.score - left.score || compareIds(left.candidate.playerId, right.candidate.playerId),
  );
  const candidates = scored
    .slice(0, 5)
    .map(({ candidate }) => awardWinnerOf(candidate, 'most-improved', AWARD_TITLES.mip));
  let reason: string | undefined;
  if (candidates.length === 0) {
    reason = hasReliableBaseline
      ? 'No qualified players with a reliable prior-season baseline have improved yet.'
      : 'No reliable prior-season baseline is available yet.';
  }
  return {
    awardId: 'most-improved',
    title: AWARD_TITLES.mip,
    candidates,
    ...(reason === undefined ? {} : { reason }),
  };
}

function awardContext(
  state: UniverseState,
  statsRows: readonly UniversePlayerSeasonStats[],
): { qualified: AwardRow[]; qualification: number } {
  const playersById = new Map<string, UniversePlayer>(
    state.players.map((player) => [player.playerId, player]),
  );
  const teamsById = new Map<string, FranchiseUniverseTeam>(
    state.teams.map((team) => [team.teamId, team]),
  );
  const standings = computeUniverseStandings(state);
  const standingsByTeam = new Map(
    [...standings.east, ...standings.west].map((row) => [row.teamId, row]),
  );
  const maxGames = Math.max(
    0,
    ...[...standings.east, ...standings.west].map((row) => row.gamesPlayed),
  );
  const qualification = Math.max(1, Math.min(50, Math.round(0.6 * maxGames)));
  const rows = mergeStatsRows(statsRows)
    .filter((stats) => stats.gamesPlayed > 0)
    .map((stats): AwardRow => {
      const player = playersById.get(stats.playerId);
      const teamId = player?.teamId ?? stats.teamId;
      const team = teamsById.get(teamId) ?? teamsById.get(stats.teamId);
      const standing = standingsByTeam.get(teamId) ?? standingsByTeam.get(stats.teamId);
      const winPct = standing !== undefined && standing.gamesPlayed > 0 ? standing.winPct : 0.5;
      return {
        stats,
        player,
        playerId: stats.playerId,
        displayName: player?.displayName ?? stats.playerId,
        teamId,
        teamName: team?.displayName ?? teamId,
        conference: team?.conference ?? null,
        isRookie: player?.isRookie === true,
        positions: player?.positions.playable ?? [],
        winPct,
      };
    });
  return {
    qualified: rows.filter((row) => row.stats.gamesPlayed >= qualification),
    qualification,
  };
}

function computeAwardsProjection(
  state: UniverseState,
  statsRows: readonly UniversePlayerSeasonStats[],
): AwardProjection {
  const { qualified } = awardContext(state, statsRows);
  const mvpOf = (candidate: AwardRow) =>
    jitteredScore('mvp', state.seasonYear, state.runSeed, candidate, mvpScore(candidate));
  const defenseOf = (candidate: AwardRow) =>
    jitteredScore('defense', state.seasonYear, state.runSeed, candidate, defensiveScore(candidate));
  const sixthOf = (candidate: AwardRow) =>
    jitteredScore('sixth', state.seasonYear, state.runSeed, candidate, sixthManScore(candidate));
  const mvpRace = buildRace({
    awardId: 'mvp',
    title: AWARD_TITLES.mvp,
    pool: qualified,
    scoreOf: mvpOf,
    emptyReason: 'No qualified players yet.',
  });
  const dpoyRace = buildRace({
    awardId: 'dpoy',
    title: AWARD_TITLES.dpoy,
    pool: qualified,
    scoreOf: defenseOf,
    emptyReason: 'No qualified defenders yet.',
  });
  const rookies = qualified.filter((candidate) => candidate.isRookie);
  const rookieRace = buildRace({
    awardId: 'rookie-of-the-year',
    title: AWARD_TITLES.rookie,
    pool: rookies,
    scoreOf: mvpOf,
    emptyReason: 'No qualified rookies yet.',
  });
  const mipRace = buildMipRace(state, qualified);
  const sixthPool = qualified.filter(
    (candidate) => candidate.stats.starts * 2 < candidate.stats.gamesPlayed,
  );
  const sixthRace = buildRace({
    awardId: 'sixth-man',
    title: AWARD_TITLES.sixth,
    pool: sixthPool,
    scoreOf: sixthOf,
    emptyReason: 'No qualified bench players yet.',
  });
  const races = [mvpRace, dpoyRace, rookieRace, mipRace, sixthRace];
  const winners = races.flatMap((race) =>
    race.candidates[0] === undefined ? [] : [race.candidates[0]],
  );
  return {
    races,
    winners,
    regularTeams: buildRegularTeams(state, qualified),
    allStarTeams: buildAllStarTeams(state, qualified),
  };
}

function cloneWinner(winner: UniverseAwardWinner): UniverseAwardWinner {
  return { ...winner };
}

function cloneRace(race: UniverseAwardRace): UniverseAwardRaceView {
  return {
    awardId: race.awardId,
    title: race.title,
    candidates: race.candidates.map(cloneWinner),
    ...(race.reason === undefined ? {} : { reason: race.reason }),
  };
}

function cloneHonorTeam(team: UniverseHonorTeam): UniverseHonorTeamView {
  return {
    id: team.id,
    title: team.title,
    players: team.players.map(cloneWinner),
  };
}

function addBoxScoreLine(
  rows: UniversePlayerSeasonStats[],
  line: NonNullable<UniverseState['season']['games'][number]['boxScore']>[number],
): void {
  let entry = rows.find((row) => row.playerId === line.playerId);
  if (entry === undefined) {
    entry = {
      playerId: line.playerId,
      teamId: line.teamId,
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
    rows.push(entry);
  }
  entry.teamId = line.teamId;
  entry.gamesPlayed += 1;
  entry.seconds += line.seconds;
  entry.points += line.points;
  entry.rebounds += line.rebounds;
  entry.assists += line.assists;
  entry.steals += line.steals;
  entry.blocks += line.blocks;
  entry.turnovers += line.turnovers;
  entry.fgm += line.fgm;
  entry.fga += line.fga;
  entry.tpm += line.tpm;
  entry.tpa += line.tpa;
  entry.ftm += line.ftm;
  entry.fta += line.fta;
}

function finalsStatsRows(state: UniverseState): UniversePlayerSeasonStats[] {
  if (state.season.finalsPlayerStats !== undefined && state.season.finalsPlayerStats.length > 0) {
    return mergeStatsRows(state.season.finalsPlayerStats);
  }
  const playoffs = state.playoffs;
  if (playoffs === null) return [];
  const totalRounds = playoffs.totalRounds;
  const rows: UniversePlayerSeasonStats[] = [];
  for (const game of state.season.games) {
    if (game.phase !== 'playoff' || game.round !== totalRounds || game.boxScore === undefined) {
      continue;
    }
    for (const line of game.boxScore) {
      if (line.seconds <= 0) continue;
      addBoxScoreLine(rows, line);
    }
  }
  return mergeStatsRows(rows);
}

function finalsMvpScore(row: UniversePlayerSeasonStats): number {
  return gameScorePg(row) * 1.5 + perGame(row, row.points) * 0.35;
}

function computeFinalsMvp(
  state: UniverseState,
  championTeamId: FranchiseId,
  rows: readonly UniversePlayerSeasonStats[],
): UniverseAwardWinner | null {
  const pool = rows.filter((row) => row.teamId === championTeamId && row.gamesPlayed > 0);
  if (pool.length === 0) return null;
  const finalsOf = (row: UniversePlayerSeasonStats) => {
    const jitter = voterJitter('finals-mvp', state.seasonYear, state.runSeed, row.playerId);
    return finalsMvpScore(row) * (1 + (jitter - 0.5) * 0.03);
  };
  const sorted = [...pool].sort(
    (left, right) => finalsOf(right) - finalsOf(left) || compareIds(left.playerId, right.playerId),
  );
  const winner = sorted[0];
  if (winner === undefined) return null;
  const player = state.players.find((entry) => entry.playerId === winner.playerId);
  const team = state.teams.find((entry) => entry.teamId === championTeamId);
  return {
    awardId: FINALS_MVP_ID,
    title: FINALS_MVP_TITLE,
    playerId: winner.playerId,
    displayName: player?.displayName ?? winner.playerId,
    teamId: championTeamId,
    teamName: team?.displayName ?? championTeamId,
    statLine: formatStatLine(winner),
  };
}

function finalsMvpForState(state: UniverseState): UniverseAwardWinner | null {
  if (state.season.finalsMvp !== undefined) return state.season.finalsMvp;
  const champion = state.playoffs?.championTeamId ?? null;
  if (champion === null) return null;
  return computeFinalsMvp(state, champion, finalsStatsRows(state));
}

export function lockUniverseFinalsMvp(state: UniverseState): void {
  if (state.season.finalsMvp !== undefined) return;
  const champion = state.playoffs?.championTeamId ?? null;
  if (champion === null) return;
  const winner = computeFinalsMvp(state, champion, finalsStatsRows(state));
  if (winner !== null) state.season.finalsMvp = winner;
}

export function ensureUniverseAwardsLocks(state: UniverseState): void {
  if (
    state.season.completedRegularSlots >= 82 &&
    state.season.regularPlayerStats === undefined &&
    !state.season.games.some((game) => game.phase === 'playoff')
  ) {
    state.season.regularPlayerStats = state.season.playerStats.map((row) => ({ ...row }));
  }
  const needsAllStar =
    state.season.completedRegularSlots >= UNIVERSE_ALL_STAR_SLOT &&
    state.season.allStarTeams === undefined;
  const needsRegularAwards =
    state.season.completedRegularSlots >= 82 && state.season.regularAwards === undefined;
  if (needsAllStar || needsRegularAwards) {
    const statsRows = universeRegularStatsRows(state);
    if (needsAllStar) {
      const projection = computeAwardsProjection(state, statsRows);
      state.season.allStarTeams = projection.allStarTeams;
    }
    if (needsRegularAwards) {
      const projection = computeAwardsProjection(state, statsRows);
      if (state.season.allStarTeams === undefined) {
        state.season.allStarTeams = projection.allStarTeams;
      }
      state.season.regularAwards = {
        races: projection.races,
        winners: projection.winners,
        honorTeams: projection.regularTeams,
      };
    }
  }
  if (state.playoffs?.championTeamId != null) {
    lockUniverseFinalsMvp(state);
  }
}

export function buildUniverseAwardsView(state: UniverseState): UniverseAwardsView {
  const statsRows = universeRegularStatsRows(state);
  const needsProjection =
    state.season.regularAwards === undefined || state.season.allStarTeams === undefined;
  const projection = needsProjection ? computeAwardsProjection(state, statsRows) : null;
  const regularFinal =
    state.season.regularAwards !== undefined || state.season.completedRegularSlots >= 82;
  const allStarsFinal =
    state.season.allStarTeams !== undefined ||
    state.season.completedRegularSlots >= UNIVERSE_ALL_STAR_SLOT;
  const races = state.season.regularAwards
    ? state.season.regularAwards.races.map(cloneRace)
    : (projection?.races ?? []).map(cloneRace);
  const winners = state.season.regularAwards
    ? state.season.regularAwards.winners.map(cloneWinner)
    : regularFinal
      ? (projection?.races ?? []).flatMap((race) =>
          race.candidates[0] === undefined ? [] : [cloneWinner(race.candidates[0])],
        )
      : [];
  const regularTeams = state.season.regularAwards
    ? state.season.regularAwards.honorTeams.map(cloneHonorTeam)
    : (projection?.regularTeams ?? []).map(cloneHonorTeam);
  const allStarTeams = state.season.allStarTeams
    ? state.season.allStarTeams.map(cloneHonorTeam)
    : (projection?.allStarTeams ?? []).map(cloneHonorTeam);
  const finalsMvp = finalsMvpForState(state);
  if (finalsMvp !== null) winners.push(cloneWinner(finalsMvp));
  return {
    races,
    teams: [...regularTeams, ...allStarTeams],
    regularFinal,
    allStarsFinal,
    winners,
  };
}
