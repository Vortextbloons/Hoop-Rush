import { errorMessageOf } from './errors.js';

/** Shared load/destroy scaffolding for mode run-history lists. Subclasses add detail loading. */
export class RunHistoryState<Entry> {
  entries = $state.raw<Entry[]>([]);
  loading = $state(true);
  error = $state<string | null>(null);

  protected destroyed = false;

  protected constructor(private readonly listHistory: () => Promise<readonly Entry[]>) {}

  protected isDestroyed(): boolean {
    return this.destroyed;
  }

  async load(): Promise<void> {
    this.loading = true;
    this.error = null;
    try {
      const entries = await this.listHistory();
      if (this.isDestroyed()) return;
      this.entries = [...entries];
    } catch (error) {
      if (!this.isDestroyed()) this.error = errorMessageOf(error);
    } finally {
      if (!this.isDestroyed()) this.loading = false;
    }
  }

  destroy(): void {
    this.destroyed = true;
  }
}
