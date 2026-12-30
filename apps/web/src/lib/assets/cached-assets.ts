export interface CachedAssets<T> {
  load(): Promise<T>;
}

export function cachedAssets<T>(build: () => Promise<T>): CachedAssets<T> {
  let current: Promise<T> | null = null;
  return {
    load() {
      const pending = current ?? (current = build());
      return pending.catch((error: unknown) => {
        if (current === pending) current = null;
        throw error;
      });
    },
  };
}
