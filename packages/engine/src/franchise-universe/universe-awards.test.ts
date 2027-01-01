import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  universeSeasonArchiveSchema,
  universeStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type UniversePlayer,
  type UniversePlayerSeasonStats,
  type UniverseState,
  type Seed,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../sim/kernel.ts';
import {
  advanceUniverseRegular,
  archiveUniverseSeason,
  buildUniverseAwardsView,
  buildUniverseSeasonArchive,
  createUniverseBaseState,
  createSyntheticUniversePlayer,
  ensureUniverseAwardsLocks,
  lockUniverseFinalsMvp,
  seasonKeyForYear,
  type UniverseInitialTeam,
} from './index.ts';
import { formatStatLine } from './phases/game-sim.ts';
import { advanceUniverseNextSeason } from './phases/next-season.ts';
import { simulateUniverseGame } from './phases/game-sim.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const TEAM_COUNT = 6;
const ROSTER_SIZE = 8;
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-awards-test:${label}`));
}

function buildLeague(options: { seasonYear?: number } = {}): UniverseState {
  const seasonYear = options.seasonYear ?? 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams: UniverseInitialTeam[] = Array.from({ length: TEAM_COUNT }, (_, teamIndex) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(teamIndex)}`),
    displayName: `Team ${String(teamIndex)}`,
    abbreviation: `T${String(teamIndex)}`,
    conference: teamIndex < TEAM_COUNT / 2 ? 'east' : 'west',
  }));
  const players: UniversePlayer[] = [];
  for (const [teamIndex, team] of teams.entries()) {
    for (let playerIndex = 0; playerIndex < ROSTER_SIZE; playerIndex += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(playerIndex)}`);
      const primary = POSITIONS[playerIndex % POSITIONS.length] ?? 'SF';
      players.push(
        createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `Team ${String(teamIndex)} Player ${String(playerIndex)}`,
          teamId: team.teamId,
          age: 24 + (playerIndex % 6),
          primaryPosition: primary,
          playablePositions: [primary],
          overall: 68 + ((teamIndex * 3 + playerIndex) % 16),
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 4_000_000,
            yearsRemaining: 2,
            optionType: 'none',
            rookieScale: false,
            birdRights: true,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createUniverseBaseState({
    runId: 'hot-seat-awards-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    teams,
    players,
  });
}

function playerOf(state: UniverseState, slot: string): UniversePlayer {
  const player = state.players.find((entry) => entry.playerId === slot);
  if (player === undefined) throw new Error(`missing player ${slot}`);
  return player;
}

interface StatOptions {
  readonly games?: number;
  readonly starts?: number;
  readonly ppg?: number;
  readonly rpg?: number;
  readonly apg?: number;
  readonly spg?: number;
  readonly bpg?: number;
  readonly mpg?: number;
}

function statLineFor(player: UniversePlayer, options: StatOptions = {}): UniversePlayerSeasonStats {
  const games = options.games ?? 82;
  const starts = options.starts ?? games;
  const ppg = options.ppg ?? 12;
  const rpg = options.rpg ?? 4;
  const apg = options.apg ?? 3;
  const spg = options.spg ?? 1;
  const bpg = options.bpg ?? 0.5;
  const mpg = options.mpg ?? 32;
  const points = Math.round(ppg * games);
  const rebounds = Math.round(rpg * games);
  const assists = Math.round(apg * games);
  return {
    playerId: player.playerId,
    teamId: player.teamId,
    gamesPlayed: games,
    starts,
    seconds: Math.round(mpg * 60 * games),
    points,
    rebounds,
    offRebounds: Math.round(rebounds * 0.25),
    assists,
    steals: Math.round(spg * games),
    blocks: Math.round(bpg * games),
    turnovers: games * 2,
    fouls: games * 2,
    fgm: Math.round(points * 0.4),
    fga: Math.round(points * 0.9),
    tpm: 0,
    tpa: 0,
    ftm: Math.round(points * 0.15),
    fta: Math.round(points * 0.2),
  };
}

function setPlayerStats(state: UniverseState, player: UniversePlayer, options: StatOptions = {}): void {
  const row = statLineFor(player, options);
  const index = state.season.playerStats.findIndex((entry) => entry.playerId === player.playerId);
  if (index >= 0) state.season.playerStats[index] = row;
  else state.season.playerStats.push(row);
}

function anchorsFor(ppg: number, rpg: number, apg: number, options: { readonly games?: number; readonly mpg?: number } = {}) {
  return {
    gamesPlayed: options.games ?? 82,
    minutesPerGame: options.mpg ?? 32,
    pointsPerGame: ppg,
    reboundsPerGame: rpg,
    offensiveReboundsPerGame: rpg * 0.25,
    defensiveReboundsPerGame: rpg * 0.75,
    assistsPerGame: apg,
    stealsPerGame: 1,
    blocksPerGame: 0.5,
    turnoversPerGame: 2,
    fieldGoalPct: 0.47,
    threePointPct: 0.35,
    freeThrowPct: 0.8,
    threePointAttemptRate: 0.3,
    freeThrowAttemptRate: 0.25,
  };
}

function fillsDefaultStats(state: UniverseState): void {
  state.season.playerStats = state.players.map((player) =>
    statLineFor(player, {
      ppg: 8 + (Number(player.playerId.slice(-1)) % 5),
      rpg: 3 + (Number(player.playerId.slice(-1)) % 3),
      apg: 2 + (Number(player.playerId.slice(-1)) % 3),
    }),
  );
}

describe('hot seat awards engine', () => {
  test('live races expose top-five candidates with Sixth Man bench>starts and honest MIP baseline', () => {
    const state = buildLeague();
    fillsDefaultStats(state);
    const mvp = playerOf(state, 'player-team-00-0');
    const defender = playerOf(state, 'player-team-01-3');
    const rookie = playerOf(state, 'player-team-04-5');
    rookie.isRookie = true;
    const starter = playerOf(state, 'player-team-02-0');
    const equalStarts = playerOf(state, 'player-team-02-1');
    const bench = playerOf(state, 'player-team-03-2');
    const boundaryBench = playerOf(state, 'player-team-03-3');
    setPlayerStats(state, mvp, { ppg: 31, rpg: 8, apg: 7, spg: 1.5, bpg: 1 });
    setPlayerStats(state, defender, { ppg: 12, rpg: 12, apg: 2, spg: 3.2, bpg: 2.8 });
    setPlayerStats(state, rookie, { ppg: 27, rpg: 5, apg: 4 });
    setPlayerStats(state, starter, { ppg: 25, starts: 82 });
    setPlayerStats(state, equalStarts, { ppg: 28, starts: 41 });
    setPlayerStats(state, bench, { ppg: 24, starts: 0 });
    setPlayerStats(state, boundaryBench, { ppg: 26, starts: 40 });

    const view = buildUniverseAwardsView(state);
    expect(view.regularFinal).toBe(false);
    expect(view.allStarsFinal).toBe(false);
    expect(view.winners).toEqual([]);
    expect(view.races.map((race) => race.awardId)).toEqual(['mvp', 'dpoy', 'rookie-of-the-year', 'most-improved', 'sixth-man']);
    for (const race of view.races) {
      expect(race.candidates.length).toBeLessThanOrEqual(5);
      for (const candidate of race.candidates) {
        expect(candidate.statLine).toContain('PPG');
        expect(candidate.awardId).toBe(race.awardId);
        expect(candidate.title).toBe(race.title);
      }
    }
    const mvpRace = view.races.find((race) => race.awardId === 'mvp');
    expect(mvpRace?.candidates[0]?.playerId).toBe(mvp.playerId);
    const dpoyRace = view.races.find((race) => race.awardId === 'dpoy');
    expect(dpoyRace?.candidates[0]?.playerId).toBe(defender.playerId);
    const rookieRace = view.races.find((race) => race.awardId === 'rookie-of-the-year');
    expect(rookieRace?.candidates.map((candidate) => candidate.playerId)).toEqual([rookie.playerId]);
    const sixthRace = view.races.find((race) => race.awardId === 'sixth-man');
    const sixthIds = sixthRace?.candidates.map((candidate) => candidate.playerId) ?? [];
    // boundaryBench starts 40 of 82 (49%) — a fill-in starter, not a sixth
    // man, so the true bench player (0 starts) takes the race.
    expect(sixthIds).toEqual([bench.playerId]);
    expect(sixthIds).not.toContain(boundaryBench.playerId);
    expect(sixthIds).not.toContain(starter.playerId);
    expect(sixthIds).not.toContain(equalStarts.playerId);
    const mipRace = view.races.find((race) => race.awardId === 'most-improved');
    expect(mipRace?.candidates).toEqual([]);
    expect(mipRace?.reason).toContain('baseline');
  });

  test('sixth man voting requires a bench role: few starts and starter-lite minutes', () => {
    const state = buildLeague();
    fillsDefaultStats(state);
    // High-minute near-starter: barely starts, but 37 MPG at 26 PPG must not win a bench award.
    const heavyMinutes = playerOf(state, 'player-team-05-0');
    setPlayerStats(state, heavyMinutes, { ppg: 26, starts: 5, mpg: 37 });
    // Sparkplug cameo: elite per-48 scoring in 12 MPG is not a sixth-man workload.
    const sparkplug = playerOf(state, 'player-team-05-1');
    setPlayerStats(state, sparkplug, { ppg: 13, starts: 0, mpg: 12 });
    // The real thing: never starts, 28 MPG, 20 PPG off the bench.
    const trueSixth = playerOf(state, 'player-team-05-2');
    setPlayerStats(state, trueSixth, { ppg: 20, starts: 0, mpg: 28 });
    // Efficient but smaller role: 24 MPG at 18 PPG — eligible, trails the bigger bench role.
    const efficientBench = playerOf(state, 'player-team-05-3');
    setPlayerStats(state, efficientBench, { ppg: 18, starts: 3, mpg: 24 });
    // Part-time starter: starts half his games.
    const partTimeStarter = playerOf(state, 'player-team-05-4');
    setPlayerStats(state, partTimeStarter, { ppg: 24, starts: 41, mpg: 30 });

    const view = buildUniverseAwardsView(state);
    const sixthIds = view.races.find((race) => race.awardId === 'sixth-man')?.candidates.map((candidate) => candidate.playerId) ?? [];
    expect(sixthIds[0]).toBe(trueSixth.playerId);
    expect(sixthIds).toContain(efficientBench.playerId);
    expect(sixthIds).not.toContain(heavyMinutes.playerId);
    expect(sixthIds).not.toContain(sparkplug.playerId);
    expect(sixthIds).not.toContain(partTimeStarter.playerId);
  });

  test('voter jitter flips near-tied MVP races across seeds, deterministically per seed', () => {
    const winners = new Set<string>();
    for (let index = 0; index < 24; index += 1) {
      const state = buildLeague();
      state.runSeed = testSeed(`voter-jitter:${String(index)}`);
      fillsDefaultStats(state);
      const alpha = playerOf(state, 'player-team-00-0');
      const beta = playerOf(state, 'player-team-01-0');
      setPlayerStats(state, alpha, { ppg: 28, rpg: 7, apg: 6, spg: 1.2, bpg: 0.8 });
      setPlayerStats(state, beta, { ppg: 28.3, rpg: 7, apg: 6, spg: 1.2, bpg: 0.8 });
      const first = buildUniverseAwardsView(state).races.find((race) => race.awardId === 'mvp');
      const second = buildUniverseAwardsView(state).races.find((race) => race.awardId === 'mvp');
      expect(second?.candidates[0]?.playerId).toBe(first?.candidates[0]?.playerId);
      winners.add(first?.candidates[0]?.playerId ?? '');
    }
    expect(winners.size).toBeGreaterThan(1);
  });

  test('locks All-Star starters and reserves around midseason and freezes the snapshot', () => {
    const state = buildLeague();
    fillsDefaultStats(state);
    state.season.completedRegularSlots = 40;
    ensureUniverseAwardsLocks(state);
    expect(state.season.allStarTeams).toBeUndefined();
    expect(buildUniverseAwardsView(state).allStarsFinal).toBe(false);

    state.season.completedRegularSlots = 41;
    ensureUniverseAwardsLocks(state);
    expect(state.season.allStarTeams).toHaveLength(4);
    const view = buildUniverseAwardsView(state);
    expect(view.regularFinal).toBe(false);
    expect(view.allStarsFinal).toBe(true);
    const allStar = new Map(view.teams.filter((team) => team.id.includes('all-star')).map((team) => [team.id, team]));
    expect(allStar.get('all-star-east-starters')?.players).toHaveLength(5);
    expect(allStar.get('all-star-east-reserves')?.players).toHaveLength(7);
    expect(allStar.get('all-star-west-starters')?.players).toHaveLength(5);
    expect(allStar.get('all-star-west-reserves')?.players).toHaveLength(7);
    const selectedIds = [...allStar.values()].flatMap((team) => team.players.map((player) => player.playerId));
    expect(new Set(selectedIds).size).toBe(selectedIds.length);
    expect(selectedIds).toHaveLength(24);
    const teamsById = new Map(state.teams.map((team) => [team.teamId, team]));
    const playersById = new Map(state.players.map((player) => [player.playerId, player]));
    for (const [teamId, team] of allStar) {
      const conference = teamId.includes('east') ? 'east' : 'west';
      for (const player of team.players) {
        expect(teamsById.get(player.teamId)?.conference).toBe(conference);
        expect(player.displayName).toBe(player.playerId === null ? null : (playersById.get(player.playerId)?.displayName ?? null));
      }
    }
    const starterGroups = ['G', 'G', 'F', 'F', 'C'] as const;
    for (const conference of ['east', 'west'] as const) {
      const starters = allStar.get(`all-star-${conference}-starters`)?.players ?? [];
      starters.forEach((winner, index) => {
        const positions = winner.playerId === null ? [] : (playersById.get(winner.playerId)?.positions.playable ?? []);
        const group = starterGroups[index];
        if (group === 'G') expect(positions.some((position) => position === 'PG' || position === 'SG')).toBe(true);
        if (group === 'F') expect(positions.some((position) => position === 'SF' || position === 'PF')).toBe(true);
        if (group === 'C') expect(positions.includes('C')).toBe(true);
      });
    }

    const firstStarter = allStar.get('all-star-east-starters')?.players[0];
    if (firstStarter === undefined || firstStarter.playerId === null) throw new Error('missing starter');
    const snapshot = { ...firstStarter };
    const player = playerOf(state, firstStarter.playerId);
    const otherTeam = state.teams.find((team) => team.teamId !== player.teamId);
    if (otherTeam === undefined) throw new Error('missing other team');
    player.teamId = otherTeam.teamId;
    player.displayName = 'Renamed After Lock';
    const afterMoves = buildUniverseAwardsView(state);
    const frozen = afterMoves.teams.find((team) => team.id === 'all-star-east-starters')?.players[0];
    expect(frozen).toEqual(snapshot);
  });

  test('midseason lifecycle locks All-Star selections at slot 41', () => {
    const state = buildLeague();
    state.season.completedRegularSlots = 40;
    advanceUniverseRegular(state, 2, DEFAULT_ERA_SIM_PROFILE, createEngineContext());
    expect(state.season.completedRegularSlots).toBe(42);
    expect(state.season.allStarTeams).toBeDefined();
    expect(buildUniverseAwardsView(state).allStarsFinal).toBe(true);
    expect(buildUniverseAwardsView(state).regularFinal).toBe(false);
  });

  test('regular honor teams lock at 82, avoid duplicate players, survive roster moves, archive once, and reload', () => {
    const state = buildLeague();
    for (const [index, player] of state.players.entries()) {
      player.isRookie = index % ROSTER_SIZE <= 4;
      state.season.playerStats.push(
        statLineFor(player, {
          starts: index % ROSTER_SIZE <= 4 ? 82 : 0,
          ppg: 10 + (index % 11),
          rpg: 4 + (index % 5),
          apg: 3 + (index % 4),
          spg: 0.8 + (index % 3) * 0.3,
          bpg: 0.4 + (index % 4) * 0.3,
        }),
      );
    }
    state.season.completedRegularSlots = 82;
    state.phase = 'playoffs';
    state.playoffs = { totalRounds: 2, series: [], championTeamId: null, userFinish: null };
    ensureUniverseAwardsLocks(state);
    const view = buildUniverseAwardsView(state);
    expect(view.regularFinal).toBe(true);
    expect(view.allStarsFinal).toBe(true);
    expect(view.races).toHaveLength(5);
    expect(view.winners.map((winner) => winner.awardId)).toEqual(['mvp', 'dpoy', 'rookie-of-the-year', 'sixth-man']);
    const teamIds = view.teams.map((team) => team.id);
    expect(teamIds).toEqual([
      'all-nba-first',
      'all-nba-second',
      'all-nba-third',
      'all-defense-first',
      'all-defense-second',
      'all-rookie-first',
      'all-rookie-second',
      'all-star-east-starters',
      'all-star-east-reserves',
      'all-star-west-starters',
      'all-star-west-reserves',
    ]);
    const byId = new Map(view.teams.map((team) => [team.id, team]));
    const allNbaIds = ['all-nba-first', 'all-nba-second', 'all-nba-third'].flatMap(
      (id) => byId.get(id)?.players.map((player) => player.playerId) ?? [],
    );
    expect(allNbaIds).toHaveLength(15);
    expect(new Set(allNbaIds).size).toBe(15);
    const allDefenseIds = ['all-defense-first', 'all-defense-second'].flatMap(
      (id) => byId.get(id)?.players.map((player) => player.playerId) ?? [],
    );
    expect(allDefenseIds).toHaveLength(10);
    expect(new Set(allDefenseIds).size).toBe(10);
    const allRookieIds = ['all-rookie-first', 'all-rookie-second']
      .flatMap((id) => byId.get(id)?.players.map((player) => player.playerId) ?? [])
      .filter((id): id is NonNullable<typeof id> => id !== null);
    expect(allRookieIds).toHaveLength(10);
    expect(new Set(allRookieIds).size).toBe(10);
    for (const id of allRookieIds) {
      expect(playerOf(state, id).isRookie).toBe(true);
    }

    const archive = archiveUniverseSeason(state);
    expect(state.history).toHaveLength(1);
    expect(archive.awards).toEqual(view.winners);
    expect(archive.honorTeams).toEqual(view.teams);
    expect(() => universeSeasonArchiveSchema.parse(archive)).not.toThrow();

    const firstWinner = view.winners[0];
    if (firstWinner === undefined || firstWinner.playerId === null) throw new Error('missing winner');
    const winnerPlayer = playerOf(state, firstWinner.playerId);
    const destination = state.teams.find((team) => team.teamId !== winnerPlayer.teamId);
    if (destination === undefined) throw new Error('missing destination');
    winnerPlayer.teamId = destination.teamId;
    winnerPlayer.displayName = 'Traded After Awards';
    const afterMove = buildUniverseAwardsView(state);
    expect(afterMove.races).toEqual(view.races);
    expect(afterMove.teams).toEqual(view.teams);
    expect(afterMove.winners).toEqual(view.winners);
    const rebuilt = buildUniverseSeasonArchive(state);
    expect(rebuilt.awards).toEqual(view.winners);
    expect(rebuilt.honorTeams).toEqual(view.teams);
    expect(archiveUniverseSeason(state)).toBe(archive);
    expect(state.history).toHaveLength(1);

    const reloaded = universeStateSchema.parse(JSON.parse(JSON.stringify(state)) as unknown);
    expect(reloaded).toEqual(state);
    const legacyState = JSON.parse(JSON.stringify(state)) as { season: Record<string, unknown>; history: Array<Record<string, unknown>> };
    const removedSeasonKeys = new Set([
      'regularPlayerStats',
      'priorRegularStats',
      'allStarTeams',
      'regularAwards',
      'finalsPlayerStats',
      'finalsMvp',
    ]);
    legacyState.season = Object.fromEntries(Object.entries(legacyState.season).filter(([key]) => !removedSeasonKeys.has(key)));
    for (const entry of legacyState.history) delete entry['honorTeams'];
    const parsedLegacy = universeStateSchema.parse(legacyState);
    expect(parsedLegacy.season.regularAwards).toBeUndefined();
    expect(parsedLegacy.history[0]?.honorTeams).toBeUndefined();
    expect(() => universeSeasonArchiveSchema.parse(parsedLegacy.history[0])).not.toThrow();
    const legacyView = buildUniverseAwardsView(parsedLegacy);
    expect(legacyView.races).toHaveLength(5);
    expect(legacyView.regularFinal).toBe(true);
  });

  test('MIP uses reliable prior regular-season performance with Year 1 anchors fallback and honest no baseline', () => {
    const noBaseline = buildLeague();
    fillsDefaultStats(noBaseline);
    const noBaselineImprover = playerOf(noBaseline, 'player-team-00-0');
    setPlayerStats(noBaseline, noBaselineImprover, { ppg: 26, rpg: 6, apg: 4 });
    noBaseline.season.completedRegularSlots = 82;
    ensureUniverseAwardsLocks(noBaseline);
    const noBaselineView = buildUniverseAwardsView(noBaseline);
    const emptyMip = noBaselineView.races.find((race) => race.awardId === 'most-improved');
    expect(emptyMip?.candidates).toEqual([]);
    expect(emptyMip?.reason).toContain('No reliable prior-season baseline');
    expect(noBaselineView.winners.some((winner) => winner.awardId === 'most-improved')).toBe(false);

    const anchorsState = buildLeague();
    fillsDefaultStats(anchorsState);
    const improver = playerOf(anchorsState, 'player-team-00-0');
    const steadyStar = playerOf(anchorsState, 'player-team-00-1');
    const decliner = playerOf(anchorsState, 'player-team-01-0');
    const rookie = playerOf(anchorsState, 'player-team-02-0');
    const anchorless = playerOf(anchorsState, 'player-team-03-0');
    const unreliable = playerOf(anchorsState, 'player-team-04-0');
    improver.anchors = anchorsFor(12, 4, 3, { mpg: 28 });
    steadyStar.anchors = anchorsFor(29, 7, 6);
    decliner.anchors = anchorsFor(20, 5, 4);
    rookie.isRookie = true;
    rookie.anchors = anchorsFor(8, 3, 2);
    unreliable.anchors = anchorsFor(5, 2, 1, { games: 19 });
    setPlayerStats(anchorsState, improver, { ppg: 25, rpg: 6, apg: 5, mpg: 34 });
    setPlayerStats(anchorsState, steadyStar, { ppg: 30, rpg: 7, apg: 6 });
    setPlayerStats(anchorsState, decliner, { ppg: 15, rpg: 4, apg: 3 });
    setPlayerStats(anchorsState, rookie, { ppg: 27, rpg: 6, apg: 5 });
    setPlayerStats(anchorsState, anchorless, { ppg: 35, rpg: 8, apg: 7 });
    setPlayerStats(anchorsState, unreliable, { ppg: 31, rpg: 7, apg: 6 });
    const liveView = buildUniverseAwardsView(anchorsState);
    const liveMip = liveView.races.find((race) => race.awardId === 'most-improved');
    expect(liveMip?.candidates[0]?.playerId).toBe(improver.playerId);
    expect(liveMip?.candidates.map((candidate) => candidate.playerId)).not.toContain(anchorless.playerId);
    expect(liveMip?.candidates.map((candidate) => candidate.playerId)).not.toContain(unreliable.playerId);
    expect(liveMip?.candidates.map((candidate) => candidate.playerId)).not.toContain(rookie.playerId);
    anchorsState.season.completedRegularSlots = 82;
    ensureUniverseAwardsLocks(anchorsState);
    const locked = buildUniverseAwardsView(anchorsState);
    const mipWinner = locked.winners.find((winner) => winner.awardId === 'most-improved');
    expect(mipWinner?.playerId).toBe(improver.playerId);
    expect(mipWinner?.title).toBe('Most Improved Player');

    const priorState = buildLeague({ seasonYear: 2027 });
    priorState.header.startedSeasonYear = 2026;
    fillsDefaultStats(priorState);
    const priorImprover = playerOf(priorState, 'player-team-00-0');
    const priorFresh = playerOf(priorState, 'player-team-00-1');
    const anchorOnly = playerOf(priorState, 'player-team-00-2');
    priorState.season.priorRegularStats = [
      statLineFor(priorImprover, { ppg: 8, rpg: 3, apg: 2, mpg: 30 }),
      statLineFor(priorFresh, { ppg: 20, rpg: 6, apg: 5 }),
    ];
    setPlayerStats(priorState, priorImprover, { ppg: 20, rpg: 5, apg: 4, mpg: 33 });
    setPlayerStats(priorState, priorFresh, { ppg: 21, rpg: 6, apg: 5 });
    anchorOnly.anchors = anchorsFor(5, 2, 1);
    setPlayerStats(priorState, anchorOnly, { ppg: 30, rpg: 7, apg: 6 });
    priorState.season.completedRegularSlots = 82;
    ensureUniverseAwardsLocks(priorState);
    const priorView = buildUniverseAwardsView(priorState);
    const priorMip = priorView.races.find((race) => race.awardId === 'most-improved');
    expect(priorMip?.candidates[0]?.playerId).toBe(priorImprover.playerId);
    expect(priorMip?.candidates.map((candidate) => candidate.playerId)).not.toContain(anchorOnly.playerId);
    const archived = archiveUniverseSeason(priorState);
    expect(archived.awards.find((winner) => winner.awardId === 'most-improved')?.playerId).toBe(priorImprover.playerId);
  });

  test('Finals MVP uses actual Finals stats for an AI champion without retaining AI boxes and never bleeds into regular honors', () => {
    const state = buildLeague();
    fillsDefaultStats(state);
    const regularStar = playerOf(state, 'player-team-00-0');
    setPlayerStats(state, regularStar, { ppg: 40, rpg: 12, apg: 10 });
    state.season.completedRegularSlots = 82;
    ensureUniverseAwardsLocks(state);
    const before = buildUniverseAwardsView(state);
    const regularStatsBefore = structuredClone(state.season.regularPlayerStats);
    const home = state.teams.find((team) => team.teamId !== state.userTeamId);
    const away = state.teams.find((team) => team.teamId !== state.userTeamId && team.teamId !== home?.teamId);
    if (home === undefined || away === undefined) throw new Error('missing finals teams');
    state.phase = 'playoffs';
    state.playoffs = { totalRounds: 4, series: [], championTeamId: null, userFinish: null };
    const simulated = simulateUniverseGame(
      state,
      {
        gameId: 'finals-ai-game-1',
        phase: 'playoff',
        slot: 0,
        round: 4,
        seriesId: 'r4-f0',
        gameOrdinal: 1,
        dayOffset: 260,
        homeTeamId: home.teamId,
        awayTeamId: away.teamId,
      },
      DEFAULT_ERA_SIM_PROFILE,
      createEngineContext(),
    );
    expect(simulated.summary.boxScore).toBeUndefined();
    expect(state.season.finalsPlayerStats).toBeDefined();
    expect(state.season.finalsPlayerStats?.length ?? 0).toBeGreaterThan(0);
    const finalsPointsByTeam = new Map<string, number>();
    for (const row of state.season.finalsPlayerStats ?? []) {
      finalsPointsByTeam.set(row.teamId, (finalsPointsByTeam.get(row.teamId) ?? 0) + row.points);
    }
    expect(finalsPointsByTeam.get(home.teamId)).toBe(simulated.summary.homePoints);
    expect(finalsPointsByTeam.get(away.teamId)).toBe(simulated.summary.awayPoints);
    expect(state.season.regularPlayerStats).toEqual(regularStatsBefore);
    expect(JSON.stringify(state.season.regularPlayerStats)).not.toContain('finals');

    const championId = simulated.summary.homePoints > simulated.summary.awayPoints ? home.teamId : away.teamId;
    state.playoffs = { ...state.playoffs, championTeamId: championId };
    lockUniverseFinalsMvp(state);
    const finalsMvp = state.season.finalsMvp;
    if (finalsMvp === undefined || finalsMvp.playerId === null) throw new Error('missing finals mvp');
    expect(finalsMvp.awardId).toBe('finals-mvp');
    expect(finalsMvp.title).toBe('Finals MVP');
    expect(finalsMvp.teamId).toBe(championId);
    expect(playerOf(state, finalsMvp.playerId).teamId).toBe(championId);
    const finalsRow = state.season.finalsPlayerStats?.find((row) => row.playerId === finalsMvp.playerId);
    if (finalsRow === undefined) throw new Error('missing finals row');
    expect(finalsMvp.statLine).toBe(formatStatLine(finalsRow));

    const after = buildUniverseAwardsView(state);
    expect(after.races).toEqual(before.races);
    expect(after.teams).toEqual(before.teams);
    expect(after.winners.filter((winner) => winner.awardId !== 'finals-mvp')).toEqual(before.winners);
    expect(after.winners.filter((winner) => winner.awardId === 'finals-mvp')).toHaveLength(1);
    const archive = buildUniverseSeasonArchive(state);
    expect(archive.awards.filter((winner) => winner.awardId === 'finals-mvp')).toEqual([finalsMvp]);
    expect(archive.honorTeams).toEqual(after.teams);
  });

  test('carries regular-season stats into next season for MIP after the archive roll', () => {
    const state = buildLeague();
    fillsDefaultStats(state);
    const improver = playerOf(state, 'player-team-00-0');
    setPlayerStats(state, improver, { ppg: 18, rpg: 5, apg: 4 });
    state.season.completedRegularSlots = 82;
    ensureUniverseAwardsLocks(state);
    archiveUniverseSeason(state);
    state.phase = 'next-season-setup';
    const advanced = advanceUniverseNextSeason(state);
    expect(advanced.completed).toBe(false);
    expect(state.seasonYear).toBe(2027);
    expect(state.season.regularAwards).toBeUndefined();
    expect(state.season.priorRegularStats?.some((row) => row.playerId === improver.playerId)).toBe(true);
    const nextImprover = playerOf(state, improver.playerId);
    setPlayerStats(state, nextImprover, { ppg: 27, rpg: 6, apg: 5 });
    const view = buildUniverseAwardsView(state);
    const mip = view.races.find((race) => race.awardId === 'most-improved');
    expect(mip?.candidates[0]?.playerId).toBe(improver.playerId);
    expect(mip?.candidates[0]?.statLine).toContain('27.0 PPG');
    expect(() => universeStateSchema.parse(state)).not.toThrow();
  });
});
