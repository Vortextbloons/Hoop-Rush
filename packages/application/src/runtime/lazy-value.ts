/**
 * Lazily loads one value and shares it with every caller.
 *
 * Concurrent `get()` calls share the in-flight load. A resolved value is
 * cached for the lifetime of the loader; a rejected load is forgotten, so
 * the next `get()` retries instead of replaying the same failure forever.
 * `peek()` returns the cached value synchronously (null until loaded),
 * mirroring sessions that render from already-loaded assets.
 */
export class LazyAsyncValue<T> {
  private value: T | null = null;
  private pending: Promise<T> | null = null;
  private readonly loadValue: () => Promise<T>;

  constructor(loadValue: () => Promise<T>) {
    this.loadValue = loadValue;
  }

  peek(): T | null {
    return this.value;
  }

  async get(): Promise<T> {
    this.pending ??= this.loadValue().then(
      (value) => {
        this.value = value;
        return value;
      },
      (error: unknown) => {
        this.pending = null;
        throw error;
      },
    );
    return this.pending;
  }
}
