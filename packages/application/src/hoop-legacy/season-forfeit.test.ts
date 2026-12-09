import { expect, test } from 'bun:test';
import {
  FULL_COURT_HEALTH_VERSION,
  capRushSeriesWins,
  eraSimulationProfileSchema,
  hoopLegacyPlayoffGameFactsSchema,
  hoopLegacySeasonCheckpointSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import {
  assertHoopLegacyPlayoffGameFactAccounted,
  hoopLegacyFutureGameDays,
  hoopLegacyRegularSeasonDayOffset,
  hoopLegacyStandings,
} from '@hoop-rush/engine';
import {
  advanceHoopLegacySeason,
  createHoopLegacyUniverse,
  hoopLegacyInitialSeasonCheckpoint,
  hoopLegacyLeagueFieldOf,
  hoopLegacyLiveRosterPlayers,
  openHoopLegacySeason,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository, createSeasonSimulators } from './season-test-support.ts';

const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const COMMITTED_AT = '2026-11-28T14:00:00.000Z';

async function loadPackagedRoster(): Promise<ModernRoster> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/modern-roster.json', import.meta.url),
  );
  return parseModernRoster(await file.json());
}

async function loadPackagedProfile(): Promise<EraSimulationProfile> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/era-sim/2020s.json', import.meta.url),
  );
  return eraSimulationProfileSchema.parse(await file.json());
}

test('records a short-handed fixture as an explicit forfeit without player boxes', async () => {
  const [packaged, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const roster: ModernRoster = {
    ...packaged,
    franchises: packaged.franchises.map((franchise) => {
      const chosen: (typeof franchise.players)[number][] = [];
      for (const position of ['PG', 'SG', 'SF', 'PF', 'C'] as const) {
        const player = franchise.players.find(
          (candidate) =>
            !chosen.includes(candidate) && candidate.positions.playable.includes(position),
        );
        if (player !== undefined) chosen.push(player);
      }
      for (const player of franchise.players) {
        if (chosen.length >= 5) break;
        if (!chosen.includes(player)) chosen.push(player);
      }
      return { ...franchise, players: chosen.slice(0, 5) };
    }),
  };
  const universeId = 'legacy-season-forfeit';
  const repository = new MemoryHoopLegacySeasonRepository();
  const snapshot = await createHoopLegacyUniverse(
    {
      universeId,
      universeKind: 'standard',
      seed: SEED,
      roster,
      profile,
      createdAtIso: CREATED_AT,
    },
    { repository },
  );
  const created = snapshot.universe;
  // The health snapshot must precede the fixture day while the two unavailable
  // players (back on day 10) still leave the home team short-handed.
  let fixture: (typeof created.fixtures)[number] | undefined;
  let fixtureIndex = -1;
  let fixtureDayOffset = -1;
  for (let index = 5; index < created.fixtures.length; index += 1) {
    const candidate = created.fixtures[index];
    if (candidate === undefined) continue;
    const day = hoopLegacyFutureGameDays(created.fixtures, candidate.homeFranchiseId, index - 1)[0];
    if (day === undefined) continue;
    const dayOffset = hoopLegacyRegularSeasonDayOffset(created.seasonNumber ?? 1, day);
    if (dayOffset > 4 && dayOffset < 10) {
      fixture = candidate;
      fixtureIndex = index;
      fixtureDayOffset = dayOffset;
      break;
    }
  }
  if (fixture === undefined) throw new Error('missing forfeit fixture');
  const shortRoster = hoopLegacyLiveRosterPlayers(created, fixture.homeFranchiseId);
  const unavailable = shortRoster.slice(0, 2);
  const health = {
    version: FULL_COURT_HEALTH_VERSION,
    teamId: fixture.homeFranchiseId,
    throughDay: fixtureDayOffset - 1,
    players: Object.fromEntries(
      unavailable.map((player) => [player.playerId, { loadBasisPoints: 0, availableFromDay: 10 }]),
    ),
  };
  const initial = hoopLegacyInitialSeasonCheckpoint(created, CREATED_AT);
  repository.universe = { ...created, revision: fixtureIndex, nextFixtureIndex: fixtureIndex };
  repository.season = hoopLegacySeasonCheckpointSchema.parse({
    ...initial,
    health: { [fixture.homeFranchiseId]: health },
  });
  const dependencies = { repository, ...createSeasonSimulators() };
  const season = await openHoopLegacySeason({ universeId }, dependencies);
  if (season === null) throw new Error('missing season');

  const outcome = await advanceHoopLegacySeason(
    {
      universeId,
      expectedRevision: season.universe.revision,
      expectedFixtureIndex: season.universe.nextFixtureIndex,
      commandId: 'legacy-forfeit-1',
      maxFixtures: 1,
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  if (outcome.kind !== 'committed') throw new Error('expected a committed forfeit');
  const facts = repository.facts.get(fixture.fixtureId);
  if (facts === undefined) throw new Error('missing forfeit facts');
  expect(facts.outcome).toBe('forfeit');
  expect(facts.forfeitFranchiseIds).toEqual([fixture.homeFranchiseId]);
  expect(facts.winnerFranchiseId).toBe(fixture.awayFranchiseId);
  expect(facts.playerStats.home).toEqual([]);
  expect(facts.playerStats.away).toEqual([]);
  expect(facts.homePoints + facts.awayPoints).toBe(2);
  const firstUnavailable = unavailable[0];
  if (firstUnavailable === undefined) throw new Error('missing unavailable player');
  expect(facts.health.home.players[firstUnavailable.playerId]?.availableFromDay).toBe(10);

  const standings = hoopLegacyStandings(hoopLegacyLeagueFieldOf(roster), [facts]);
  const winner = [...standings.west, ...standings.east].find(
    (row) => row.teamId === fixture.awayFranchiseId,
  );
  const loser = [...standings.west, ...standings.east].find(
    (row) => row.teamId === fixture.homeFranchiseId,
  );
  expect(winner?.wins).toBe(1);
  expect(loser?.losses).toBe(1);

  const playoffForfeit = hoopLegacyPlayoffGameFactsSchema.parse({
    factsVersion: 2,
    gameId: 'hlpg-forfeit-1',
    seasonKey: created.seasonKey,
    round: 1,
    seriesSlot: 0,
    gameOrdinal: 1,
    homeFranchiseId: fixture.homeFranchiseId,
    awayFranchiseId: fixture.awayFranchiseId,
    winnerFranchiseId: fixture.awayFranchiseId,
    homePoints: 0,
    awayPoints: 2,
    overtimePeriods: 0,
    dayOffset: 1_230,
    outcome: 'forfeit',
    forfeitFranchiseIds: [fixture.homeFranchiseId],
    health: {
      home: { ...facts.health.home, throughDay: 1_230 },
      away: { ...facts.health.away, throughDay: 1_230 },
    },
    injuries: [],
    teamStats: {
      home: {
        franchiseId: fixture.homeFranchiseId,
        points: 0,
        possessions: 0,
        periods: [0, 0, 0, 0],
      },
      away: {
        franchiseId: fixture.awayFranchiseId,
        points: 2,
        possessions: 0,
        periods: [2, 0, 0, 0],
      },
    },
    playerStats: { home: [], away: [] },
    approach: null,
  });
  const playoffFact = {
    gameId: playoffForfeit.gameId,
    seasonKey: playoffForfeit.seasonKey,
    round: playoffForfeit.round,
    seriesSlot: playoffForfeit.seriesSlot,
    gameOrdinal: playoffForfeit.gameOrdinal,
    homeTeamId: playoffForfeit.homeFranchiseId,
    awayTeamId: playoffForfeit.awayFranchiseId,
    homePoints: playoffForfeit.homePoints,
    awayPoints: playoffForfeit.awayPoints,
    winnerTeamId: playoffForfeit.winnerFranchiseId,
    overtimePeriods: playoffForfeit.overtimePeriods,
    teamStats: playoffForfeit.teamStats,
    playerStats: playoffForfeit.playerStats,
  };
  expect(assertHoopLegacyPlayoffGameFactAccounted(playoffFact)).toEqual(playoffFact);
  expect(
    capRushSeriesWins(
      {
        highTeamId: fixture.homeFranchiseId,
        lowTeamId: fixture.awayFranchiseId,
        games: [playoffFact],
      },
      fixture.awayFranchiseId,
    ),
  ).toBe(1);
});
