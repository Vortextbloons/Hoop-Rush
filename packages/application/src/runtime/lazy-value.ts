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
