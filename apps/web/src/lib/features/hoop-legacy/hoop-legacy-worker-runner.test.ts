/* eslint-disable @typescript-eslint/await-thenable, @typescript-eslint/no-confusing-void-expression -- bun-types declares .rejects as void while it runs asynchronously */
import { expect, test } from 'bun:test';
import {
  FULL_COURT_HEALTH_PROFILE_VERSION,
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
  eraSimulationProfileSchema,
  fullCourtHealthProfileSetSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyScheduledFixtureSchema,
  playerIdSchema,
  positionSchema,
  seedSchema,
  seasonKeySchema,
  type FullCourtHealthProfileSet,
  type HoopLegacyGameFacts,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import type { HoopLegacyFixtureSimulationRequest } from '@hoop-rush/application/hoop-legacy';
import { hoopLegacyGameFactsFromSimulation } from '@hoop-rush/application/hoop-legacy';
import {
  createEngineContext,
  simulateHoopLegacyHealthFixture,
  simulateRecordedHoopLegacyHealthFixture,
  type HoopLegacyRecordedFixtureResult,
} from '@hoop-rush/engine';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import {
  createHoopLegacyWorkerRunner,
  type HoopLegacyWatchedFixtureResult,
} from './hoop-legacy-worker-runner.ts';
import {
  HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
  hoopLegacyWorkerMessageSchema,
  hoopLegacyWorkerRequestSchema,
  type HoopLegacyFixturePlayback,
} from './hoop-legacy-worker-protocol.ts';

const PROFILE = eraSimulationProfileSchema.parse({
  ...DEFAULT_ERA_SIM_PROFILE,
  eraId: '2020s',
  seasons: ['2025-26'],
});
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

function players(prefix: string): SimulationPlayer[] {
  return POSITIONS.map((position, index) => ({
    playerId: playerIdSchema.parse(`p-${prefix}${String(index + 1)}`),
    displayName: `${prefix} Player ${String(index + 1)}`,
    positions: [positionSchema.parse(position)],
    heightInches: 78,
    weightLbs: 220,
    ratings: { ...SIMULATION_RATINGS },
    tendencies: { ...SIMULATION_TENDENCIES },
  }));
}

function request(): HoopLegacyFixtureSimulationRequest {
  const fixture = hoopLegacyScheduledFixtureSchema.parse({
    fixtureId: 'hll-01-home-away',
    scheduleOrder: 0,
    homeFranchiseId: 'home',
    awayFranchiseId: 'away',
  });
  return {
    seasonKey: seasonKeySchema.parse('2025-26'),
    fixture,
    dayOffset: 0,
    input: {
      schemaVersion: 1,
      runSeed: seedSchema.parse('0123456789abcdef'),
      fixtureId: fixture.fixtureId,
      gameNumber: 1,
      dataVersion: 'modern-data-test-v1',
      profile: PROFILE,
      home: { teamId: 'home', displayName: 'Home', roster: players('home') },
      away: { teamId: 'away', displayName: 'Away', roster: players('away') },
    },
  };
}

function facts(): HoopLegacyGameFacts {
  const input = request();
  const lines = (roster: readonly SimulationPlayer[]) =>
    roster.map((player, index) => ({
      playerId: player.playerId,
      started: true,
      seconds: 576,
      points: index === 0 ? 32 : 17,
      rebounds: 5,
      offRebounds: 1,
      defRebounds: 4,
      assists: 4,
      steals: 1,
      blocks: 1,
      turnovers: 2,
      fouls: 2,
      fgm: 4,
      fga: 9,
      tpm: 1,
      tpa: 3,
      ftm: 2,
      fta: 2,
    }));
  const health = (teamId: string) => ({
    version: 'full-court-health-v1' as const,
    teamId,
    throughDay: input.dayOffset,
    players: {},
  });
  return hoopLegacyGameFactsSchema.parse({
    factsVersion: 2,
    fixtureId: input.fixture.fixtureId,
    scheduleOrder: 0,
    seasonKey: input.seasonKey,
    dayOffset: input.dayOffset,
    homeFranchiseId: 'home',
    awayFranchiseId: 'away',
    winnerFranchiseId: 'home',
    homePoints: 100,
    awayPoints: 90,
    overtimePeriods: 0,
    outcome: 'played',
    forfeitFranchiseIds: [],
    health: { home: health('home'), away: health('away') },
    injuries: [],
    teamStats: {
      home: { franchiseId: 'home', points: 100, possessions: 95, periods: [25, 25, 25, 25] },
      away: { franchiseId: 'away', points: 90, possessions: 94, periods: [22, 22, 23, 23] },
    },
    playerStats: {
      home: lines(input.input.home.roster),
      away: lines(input.input.away.roster),
    },
  });
}

const ENGINE_CONTEXT = createEngineContext();

function playbackOf(
  input: HoopLegacyFixtureSimulationRequest,
  simulation: HoopLegacyRecordedFixtureResult,
): HoopLegacyFixturePlayback {
  return {
    fixtureId: input.fixture.fixtureId,
    seasonKey: input.seasonKey,
    gameNumber: input.fixture.scheduleOrder + 1,
    homeFranchiseId: input.fixture.homeFranchiseId,
    awayFranchiseId: input.fixture.awayFranchiseId,
    seed: simulation.seed,
    result: simulation.result,
    tape: simulation.tape,
  };
}

class FakeWorker {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: (() => void) | null = null;
  readonly posted: unknown[] = [];
  terminated = false;

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(message: unknown): void {
    this.onmessage?.({ data: message } as MessageEvent<unknown>);
  }

  asWorker(): Worker {
    return this as unknown as Worker;
  }
}

test('accepts a valid fixture request and returns validated facts', async () => {
  const fake = new FakeWorker();
  const runner = createHoopLegacyWorkerRunner({
    createWorker: () => fake.asWorker(),
    newRequestId: () => 'hoop-legacy-request-1',
  });
  const pending = runner(request());
  expect(fake.posted).toHaveLength(1);
  expect(hoopLegacyWorkerRequestSchema.safeParse(fake.posted[0]).success).toBe(true);

  fake.emit({
    schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
    type: 'hoop-legacy-fixture-result',
    requestId: 'hoop-legacy-request-1',
    facts: facts(),
  });
  expect(await pending).toEqual(facts());
  runner.dispose();
  expect(fake.terminated).toBe(true);
});

function healthProfiles(): FullCourtHealthProfileSet {
  return fullCourtHealthProfileSetSchema.parse({
    version: FULL_COURT_HEALTH_PROFILE_VERSION,
    catalogHash: 'a'.repeat(64),
    evidenceHash: 'b'.repeat(64),
    cohorts: { 'test-cohort': { observedAppearances: 100, durationCounts: [1, 0, 0, 0] } },
    players: {},
  });
}

test('sends packaged health profiles once and reuses their key', async () => {
  const fake = new FakeWorker();
  const profiles = healthProfiles();
  const runner = createHoopLegacyWorkerRunner({
    createWorker: () => fake.asWorker(),
    newRequestId: () => `hoop-legacy-health-${String(fake.posted.length + 1)}`,
    injuryProfiles: profiles,
  });
  const first = runner(request());
  const firstRequest = hoopLegacyWorkerRequestSchema.parse(fake.posted[0]);
  expect(firstRequest.healthProfilesKey).toBeDefined();
  expect(firstRequest.injuryProfiles).toEqual(profiles);
  fake.emit({
    schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
    type: 'hoop-legacy-fixture-result',
    requestId: firstRequest.requestId,
    facts: facts(),
  });
  await first;

  const second = runner(request());
  const secondRequest = hoopLegacyWorkerRequestSchema.parse(fake.posted[1]);
  expect(secondRequest.healthProfilesKey).toBe(firstRequest.healthProfilesKey);
  expect(secondRequest.injuryProfiles).toBeUndefined();
  fake.emit({
    schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
    type: 'hoop-legacy-fixture-result',
    requestId: secondRequest.requestId,
    facts: facts(),
  });
  await second;
  runner.dispose();
});

test('rejects a malformed fixture request before it reaches the worker', () => {
  const fake = new FakeWorker();
  const runner = createHoopLegacyWorkerRunner({
    createWorker: () => fake.asWorker(),
    newRequestId: () => 'hoop-legacy-request-2',
  });
  const base = request();
  const malformed: HoopLegacyFixtureSimulationRequest = {
    ...base,
    input: {
      ...base.input,
      home: { ...base.input.home, roster: base.input.home.roster.slice(0, 4) },
    },
  };

  expect(() => runner(malformed)).toThrow();
  expect(fake.posted).toHaveLength(0);
  runner.dispose();
});

test('rejects a malformed fixture result from the worker', async () => {
  const fake = new FakeWorker();
  const runner = createHoopLegacyWorkerRunner({
    createWorker: () => fake.asWorker(),
    newRequestId: () => 'hoop-legacy-request-3',
  });
  const pending = runner(request());
  fake.emit({
    schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
    type: 'hoop-legacy-fixture-result',
    requestId: 'hoop-legacy-request-3',
    facts: { fixtureId: 'hll-01-home-away' },
  });

  await expect(pending).rejects.toThrow('unrecognised');
  expect(hoopLegacyWorkerMessageSchema.safeParse({}).success).toBe(false);
  runner.dispose();
});

test('turns a worker error message into a rejected simulation', async () => {
  const fake = new FakeWorker();
  const runner = createHoopLegacyWorkerRunner({
    createWorker: () => fake.asWorker(),
    newRequestId: () => 'hoop-legacy-request-4',
  });
  const pending = runner(request());
  fake.emit({
    schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
    type: 'hoop-legacy-error',
    requestId: 'hoop-legacy-request-4',
    code: 'simulation-failed',
    message: 'accounting failed',
  });

  await expect(pending).rejects.toThrow('simulation-failed: accounting failed');
  runner.dispose();
});

test('watches the same game the fast path records and returns its tape', async () => {
  const input = request();
  const fast = simulateHoopLegacyHealthFixture(input.input, ENGINE_CONTEXT, {
    dayOffset: input.dayOffset,
  });
  const recorded = simulateRecordedHoopLegacyHealthFixture(input.input, ENGINE_CONTEXT, {
    dayOffset: input.dayOffset,
  });
  if (recorded.kind === 'forfeit') throw new Error('Expected a played watched fixture');
  const fastFacts = hoopLegacyGameFactsFromSimulation(input, fast);
  const watchedFacts = hoopLegacyGameFactsFromSimulation(input, recorded);
  const playback = playbackOf(input, recorded);

  expect(watchedFacts).toEqual(fastFacts);
  expect(recorded.tape.length).toBeGreaterThan(0);

  const fake = new FakeWorker();
  const runner = createHoopLegacyWorkerRunner({
    createWorker: () => fake.asWorker(),
    newRequestId: () => 'hoop-legacy-watch-1',
  });
  const pending: Promise<HoopLegacyWatchedFixtureResult> = runner.simulateWatchedFixture(input);
  expect(fake.posted).toHaveLength(1);
  expect(fake.posted[0]).toMatchObject({
    type: 'hoop-legacy-simulate-watched-fixture',
    requestId: 'hoop-legacy-watch-1',
  });
  expect(hoopLegacyWorkerRequestSchema.safeParse(fake.posted[0]).success).toBe(true);

  fake.emit({
    schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
    type: 'hoop-legacy-watched-fixture-result',
    requestId: 'hoop-legacy-watch-1',
    facts: watchedFacts,
    playback,
  });
  const result = await pending;
  expect(result.facts).toEqual(fastFacts);
  expect(result.playback).toEqual(playback);
  expect(result.playback).toMatchObject({
    fixtureId: input.fixture.fixtureId,
    seasonKey: input.seasonKey,
    gameNumber: 1,
    homeFranchiseId: 'home',
    awayFranchiseId: 'away',
    seed: recorded.seed,
  });
  expect(hoopLegacyWorkerMessageSchema.safeParse({}).success).toBe(false);
  runner.dispose();
});

test('carries the controlled athlete and team plan through the wire request', () => {
  const base = request();
  const controlled = base.input.home.roster[0];
  if (controlled === undefined) throw new Error('fixture is missing its controlled athlete');
  const activePlayerIds = base.input.home.roster.map((player) => player.playerId);
  const input = {
    ...base,
    input: {
      ...base.input,
      home: {
        ...base.input.home,
        activePlayerIds,
        rotation: { minuteTargets: Object.fromEntries(activePlayerIds.map((id) => [id, 40])) },
        controlledAthlete: {
          playerId: controlled.playerId,
          approach: 'scoring-load' as const,
          role: { assignment: 'starter' as const, minutesPerGame: 32 },
        },
      },
    },
  };

  const message = {
    schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
    type: 'hoop-legacy-simulate-watched-fixture' as const,
    requestId: 'hoop-legacy-plan-1',
    seasonKey: base.seasonKey,
    fixture: base.fixture,
    input: input.input,
    dayOffset: base.dayOffset,
  };
  const parsed = hoopLegacyWorkerRequestSchema.safeParse(message);
  expect(parsed.success).toBe(true);
  if (!parsed.success || parsed.data.type !== 'hoop-legacy-simulate-watched-fixture') {
    throw new Error('expected a watched fixture request');
  }
  expect(parsed.data.input.home.controlledAthlete?.role.minutesPerGame).toBe(32);

  const invalid = {
    ...message,
    input: {
      ...message.input,
      home: {
        ...message.input.home,
        controlledAthlete: {
          ...message.input.home.controlledAthlete,
          approach: 'volume',
        },
      },
    },
  };
  expect(hoopLegacyWorkerRequestSchema.safeParse(invalid).success).toBe(false);
});

test('rejects watched facts that disagree with the recorded playback', () => {
  const input = request();
  const recorded = simulateRecordedHoopLegacyHealthFixture(input.input, ENGINE_CONTEXT, {
    dayOffset: input.dayOffset,
  });
  if (recorded.kind === 'forfeit') throw new Error('Expected a played watched fixture');
  const watchedFacts = hoopLegacyGameFactsFromSimulation(input, recorded);
  const message = {
    schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
    type: 'hoop-legacy-watched-fixture-result',
    requestId: 'hoop-legacy-watch-2',
    facts: { ...watchedFacts, fixtureId: 'another-fixture' },
    playback: playbackOf(input, recorded),
  };

  expect(hoopLegacyWorkerMessageSchema.safeParse(message).success).toBe(false);
  expect(hoopLegacyWorkerMessageSchema.safeParse({ ...message, facts: watchedFacts }).success).toBe(
    true,
  );
});

test('accepts, parses, and simulates a 4-foot-11 wire player through the worker boundary', async () => {
  const base = request();
  const shortest = base.input.home.roster[0];
  if (shortest === undefined) throw new Error('fixture is missing its first home player');
  const input = {
    ...base,
    input: {
      ...base.input,
      home: {
        ...base.input.home,
        roster: [
          { ...shortest, heightInches: 59, weightLbs: 145 },
          ...base.input.home.roster.slice(1),
        ],
      },
    },
  };

  const fake = new FakeWorker();
  const runner = createHoopLegacyWorkerRunner({
    createWorker: () => fake.asWorker(),
    newRequestId: () => 'hoop-legacy-shortest-1',
  });
  const pending = runner(input);
  expect(fake.posted).toHaveLength(1);

  const parsed = hoopLegacyWorkerRequestSchema.safeParse(fake.posted[0]);
  expect(parsed.success).toBe(true);
  if (!parsed.success || parsed.data.type !== 'hoop-legacy-simulate-fixture') {
    throw new Error('expected a fixture request');
  }
  expect(parsed.data.input.home.roster[0]?.heightInches).toBe(59);

  // The wire-validated input also runs on the real engine path and keeps the frame.
  const simulation = simulateHoopLegacyHealthFixture(parsed.data.input, ENGINE_CONTEXT, {
    dayOffset: parsed.data.dayOffset,
  });
  const facts = hoopLegacyGameFactsFromSimulation(
    {
      seasonKey: parsed.data.seasonKey,
      fixture: parsed.data.fixture,
      input: parsed.data.input,
      dayOffset: parsed.data.dayOffset,
    },
    simulation,
  );
  expect(facts.playerStats.home.some((line) => line.playerId === shortest.playerId)).toBe(true);

  fake.emit({
    schemaVersion: HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
    type: 'hoop-legacy-fixture-result',
    requestId: 'hoop-legacy-shortest-1',
    facts,
  });
  expect(await pending).toEqual(facts);
  runner.dispose();
});
