export interface RevisionedState {
  readonly revision: number;
}

export interface QueryRunOptions {
  readonly signal: AbortSignal;
  readonly expectedRevision: number;
}

export interface ReactiveQueryCacheOptions {
  readonly friendlyError: (cause: unknown) => string;
  readonly currentRevision: () => number | null;
  readonly isDisposed: () => boolean;
}

/**
 * Shared reactive cache for worker-backed screen queries. Deduplicates
 * in-flight loads per (key, revision), tracks loading/error state without
 * redundant writes, and cancels stale requests on navigation or dispose.
 */
export class ReactiveQueryCache<K extends string, TState extends RevisionedState> {
  private readonly controllers = new Map<string, AbortController>();
  private readonly inFlight = new Map<K, { revision: number; promise: Promise<void> }>();

  cache = $state.raw<Partial<Record<K, { readonly revision: number; readonly value: unknown }>>>({});
  loading = $state<Readonly<Record<string, boolean>>>({});
  errors = $state<Readonly<Record<string, string | null>>>({});

  constructor(private readonly options: ReactiveQueryCacheOptions) {}

  cached<T>(key: K, state: TState): T | null {
    const entry = this.cache[key];
    return entry !== undefined && entry.revision === state.revision ? (entry.value as T) : null;
  }

  ensure(input: {
    readonly key: K;
    readonly state: TState;
    readonly force?: boolean;
    readonly load: (state: TState, options: QueryRunOptions) => Promise<unknown>;
  }): Promise<void> {
    const { key, state } = input;
    if (this.options.isDisposed() || this.options.currentRevision() !== state.revision) return Promise.resolve();
    if (input.force !== true && this.cache[key]?.revision === state.revision) return Promise.resolve();
    const inFlight = this.inFlight.get(key);
    if (inFlight !== undefined && inFlight.revision === state.revision) return inFlight.promise;
    const promise = this.runQuery(key, state, input.load);
    this.inFlight.set(key, { revision: state.revision, promise });
    void promise.then(
      () => this.clearInFlight(key, promise),
      () => this.clearInFlight(key, promise),
    );
    return promise;
  }

  async cancellable<T>(input: {
    readonly label: string;
    readonly state: TState;
    readonly run: (options: QueryRunOptions) => Promise<T>;
  }): Promise<T | null> {
    if (this.options.isDisposed()) return null;
    const controller = this.replaceController(input.label);
    const options = { signal: controller.signal, expectedRevision: input.state.revision };
    try {
      const result = await input.run(options);
      if (this.options.isDisposed() || this.options.currentRevision() !== input.state.revision) return null;
      return result;
    } catch (cause) {
      if (isCancelled(cause)) return null;
      throw cause;
    }
  }

  abortAll(): void {
    for (const controller of this.controllers.values()) controller.abort();
    this.controllers.clear();
    this.inFlight.clear();
  }

  clear(): void {
    this.cache = {};
    this.loading = {};
    this.errors = {};
  }

  private async runQuery(key: K, state: TState, load: (state: TState, options: QueryRunOptions) => Promise<unknown>): Promise<void> {
    const controller = this.replaceController(key);
    this.setLoading(key, true);
    this.setError(key, null);
    try {
      const value = await load(state, { signal: controller.signal, expectedRevision: state.revision });
      if (this.options.isDisposed() || this.options.currentRevision() !== state.revision) return;
      this.cache = { ...this.cache, [key]: { revision: state.revision, value } };
    } catch (cause) {
      if (this.options.isDisposed() || isCancelled(cause)) return;
      if (this.options.currentRevision() === state.revision) {
        this.setError(key, this.options.friendlyError(cause));
      }
    } finally {
      if (!this.options.isDisposed() && this.controllers.get(key) === controller) {
        this.controllers.delete(key);
        this.setLoading(key, false);
      }
    }
  }

  private clearInFlight(key: K, promise: Promise<void>): void {
    if (this.inFlight.get(key)?.promise === promise) this.inFlight.delete(key);
  }

  private setLoading(key: string, value: boolean): void {
    if (this.loading[key] === value) return;
    this.loading = { ...this.loading, [key]: value };
  }

  private setError(key: string, value: string | null): void {
    if ((this.errors[key] ?? null) === value) return;
    this.errors = { ...this.errors, [key]: value };
  }

  private replaceController(key: string): AbortController {
    this.controllers.get(key)?.abort();
    const controller = new AbortController();
    this.controllers.set(key, controller);
    return controller;
  }
}

function isCancelled(cause: unknown): boolean {
  return cause instanceof Error && (/cancelled/i.test(cause.message) || cause.name === 'AbortError');
}
