/* eslint-disable @typescript-eslint/await-thenable, @typescript-eslint/no-confusing-void-expression -- bun-types declares .rejects as void while it runs asynchronously */
import { expect, test } from 'bun:test';
import {
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
  eraSimulationProfileSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyScheduledFixtureSchema,
  playerIdSchema,
  positionSchema,
  seedSchema,
  seasonKeySchema,
  type HoopLegacyGameFacts,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import type { HoopLegacyFixtureSimulationRequest } from '@hoop-rush/application/hoop-legacy';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createHoopLegacyWorkerRunner } from './hoop-legacy-worker-runner.ts';
import {
  HOOP_LEGACY_WORKER_WIRE_SCHEMA_VERSION,
  hoopLegacyWorkerMessageSchema,
  hoopLegacyWorkerRequestSchema,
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
  return hoopLegacyGameFactsSchema.parse({
    factsVersion: 1,
    fixtureId: input.fixture.fixtureId,
    scheduleOrder: 0,
    seasonKey: input.seasonKey,
    homeFranchiseId: 'home',
    awayFranchiseId: 'away',
    winnerFranchiseId: 'home',
    homePoints: 100,
    awayPoints: 90,
    overtimePeriods: 0,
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
