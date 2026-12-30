import type {
  RewriteGameResult,
  RewritePlayer,
  RewritePlayerBox,
  RewriteRunState,
  RewriteScenario,
  RewriteTier,
  StorySpark,
  StorySparkKind,
  StorySparkReport,
} from '@hoop-rush/data-contracts';
import { createRng } from '../../sim/rng.ts';
import { overallOf, realMinutesPerGame, round1, round2 } from './internal.ts';

/**
 * Deterministic Story Spark detection over simmed Rewrite games.
 *
 * Pure and network-free: every candidate is derived only from recorded
 * box scores, scenario roster facts, and a seeded RNG roll for the rare
 * chaos-deck flavor hook. Same run state + scenario + options always
 * yields the same sparks in the same order.
 */
export interface StorySparkDetectorOptions {
  /** How many sparks to keep (default 5, clamped to 1..5). */
  maxSparks?: number;
  /** Include the seeded chaos-deck flavor hook (default true). */
  includeChaosDeck?: boolean;
  /** Probability the chaos-deck roll fires (default 0.55, clamped 0..1). */
  chaosChance?: number;
}

interface PlayerInfo {
  playerId: string;
  displayName: string;
  teamId: string;
  teamName: string;
  overall: number;
  anchorPpg: number;
  anchorMpg: number;
  tier: RewriteTier | undefined;
}

interface Appearance {
  game: RewriteGameResult;
  line: RewritePlayerBox;
  player: PlayerInfo;
  teamId: string;
  teamName: string;
  opponentTeamId: string;
  opponentName: string;
  won: boolean;
  margin: number;
  minutes: number;
}

interface TeamGame {
  game: RewriteGameResult;
  won: boolean;
  margin: number;
  opponentTeamId: string;
  opponentName: string;
}

const clampScore = (value: number): number => Math.max(0, Math.min(100, Math.round(value)));

const slug = (value: string): string => value.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 96);

function slotRangeOf(games: readonly RewriteGameResult[]): StorySpark['slotRange'] {
  if (games.length === 0 || games.some((game) => game.slot < 1)) return null;
  const slots = games.map((game) => game.slot);
  return { first: Math.min(...slots), last: Math.max(...slots) };
}

interface SparkSeed {
  kind: StorySparkKind;
  dramaScore: number;
  title: string;
  summary: string;
  player: PlayerInfo | null;
  teamId: string;
  teamName: string;
  opponentTeamId: string | null;
  opponentName: string | null;
  games: readonly RewriteGameResult[];
  facts: StorySpark['facts'];
}

function makeSpark(seed: SparkSeed): StorySpark {
  const subject = seed.player?.playerId ?? seed.teamId;
  const firstGame = seed.games[0]?.gameId ?? 'no-game';
  return {
    schemaVersion: 1,
    sparkId: `spark-${seed.kind}-${slug(subject)}-${slug(firstGame)}`,
    kind: seed.kind,
    dramaScore: clampScore(seed.dramaScore),
    title: seed.title,
    summary: seed.summary,
    playerId: seed.player?.playerId ?? null,
    playerName: seed.player?.displayName ?? null,
    teamId: seed.teamId,
    teamName: seed.teamName,
    opponentTeamId: seed.opponentTeamId,
    opponentTeamName: seed.opponentName,
    gameIds: seed.games.slice(0, 12).map((game) => game.gameId),
    slotRange: slotRangeOf(seed.games),
    facts: seed.facts,
  };
}

function shootingFacts(line: RewritePlayerBox, appearance: Appearance): StorySpark['facts'] {
  return {
    points: line.points,
    rebounds: line.rebounds,
    assists: line.assists,
    steals: line.steals,
    blocks: line.blocks,
    fieldGoalsMade: line.fgm,
    fieldGoalsAttempted: line.fga,
    threePointersMade: line.tpm,
    threePointersAttempted: line.tpa,
    minutes: round1(appearance.minutes),
    margin: appearance.margin,
    won: appearance.won,
  };
}

function buildPlayerInfo(
  state: RewriteRunState,
  scenario: RewriteScenario,
): Map<string, PlayerInfo> {
  const map = new Map<string, PlayerInfo>();
  for (const team of scenario.teams) {
    for (const player of team.roster) {
      map.set(player.playerId, {
        playerId: player.playerId,
        displayName: player.displayName,
        teamId: team.teamId,
        teamName: team.displayName,
        overall: overallOf(player),
        anchorPpg: player.anchors?.pointsPerGame ?? 0,
        anchorMpg: realMinutesPerGame(player),
        tier: state.coaching.tiers[player.playerId],
      });
    }
  }
  return map;
}

function fallbackPlayer(playerId: string, teamId: string, teamName: string): PlayerInfo {
  return {
    playerId,
    displayName: playerId,
    teamId,
    teamName,
    overall: 0,
    anchorPpg: 0,
    anchorMpg: 0,
    tier: undefined,
  };
}

const isStarTier = (player: PlayerInfo): boolean =>
  player.overall >= 86 ||
  (player.tier === 'star' && player.overall >= 80) ||
  (player.anchorMpg >= 32 && player.overall >= 84);

const isHighScorer = (player: PlayerInfo): boolean =>
  player.tier === 'star' || player.overall >= 84 || player.anchorPpg >= 18;

const isBenchRole = (player: PlayerInfo): boolean =>
  player.tier === 'bench' ||
  (player.tier !== 'star' && player.anchorMpg > 0 && player.anchorMpg < 22);

function runStorySparkDetection(
  state: RewriteRunState,
  scenario: RewriteScenario,
  options: StorySparkDetectorOptions,
): StorySpark[] {
  const players = buildPlayerInfo(state, scenario);
  const teamNameOf = (teamId: string): string =>
    scenario.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;

  const appearances: Appearance[] = [];
  const byPlayer = new Map<string, Appearance[]>();
  const gamesByTeam = new Map<string, TeamGame[]>();
  const pushTeamGame = (teamId: string, entry: TeamGame): void => {
    const list = gamesByTeam.get(teamId);
    if (list === undefined) gamesByTeam.set(teamId, [entry]);
    else list.push(entry);
  };

  for (const game of state.games) {
    const sides = [
      {
        box: game.home,
        teamId: game.homeTeamId,
        opponentTeamId: game.awayTeamId,
        won: game.homePoints > game.awayPoints,
        margin: game.homePoints - game.awayPoints,
      },
      {
        box: game.away,
        teamId: game.awayTeamId,
        opponentTeamId: game.homeTeamId,
        won: game.awayPoints > game.homePoints,
        margin: game.awayPoints - game.homePoints,
      },
    ];
    for (const side of sides) {
      pushTeamGame(side.teamId, {
        game,
        won: side.won,
        margin: side.margin,
        opponentTeamId: side.opponentTeamId,
        opponentName: teamNameOf(side.opponentTeamId),
      });
      for (const line of side.box.players) {
        // DNP lines (zero seconds) never count, however loud the line looks.
        if (line.seconds <= 0) continue;
        const known = players.get(line.playerId);
        const player =
          known ??
          fallbackPlayer(
            line.playerId,
            side.teamId,
            side.box.displayName || teamNameOf(side.teamId),
          );
        const appearance: Appearance = {
          game,
          line,
          player,
          teamId: side.teamId,
          teamName: player.teamName,
          opponentTeamId: side.opponentTeamId,
          opponentName: teamNameOf(side.opponentTeamId),
          won: side.won,
          margin: side.margin,
          minutes: line.seconds / 60,
        };
        appearances.push(appearance);
        const list = byPlayer.get(line.playerId);
        if (list === undefined) byPlayer.set(line.playerId, [appearance]);
        else list.push(appearance);
      }
    }
  }

  const candidates: StorySpark[] = [];
  const seasonPpg = (playerId: string): number => {
    const list = byPlayer.get(playerId) ?? [];
    if (list.length === 0) return 0;
    return list.reduce((sum, entry) => sum + entry.line.points, 0) / list.length;
  };

  // --- Single-game sparks: triple-double, empty stats, monster/revenge nights.
  for (const appearance of appearances) {
    const { line, player } = appearance;
    const fgPct = line.fga > 0 ? line.fgm / line.fga : 0;
    const isTripleDouble = line.points >= 10 && line.rebounds >= 10 && line.assists >= 10;
    const facts = shootingFacts(line, appearance);

    if (isTripleDouble && appearance.margin <= -15) {
      candidates.push(
        makeSpark({
          kind: 'empty-stats',
          dramaScore: 70 + Math.min(20, Math.abs(appearance.margin) / 2) + line.points * 0.2,
          title: `${String(line.points)} PTS · ${String(line.rebounds)} REB · ${String(line.assists)} AST in a ${String(Math.abs(appearance.margin))}-point loss`,
          summary: `${player.displayName} stuffed the sheet with ${String(line.points)} points, ${String(line.rebounds)} rebounds and ${String(line.assists)} assists, but ${player.teamName} lost to ${appearance.opponentName} by ${String(Math.abs(appearance.margin))}. Empty stats or not, that line will start an argument.`,
          player,
          teamId: appearance.teamId,
          teamName: appearance.teamName,
          opponentTeamId: appearance.opponentTeamId,
          opponentName: appearance.opponentName,
          games: [appearance.game],
          facts,
        }),
      );
    } else if (
      line.points >= 30 &&
      (line.rebounds >= 10 || line.assists >= 10) &&
      appearance.margin <= -18 &&
      line.fga >= 12 &&
      fgPct <= 0.42
    ) {
      candidates.push(
        makeSpark({
          kind: 'empty-stats',
          dramaScore:
            70 + Math.min(18, Math.abs(appearance.margin) / 2) + Math.max(0, 0.42 - fgPct) * 24,
          title: `${String(line.points)} PTS on ${String(line.fgm)}-for-${String(line.fga)} in a ${String(Math.abs(appearance.margin))}-point loss`,
          summary: `${player.displayName} scored ${String(line.points)} on ${String(line.fgm)}-for-${String(line.fga)} shooting as ${player.teamName} fell ${String(Math.abs(appearance.margin))} points short against ${appearance.opponentName}. Big number, rough night, loud debate.`,
          player,
          teamId: appearance.teamId,
          teamName: appearance.teamName,
          opponentTeamId: appearance.opponentTeamId,
          opponentName: appearance.opponentName,
          games: [appearance.game],
          facts,
        }),
      );
    } else if (isTripleDouble) {
      candidates.push(
        makeSpark({
          kind: 'triple-double',
          dramaScore: 68 + line.points * 0.3 + Math.max(0, line.rebounds + line.assists - 20) * 0.8,
          title: `${String(line.points)} PTS · ${String(line.rebounds)} REB · ${String(line.assists)} AST vs ${appearance.opponentName}`,
          summary: `${player.displayName} recorded a triple-double of ${String(line.points)} points, ${String(line.rebounds)} rebounds and ${String(line.assists)} assists for ${player.teamName} against ${appearance.opponentName}.`,
          player,
          teamId: appearance.teamId,
          teamName: appearance.teamName,
          opponentTeamId: appearance.opponentTeamId,
          opponentName: appearance.opponentName,
          games: [appearance.game],
          facts,
        }),
      );
    }

    // Revenge proxy: cold against this opponent earlier, now a 32+ eruption.
    const playerAppearances = byPlayer.get(player.playerId) ?? [];
    const prior = playerAppearances
      .slice(0, playerAppearances.indexOf(appearance))
      .filter((entry) => entry.opponentTeamId === appearance.opponentTeamId);
    const priorAvg =
      prior.length > 0
        ? prior.reduce((sum, entry) => sum + entry.line.points, 0) / prior.length
        : null;
    let revengeGame = false;

    if (priorAvg !== null && priorAvg <= 14 && line.points >= 32 && line.points >= priorAvg + 18) {
      revengeGame = true;
      candidates.push(
        makeSpark({
          kind: 'revenge-game',
          dramaScore: 74 + (line.points - priorAvg) * 0.5,
          title: `${String(line.points)} PTS vs ${appearance.opponentName} after averaging ${String(Math.round(priorAvg * 10) / 10)} against them`,
          summary: `${player.displayName} torched ${appearance.opponentName} for ${String(line.points)} points after averaging just ${String(Math.round(priorAvg * 10) / 10)} against them earlier in the sim. Rematch bounce-back by the numbers, not a homecoming.`,
          player,
          teamId: appearance.teamId,
          teamName: appearance.teamName,
          opponentTeamId: appearance.opponentTeamId,
          opponentName: appearance.opponentName,
          games: [appearance.game],
          facts: {
            ...facts,
            priorPointsPerGameVsOpponent: round1(priorAvg),
            priorGames: prior.length,
            matchupType: 'rematch-bounce-back',
            exTeam: false,
          },
        }),
      );
    } else if (line.points >= 40) {
      candidates.push(
        makeSpark({
          kind: 'monster-night',
          dramaScore: 66 + (line.points - 40) * 1.1 + (fgPct >= 0.55 ? 5 : 0),
          title: `${String(line.points)} PTS vs ${appearance.opponentName}`,
          summary: `${player.displayName} went for ${String(line.points)} points on ${String(line.fgm)}-for-${String(line.fga)} shooting against ${appearance.opponentName}. Monster night, full stop.`,
          player,
          teamId: appearance.teamId,
          teamName: appearance.teamName,
          opponentTeamId: appearance.opponentTeamId,
          opponentName: appearance.opponentName,
          games: [appearance.game],
          facts,
        }),
      );
    } else if (line.points >= 35 && line.fga >= 15 && fgPct >= 0.55) {
      candidates.push(
        makeSpark({
          kind: 'monster-night',
          dramaScore: 62 + line.points * 0.45,
          title: `${String(line.points)} PTS on ${String(line.fgm)}-for-${String(line.fga)} vs ${appearance.opponentName}`,
          summary: `${player.displayName} erupted for ${String(line.points)} points on ${String(line.fgm)}-for-${String(line.fga)} shooting against ${appearance.opponentName}. Efficient and unavoidable.`,
          player,
          teamId: appearance.teamId,
          teamName: appearance.teamName,
          opponentTeamId: appearance.opponentTeamId,
          opponentName: appearance.opponentName,
          games: [appearance.game],
          facts,
        }),
      );
    }

    const stocks = line.steals + line.blocks;
    if (stocks >= 7 && line.points >= 12 && !revengeGame) {
      candidates.push(
        makeSpark({
          kind: 'monster-night',
          dramaScore: 64 + stocks * 2 + line.points * 0.3,
          title: `${String(line.steals)} STL · ${String(line.blocks)} BLK vs ${appearance.opponentName}`,
          summary: `${player.displayName} wrecked ${appearance.opponentName} defensively with ${String(line.steals)} steals and ${String(line.blocks)} blocks to go with ${String(line.points)} points for ${player.teamName}.`,
          player,
          teamId: appearance.teamId,
          teamName: appearance.teamName,
          opponentTeamId: appearance.opponentTeamId,
          opponentName: appearance.opponentName,
          games: [appearance.game],
          facts,
        }),
      );
    }
  }

  // --- Multi-game windows: bench heaters and star slumps.
  for (const [playerId, list] of byPlayer) {
    const info = list[0]?.player;
    if (info === undefined) continue;

    if (isBenchRole(info) && !isStarTier(info) && list.length >= 3) {
      for (let start = 0; start + 3 <= list.length; start += 1) {
        const window = list.slice(start, start + 3);
        const totalPoints = window.reduce((sum, entry) => sum + entry.line.points, 0);
        const avgPoints = totalPoints / 3;
        const avgMinutes = window.reduce((sum, entry) => sum + entry.minutes, 0) / 3;
        const outside = list.filter((_, index) => index < start || index >= start + 3);
        const baseline =
          outside.length >= 2
            ? outside.reduce((sum, entry) => sum + entry.line.points, 0) / outside.length
            : info.anchorPpg;
        if (totalPoints < 36 || avgPoints < 12 || avgPoints < baseline + 6 || avgMinutes < 14) {
          continue;
        }
        const last = window[2];
        if (last === undefined) continue;
        candidates.push(
          makeSpark({
            kind: 'bench-heater',
            dramaScore: 53 + (avgPoints - baseline) * 1.6 + Math.max(0, 83 - info.overall) * 0.35,
            title: `${info.displayName} averaging ${String(round1(avgPoints))} PTS over 3 games`,
            summary: `${info.displayName} caught fire off the ${info.teamName} bench, averaging ${String(round1(avgPoints))} points over three games after sitting at ${String(round1(baseline))} a game. Role player, suddenly the story.`,
            player: info,
            teamId: info.teamId,
            teamName: info.teamName,
            opponentTeamId: last.opponentTeamId,
            opponentName: last.opponentName,
            games: window.map((entry) => entry.game),
            facts: {
              games: 3,
              points: totalPoints,
              pointsPerGame: round1(avgPoints),
              baselinePointsPerGame: round1(baseline),
              minutesPerGame: round1(avgMinutes),
              overallRating: info.overall,
              teamWins: window.filter((entry) => entry.won).length,
            },
          }),
        );
      }
    }

    if (isHighScorer(info) && list.length >= 4) {
      for (let start = 0; start + 4 <= list.length; start += 1) {
        const window = list.slice(start, start + 4);
        const made = window.reduce((sum, entry) => sum + entry.line.fgm, 0);
        const attempted = window.reduce((sum, entry) => sum + entry.line.fga, 0);
        if (attempted < 40) continue;
        const fgPct = made / attempted;
        const avgPoints = window.reduce((sum, entry) => sum + entry.line.points, 0) / window.length;
        const baseline = info.anchorPpg > 0 ? info.anchorPpg : seasonPpg(playerId);
        const wins = window.filter((entry) => entry.won).length;
        if (fgPct > 0.38 || avgPoints > baseline - 5 || wins > 1) continue;
        const last = window[3];
        if (last === undefined) continue;
        candidates.push(
          makeSpark({
            kind: 'slump',
            dramaScore: 62 + Math.max(0, 0.42 - fgPct) * 120 + (4 - wins) * 3.5,
            title: `${info.displayName} shooting ${String(made)}-for-${String(attempted)} over 4 games`,
            summary: `${info.displayName} is cold: ${String(made)}-for-${String(attempted)} from the field over his last four games, averaging ${String(round1(avgPoints))} points while ${info.teamName} ${wins === 0 ? 'went winless over the stretch' : `won just ${String(wins)} of them`}. The timeline has noticed.`,
            player: info,
            teamId: info.teamId,
            teamName: info.teamName,
            opponentTeamId: last.opponentTeamId,
            opponentName: last.opponentName,
            games: window.map((entry) => entry.game),
            facts: {
              games: 4,
              fieldGoalsMade: made,
              fieldGoalsAttempted: attempted,
              fieldGoalPct: round2(fgPct),
              pointsPerGame: round1(avgPoints),
              baselinePointsPerGame: round1(baseline),
              teamWins: wins,
            },
          }),
        );
      }
    }
  }

  // --- Minutes drama: a star parked on the bench during a losing stretch.
  const rosterByTeam = new Map<string, readonly RewritePlayer[]>(
    scenario.teams.map((team) => [team.teamId, team.roster]),
  );
  for (const [teamId, teamGames] of gamesByTeam) {
    if (teamGames.length < 3) continue;
    for (const player of rosterByTeam.get(teamId) ?? []) {
      const info: PlayerInfo = {
        playerId: player.playerId,
        displayName: player.displayName,
        teamId,
        teamName: teamNameOf(teamId),
        overall: overallOf(player),
        anchorPpg: player.anchors?.pointsPerGame ?? 0,
        anchorMpg: realMinutesPerGame(player),
        tier: state.coaching.tiers[player.playerId],
      };
      if (!isStarTier(info)) continue;
      // A star who never appears in any recorded box is a data-shape
      // artifact, not a minutes story; require at least one appearance.
      if (!byPlayer.has(player.playerId)) continue;
      const minutesByGame = teamGames.map((entry) => {
        const box = entry.game.homeTeamId === teamId ? entry.game.home : entry.game.away;
        const line = box.players.find((candidate) => candidate.playerId === player.playerId);
        return line === undefined ? 0 : line.seconds / 60;
      });
      for (let start = 0; start + 3 <= teamGames.length; start += 1) {
        const windowGames = teamGames.slice(start, start + 3);
        const windowMinutes = minutesByGame.slice(start, start + 3);
        const avgMinutes =
          windowMinutes.reduce((sum, value) => sum + value, 0) / windowMinutes.length;
        const wins = windowGames.filter((entry) => entry.won).length;
        // Token minutes in at least two of the three games is the story;
        // long zero-minute absences are non-selection/injury artifacts.
        const playedInWindow = windowMinutes.filter((value) => value > 0).length;
        if (avgMinutes > 16 || wins > 1 || playedInWindow < 2) continue;
        const last = windowGames[2];
        if (last === undefined) continue;
        candidates.push(
          makeSpark({
            kind: 'minutes-drama',
            dramaScore: 64 + Math.max(0, info.anchorMpg - avgMinutes) * 1.1 + (3 - wins) * 4,
            title: `${info.displayName} averaging ${String(round1(avgMinutes))} MPG over 3 games`,
            summary: `${info.displayName} averaged just ${String(round1(avgMinutes))} minutes over three games for ${teamNameOf(teamId)}, far below his ${String(round1(info.anchorMpg))} real workload, and the team won ${String(wins)} of them. Rotation questions are now unavoidable.`,
            player: info,
            teamId,
            teamName: teamNameOf(teamId),
            opponentTeamId: last.opponentTeamId,
            opponentName: last.opponentName,
            games: windowGames.map((entry) => entry.game),
            facts: {
              games: 3,
              minutesPerGame: round1(avgMinutes),
              expectedMinutesPerGame: round1(info.anchorMpg),
              teamWins: wins,
              overallRating: info.overall,
            },
          }),
        );
      }
    }
  }

  // --- Timeline divergence: win pace vs the team's real record.
  for (const team of scenario.teams) {
    const regular = (gamesByTeam.get(team.teamId) ?? []).filter(
      (entry) => entry.game.phase === 'regular',
    );
    if (regular.length < 8) continue;
    const wins = regular.filter((entry) => entry.won).length;
    const losses = regular.length - wins;
    const realTotal = team.realWins + team.realLosses;
    if (realTotal <= 0) continue;
    const paceWins = (wins / regular.length) * 82;
    const realPace = (team.realWins / realTotal) * 82;
    const delta = paceWins - realPace;
    // Small blocks are noisy: demand a bigger pace gap over fewer games.
    const minDelta = regular.length >= 40 ? 10 : regular.length >= 20 ? 14 : 20;
    if (Math.abs(delta) < minDelta) continue;
    const last = regular[regular.length - 1];
    if (last === undefined) continue;
    const over = delta > 0;
    candidates.push(
      makeSpark({
        kind: 'timeline-divergence',
        dramaScore: 55 + Math.abs(delta) * 1.2,
        title: `${team.displayName} on a ${String(Math.round(paceWins))}-win pace (${over ? '+' : ''}${String(Math.round(delta))} vs real)`,
        summary: `${team.displayName} are ${String(wins)}-${String(losses)} in the sim, a ${String(round1(paceWins))}-win pace against ${String(team.realWins)} real wins. The timeline has officially diverged${over ? ' upward' : ' downward'} over ${String(regular.length)} games.`,
        player: null,
        teamId: team.teamId,
        teamName: team.displayName,
        opponentTeamId: last.opponentTeamId,
        opponentName: last.opponentName,
        games: regular.slice(-12).map((entry) => entry.game),
        facts: {
          gamesPlayed: regular.length,
          wins,
          losses,
          winPace82: round1(paceWins),
          realWins: team.realWins,
          realLosses: team.realLosses,
          deltaWins: round1(delta),
        },
      }),
    );
  }

  // --- Chaos deck: one seeded flavor hook tied to a real scorer in the sim.
  if (options.includeChaosDeck !== false && appearances.length > 0 && state.games.length > 0) {
    const chance = Math.max(0, Math.min(1, options.chaosChance ?? 0.55));
    const rng = createRng(
      `${state.runSeed}:story-sparks-chaos:v1:${String(state.games.length)}:${String(appearances.length)}`,
    );
    if (rng.chance(chance)) {
      const topScorers = [...appearances]
        .sort(
          (left, right) =>
            right.line.points - left.line.points ||
            right.line.rebounds + right.line.assists - (left.line.rebounds + left.line.assists) ||
            (left.player.playerId < right.player.playerId ? -1 : 1),
        )
        .slice(0, 5);
      const anchor: Appearance | undefined =
        topScorers.length > 0 ? rng.pick(topScorers) : undefined;
      if (anchor !== undefined) {
        const name = anchor.player.displayName;
        const hooks: Array<{ hookKind: string; label: string; note: string }> = [
          {
            hookKind: 'viral-podcast-quote',
            label: 'viral podcast quote',
            note: `A clip of ${name} is making the podcast rounds after the ${anchor.teamName} game against ${anchor.opponentName}.`,
          },
          {
            hookKind: 'sideline-argument',
            label: 'sideline argument',
            note: `${name} and the ${anchor.teamName} bench had a heated sideline exchange during the game against ${anchor.opponentName}; cameras caught all of it.`,
          },
          {
            hookKind: 'cryptic-social-post',
            label: 'cryptic social post',
            note: `${name} posted and deleted a cryptic message right after facing ${anchor.opponentName}, and ${anchor.teamName} fans are doing the math.`,
          },
          {
            hookKind: 'equipment-incident',
            label: 'equipment incident',
            note: `${name} sent a courtside setup flying after a big possession against ${anchor.opponentName}, and the clip is everywhere.`,
          },
        ];
        const hook = hooks[rng.nextInt(0, hooks.length - 1)] ?? hooks[0];
        if (hook !== undefined) {
          candidates.push(
            makeSpark({
              kind: 'chaos-deck',
              dramaScore: 60 + rng.nextInt(0, 24),
              title: `Chaos Deck: ${hook.label} (${name})`,
              summary: `Chaos Deck roll — ${hook.note} Flavor hook only; the underlying ${String(anchor.line.points)}-point line against ${anchor.opponentName} is the factual part.`,
              player: anchor.player,
              teamId: anchor.teamId,
              teamName: anchor.teamName,
              opponentTeamId: anchor.opponentTeamId,
              opponentName: anchor.opponentName,
              games: [anchor.game],
              facts: {
                ...shootingFacts(anchor.line, anchor),
                hookKind: hook.hookKind,
                flavorNote: hook.note,
                flavorOnly: true,
              },
            }),
          );
        }
      }
    }
  }

  // --- Rank, dedupe, and cap. Deterministic tie-breaks only.
  const ranked = [...candidates].sort(
    (left, right) =>
      right.dramaScore - left.dramaScore ||
      (left.kind < right.kind ? -1 : left.kind > right.kind ? 1 : 0) ||
      (left.sparkId < right.sparkId ? -1 : left.sparkId > right.sparkId ? 1 : 0),
  );
  const seen = new Set<string>();
  const seenPlayerKind = new Set<string>();
  const perPlayer = new Map<string, number>();
  const perKind = new Map<string, number>();
  const selected: StorySpark[] = [];
  const maxSparks = Math.max(1, Math.min(5, Math.floor(options.maxSparks ?? 5) || 5));
  // Reserve 1 dedicated Rumor/Chaos slot when a chaos-deck spark fired so
  // off-court drama isn't crowded out by 45-point box scores.
  const reservedChaos =
    options.includeChaosDeck !== false && maxSparks >= 2
      ? (ranked.find((spark) => spark.kind === 'chaos-deck') ?? null)
      : null;
  const nonChaosCap = reservedChaos === null ? maxSparks : maxSparks - 1;
  for (const spark of ranked) {
    if (reservedChaos !== null && spark.sparkId === reservedChaos.sparkId) continue;
    const key = `${spark.kind}:${String(spark.playerId ?? spark.teamId)}:${spark.gameIds[0] ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // One spark per player per kind: repeated windows of the same story
    // should not crowd out a different story from the same player.
    if (spark.playerId !== null) {
      const playerKind = `${spark.playerId}:${spark.kind}`;
      if (seenPlayerKind.has(playerKind)) continue;
      seenPlayerKind.add(playerKind);
    }
    if (spark.playerId !== null) {
      const count = perPlayer.get(spark.playerId) ?? 0;
      if (count >= 2) continue;
      perPlayer.set(spark.playerId, count + 1);
    }
    // Keep the feed varied: at most two sparks of any one kind.
    const kindCount = perKind.get(spark.kind) ?? 0;
    if (kindCount >= 2) continue;
    perKind.set(spark.kind, kindCount + 1);
    selected.push(spark);
    if (selected.length >= nonChaosCap) break;
  }
  if (reservedChaos !== null) {
    selected.push(reservedChaos);
    selected.sort(
      (left, right) =>
        right.dramaScore - left.dramaScore ||
        (left.kind < right.kind ? -1 : left.kind > right.kind ? 1 : 0) ||
        (left.sparkId < right.sparkId ? -1 : left.sparkId > right.sparkId ? 1 : 0),
    );
  }
  return selected;
}

/**
 * Extract the top drama sparks from a simmed Rewrite block or season.
 * Uses every recorded game in `state.games`; pass a state after
 * `advanceRewriteRegular` for a block, or a completed run for a season.
 */
export function detectStorySparks(
  state: RewriteRunState,
  scenario: RewriteScenario,
  options: StorySparkDetectorOptions = {},
): StorySpark[] {
  return runStorySparkDetection(state, scenario, options);
}

export function buildStorySparkReport(
  state: RewriteRunState,
  scenario: RewriteScenario,
  options: StorySparkDetectorOptions = {},
): StorySparkReport {
  return {
    schemaVersion: 1,
    scenarioId: state.scenarioId,
    seasonKey: scenario.seasonKey,
    eraId: scenario.eraId,
    runSeed: state.runSeed,
    gamesScanned: state.games.length,
    slotsScanned: state.completedRegularSlots,
    sparks: detectStorySparks(state, scenario, options),
  };
}
