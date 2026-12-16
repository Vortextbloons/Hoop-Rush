import type { EraSimulationProfile, LeagueRecord, Seed } from '@hoop-rush/data-contracts';
import {
  leagueWorkerMessageSchema,
  leagueWorkerRequestSchema,
  type LeagueWorkerMessage,
  type OpponentBracketCore,
} from '@hoop-rush/data-contracts';
import { newRequestId } from '#lib/ids.js';
import { loadRunPreamble } from '#lib/run-preamble.js';
import { StreamingWorkerRunner } from '#lib/workers/streaming-worker.js';

export interface LeaguePrecomputeDeps {
  createWorker: () => Worker;
  loadPreamble: () => Promise<{
    profile: EraSimulationProfile;
    bracket: OpponentBracketCore;
  }>;
}

const MAX_CACHED_RECORDS = 4;

/** Internal rejection reason for a compute replaced by a newer seed. */
const SUPERSEDED_MESSAGE = 'the league precompute was superseded';

const defaultDeps: LeaguePrecomputeDeps = {
  createWorker: () =>
    new Worker(new URL('../../../workers/league-worker.ts', import.meta.url), { type: 'module' }),
  loadPreamble: () => loadRunPreamble(),
};

interface PendingCompute {
  seed: Seed;
  requestId: string;
  promise: Promise<LeagueRecord | null>;
  settle: (record: LeagueRecord | null) => void;
}

export class LeaguePrecompute {
  private readonly transport: StreamingWorkerRunner<LeagueWorkerMessage>;
  private pending: PendingCompute | null = null;
  private readonly cache = new Map<string, LeagueRecord>();

  constructor(private readonly deps: LeaguePrecomputeDeps = defaultDeps) {
    this.transport = new StreamingWorkerRunner({
      createWorker: () => this.deps.createWorker(),
      responseSchema: leagueWorkerMessageSchema,
      invalidMessage: 'the league worker returned an invalid message',
      crashed: 'the league worker crashed',
      // Each compute historically used a fresh worker that was terminated
      // when it settled, failed, or was superseded.
      reuseWorker: false,
    });
  }

  prime(seed: Seed): void {
    void this.ensure(seed);
  }

  ensure(seed: Seed): Promise<LeagueRecord | null> {
    const cached = this.cache.get(seed);
    if (cached) return Promise.resolve(cached);
    if (this.pending?.seed === seed) return this.pending.promise;
    return this.start(seed);
  }

  private start(seed: Seed): Promise<LeagueRecord | null> {
    const superseded = this.pending;
    this.pending = null;
    // Terminate any in-flight worker synchronously, as cancelPending did.
    this.transport.dispose(SUPERSEDED_MESSAGE);
    superseded?.settle(null);
    const requestId = newRequestId('league');
    let settle: (record: LeagueRecord | null) => void = () => {};
    const promise = new Promise<LeagueRecord | null>((resolve) => {
      settle = resolve;
    });
    const pending: PendingCompute = { seed, requestId, promise, settle };
    this.pending = pending;
    void this.runCompute(pending);
    return promise;
  }

  private async runCompute(pending: PendingCompute): Promise<void> {
    const { seed, requestId } = pending;
    try {
      const { profile, bracket } = await this.deps.loadPreamble();
      if (this.pending !== pending) return;
      const record = await this.transport.run({
        request: leagueWorkerRequestSchema.parse({
          schemaVersion: 1,
          type: 'compute',
          requestId,
          seed,
          bracket,
          profile,
        }),
        requestId,
        concurrent: { kind: 'supersede', message: SUPERSEDED_MESSAGE },
        completeOf: (message) => (message.type === 'result' ? message.record : null),
        errorOf: (message) => (message.type === 'error' ? new Error(message.message) : null),
        drainOnError: false,
        // Progress messages are validated and ignored.
        handle: () => {},
      });
      if (this.pending !== pending) return;
      this.pending = null;
      this.cache.set(pending.seed, record);
      if (this.cache.size > MAX_CACHED_RECORDS) {
        const oldest = this.cache.keys().next().value;
        if (oldest !== undefined) this.cache.delete(oldest);
      }
      pending.settle(record);
    } catch {
      if (this.pending !== pending) return;
      this.pending = null;
      pending.settle(null);
    }
  }
}

export const leaguePrecompute = new LeaguePrecompute();
