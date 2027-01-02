import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, idSchema, seedSchema, seasonKeySchema } from './ids.ts';
import { lineupSchema, slotIndexSchema } from './lineup.ts';
import { madeAttemptedBoxSchema, reboundsBoxSchema, teamReboundsBoxSchema } from './schema-primitives.ts';
import { eraSimulationProfileSchema } from './era-sim-profile.ts';
import { gameResultSchema } from './result.ts';
import { havocHighlightSchema, havocMutationRollupSchema } from './havoc-game.ts';
import { universeParticipantIdSchema, universeParticipantSchema } from './universe-edition-identity.ts';
import { universeEditionConferenceSchema, universeEditionFranchiseOf } from './universe-edition-franchises.ts';
import { universePresetIdSchema, universeRuleSnapshotSchema } from './universe-edition-rules.ts';
import {
  UNIVERSE_CONFERENCE_PLAYOFF_TEAMS,
  UNIVERSE_CONFERENCE_SIZE,
  UNIVERSE_CPU_REGULAR_SEASON_GAMES,
  UNIVERSE_CPU_PRECOMPUTE_VERSION,
  UNIVERSE_FIVE_PLAYER_ROSTER_SIZE,
  UNIVERSE_AWAY_GAMES_PER_TEAM,
  UNIVERSE_GAME_RESULT_VERSION,
  UNIVERSE_GAMES_PER_ROUND,
  UNIVERSE_HOME_GAMES_PER_TEAM,
  UNIVERSE_LEAGUE_LOCK_VERSION,
  UNIVERSE_REGULAR_SEASON_GAMES,
  UNIVERSE_REGULAR_SEASON_ROUNDS,
  UNIVERSE_REGULAR_SEASON_TOTAL_GAMES,
  UNIVERSE_TEAM_COUNT,
  UNIVERSE_USER_REGULAR_SEASON_GAMES,
} from './universe-edition-versions.ts';

export const universeDigestSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const universeGameIdSchema = z.string().regex(/^ug-[0-9]{1,2}-[a-z0-9]+-[a-z0-9]+$/);
export const universePlayoffGameIdSchema = z.string().regex(/^upg-[1-4]-[0-7]-[1-7]$/);

export function universeLeagueGameId(slot: number, homeTeamId: string, awayTeamId: string): string {
  return `ug-${String(slot)}-${homeTeamId}-${awayTeamId}`;
}
export function universePlayoffGameId(round: number, seriesSlot: number, gameOrdinal: number): string {
  return `upg-${String(round)}-${String(seriesSlot)}-${String(gameOrdinal)}`;
}

export const universeLeagueParticipantListSchema = z.array(universeParticipantSchema).min(5).max(15);
export type UniverseLeagueParticipantList = z.infer<typeof universeLeagueParticipantListSchema>;

export const universeLeagueTeamSchema = z
  .object({
    teamId: franchiseIdSchema,
    displayName: z.string().min(1).max(96),
    abbreviation: z.string().min(1).max(8),
    conference: universeEditionConferenceSchema,
    isUserTeam: z.boolean(),
    participants: universeLeagueParticipantListSchema,
    lineup: lineupSchema,
  })
  .strict()
  .superRefine((team, ctx) => {
    const participantIds = new Set(team.participants.map((participant) => participant.participantId));
    if (participantIds.size !== team.participants.length) {
      addIssue(ctx, ['participants'], 'team participants must have unique participant ids');
    }
    for (const participant of team.participants) {
      if (participant.teamId !== team.teamId) {
        addIssue(ctx, ['participants'], `participant ${participant.participantId} belongs to ${participant.teamId}, not ${team.teamId}`);
      }
    }
    const assignmentIds = team.lineup.assignments.map((assignment) => assignment.playerId);
    if (new Set(assignmentIds).size !== UNIVERSE_FIVE_PLAYER_ROSTER_SIZE) {
      addIssue(ctx, ['lineup'], 'starting lineup must assign five distinct participants');
    }
    for (const assignment of team.lineup.assignments) {
      const participant = team.participants.find((entry) => entry.participantId === assignment.playerId);
      if (participant === undefined) {
        addIssue(ctx, ['lineup', 'assignments'], `lineup references ${assignment.playerId} missing from the roster`);
      }
    }
    let franchise: ReturnType<typeof universeEditionFranchiseOf>;
    try {
      franchise = universeEditionFranchiseOf(team.teamId);
    } catch {
      addIssue(ctx, ['teamId'], `unknown universe franchise ${team.teamId}`);
      return;
    }
    if (team.conference !== franchise.conference) {
      addIssue(ctx, ['conference'], `${team.teamId} must align with the ${franchise.conference} conference`);
    }
  });
export type UniverseLeagueTeam = z.infer<typeof universeLeagueTeamSchema>;

export const universeRegularGamePlanSchema = z
  .object({
    phase: z.literal('regular'),
    gameId: universeGameIdSchema,
    round: z.number().int().min(1).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    slot: z.number().int().min(1).max(UNIVERSE_REGULAR_SEASON_GAMES),
    homeTeamId: franchiseIdSchema,
    awayTeamId: franchiseIdSchema,
    dayOffset: z.number().int().nonnegative(),
    isUserGame: z.boolean(),
    seed: seedSchema,
  })
  .strict()
  .superRefine((game, ctx) => {
    if (game.round !== game.slot) addIssue(ctx, ['round'], 'regular-season round and slot must match');
    if (game.homeTeamId === game.awayTeamId) addIssue(ctx, ['awayTeamId'], 'a team cannot play itself');
    if (game.gameId !== universeLeagueGameId(game.slot, game.homeTeamId, game.awayTeamId)) {
      addIssue(ctx, ['gameId'], 'regular-season game id does not match its stable slot and teams');
    }
  });
export type UniverseRegularGamePlan = z.infer<typeof universeRegularGamePlanSchema>;

export const universeRegularScheduleSchema = z
  .array(universeRegularGamePlanSchema)
  .length(UNIVERSE_REGULAR_SEASON_TOTAL_GAMES)
  .superRefine((games, ctx) => {
    const gameIds = new Set<string>();
    const seeds = new Set<string>();
    const slotCounts = new Map<number, number>();
    const teamGames = new Map<string, number>();
    const teamHome = new Map<string, number>();
    const teamAway = new Map<string, number>();
    let userGames = 0;
    for (const game of games) {
      if (gameIds.has(game.gameId)) addIssue(ctx, [], `duplicate schedule game id ${game.gameId}`);
      gameIds.add(game.gameId);
      if (seeds.has(game.seed)) addIssue(ctx, [], `duplicate schedule seed for ${game.gameId}`);
      seeds.add(game.seed);
      slotCounts.set(game.slot, (slotCounts.get(game.slot) ?? 0) + 1);
      for (const side of ['home', 'away'] as const) {
        const teamId = side === 'home' ? game.homeTeamId : game.awayTeamId;
        teamGames.set(teamId, (teamGames.get(teamId) ?? 0) + 1);
        if (side === 'home') teamHome.set(teamId, (teamHome.get(teamId) ?? 0) + 1);
        else teamAway.set(teamId, (teamAway.get(teamId) ?? 0) + 1);
      }
      if (game.isUserGame) userGames += 1;
    }
    if (gameIds.size !== gameIds.size || slotCounts.size !== UNIVERSE_REGULAR_SEASON_ROUNDS) {
      addIssue(ctx, [], `schedule must cover ${String(UNIVERSE_REGULAR_SEASON_ROUNDS)} rounds`);
    }
    for (let slot = 1; slot <= UNIVERSE_REGULAR_SEASON_ROUNDS; slot += 1) {
      if (slotCounts.get(slot) !== UNIVERSE_GAMES_PER_ROUND) {
        addIssue(ctx, [], `round ${String(slot)} must contain ${String(UNIVERSE_GAMES_PER_ROUND)} games`);
      }
    }
    if (userGames !== UNIVERSE_USER_REGULAR_SEASON_GAMES) {
      addIssue(ctx, [], `schedule must contain ${String(UNIVERSE_USER_REGULAR_SEASON_GAMES)} user games`);
    }
    if (teamGames.size !== UNIVERSE_TEAM_COUNT) {
      addIssue(ctx, [], `schedule must cover ${String(UNIVERSE_TEAM_COUNT)} teams`);
    }
    for (const [teamId, count] of teamGames) {
      if (count !== UNIVERSE_REGULAR_SEASON_GAMES) {
        addIssue(ctx, [], `${teamId} must play ${String(UNIVERSE_REGULAR_SEASON_GAMES)} games`);
      }
      if ((teamHome.get(teamId) ?? 0) !== UNIVERSE_HOME_GAMES_PER_TEAM || (teamAway.get(teamId) ?? 0) !== UNIVERSE_AWAY_GAMES_PER_TEAM) {
        addIssue(
          ctx,
          [],
          `${teamId} must play ${String(UNIVERSE_HOME_GAMES_PER_TEAM)} home and ${String(UNIVERSE_AWAY_GAMES_PER_TEAM)} away games`,
        );
      }
    }
  });
export type UniverseRegularSchedule = z.infer<typeof universeRegularScheduleSchema>;

export const universeLeagueLockSchema = z
  .object({
    version: z.literal(UNIVERSE_LEAGUE_LOCK_VERSION),
    presetId: universePresetIdSchema,
    rules: universeRuleSnapshotSchema,
    runId: idSchema,
    runSeed: seedSchema,
    seasonKey: seasonKeySchema,
    dataVersion: z.string().min(1).max(64),
    engineVersion: z.string().min(1).max(64),
    profile: eraSimulationProfileSchema,
    userTeamId: franchiseIdSchema,
    teams: z.array(universeLeagueTeamSchema).length(UNIVERSE_TEAM_COUNT),
    schedule: universeRegularScheduleSchema,
    scheduleDigest: universeDigestSchema,
  })
  .strict()
  .superRefine((lock, ctx) => {
    const teamIds = new Set(lock.teams.map((team) => team.teamId));
    if (teamIds.size !== UNIVERSE_TEAM_COUNT) addIssue(ctx, ['teams'], 'league lock must contain 30 distinct teams');
    const userTeams = lock.teams.filter((team) => team.isUserTeam);
    if (userTeams.length !== 1 || userTeams[0]?.teamId !== lock.userTeamId) {
      addIssue(ctx, ['userTeamId'], 'exactly one team must be the user team matching userTeamId');
    }
    const conferenceCounts = { east: 0, west: 0 };
    for (const team of lock.teams) {
      conferenceCounts[team.conference] += 1;
      if (team.participants.length !== UNIVERSE_FIVE_PLAYER_ROSTER_SIZE && lock.rules.rules.roster.mode === 'five-player') {
        addIssue(ctx, ['teams'], `five-player team ${team.teamId} must carry five participants`);
      }
    }
    if (conferenceCounts.east !== UNIVERSE_CONFERENCE_SIZE || conferenceCounts.west !== UNIVERSE_CONFERENCE_SIZE) {
      addIssue(ctx, ['teams'], 'league lock must hold 15 east and 15 west teams');
    }
    if (lock.rules.rules.roster.mode === 'five-player' && lock.rules.rules.simulation.cpuPrecompute !== true) {
      addIssue(ctx, ['rules'], 'five-player league locks require CPU precompute');
    }
    if (lock.profile.dataVersion !== lock.dataVersion) {
      addIssue(ctx, ['profile', 'dataVersion'], 'profile dataVersion must match the league lock');
    }
    for (const game of lock.schedule) {
      if (!teamIds.has(game.homeTeamId) || !teamIds.has(game.awayTeamId)) {
        addIssue(ctx, ['schedule'], `schedule game ${game.gameId} references a team outside the league`);
      }
      const referencesUser = game.homeTeamId === lock.userTeamId || game.awayTeamId === lock.userTeamId;
      if (game.isUserGame !== referencesUser) {
        addIssue(ctx, ['schedule'], `schedule game ${game.gameId} user-game flag disagrees with userTeamId`);
      }
    }
    const playerIds = new Set<string>();
    for (const team of lock.teams) {
      for (const participant of team.participants) {
        if (playerIds.has(participant.participantId)) {
          addIssue(ctx, ['teams'], `participant id ${participant.participantId} appears twice in the league`);
        }
        playerIds.add(participant.participantId);
      }
    }
    if (lock.rules.rules.league.playoffTeamsPerConference > UNIVERSE_CONFERENCE_SIZE) {
      addIssue(ctx, ['rules'], 'playoff teams per conference exceeds conference size');
    }
  });
export type UniverseLeagueLock = z.infer<typeof universeLeagueLockSchema>;
export const universeEditionLeagueLockSchema = universeLeagueLockSchema;
export type UniverseEditionLeagueLock = UniverseLeagueLock;

export const universeGamePlayerBoxSchema = z
  .object({
    participantId: universeParticipantIdSchema,
    displayName: z.string().min(1).max(96),
    slotIndex: slotIndexSchema.optional(),
    minutes: z.number().int().nonnegative(),
    points: z.number().int(),
    fieldGoals: madeAttemptedBoxSchema,
    threes: madeAttemptedBoxSchema,
    freeThrows: madeAttemptedBoxSchema,
    rebounds: reboundsBoxSchema,
    assists: z.number().int().nonnegative(),
    steals: z.number().int().nonnegative(),
    blocks: z.number().int().nonnegative(),
    turnovers: z.number().int().nonnegative(),
    fouls: z.number().int().nonnegative(),
    /** Havoc scoring adjustments (mutation bonuses/penalties) beyond nominal shooting points. */
    adjustments: z.number().int().optional(),
  })
  .strict()
  .superRefine((line, ctx) => {
    if (line.fieldGoals.made > line.fieldGoals.attempted) addIssue(ctx, ['fieldGoals'], 'field goal makes exceed attempts');
    if (line.threes.made > line.threes.attempted || line.threes.made > line.fieldGoals.made) {
      addIssue(ctx, ['threes'], 'three-point makes exceed attempts or field goals');
    }
    if (line.freeThrows.made > line.freeThrows.attempted) addIssue(ctx, ['freeThrows'], 'free-throw makes exceed attempts');
    if (line.rebounds.total !== line.rebounds.offensive + line.rebounds.defensive) {
      addIssue(ctx, ['rebounds'], 'player rebounds total must equal offensive + defensive');
    }
    const expectedPoints = line.fieldGoals.made * 2 + (line.threes.made * 3 - line.threes.made * 2) + line.freeThrows.made;
    const adjustments = line.adjustments ?? 0;
    if (line.points !== expectedPoints + adjustments) {
      addIssue(ctx, ['points'], 'player points must match shooting totals plus adjustments');
    }
    if (line.points < 0 && line.adjustments === undefined) {
      addIssue(ctx, ['points'], 'negative player points require recorded adjustments');
    }
  });
export type UniverseGamePlayerBox = z.infer<typeof universeGamePlayerBoxSchema>;

export const universeGameTeamBoxSchema = z
  .object({
    teamId: franchiseIdSchema,
    displayName: z.string().min(1).max(96),
    points: z.number().int(),
    fieldGoals: madeAttemptedBoxSchema,
    threes: madeAttemptedBoxSchema,
    freeThrows: madeAttemptedBoxSchema,
    rebounds: teamReboundsBoxSchema,
    assists: z.number().int().nonnegative(),
    steals: z.number().int().nonnegative(),
    blocks: z.number().int().nonnegative(),
    turnovers: z.number().int().nonnegative(),
    fouls: z.number().int().nonnegative(),
    possessions: z.number().int().nonnegative(),
    players: z.array(universeGamePlayerBoxSchema).min(5).max(15),
    /** Havoc team scoring adjustments beyond nominal shooting points (includes bonus points). */
    adjustments: z.number().int().optional(),
    /** Havoc team-wide bonus points not attributed to an individual participant line. */
    teamBonusPoints: z.number().int().optional(),
  })
  .strict()
  .superRefine((box, ctx) => {
    if (new Set(box.players.map((line) => line.participantId)).size !== box.players.length) {
      addIssue(ctx, ['players'], 'box score participant lines must be unique');
    }
    const sum = (field: (line: UniverseGamePlayerBox) => number): number => box.players.reduce((total, line) => total + field(line), 0);
    const teamBonusPoints = box.teamBonusPoints ?? 0;
    if (sum((line) => line.points) + teamBonusPoints !== box.points) {
      addIssue(ctx, ['points'], 'player points plus team bonus points must sum to team points');
    }
    const nominal = box.fieldGoals.made * 2 + (box.threes.made * 3 - box.threes.made * 2) + box.freeThrows.made;
    if (box.adjustments !== undefined && box.adjustments !== box.points - nominal) {
      addIssue(ctx, ['adjustments'], 'team adjustments must equal points minus nominal shooting points');
    }
    if (box.points < 0 && box.adjustments === undefined) {
      addIssue(ctx, ['points'], 'negative team points require recorded adjustments');
    }
    if (
      sum((line) => line.fieldGoals.made) !== box.fieldGoals.made ||
      sum((line) => line.fieldGoals.attempted) !== box.fieldGoals.attempted
    ) {
      addIssue(ctx, ['fieldGoals'], 'player field goals must sum to team field goals');
    }
    if (sum((line) => line.threes.made) !== box.threes.made || sum((line) => line.threes.attempted) !== box.threes.attempted) {
      addIssue(ctx, ['threes'], 'player threes must sum to team threes');
    }
    if (
      sum((line) => line.freeThrows.made) !== box.freeThrows.made ||
      sum((line) => line.freeThrows.attempted) !== box.freeThrows.attempted
    ) {
      addIssue(ctx, ['freeThrows'], 'player free throws must sum to team free throws');
    }
    if (box.rebounds.total !== box.rebounds.offensive + box.rebounds.defensive + box.rebounds.team) {
      addIssue(ctx, ['rebounds'], 'team rebounds total must equal offensive + defensive + team');
    }
    for (const [label, value] of [
      ['assists', box.assists],
      ['steals', box.steals],
      ['blocks', box.blocks],
      ['turnovers', box.turnovers],
      ['fouls', box.fouls],
    ] as const) {
      if (sum((line) => line[label]) !== value) addIssue(ctx, [label], `player ${label} must sum to team ${label}`);
    }
  });
export type UniverseGameTeamBox = z.infer<typeof universeGameTeamBoxSchema>;

export const universeHavocGameMetadataSchema = z
  .object({
    variant: z.enum(['havoc', 'normal']),
    humanSide: z.enum(['home', 'away']),
    seed: seedSchema,
    inputDigest: z.string().regex(/^[0-9a-f]{32}$/),
    resultDigest: z.string().regex(/^[0-9a-f]{32}$/),
    rollups: z.array(havocMutationRollupSchema).max(40),
    highlights: z.array(havocHighlightSchema).max(16),
  })
  .strict();
export type UniverseHavocGameMetadata = z.infer<typeof universeHavocGameMetadataSchema>;

export const universeGameResultSchema = z
  .object({
    version: z.literal(UNIVERSE_GAME_RESULT_VERSION),
    phase: z.enum(['regular', 'playoff']),
    gameId: z.string().min(1).max(80),
    round: z.number().int().min(1).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    slot: z.number().int().min(1).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    seriesId: z.string().min(1).max(80).optional(),
    seriesSlot: z.number().int().min(0).max(7).optional(),
    gameOrdinal: z.number().int().min(1).max(7).optional(),
    isUserGame: z.boolean(),
    seed: seedSchema,
    engineVersion: z.string().min(1).max(64),
    dataVersion: z.string().min(1).max(64),
    profileVersion: z.string().min(1).max(64),
    rulesVersion: z.string().min(1).max(64),
    rulesDigest: universeDigestSchema,
    homeTeamId: franchiseIdSchema,
    awayTeamId: franchiseIdSchema,
    homeScore: z.number().int(),
    awayScore: z.number().int(),
    winnerTeamId: franchiseIdSchema,
    overtimePeriods: z.number().int().nonnegative(),
    home: universeGameTeamBoxSchema,
    away: universeGameTeamBoxSchema,
    resultDigest: universeDigestSchema,
    playback: gameResultSchema.optional(),
    havoc: universeHavocGameMetadataSchema.optional(),
  })
  .strict()
  .superRefine((result, ctx) => {
    if (result.home.teamId !== result.homeTeamId) addIssue(ctx, ['home', 'teamId'], 'home box team must match homeTeamId');
    if (result.away.teamId !== result.awayTeamId) addIssue(ctx, ['away', 'teamId'], 'away box team must match awayTeamId');
    if (result.home.points !== result.homeScore) addIssue(ctx, ['homeScore'], 'home score must match the home box');
    if (result.away.points !== result.awayScore) addIssue(ctx, ['awayScore'], 'away score must match the away box');
    if (result.homeTeamId === result.awayTeamId) addIssue(ctx, ['awayTeamId'], 'a game cannot pair a team with itself');
    if (result.homeScore === result.awayScore) addIssue(ctx, ['homeScore'], 'a completed game cannot end tied');
    if (result.homeScore < 0 && result.home.adjustments === undefined) {
      addIssue(ctx, ['homeScore'], 'negative home scores require recorded adjustments');
    }
    if (result.awayScore < 0 && result.away.adjustments === undefined) {
      addIssue(ctx, ['awayScore'], 'negative away scores require recorded adjustments');
    }
    const expectedWinner = result.homeScore > result.awayScore ? result.homeTeamId : result.awayTeamId;
    if (result.winnerTeamId !== expectedWinner) addIssue(ctx, ['winnerTeamId'], 'winner must match the score');
    if (result.havoc !== undefined && result.havoc.seed !== result.seed) {
      addIssue(ctx, ['havoc', 'seed'], 'havoc metadata seed must match the result seed');
    }
    const playerIds = [...result.home.players, ...result.away.players].map((line) => line.participantId);
    if (new Set(playerIds).size !== playerIds.length) addIssue(ctx, [], 'participant ids must be unique across the game');
    const homeIds = new Set(result.home.players.map((line) => line.participantId));
    if (result.away.players.some((line) => homeIds.has(line.participantId))) {
      addIssue(ctx, [], 'a participant cannot appear on both sides');
    }
    if (result.phase === 'regular') {
      if (!universeGameIdSchema.safeParse(result.gameId).success) {
        addIssue(ctx, ['gameId'], 'regular-season game id must use the ug- format');
      }
      if (result.round !== result.slot) addIssue(ctx, ['round'], 'regular-season round must equal slot');
      if (result.seriesId !== undefined || result.seriesSlot !== undefined || result.gameOrdinal !== undefined) {
        addIssue(ctx, ['seriesId'], 'regular-season results cannot carry playoff series fields');
      }
    } else {
      if (!universePlayoffGameIdSchema.safeParse(result.gameId).success) {
        addIssue(ctx, ['gameId'], 'playoff game id must use the upg- format');
      }
      if (result.round > 4) addIssue(ctx, ['round'], 'playoff round must be 1..4');
      if (result.seriesId === undefined || result.seriesSlot === undefined || result.gameOrdinal === undefined) {
        addIssue(ctx, ['seriesId'], 'playoff results require seriesId, seriesSlot, and gameOrdinal');
      }
    }
    if (result.playback !== undefined) {
      if (!result.isUserGame && result.phase !== 'playoff') {
        addIssue(ctx, ['playback'], 'only user or playoff games may embed a playback result');
      }
      if (result.playback.seed !== result.seed || result.playback.dataVersion !== result.dataVersion) {
        addIssue(ctx, ['playback'], 'playback must match the compact result seed and data version');
      }
    }
  });
export type UniverseGameResult = z.infer<typeof universeGameResultSchema>;

export const universeCpuPrecomputeSchema = z
  .object({
    version: z.literal(UNIVERSE_CPU_PRECOMPUTE_VERSION),
    rulesVersion: z.string().min(1).max(64),
    rulesDigest: universeDigestSchema,
    scheduleDigest: universeDigestSchema,
    engineVersion: z.string().min(1).max(64),
    dataVersion: z.string().min(1).max(64),
    profileVersion: z.string().min(1).max(64),
    games: z.array(universeGameResultSchema).length(UNIVERSE_CPU_REGULAR_SEASON_GAMES),
    digest: universeDigestSchema,
  })
  .strict()
  .superRefine((precompute, ctx) => {
    const gameIds = new Set<string>();
    for (const game of precompute.games) {
      if (game.phase !== 'regular' || game.isUserGame) {
        addIssue(ctx, ['games'], 'CPU precompute contains only regular-season CPU-only games');
      }
      if (gameIds.has(game.gameId)) addIssue(ctx, ['games'], `duplicate CPU precompute game ${game.gameId}`);
      gameIds.add(game.gameId);
      if (game.rulesDigest !== precompute.rulesDigest || game.profileVersion !== precompute.profileVersion) {
        addIssue(ctx, ['games'], 'CPU precompute game version metadata must match the batch');
      }
    }
  });
export type UniverseCpuPrecompute = z.infer<typeof universeCpuPrecomputeSchema>;

export const universeUserGameResultListSchema = z.array(universeGameResultSchema).max(UNIVERSE_USER_REGULAR_SEASON_GAMES);
export const UNIVERSE_PLAYOFF_TEAMS_PER_CONFERENCE = UNIVERSE_CONFERENCE_PLAYOFF_TEAMS;
