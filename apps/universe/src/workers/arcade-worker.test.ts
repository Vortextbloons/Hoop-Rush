import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  franchiseIdSchema,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type UniverseEditionArcadeRunState,
} from '@hoop-rush/data-contracts';
import type { UniverseEditionWorkerCreateRunRequest } from '@hoop-rush/application/universe';
import { resolveUniverseRules } from '@hoop-rush/engine';
import {
  ARCADE_WORKER_WIRE_SCHEMA_VERSION,
  parseArcadeWorkerRequest,
  safeParseArcadeWorkerRequest,
  type ArcadeWorkerRequest,
} from '../lib/universe/arcade-worker-protocol.ts';
import { ArcadeWorkerCore as CoreClass } from '../lib/universe/arcade-worker-core.ts';
import {
  ArcadeWorkerTransport as TransportClass,
  defaultArcadeWorkerUrls,
  type ArcadeWorkerLike as WorkerLike,
} from '../lib/universe/arcade-worker-transport.ts';

const CATALOG_URL = 'https://example.test/data/draft-catalog.json';
const MANIFEST_URL = 'https://example.test/data/manifest.json';
const SEASON_KEY = seasonKeySchema.parse('2015-16');
const RUN_SEED = seedSchema.parse(seedFromString('arcade-worker-test-seed'));

function assetPathForUrl(url: string): string {
  const pathname = new URL(url.split('?')[0] ?? url).pathname;
  const marker = '/data/';
  const relative = pathname.slice(pathname.indexOf(marker) + marker.length);
  return fileURLToPath(new URL(`../../assets/data/${relative}`, import.meta.url));
}

function fetchRealAssetBytes(url: string): Promise<ArrayBuffer> {
  const bytes = readFileSync(assetPathForUrl(url));
  return Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
}

let sharedCore: CoreClass | null = null;
function makeCore(): CoreClass {
  sharedCore ??= new CoreClass({ fetchBytes: fetchRealAssetBytes });
  return sharedCore;
}

/** In-memory worker bridging the transport to a real core instance. */
class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  readonly received: Array<Record<string, unknown>> = [];

  constructor(private readonly core: CoreClass) {}

  postMessage(message: unknown): void {
    this.received.push(message as Record<string, unknown>);
    const parsed = safeParseArcadeWorkerRequest(message);
    if (!parsed.success) {
      this.emit({ garbage: true });
      return;
    }
    void this.core
      .handle(parsed.data as ArcadeWorkerRequest, (response) => this.emit(response))
      .then((response) => {
        if (response !== null) this.emit(response);
      });
  }

  emit(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent<unknown>);
  }

  terminate(): void {
    this.terminated = true;
  }
}

function makeTransport(core: CoreClass = makeCore()): TransportClass {
  return new TransportClass({ createWorker: () => new FakeWorker(core), catalogUrl: CATALOG_URL, manifestUrl: MANIFEST_URL });
}

/** Fully scripted worker for transport-only behavior tests. */
class ScriptedWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  readonly received: Array<Record<string, unknown>> = [];

  postMessage(message: unknown): void {
    this.received.push(message as Record<string, unknown>);
  }

  respond(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent<unknown>);
  }

  crash(): void {
    this.onerror?.({} as ErrorEvent);
  }

  terminate(): void {
    this.terminated = true;
  }
}

function makeScriptedTransport(): { transport: TransportClass; workers: ScriptedWorker[] } {
  const workers: ScriptedWorker[] = [];
  const transport = new TransportClass({
    createWorker: () => {
      const worker = new ScriptedWorker();
      workers.push(worker);
      return worker;
    },
    catalogUrl: CATALOG_URL,
    manifestUrl: MANIFEST_URL,
    newRequestId: () => 'cancel-envelope-1',
  });
  return { transport, workers };
}

function createRequest(requestId: string, presetId: 'classic' | 'sandbox' | 'havoc' = 'classic'): UniverseEditionWorkerCreateRunRequest {
  return {
    requestId,
    runId: `run-${requestId}`,
    presetId,
    seasonKey: SEASON_KEY,
    runSeed: RUN_SEED,
    userTeamId: franchiseIdSchema.parse('lakers'),
    rules: resolveUniverseRules(presetId),
  };
}

let createdSandboxState: UniverseEditionArcadeRunState | null = null;

describe('arcade worker wire validation', () => {
  test('request schema rejects unknown request types', () => {
    const parsed = safeParseArcadeWorkerRequest({
      schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-1',
      type: 'bogus-request',
    });
    expect(parsed.success).toBe(false);
  });

  test('command request may carry stateToken instead of state, but not neither', () => {
    const withToken = parseArcadeWorkerRequest({
      schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-token-only',
      type: 'command',
      stateToken: 'arcade-state-1',
      command: { kind: 'advance-rounds', rounds: 1 },
    });
    expect(withToken.type).toBe('command');
    if (withToken.type !== 'command') throw new Error('unexpected request type');
    expect(withToken.state).toBeUndefined();
    expect(withToken.stateToken).toBe('arcade-state-1');

    const neither = safeParseArcadeWorkerRequest({
      schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-neither',
      type: 'command',
      command: { kind: 'advance-rounds', rounds: 1 },
    });
    expect(neither.success).toBe(false);
  });

  test('havoc create request and havoc commands pass wire validation', () => {
    const created = parseArcadeWorkerRequest({
      schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-havoc-create',
      type: 'create',
      runId: 'run-havoc-1',
      presetId: 'havoc',
      seasonKey: SEASON_KEY,
      runSeed: RUN_SEED,
      rules: resolveUniverseRules('havoc'),
    });
    expect(created.type).toBe('create');
    if (created.type !== 'create') throw new Error('unexpected request type');
    expect(created.presetId).toBe('havoc');

    for (const [requestId, command] of [
      ['req-havoc-reroll', { kind: 'havoc-reroll-offer' }],
      ['req-havoc-compare', { kind: 'havoc-run-comparison' }],
      ['req-havoc-lock', { kind: 'havoc-lock-lineup' }],
    ] as const) {
      const parsed = parseArcadeWorkerRequest({
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        requestId,
        type: 'command',
        stateToken: 'arcade-state-1',
        command,
      });
      expect(parsed.type).toBe('command');
      if (parsed.type !== 'command') throw new Error('unexpected request type');
      expect(parsed.command.kind).toBe(command.kind);
    }
  });

  test('default urls pass through a base-aware resolver', () => {
    const urls = defaultArcadeWorkerUrls((path) => `https://example.test/base${path}`);
    expect(urls.catalogUrl).toBe('https://example.test/base/data/draft-catalog.json');
    expect(urls.manifestUrl).toBe('https://example.test/base/data/manifest.json');
  });
});

describe('arcade worker core + transport (real assets)', () => {
  test('create returns a valid classic draft state', async () => {
    const transport = makeTransport();
    const { state } = await transport.createRun(createRequest('req-create-classic'));
    expect(state.presetId).toBe('classic');
    expect(state.phase).toBe('draft');
    expect(state.draft.kind).toBe('classic');
    expect(state.revision).toBe(0);
    expect(state.runSeed).toBe(RUN_SEED);
    expect(state.dataVersion).toBe(state.profile.dataVersion);
    transport.dispose();
  }, 30000);

  test('create returns a valid havoc draft state and applies havoc commands via state token', async () => {
    const transport = makeTransport();
    const { state } = await transport.createRun(createRequest('req-create-havoc', 'havoc'));
    expect(state.presetId).toBe('havoc');
    expect(state.phase).toBe('draft');
    expect(state.draft.kind).toBe('havoc');
    expect(state.revision).toBe(0);
    expect(state.havoc).toEqual({ comparisonStatus: 'not-started', baselineUserResults: [], comparison: null });

    const rerolled = await transport.applyCommand({ requestId: 'req-havoc-reroll-real', state, command: { kind: 'havoc-reroll-offer' } });
    expect(rerolled.ok).toBe(true);
    if (!rerolled.ok) throw new Error('havoc-reroll-offer unexpectedly rejected');
    expect(rerolled.state.revision).toBe(1);
    if (rerolled.state.draft.kind !== 'havoc') throw new Error('unexpected draft kind');
    const card = rerolled.state.draft.draft.cards[0];
    if (card === undefined) throw new Error('havoc draft offered no cards');

    const picked = await transport.applyCommand({
      requestId: 'req-havoc-pick-real',
      state: rerolled.state,
      command: { kind: 'havoc-pick-card', cardId: card.cardId },
    });
    expect(picked.ok).toBe(true);
    if (!picked.ok) throw new Error('havoc-pick-card unexpectedly rejected');
    expect(picked.state.revision).toBe(2);
    expect(picked.state.presetId).toBe('havoc');
    transport.dispose();
  }, 30000);

  test('sandbox create then sandbox-add command round-trips through one core', async () => {
    const transport = makeTransport();
    const { state } = await transport.createRun(createRequest('req-create-sandbox', 'sandbox'));
    const catalog = JSON.parse(readFileSync(assetPathForUrl(CATALOG_URL), 'utf8')) as {
      candidates: Array<{ playerVersionId: string; positions: { playable: string[] } }>;
    };
    const candidate = catalog.candidates.find((entry) => entry.positions.playable.includes('PG'));
    if (candidate === undefined) throw new Error('no PG-eligible candidate in the real catalog');
    const result = await transport.applyCommand({
      requestId: 'req-sandbox-add',
      state,
      command: { kind: 'sandbox-add', playerVersionId: candidate.playerVersionId as never, slotIndex: 0 },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('sandbox-add unexpectedly rejected');
    expect(result.state.revision).toBe(1);
    expect(result.state.draft.kind).toBe('sandbox');
    if (result.state.draft.kind !== 'sandbox') throw new Error('unexpected draft kind');
    expect(result.state.draft.draft.placements).toEqual([{ playerVersionId: candidate.playerVersionId, slotIndex: 0 }]);
    createdSandboxState = result.state;
    transport.dispose();
  }, 30000);

  test('precompute attaches the frozen CPU schedule and reports progress', async () => {
    const state = createdSandboxState;
    if (state === null) throw new Error('sandbox state from the previous test is missing');
    const transport = makeTransport();
    const progress: Array<{ completed: number; total: number }> = [];
    const { state: next } = await transport.precomputeCpu(
      { requestId: 'req-precompute', state },
      { onProgress: (entry) => progress.push({ ...entry }) },
    );
    expect(progress).toEqual([
      { completed: 0, total: 1148 },
      { completed: 1148, total: 1148 },
    ]);
    expect(next.revision).toBe(state.revision + 1);
    expect(next.cpuPrecompute).not.toBeNull();
    expect(next.cpuPrecompute?.games).toHaveLength(1148);
    transport.dispose();
  }, 60000);

  test('repeat commands send stateToken instead of the full state', async () => {
    const fakes: FakeWorker[] = [];
    const transport = new TransportClass({
      createWorker: () => {
        const worker = new FakeWorker(makeCore());
        fakes.push(worker);
        return worker;
      },
      catalogUrl: CATALOG_URL,
      manifestUrl: MANIFEST_URL,
    });
    const { state } = await transport.createRun(createRequest('req-token-create', 'sandbox'));
    const catalog = JSON.parse(readFileSync(assetPathForUrl(CATALOG_URL), 'utf8')) as {
      candidates: Array<{ playerVersionId: string; positions: { playable: string[] } }>;
    };
    const pgCandidates = catalog.candidates.filter((entry) => entry.positions.playable.includes('PG'));
    const first = pgCandidates[0];
    const second = pgCandidates[1];
    if (first === undefined || second === undefined) throw new Error('need two PG-eligible candidates');
    const added1 = await transport.applyCommand({
      requestId: 'req-token-cmd-1',
      state,
      command: { kind: 'sandbox-add', playerVersionId: first.playerVersionId as never, slotIndex: 0 },
    });
    expect(added1.ok).toBe(true);
    const addedState = added1.ok ? added1.state : state;
    const added2 = await transport.applyCommand({
      requestId: 'req-token-cmd-2',
      state: addedState,
      command: { kind: 'sandbox-add', playerVersionId: second.playerVersionId as never, slotIndex: 1 },
    });
    expect(added2.ok).toBe(true);

    const main = fakes[0];
    if (main === undefined) throw new Error('main worker was not created');
    const commands = main.received.filter((entry) => entry.type === 'command');
    expect(commands).toHaveLength(2);
    for (const command of commands) {
      expect(typeof command['stateToken']).toBe('string');
      expect(command['state']).toBeUndefined();
    }
    transport.dispose();
  }, 30000);

  test('core rejects an unknown state token with unknown-state-token', async () => {
    const core = new CoreClass({ fetchBytes: fetchRealAssetBytes });
    const message = await core.handle(
      parseArcadeWorkerRequest({
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        requestId: 'req-bad-token',
        type: 'command',
        catalogUrl: CATALOG_URL,
        stateToken: 'nope-1',
        command: { kind: 'advance-rounds', rounds: 1 },
      }),
    );
    expect(message?.type).toBe('error');
    if (message?.type !== 'error') throw new Error('unexpected response');
    expect(message.code).toBe('unknown-state-token');
  }, 30000);

  test('core cancel before execution returns a cancelled error envelope', async () => {
    const gate: { release: (() => void) | null } = { release: null };
    const core = new CoreClass({
      fetchBytes: () =>
        new Promise<ArrayBuffer>((resolve) => {
          gate.release = () => resolve(fetchRealAssetBytes(CATALOG_URL) as unknown as ArrayBuffer);
        }),
    });
    const pending = core.handle(
      parseArcadeWorkerRequest({
        schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
        requestId: 'req-core-cancel',
        type: 'create',
        catalogUrl: CATALOG_URL,
        manifestUrl: MANIFEST_URL,
        runId: 'run-core-cancel',
        presetId: 'sandbox',
        seasonKey: SEASON_KEY,
        runSeed: RUN_SEED,
        rules: resolveUniverseRules('sandbox'),
      }),
    );
    core.cancel('req-core-cancel');
    // fetchBytes is gated per asset load; release repeatedly until both
    // the catalog and manifest/profile loads have resolved.
    for (let attempt = 0; attempt < 20 && gate.release !== null; attempt += 1) {
      const release = gate.release;
      gate.release = null;
      release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const message = await pending;
    expect(message?.type).toBe('error');
    if (message?.type !== 'error') throw new Error('unexpected response');
    expect(message.code).toBe('cancelled');
  }, 30000);
});

describe('ArcadeWorkerTransport (scripted worker)', () => {
  test('progress messages invoke the handler without settling the request', async () => {
    const state = createdSandboxState;
    if (state === null) throw new Error('sandbox state from the earlier test is missing');
    const { transport, workers } = makeScriptedTransport();
    const seen: number[] = [];
    let settled = false;
    const pending = transport
      .precomputeCpu({ requestId: 'req-progress', state }, { onProgress: (entry) => seen.push(entry.completed) })
      .then((outcome) => {
        settled = true;
        return outcome;
      });
    const worker = workers[0];
    if (worker === undefined) throw new Error('worker was not created');
    worker.respond({
      schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-progress',
      type: 'progress',
      progress: { completed: 10, total: 1148 },
    });
    expect(seen).toEqual([10]);
    expect(settled).toBe(false);
    worker.respond({
      schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-progress',
      type: 'precomputed',
      state: { ...state, revision: state.revision + 1 },
    });
    const outcome = await pending;
    expect(outcome.state.revision).toBe(state.revision + 1);
    transport.dispose();
  });

  test('error responses reject with code and message', async () => {
    const { transport, workers } = makeScriptedTransport();
    const pending = transport.createRun(createRequest('req-error'));
    workers[0]?.respond({
      schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-error',
      type: 'error',
      code: 'assets-unavailable',
      message: 'catalog missing',
    });
    await expect(pending).rejects.toThrow(/assets-unavailable: catalog missing/);
    transport.dispose();
  });

  test('cancel(requestId) rejects locally and posts a cancel envelope', async () => {
    const { transport, workers } = makeScriptedTransport();
    const pending = transport.createRun(createRequest('req-cancel-one'));
    transport.cancel('req-cancel-one');
    await expect(pending).rejects.toThrow(/cancelled/);
    const cancelMessage = workers[0]?.received.find((entry) => entry.type === 'cancel');
    expect(cancelMessage?.targetRequestId).toBe('req-cancel-one');
    transport.dispose();
  });

  test('cancelling a precompute terminates the worker', async () => {
    const state = createdSandboxState;
    if (state === null) throw new Error('sandbox state from the earlier test is missing');
    const { transport, workers } = makeScriptedTransport();
    const pending = transport.precomputeCpu({ requestId: 'req-cancel-precompute', state }, {});
    transport.cancel('req-cancel-precompute');
    await expect(pending).rejects.toThrow(/cancelled/);
    expect(workers[0]?.terminated).toBe(true);
    transport.dispose();
  });

  test('cancel() with no id rejects everything in flight', async () => {
    const { transport } = makeScriptedTransport();
    const pending = transport.createRun(createRequest('req-cancel-all'));
    transport.cancel();
    await expect(pending).rejects.toThrow(/cancelled/);
    transport.dispose();
  });

  test('a duplicate in-flight requestId is refused', async () => {
    const { transport } = makeScriptedTransport();
    const pending = transport.createRun(createRequest('req-duplicate'));
    await expect(transport.createRun(createRequest('req-duplicate'))).rejects.toThrow(/already in flight/);
    transport.cancel('req-duplicate');
    await expect(pending).rejects.toThrow(/cancelled/);
    transport.dispose();
  });

  test('dispose rejects pending requests and later calls', async () => {
    const { transport } = makeScriptedTransport();
    const pending = transport.createRun(createRequest('req-dispose'));
    transport.dispose();
    await expect(pending).rejects.toThrow(/disposed/);
    await expect(transport.createRun(createRequest('req-after-dispose'))).rejects.toThrow(/disposed/);
    transport.dispose();
  });

  test('an unrecognised worker response rejects pending and the next call recreates the worker', async () => {
    const { transport, workers } = makeScriptedTransport();
    const pending = transport.createRun(createRequest('req-garbage'));
    workers[0]?.respond({ nope: true });
    await expect(pending).rejects.toThrow(/unrecognised/);
    expect(workers[0]?.terminated).toBe(true);
    const state = createdSandboxState;
    if (state === null) throw new Error('sandbox state from the earlier test is missing');
    const next = transport.createRun(createRequest('req-after-garbage'));
    expect(workers).toHaveLength(2);
    workers[1]?.respond({ schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION, requestId: 'req-after-garbage', type: 'created', state });
    await expect(next).resolves.toEqual({ state });
    transport.dispose();
  });

  test('a crashed worker rejects pending requests and is recreated lazily', async () => {
    const { transport, workers } = makeScriptedTransport();
    const pending = transport.createRun(createRequest('req-crash'));
    workers[0]?.crash();
    await expect(pending).rejects.toThrow(/crashed/);
    const state = createdSandboxState;
    if (state === null) throw new Error('sandbox state from the earlier test is missing');
    const next = transport.createRun(createRequest('req-after-crash'));
    expect(workers).toHaveLength(2);
    workers[1]?.respond({ schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION, requestId: 'req-after-crash', type: 'created', state });
    await expect(next).resolves.toEqual({ state });
    transport.dispose();
  });

  test('unknown state token falls back to a full-state resend once', async () => {
    const state = createdSandboxState;
    if (state === null) throw new Error('sandbox state from the earlier test is missing');
    const { transport, workers } = makeScriptedTransport();
    const created = transport.createRun(createRequest('req-token-seed'));
    workers[0]?.respond({
      schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-token-seed',
      type: 'created',
      state,
      stateToken: 'tok-1',
    });
    const { state: seeded } = await created;

    const pending = transport.applyCommand({ requestId: 'req-token-cmd', state: seeded, command: { kind: 'advance-rounds', rounds: 1 } });
    const firstSend = workers[0]?.received.at(-1);
    expect(firstSend?.['stateToken']).toBe('tok-1');
    expect(firstSend?.['state']).toBeUndefined();
    workers[0]?.respond({
      schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-token-cmd',
      type: 'error',
      code: 'unknown-state-token',
      message: 'arcade worker does not hold this state token',
    });
    // The transport resends the full state under the same request id.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const resend = workers[0]?.received.at(-1);
    expect(resend?.['stateToken']).toBeUndefined();
    expect(resend?.['state']).toBeDefined();
    workers[0]?.respond({
      schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-token-cmd',
      type: 'command-result',
      result: { ok: true, state: seeded },
      stateToken: 'tok-2',
    });
    await expect(pending).resolves.toEqual({ ok: true, state: seeded });
    transport.dispose();
  });

  test('precompute uses a dedicated worker; cancelling it leaves the main worker running', async () => {
    const state = createdSandboxState;
    if (state === null) throw new Error('sandbox state from the earlier test is missing');
    const mainWorkers: ScriptedWorker[] = [];
    const precomputeWorkers: ScriptedWorker[] = [];
    const transport = new TransportClass({
      createWorker: () => {
        const worker = new ScriptedWorker();
        mainWorkers.push(worker);
        return worker;
      },
      createPrecomputeWorker: () => {
        const worker = new ScriptedWorker();
        precomputeWorkers.push(worker);
        return worker;
      },
      catalogUrl: CATALOG_URL,
      manifestUrl: MANIFEST_URL,
      newRequestId: () => 'cancel-envelope-1',
    });

    const created = transport.createRun(createRequest('req-dedicated-create'));
    mainWorkers[0]?.respond({
      schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-dedicated-create',
      type: 'created',
      state,
      stateToken: 'tok-main',
    });
    const { state: seeded } = await created;

    const precompute = transport.precomputeCpu({ requestId: 'req-dedicated-precompute', state: seeded }, {});
    expect(mainWorkers).toHaveLength(1);
    expect(precomputeWorkers).toHaveLength(1);
    transport.cancel('req-dedicated-precompute');
    await expect(precompute).rejects.toThrow(/cancelled/);
    expect(precomputeWorkers[0]?.terminated).toBe(true);
    expect(mainWorkers[0]?.terminated).toBe(false);

    const command = transport.applyCommand({
      requestId: 'req-dedicated-command',
      state: seeded,
      command: { kind: 'advance-rounds', rounds: 1 },
    });
    mainWorkers[0]?.respond({
      schemaVersion: ARCADE_WORKER_WIRE_SCHEMA_VERSION,
      requestId: 'req-dedicated-command',
      type: 'command-result',
      result: { ok: true, state: seeded },
    });
    await expect(command).resolves.toEqual({ ok: true, state: seeded });

    transport.dispose();
    expect(mainWorkers[0]?.terminated).toBe(true);
  });
});
