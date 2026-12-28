import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import {
  HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_PLAYOFF_GAME_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  eraSimulationProfileSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyPlayoffGameFactsSchema,
  idSchema,
  parseModernRoster,
  seedSchema,
  type HoopLegacyCareer,
  type HoopLegacyGameFacts,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  createHoopLegacyUniverse,
  openHoopLegacySeasonStatLine,
  startHoopLegacyCareer,
} from '@hoop-rush/application/hoop-legacy';
import { hoopLegacyStandardPresetBuild, nextHoopLegacySeasonKey } from '@hoop-rush/engine';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';

const UNIVERSE_ID = idSchema.parse('legacy-stat-line-stints');
const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';

afterEach(restoreIndexedDb);

function installTestEnvironment(): void {
  resetIndexedDb();
  Dexie.dependencies.indexedDB = globalThis.indexedDB;
  Dexie.dependencies.IDBKeyRange = globalThis.IDBKeyRange;
}

function line(playerId: string, points: number, started: boolean) {
  return {
    playerId,
    started,
    seconds: started ? 1200 : 0,
    points,
    rebounds: 1,
    offRebounds: 0,
    defRebounds: 1,
    assists: 1,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    fgm: Math.floor(points / 2),
    fga: Math.floor(points / 2),
    tpm: 0,
    tpa: 0,
    ftm: points % 2,
    fta: points % 2,
  };
}

/** A schema-valid box that credits the athlete on the scheduled home side. */
function boxOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly scheduleOrder: number;
  readonly playerId: string;
  readonly points: number;
}): HoopLegacyGameFacts {
  const fixture = input.universe.fixtures[input.scheduleOrder];
  if (fixture === undefined) throw new Error('Missing scheduled fixture');
  const side = (franchiseId: string, points: number, athlete: boolean) => [
    line(athlete ? input.playerId : `${franchiseId}-filler-0`, points, true),
    ...[1, 2, 3, 4].map((index) => line(`${franchiseId}-filler-${String(index)}`, 0, false)),
  ];
  const healthSide = (franchiseId: string) => ({
    version: 'full-court-health-v1' as const,
    teamId: franchiseId,
    throughDay: input.scheduleOrder,
    players: {},
  });
  return hoopLegacyGameFactsSchema.parse({
    factsVersion: HOOP_LEGACY_GAME_FACTS_SCHEMA_VERSION,
    fixtureId: fixture.fixtureId,
    scheduleOrder: input.scheduleOrder,
    seasonKey: input.universe.seasonKey,
    dayOffset: input.scheduleOrder,
    homeFranchiseId: fixture.homeFranchiseId,
    awayFranchiseId: fixture.awayFranchiseId,
    winnerFranchiseId: fixture.homeFranchiseId,
    homePoints: input.points,
    awayPoints: 4,
    overtimePeriods: 0,
    outcome: 'played',
    forfeitFranchiseIds: [],
    health: {
      home: healthSide(fixture.homeFranchiseId),
      away: healthSide(fixture.awayFranchiseId),
    },
    injuries: [],
    teamStats: {
      home: {
        franchiseId: fixture.homeFranchiseId,
        points: input.points,
        possessions: 60,
        periods: [input.points, 0, 0, 0],
      },
      away: {
        franchiseId: fixture.awayFranchiseId,
        points: 4,
        possessions: 60,
        periods: [4, 0, 0, 0],
      },
    },
    playerStats: {
      home: side(fixture.homeFranchiseId, input.points, true),
      away: side(fixture.awayFranchiseId, 4, false),
    },
  });
}

test('folds an earlier game for one team into the line after the athlete moves teams', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-stat-line-stints'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const roster = parseModernRoster(
      await Bun.file(new URL('../../../../static/data/modern-roster.json', import.meta.url)).json(),
    );
    const profile = eraSimulationProfileSchema.parse(
      await Bun.file(new URL('../../../../static/data/era-sim/2020s.json', import.meta.url)).json(),
    );
    const created = await createHoopLegacyUniverse(
      {
        universeId: UNIVERSE_ID,
        universeKind: 'standard',
        seed: SEED,
        roster,
        profile,
        createdAtIso: CREATED_AT,
      },
      { repository },
    );
    const careerEntry = await startHoopLegacyCareer(
      {
        universeId: UNIVERSE_ID,
        expectedRevision: 0,
        commandId: 'stat-line-career',
        build: hoopLegacyStandardPresetBuild({ displayName: 'Stat Line Rookie' }),
        startedAtIso: CREATED_AT,
      },
      { repository },
    );
    if (careerEntry.kind !== 'committed') throw new Error('Expected a committed career');
    const universe = careerEntry.universe;
    const signed = universe.career?.placement?.franchiseId;
    const playerId = universe.career?.controlledPlayerId;
    if (signed === undefined || playerId === undefined) {
      throw new Error('Expected a drafted controlled athlete');
    }

    // One game the athlete played for a former team (team A) at home, and a
    // later game their current team (team B) hosts the same opponent. Both
    // boxes are credited to the athlete, which is what a same-season roster
    // move leaves saved. Pick a deterministic pair from the whole schedule so
    // the test does not depend on the athlete's first home game having a
    // qualifying earlier game.
    let earlierHome: HoopLegacyUniverse['fixtures'][number] | undefined;
    let laterHome: HoopLegacyUniverse['fixtures'][number] | undefined;
    for (const fixture of created.universe.fixtures) {
      if (fixture.homeFranchiseId !== signed) continue;
      const earlier = created.universe.fixtures.find(
        (candidate) =>
          candidate.scheduleOrder < fixture.scheduleOrder &&
          candidate.awayFranchiseId === fixture.awayFranchiseId &&
          candidate.homeFranchiseId !== signed,
      );
      if (earlier !== undefined) {
        earlierHome = earlier;
        laterHome = fixture;
        break;
      }
    }
    if (earlierHome === undefined || laterHome === undefined) {
      throw new Error('Expected an earlier former-team home game');
    }

    const earlierBox = boxOf({
      universe: created.universe,
      scheduleOrder: earlierHome.scheduleOrder,
      playerId,
      points: 18,
    });
    const laterBox = boxOf({
      universe: created.universe,
      scheduleOrder: laterHome.scheduleOrder,
      playerId,
      points: 22,
    });
    expect(earlierBox.homeFranchiseId).toBe(earlierHome.homeFranchiseId);
    expect(earlierBox.homeFranchiseId).not.toBe(signed);
    expect(laterBox.homeFranchiseId).toBe(signed);

    // Save the two boxes with the career still placed on the current team, which
    // is the state a same-season roster move leaves: the earlier box is credited
    // to a different franchise than the current placement.
    const movedUniverse: HoopLegacyUniverse = {
      ...universe,
      revision: laterHome.scheduleOrder + 1,
      nextFixtureIndex: laterHome.scheduleOrder + 1,
      career: { ...(universe.career as HoopLegacyCareer) },
    };

    await db.transaction('rw', db.hoopLegacyGameFacts, db.hoopLegacyUniverses, async () => {
      for (const facts of [earlierBox, laterBox]) {
        await db.hoopLegacyGameFacts.put({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: UNIVERSE_ID,
          seasonKey: facts.seasonKey,
          fixtureId: facts.fixtureId,
          scheduleOrder: facts.scheduleOrder,
          facts,
        });
      }
      await db.hoopLegacyUniverses.put({
        saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
        universeId: UNIVERSE_ID,
        universe: movedUniverse,
      });
    });

    const dependencies = {
      repository,
      simulateSeasonBatch: () => Promise.reject(new Error('not used')),
      simulatePlayoffFixture: () => Promise.reject(new Error('not used')),
    };
    const statLine = await openHoopLegacySeasonStatLine({ universeId: UNIVERSE_ID }, dependencies);
    if (statLine === null) throw new Error('Expected a stat line');
    expect(statLine.playerId).toBe(playerId);
    expect(statLine.franchiseId).toBe(signed);
    expect(statLine.regularSeason.gamesPlayed).toBe(2);
    expect(statLine.regularSeason.points).toBe(40);
    expect(statLine.playoffs.gamesPlayed).toBe(0);
    expect(statLine.totals.gamesPlayed).toBe(2);

    // A cold reopen reads the same line from the saved boxes, not transients.
    db.close();
    const reopenedDb = new HoopRushDatabase(db.name);
    await reopenedDb.open();
    const reopened = createHoopLegacyUniverseRepository(reopenedDb);
    const reloaded = await openHoopLegacySeasonStatLine(
      { universeId: UNIVERSE_ID },
      {
        repository: reopened,
        simulateSeasonBatch: () => Promise.reject(new Error('not used')),
        simulatePlayoffFixture: () => Promise.reject(new Error('not used')),
      },
    );
    expect(reloaded?.regularSeason.gamesPlayed).toBe(2);
    expect(reloaded?.regularSeason.points).toBe(40);

    // A playoff box for the current team splits off the regular-season line,
    // and a later season's box does not leak into the new season's line.
    const opponentTeam = universe.pinnedRoster.franchises.find(
      (franchise) => franchise.franchiseId !== signed,
    )?.franchiseId;
    if (opponentTeam === undefined) throw new Error('Expected a playoff opponent');
    const playoffBox = hoopLegacyPlayoffGameFactsSchema.parse({
      factsVersion: HOOP_LEGACY_PLAYOFF_GAME_FACTS_SCHEMA_VERSION,
      gameId: 'hl-playoff-stat-line',
      seasonKey: universe.seasonKey,
      round: 1,
      seriesSlot: 0,
      gameOrdinal: 1,
      homeFranchiseId: signed,
      awayFranchiseId: opponentTeam,
      winnerFranchiseId: signed,
      homePoints: 9,
      awayPoints: 4,
      overtimePeriods: 0,
      dayOffset: laterHome.scheduleOrder + 1,
      outcome: 'played',
      forfeitFranchiseIds: [],
      health: {
        home: {
          version: 'full-court-health-v1',
          teamId: signed,
          throughDay: laterHome.scheduleOrder + 1,
          players: {},
        },
        away: {
          version: 'full-court-health-v1',
          teamId: opponentTeam,
          throughDay: laterHome.scheduleOrder + 1,
          players: {},
        },
      },
      injuries: [],
      teamStats: {
        home: {
          franchiseId: signed,
          points: 9,
          possessions: 60,
          periods: [9, 0, 0, 0],
        },
        away: {
          franchiseId: opponentTeam,
          points: 4,
          possessions: 60,
          periods: [4, 0, 0, 0],
        },
      },
      playerStats: {
        home: [
          line(playerId, 9, true),
          ...[1, 2, 3, 4].map((index) => line(`${signed}-playoff-${String(index)}`, 0, false)),
        ],
        away: [
          line(`${opponentTeam}-playoff-0`, 4, true),
          ...[1, 2, 3, 4].map((index) =>
            line(`${opponentTeam}-playoff-${String(index)}`, 0, false),
          ),
        ],
      },
      approach: null,
    });
    await reopenedDb.hoopLegacyPlayoffGames.put({
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
      universeId: UNIVERSE_ID,
      seasonKey: playoffBox.seasonKey,
      gameId: playoffBox.gameId,
      facts: playoffBox,
    });
    const withPlayoffs = await openHoopLegacySeasonStatLine(
      { universeId: UNIVERSE_ID },
      {
        repository: reopened,
        simulateSeasonBatch: () => Promise.reject(new Error('not used')),
        simulatePlayoffFixture: () => Promise.reject(new Error('not used')),
      },
    );
    expect(withPlayoffs?.regularSeason.gamesPlayed).toBe(2);
    expect(withPlayoffs?.regularSeason.points).toBe(40);
    expect(withPlayoffs?.playoffs.gamesPlayed).toBe(1);
    expect(withPlayoffs?.playoffs.points).toBe(9);

    // The next season starts at zero even though both earlier seasons' boxes
    // stay in the save.
    const nextSeasonKey = nextHoopLegacySeasonKey(movedUniverse.seasonKey);
    await reopenedDb.hoopLegacyUniverses.put({
      saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
      universeId: UNIVERSE_ID,
      universe: {
        ...movedUniverse,
        seasonKey: nextSeasonKey,
        seasonNumber: 2,
        revision: 0,
        nextFixtureIndex: 0,
        fixtures: movedUniverse.fixtures,
      },
    });
    const nextSeason = await openHoopLegacySeasonStatLine(
      { universeId: UNIVERSE_ID },
      {
        repository: reopened,
        simulateSeasonBatch: () => Promise.reject(new Error('not used')),
        simulatePlayoffFixture: () => Promise.reject(new Error('not used')),
      },
    );
    expect(nextSeason?.seasonKey).toBe(nextSeasonKey);
    expect(nextSeason?.regularSeason.gamesPlayed).toBe(0);
    expect(nextSeason?.playoffs.gamesPlayed).toBe(0);
    reopenedDb.close();
  } finally {
    await db.delete();
  }
}, 60_000);

test('reads the new season when a rollover lands between the opener and its facts', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hoop-legacy-stat-line-rollover'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const roster = parseModernRoster(
      await Bun.file(new URL('../../../../static/data/modern-roster.json', import.meta.url)).json(),
    );
    const profile = eraSimulationProfileSchema.parse(
      await Bun.file(new URL('../../../../static/data/era-sim/2020s.json', import.meta.url)).json(),
    );
    const created = await createHoopLegacyUniverse(
      {
        universeId: UNIVERSE_ID,
        universeKind: 'standard',
        seed: SEED,
        roster,
        profile,
        createdAtIso: CREATED_AT,
      },
      { repository },
    );
    const careerEntry = await startHoopLegacyCareer(
      {
        universeId: UNIVERSE_ID,
        expectedRevision: 0,
        commandId: 'stat-line-rollover-career',
        build: hoopLegacyStandardPresetBuild({ displayName: 'Rollover Rookie' }),
        startedAtIso: CREATED_AT,
      },
      { repository },
    );
    if (careerEntry.kind !== 'committed') throw new Error('Expected a committed career');
    const universe = careerEntry.universe;
    const playerId = universe.career?.controlledPlayerId;
    if (playerId === undefined) throw new Error('Expected a drafted controlled athlete');

    // One committed box for the season that is about to end.
    const box = boxOf({ universe: created.universe, scheduleOrder: 0, playerId, points: 12 });
    await db.transaction('rw', db.hoopLegacyGameFacts, db.hoopLegacyUniverses, async () => {
      await db.hoopLegacyGameFacts.put({
        saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
        universeId: UNIVERSE_ID,
        seasonKey: box.seasonKey,
        fixtureId: box.fixtureId,
        scheduleOrder: box.scheduleOrder,
        facts: box,
      });
      await db.hoopLegacyUniverses.put({
        saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
        universeId: UNIVERSE_ID,
        universe: { ...universe, revision: universe.revision + 1, nextFixtureIndex: 1 },
      });
    });

    // Another tab completes the offseason after the opener's first read, the
    // same window the reported failure leaves: the opener holds the former
    // season while the fact read sees the new one.
    const nextSeasonKey = nextHoopLegacySeasonKey(universe.seasonKey);
    let rolledOver = false;
    const racing = Object.create(repository) as typeof repository;
    racing.open = async (universeId: string) => {
      const snapshot = await repository.open(universeId);
      if (snapshot !== null && !rolledOver) {
        rolledOver = true;
        await db.hoopLegacyUniverses.put({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: UNIVERSE_ID,
          universe: {
            ...snapshot,
            seasonKey: nextSeasonKey,
            seasonNumber: 2,
            revision: 0,
            nextFixtureIndex: 0,
            fixtures: snapshot.fixtures,
          },
        });
      }
      return snapshot;
    };

    const statLine = await openHoopLegacySeasonStatLine(
      { universeId: UNIVERSE_ID },
      {
        repository: racing,
        simulateSeasonBatch: () => Promise.reject(new Error('not used')),
        simulatePlayoffFixture: () => Promise.reject(new Error('not used')),
      },
    );
    expect(rolledOver).toBe(true);
    // The former season's box is still saved, but the line reports the season
    // the facts were read against rather than faulting or showing old totals.
    expect(await db.hoopLegacyGameFacts.count()).toBe(1);
    expect(statLine?.seasonKey).toBe(nextSeasonKey);
    expect(statLine?.regularSeason.gamesPlayed).toBe(0);
    expect(statLine?.regularSeason.points).toBe(0);
    expect(statLine?.playoffs.gamesPlayed).toBe(0);
  } finally {
    await db.delete();
  }
}, 60_000);
