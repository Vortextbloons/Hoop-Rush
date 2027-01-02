import { describe, expect, test } from 'bun:test';
import {
  UNIVERSE_WORKER_WIRE_SCHEMA_VERSION,
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  universeWorkerRequestSchema,
  type UniverseState,
  type UniverseWorkerRequest,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate } from '@hoop-rush/test-fixtures';
import { FranchiseWorkerCore } from './franchise-worker-core.ts';
import { FranchiseWorkerTransport, type UniverseWorkerLike } from './franchise-transport.ts';
import { listenForWorkerRequests } from '../workers/franchise-worker-protocol.ts';

const CATALOG_URL = 'https://example.test/catalog.json';
const MANIFEST_URL = 'https://example.test/manifest.json';
const SEASON_KEY = '2026-27';

function makePlayer(input: { name: string; teamId: string; index: number; overall: number }) {
  const base = buildSeasonDraftCandidate({ franchiseId: input.teamId, eraId: '2020s', index: input.index });
  const playerId = playerIdSchema.parse(`p-fixture-${input.teamId}-${String(input.index)}`);
  const overall = input.overall;
  return {
    ...base,
    playerId,
    playerVersionId: playerVersionId(playerId, input.teamId, '2020s', SEASON_KEY),
    franchiseId: franchiseIdSchema.parse(input.teamId),
    seasonKey: seasonKeySchema.parse(SEASON_KEY),
    displayName: input.name,
    summaryRatings: { overallRating: overall, offenseRating: overall, defenseRating: overall },
    age: 25,
    draftYear: 2020,
    draftPick: null,
    isRookie: false,
    contractYearsRemaining: 2,
    contractOption: 'none',
  };
}

function fixtureCatalogBytes(): ArrayBuffer {
  const teams: readonly [string, string, 'east' | 'west'][] = [
    ['celtics', 'BOS', 'east'],
    ['lakers', 'LAL', 'west'],
  ];
  const catalog = {
    schemaVersion: 1,
    catalogVersion: 'franchise-worker-test-v1',
    seasons: [
      {
        seasonKey: SEASON_KEY,
        seasonYear: 2026,
        teams: teams.map(([teamId, abbreviation, conference]) => ({
          teamId,
          displayName: `${abbreviation} Club`,
          abbreviation,
          conference,
          roster: Array.from({ length: 12 }, (_, index) =>
            makePlayer({ name: `${abbreviation} Player ${String(index + 1)}`, teamId, index, overall: 66 + (index % 10) }),
          ),
        })),
      },
    ],
  };
  return new TextEncoder().encode(JSON.stringify(catalog)).buffer as ArrayBuffer;
}

function makeCore(fetchBytes?: (url: string) => Promise<ArrayBuffer>): FranchiseWorkerCore {
  return new FranchiseWorkerCore({ fetchBytes: fetchBytes ?? (async () => fixtureCatalogBytes()) });
}

function wireRequest(fields: Record<string, unknown>): UniverseWorkerRequest {
  return universeWorkerRequestSchema.parse({
    schemaVersion: UNIVERSE_WORKER_WIRE_SCHEMA_VERSION,
    catalogUrl: CATALOG_URL,
    manifestUrl: MANIFEST_URL,
    ...fields,
  }) as UniverseWorkerRequest;
}

/** In-memory worker bridging the transport to a real core instance. */
class FakeWorker implements UniverseWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;

  constructor(private readonly core: FranchiseWorkerCore) {}

  postMessage(message: unknown): void {
    const parsed = universeWorkerRequestSchema.safeParse(message);
    if (!parsed.success) {
      this.onmessage?.({ data: { garbage: true } } as MessageEvent<unknown>);
      return;
    }
    void this.core.handle(parsed.data).then((response) => {
      if (response !== null) this.onmessage?.({ data: response } as MessageEvent<unknown>);
    });
  }

  terminate(): void {
    this.terminated = true;
  }
}

function makeTransport(core: FranchiseWorkerCore): FranchiseWorkerTransport {
  let counter = 0;
  return new FranchiseWorkerTransport({
    createWorker: () => new FakeWorker(core),
    catalogUrl: CATALOG_URL,
    manifestUrl: MANIFEST_URL,
    newRequestId: () => `test-req-${String(++counter)}`,
  });
}

describe('franchise worker wire validation', () => {
  test('request schema rejects unknown request types', () => {
    const parsed = universeWorkerRequestSchema.safeParse({
      schemaVersion: UNIVERSE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-1',
      catalogUrl: CATALOG_URL,
      manifestUrl: MANIFEST_URL,
      type: 'bogus-request',
    });
    expect(parsed.success).toBe(false);
  });

  test('protocol listener routes valid requests and flags invalid ones', () => {
    const scope = globalThis as { onmessage?: unknown };
    const previous = scope.onmessage;
    const received: string[] = [];
    let invalidCount = 0;
    try {
      listenForWorkerRequests<UniverseWorkerRequest>(
        universeWorkerRequestSchema,
        (request) => received.push(request.type),
        () => {
          invalidCount += 1;
        },
      );
      const handler = scope.onmessage as (event: MessageEvent<unknown>) => void;
      expect(typeof handler).toBe('function');
      handler({ data: { type: 'bogus-request' } } as MessageEvent<unknown>);
      expect(invalidCount).toBe(1);
      expect(received).toEqual([]);
      handler({ data: wireRequest({ requestId: 'req-2', type: 'hot-seat-starting-seasons-query' }) } as MessageEvent<unknown>);
      expect(received).toEqual(['hot-seat-starting-seasons-query']);
    } finally {
      scope.onmessage = previous;
    }
  });
});

describe('FranchiseWorkerCore', () => {
  test('starting seasons come from the injected catalog', async () => {
    const core = makeCore();
    const message = await core.handle(wireRequest({ requestId: 'req-seasons', type: 'hot-seat-starting-seasons-query' }));
    expect(message?.type).toBe('hot-seat-starting-seasons');
    if (message?.type !== 'hot-seat-starting-seasons') throw new Error('unexpected response');
    expect(message.requestId).toBe('req-seasons');
    expect(message.seasons).toHaveLength(1);
    expect(String(message.seasons[0]?.seasonKey)).toBe(SEASON_KEY);
    expect(message.seasons[0]?.teams.map((team) => team.name)).toEqual(['BOS Club', 'LAL Club']);
  });

  test('draft players are sorted by overall with salary previews', async () => {
    const core = makeCore();
    const message = await core.handle(wireRequest({ requestId: 'req-draft', type: 'hot-seat-draft-players-query', seasonKey: SEASON_KEY }));
    expect(message?.type).toBe('hot-seat-draft-players');
    if (message?.type !== 'hot-seat-draft-players') throw new Error('unexpected response');
    expect(message.players).toHaveLength(24);
    const overalls = message.players.map((player) => player.overall);
    expect(overalls).toEqual([...overalls].sort((a, b) => b - a));
    expect(message.players.every((player) => typeof player.salaryDollars === 'number')).toBe(true);
  });

  test('draft players for an unknown season return an empty pool', async () => {
    const core = makeCore();
    const message = await core.handle(
      wireRequest({ requestId: 'req-draft-empty', type: 'hot-seat-draft-players-query', seasonKey: '1999-00' }),
    );
    expect(message?.type).toBe('hot-seat-draft-players');
    if (message?.type !== 'hot-seat-draft-players') throw new Error('unexpected response');
    expect(message.players).toEqual([]);
  });

  test('state-bound query without a resolvable state returns an error envelope', async () => {
    const core = makeCore();
    const message = await core.handle(
      wireRequest({ requestId: 'req-standings', type: 'hot-seat-standings-query', stateToken: 'missing-token' }),
    );
    expect(message?.type).toBe('hot-seat-error');
    if (message?.type !== 'hot-seat-error') throw new Error('unexpected response');
    expect(message.code).toBe('invalid-query');
    expect(message.requestId).toBe('req-standings');
  });

  test('cancel before execution returns a cancelled error envelope', async () => {
    const gate: { release: (() => void) | null } = { release: null };
    const core = makeCore(
      () =>
        new Promise<ArrayBuffer>((resolve) => {
          gate.release = () => resolve(fixtureCatalogBytes());
        }),
    );
    const pending = core.handle(wireRequest({ requestId: 'req-cancel', type: 'hot-seat-starting-seasons-query' }));
    core.cancel('req-cancel');
    gate.release?.();
    const message = await pending;
    expect(message?.type).toBe('hot-seat-error');
    if (message?.type !== 'hot-seat-error') throw new Error('unexpected response');
    expect(message.code).toBe('cancelled');
  });
});

describe('FranchiseWorkerTransport', () => {
  test('listStartingSeasons round-trips through the fake worker/core', async () => {
    const transport = makeTransport(makeCore());
    const seasons = await transport.listStartingSeasons();
    expect(seasons).toHaveLength(1);
    expect(String(seasons[0]?.seasonKey)).toBe(SEASON_KEY);
    transport.dispose();
  });

  test('query with a stale expectedRevision is refused locally', async () => {
    const transport = makeTransport(makeCore());
    const state = { revision: 3 } as UniverseState;
    await expect(transport.query('standings', state, undefined, { expectedRevision: 9 })).rejects.toThrow(/stale/);
    transport.dispose();
  });

  test('cancel rejects the pending request', async () => {
    const silentWorker: UniverseWorkerLike = { onmessage: null, onerror: null, postMessage: () => undefined, terminate: () => undefined };
    let counter = 0;
    const transport = new FranchiseWorkerTransport({
      createWorker: () => silentWorker,
      catalogUrl: CATALOG_URL,
      manifestUrl: MANIFEST_URL,
      newRequestId: () => `test-req-${String(++counter)}`,
    });
    const pending = transport.listStartingSeasons();
    transport.cancel('test-req-1');
    await expect(pending).rejects.toThrow(/cancelled/);
    transport.dispose();
  });

  test('abort signal rejects the pending request', async () => {
    const silentWorker: UniverseWorkerLike = { onmessage: null, onerror: null, postMessage: () => undefined, terminate: () => undefined };
    const transport = new FranchiseWorkerTransport({
      createWorker: () => silentWorker,
      catalogUrl: CATALOG_URL,
      manifestUrl: MANIFEST_URL,
      newRequestId: () => 'test-req-abort',
    });
    const controller = new AbortController();
    const pending = transport.listStartingSeasons({ signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow(/cancelled/);
    transport.dispose();
  });

  test('dispose rejects pending requests and later calls', async () => {
    const silentWorker: UniverseWorkerLike = { onmessage: null, onerror: null, postMessage: () => undefined, terminate: () => undefined };
    const transport = new FranchiseWorkerTransport({
      createWorker: () => silentWorker,
      catalogUrl: CATALOG_URL,
      manifestUrl: MANIFEST_URL,
      newRequestId: () => 'test-req-dispose',
    });
    const pending = transport.listStartingSeasons();
    transport.dispose();
    await expect(pending).rejects.toThrow(/disposed/);
    await expect(transport.listStartingSeasons()).rejects.toThrow(/disposed/);
  });

  test('an unrecognised worker response rejects pending requests', async () => {
    const garbageWorker: UniverseWorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage() {
        queueMicrotask(() => this.onmessage?.({ data: { nope: true } } as MessageEvent<unknown>));
      },
      terminate: () => undefined,
    };
    const transport = new FranchiseWorkerTransport({
      createWorker: () => garbageWorker,
      catalogUrl: CATALOG_URL,
      manifestUrl: MANIFEST_URL,
      newRequestId: () => 'test-req-garbage',
    });
    await expect(transport.listStartingSeasons()).rejects.toThrow(/unrecognised/);
    transport.dispose();
  });
});
