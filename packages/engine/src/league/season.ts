import type {
  EraSimulationProfile,
  PlayerId,
  PlayerVersionId,
  PositionUnion,
  ReconstructedThreePointProfile,
  Seed,
  SimulationAnchors,
  SimulationPlayer,
  SimulationRatings,
  SimulationTendencies,
  SummaryRatings,
} from '@hoop-rush/data-contracts';
import type { EffectsHook } from '../game/effects.ts';
import {
  checkFullCourtGameResult,
  runFullCourtGame,
  type FullCourtCoachContext,
  type FullCourtCoachDecision,
  type FullCourtGameInput,
  type FullCourtGameLineupFacts,
  type FullCourtGameResult,
  type FullCourtInGameInjury,
  type FullCourtTapeEvent,
  type FullCourtTeamGameInput,
} from '../league-game/game.ts';
import type { EngineContext } from '../sim/kernel.ts';
import { compareSimpleStandings, createTeamTotals, nextStreakValue, recordPlayed, winPctRounded, type TeamTotals } from './standings.ts';

export interface SeasonSimulationPlayerProfile {
  readonly playerId: PlayerId;
  readonly playerVersionId?: PlayerVersionId | undefined;
  readonly displayName: string;
  readonly positions: { readonly playable: PositionUnion };
  readonly heightInches: number | null;
  readonly weightLbs: number | null;
  readonly detailedRatings: SimulationRatings;
  readonly tendencies: SimulationTendencies;
  readonly anchors?: SimulationAnchors | undefined;
  readonly reconstructedThreePoint?: ReconstructedThreePointProfile | undefined;
  readonly summaryRatings: SummaryRatings;
}

export function toSimulationPlayer(player: SeasonSimulationPlayerProfile): SimulationPlayer {
  return {
    playerId: player.playerId,
    playerVersionId: player.playerVersionId,
    displayName: player.displayName,
    positions: [...player.positions.playable],
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
    ratings: player.detailedRatings,
    tendencies: player.tendencies,
    anchors: player.anchors,
    reconstructedThreePoint: player.reconstructedThreePoint,
    overall: player.summaryRatings.overallRating,
  };
}

export interface LeagueGameDescriptor {
  gameId: string;
  phase: 'regular' | 'playoff';
  slot: number;
  round: number | null;
  seriesId: string | null;
  gameOrdinal: number | null;
  dayOffset: number;
  homeTeamId: string;
  awayTeamId: string;
}

export interface LeaguePlayerBox {
  playerId: string;
  started: boolean;
  seconds: number;
  points: number;
  rebounds: number;
  offRebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fouls: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  injuredInGame?: boolean;
}

export interface LeagueTeamGameBox {
  teamId: string;
  displayName: string;
  points: number;
  quarters: number[];
  players: LeaguePlayerBox[];
}

export interface LeagueGameResult {
  gameId: string;
  phase: 'regular' | 'playoff';
  slot: number;
  round: number | null;
  seriesId: string | null;
  gameOrdinal: number | null;
  dayOffset: number;
  homeTeamId: string;
  awayTeamId: string;
  homePoints: number;
  awayPoints: number;
  overtimePeriods: number;
  largestDeficit: { home: number; away: number };
  home: LeagueTeamGameBox;
  away: LeagueTeamGameBox;
}

export interface SimulateLeagueGameInput {
  readonly descriptor: LeagueGameDescriptor;
  readonly seed: Seed;
  readonly gameNumber: number;
  readonly profile: EraSimulationProfile;
  readonly home: FullCourtTeamGameInput;
  readonly away: FullCourtTeamGameInput;
  readonly context: EngineContext;
  readonly effects?: EffectsHook;
  readonly coach?: (context: FullCourtCoachContext) => FullCourtCoachDecision | void;
  readonly label?: string;
  // Record the possession tape alongside the result for read-only replay.
  // Recording never changes the result (seeded determinism is preserved).
  readonly record?: boolean;
  // Record compact lineup-pair observations for player impact analysis.
  // Tracking never changes the result (seeded determinism is preserved).
  readonly lineupFacts?: boolean;
  // Per-player in-game injury hazards (chance per second on court). Passing
  // hazards changes the seeded simulation; recording never does.
  readonly inGameInjuryHazards?: Readonly<Partial<Record<'home' | 'away', Readonly<Record<string, number>>>>>;
  /** Multiplies the era-scaled home-court make bonus (playoffs: >1). */
  readonly homeCourtBonusScale?: number;
  /** Playoff foul tolerance: 4+ foul players exempt from fatigue/pace pulls. */
  readonly playoffFoulTolerance?: boolean;
  /** Runtime ironman cap in regulation seconds (OT extends per period). */
  readonly maxPlayerSeconds?: number;
  /** Defensive-adaptation scale (default 1; authored challenge states pass 0). */
  readonly adaptationScale?: number;
}

function makeTeamBox(sideResult: FullCourtGameResult['home']): LeagueTeamGameBox {
  return {
    teamId: sideResult.teamId,
    displayName: sideResult.displayName,
    points: sideResult.box.points,
    quarters: [],
    players: sideResult.players.map((line) => ({
      playerId: line.playerId,
      started: line.startedGame,
      seconds: line.seconds,
      points: line.points,
      rebounds: line.rebounds.total,
      offRebounds: line.rebounds.offensive,
      assists: line.assists,
      steals: line.steals,
      blocks: line.blocks,
      turnovers: line.turnovers,
      fouls: line.fouls,
      fgm: line.fieldGoals.made,
      fga: line.fieldGoals.attempted,
      tpm: line.threes.made,
      tpa: line.threes.attempted,
      ftm: line.freeThrows.made,
      fta: line.freeThrows.attempted,
      ...(line.injuredInGame === true ? { injuredInGame: true } : {}),
    })),
  };
}

export function simulateLeagueGame(input: SimulateLeagueGameInput): {
  result: LeagueGameResult;
  raw: FullCourtGameResult;
  tape: readonly FullCourtTapeEvent[] | null;
  lineupFacts: FullCourtGameLineupFacts | null;
  inGameInjuries: readonly FullCourtInGameInjury[];
} {
  const { descriptor, profile } = input;
  const gameInput: FullCourtGameInput = {
    schemaVersion: 1,
    seed: input.seed,
    gameNumber: input.gameNumber,
    dataVersion: profile.dataVersion,
    profile,
    home: input.home,
    away: input.away,
  };
  const run = runFullCourtGame(gameInput, input.context, {
    ...(input.record === true ? { record: true } : {}),
    ...(input.lineupFacts === true ? { lineupFacts: true } : {}),
    ...(input.effects === undefined ? {} : { effects: input.effects }),
    ...(input.coach === undefined ? {} : { coach: input.coach }),
    ...(input.inGameInjuryHazards === undefined ? {} : { inGameInjuryHazards: input.inGameInjuryHazards }),
    ...(input.homeCourtBonusScale === undefined ? {} : { homeCourtBonusScale: input.homeCourtBonusScale }),
    ...(input.playoffFoulTolerance === undefined ? {} : { playoffFoulTolerance: input.playoffFoulTolerance }),
    ...(input.maxPlayerSeconds === undefined ? {} : { maxPlayerSeconds: input.maxPlayerSeconds }),
    ...(input.adaptationScale === undefined ? {} : { adaptationScale: input.adaptationScale }),
  });
  const failures = checkFullCourtGameResult(run.result);
  if (failures.length > 0) {
    throw new Error(`${input.label ?? 'league'} game ${descriptor.gameId} failed accounting: ${failures.join(', ')}`);
  }
  const homeBox = makeTeamBox(run.result.home);
  const awayBox = makeTeamBox(run.result.away);
  homeBox.quarters = [...run.result.periodScores.home];
  awayBox.quarters = [...run.result.periodScores.away];
  const result: LeagueGameResult = {
    gameId: descriptor.gameId,
    phase: descriptor.phase,
    slot: descriptor.slot,
    round: descriptor.round,
    seriesId: descriptor.seriesId,
    gameOrdinal: descriptor.gameOrdinal,
    dayOffset: descriptor.dayOffset,
    homeTeamId: descriptor.homeTeamId,
    awayTeamId: descriptor.awayTeamId,
    homePoints: run.result.home.box.points,
    awayPoints: run.result.away.box.points,
    overtimePeriods: run.result.overtimePeriods,
    largestDeficit: run.result.largestDeficit ?? { home: 0, away: 0 },
    home: homeBox,
    away: awayBox,
  };
  return { result, raw: run.result, tape: run.tape, lineupFacts: run.lineupFacts ?? null, inGameInjuries: run.inGameInjuries ?? [] };
}

export interface LeagueStandingTeam {
  readonly teamId: string;
  readonly displayName: string;
  readonly abbreviation: string;
  readonly conference: 'east' | 'west';
}

export interface LeagueStandingRow {
  teamId: string;
  displayName: string;
  abbreviation: string;
  conference: 'east' | 'west';
  wins: number;
  losses: number;
  gamesPlayed: number;
  winPct: number;
  pointsFor: number;
  pointsAgainst: number;
  pointDifferential: number;
  seed: number;
  qualified: boolean;
  streak: number;
}

export interface LeagueStandingGame {
  readonly phase: string;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly homePoints: number;
  readonly awayPoints: number;
}

const DEFAULT_QUALIFIED_PER_CONFERENCE = 8;

export function computeLeagueStandings(
  teams: readonly LeagueStandingTeam[],
  games: readonly LeagueStandingGame[],
  options: { readonly qualifiedPerConference?: number } = {},
): { east: LeagueStandingRow[]; west: LeagueStandingRow[] } {
  const qualifiedPerConference = options.qualifiedPerConference ?? DEFAULT_QUALIFIED_PER_CONFERENCE;
  const totals = new Map<string, TeamTotals<'east' | 'west', 'east' | 'west'>>();
  for (const team of teams) {
    totals.set(team.teamId, createTeamTotals(team, { conference: team.conference, division: team.conference }));
  }
  const streaks = new Map<string, number>();
  for (const game of games) {
    if (game.phase !== 'regular') continue;
    const home = totals.get(game.homeTeamId);
    const away = totals.get(game.awayTeamId);
    if (home === undefined || away === undefined) continue;
    recordPlayed(home, away, game.homePoints, game.awayPoints);
    const homeWon = game.homePoints > game.awayPoints;
    streaks.set(home.teamId, nextStreakValue(streaks.get(home.teamId) ?? 0, homeWon ? 1 : -1));
    streaks.set(away.teamId, nextStreakValue(streaks.get(away.teamId) ?? 0, homeWon ? -1 : 1));
  }
  const rows = teams.map((team): LeagueStandingRow => {
    const total = totals.get(team.teamId);
    const wins = total?.wins ?? 0;
    const losses = total?.losses ?? 0;
    const gamesPlayed = wins + losses;
    return {
      teamId: team.teamId,
      displayName: team.displayName,
      abbreviation: team.abbreviation,
      conference: team.conference,
      wins,
      losses,
      gamesPlayed,
      winPct: winPctRounded(wins, gamesPlayed),
      pointsFor: total?.pointsFor ?? 0,
      pointsAgainst: total?.pointsAgainst ?? 0,
      pointDifferential: (total?.pointsFor ?? 0) - (total?.pointsAgainst ?? 0),
      seed: 0,
      qualified: false,
      streak: streaks.get(team.teamId) ?? 0,
    };
  });
  const byConference = (conference: 'east' | 'west'): LeagueStandingRow[] => {
    const conferenceRows = rows.filter((row) => row.conference === conference).sort(compareSimpleStandings);
    conferenceRows.forEach((row, index) => {
      row.seed = index + 1;
      row.qualified = row.seed <= qualifiedPerConference;
    });
    return conferenceRows;
  };
  return { east: byConference('east'), west: byConference('west') };
}
