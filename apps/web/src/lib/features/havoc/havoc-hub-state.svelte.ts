import { HAVOC_GAME_COUNT, HavocLoadError, type HavocGameSummary } from '@hoop-rush/data-contracts';
import type {
  HavocRunView,
  HavocService,
  HavocServiceEvent,
  HavocSimulationProgress,
} from '@hoop-rush/application/havoc';
import { SaveLoadError } from '@hoop-rush/persistence';
import { foldHavocSeasonStats, type HavocSeasonStats } from './havoc-presentation';
import { HavocGamecastState } from './havoc-gamecast-state.svelte.ts';
import { errorMessageOf } from '#lib/errors.js';

export class HavocHubState {
  run = $state.raw<HavocRunView | null>(null);
  games = $state.raw<HavocGameSummary[]>([]);
  normalGames = $state.raw<HavocGameSummary[]>([]);
  loading = $state(true);
  busy = $state(false);
  cancelling = $state(false);
  watchBusy = $state(false);
  progress = $state.raw<HavocSimulationProgress | null>(null);
  error = $state<string | null>(null);
  notice = $state<string | null>(null);
  seasonStats = $state.raw<HavocSeasonStats | null>(null);
  statsLoading = $state(false);
  gamecast = $state.raw<HavocGamecastState | null>(null);

  private readonly service: HavocService;
  private unsubscribe: (() => void) | null = null;
  private destroyed = false;
  private statsRequested = false;
  private unsupportedSave = false;

  private isDestroyed(): boolean {
    return this.destroyed;
  }

  private setError(error: unknown): void {
    this.unsupportedSave =
      (error instanceof HavocLoadError && error.code === 'unsupported') ||
      (error instanceof SaveLoadError && error.kind === 'unsupported');
    this.error = errorMessageOf(error);
  }

  constructor(service: HavocService) {
    this.service = service;
    this.unsubscribe = service.subscribe((event) => {
      this.onEvent(event);
    });
  }

  private onEvent(event: HavocServiceEvent): void {
    if (this.isDestroyed()) return;
    if (event.type === 'progress') {
      this.progress = event.progress;
      this.run = this.service.getSnapshot().run;
    } else if (event.type === 'game-accepted') {
      const summary = event.summary;
      const list = summary.variant === 'normal' ? this.normalGames : this.games;
      if (!list.some((entry) => entry.gameNumber === summary.gameNumber)) {
        const next = [...list, summary].sort((a, b) => a.gameNumber - b.gameNumber);
        if (summary.variant === 'normal') this.normalGames = next;
        else this.games = next;
      }
    } else if (event.type === 'error') {
      this.error = event.message;
    }
  }

  async load(): Promise<void> {
    this.unsupportedSave = false;
    if (this.run === null) {
      this.loading = true;
      this.error = null;
    }
    try {
      const snapshot = await this.service.loadActive();
      if (this.isDestroyed()) return;
      this.run = snapshot.run;
      if (snapshot.run === null) {
        this.games = [];
        this.normalGames = [];
        return;
      }
      const [games, normalGames] = await Promise.all([
        this.service.listGames('havoc'),
        this.service.listGames('normal'),
      ]);
      if (this.isDestroyed()) return;
      this.games = games;
      this.normalGames = normalGames;
    } catch (error) {
      if (!this.isDestroyed()) this.setError(error);
    } finally {
      if (!this.isDestroyed()) this.loading = false;
    }
  }

  private async simulate(count: number | 'remaining'): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.cancelling = false;
    this.error = null;
    this.unsupportedSave = false;
    this.notice = null;
    this.progress = null;
    try {
      const batch = await this.service.simulateRange({ variant: 'havoc', count });
      if (this.isDestroyed()) return;
      await this.load();
      if (this.isDestroyed()) return;
      if (batch.cancelled) {
        this.notice = `Simulation paused at game ${String(batch.nextCursor)}. Already accepted games are safe.`;
      }
      if (this.statsRequested) void this.loadSeasonStats();
    } catch (error) {
      if (!this.isDestroyed()) this.setError(error);
    } finally {
      if (!this.isDestroyed()) {
        this.busy = false;
        this.cancelling = false;
      }
    }
  }

  async nextGame(): Promise<void> {
    await this.simulate(1);
  }

  async nextTen(): Promise<void> {
    await this.simulate(10);
  }

  async playSeason(): Promise<boolean> {
    if (this.busy || this.isDestroyed()) return false;
    this.busy = true;
    this.error = null;
    this.unsupportedSave = false;
    this.notice = null;
    this.progress = null;
    try {
      const run = this.run;
      if (run === null || run.phase !== 'run') return false;
      if (run.havocCursor < HAVOC_GAME_COUNT) {
        const batch = await this.service.simulateRange({ variant: 'havoc', count: 'remaining' });
        if (this.isDestroyed()) return false;
        await this.load();
        if (this.isDestroyed()) return false;
        if (batch.cancelled) {
          this.notice = 'Season paused. Your completed games are saved.';
          return false;
        }
      }
      if (this.run === null || this.run.havocCursor < HAVOC_GAME_COUNT || this.hasError())
        return false;
      if (this.run.comparisonStatus === 'unsupported' || this.run.comparisonStatus === 'complete')
        return true;
      const baseline = await this.service.startNormalSeason();
      if (this.isDestroyed()) return false;
      await this.load();
      if (this.isDestroyed()) return false;
      if (baseline.cancelled) {
        this.notice = 'Report preparation paused. Your season is saved.';
        return false;
      }
      if (this.run.normalCursor < HAVOC_GAME_COUNT || this.hasError()) return false;
      await this.service.finalizeComparison();
      if (this.isDestroyed()) return false;
      await this.load();
      return !this.isDestroyed() && !this.hasError() && this.reportReady();
    } catch (error) {
      if (!this.isDestroyed()) this.setError(error);
      return false;
    } finally {
      if (!this.isDestroyed()) {
        this.busy = false;
        this.cancelling = false;
      }
    }
  }

  private hasError(): boolean {
    return this.error !== null;
  }

  private reportReady(): boolean {
    return this.run?.comparisonStatus === 'complete';
  }

  async cancel(): Promise<void> {
    if (!this.busy) return;
    this.cancelling = true;
    try {
      await this.service.cancelSimulation();
    } catch (error) {
      this.setError(error);
    }
  }

  async watchNext(): Promise<void> {
    const gameNumber = this.run?.nextGameNumber ?? null;
    if (gameNumber === null || this.watchBusy) return;
    this.watchBusy = true;
    this.error = null;
    this.unsupportedSave = false;
    try {
      const session = await this.service.watchGame({ gameNumber, variant: 'havoc' });
      const result = await this.service.readGame({ gameNumber, variant: 'havoc' });
      if (this.isDestroyed()) return;
      this.gamecast = new HavocGamecastState(this.service, session, result);
    } catch (error) {
      if (!this.isDestroyed()) this.setError(error);
    } finally {
      if (!this.isDestroyed()) this.watchBusy = false;
    }
  }

  async acceptWatchedGame(): Promise<void> {
    const gamecast = this.gamecast;
    if (gamecast === null || this.busy) return;
    this.busy = true;
    this.error = null;
    this.unsupportedSave = false;
    try {
      const accepted = await gamecast.accept();
      if (!accepted) {
        this.error = gamecast.error;
        return;
      }
      await this.load();
      if (this.statsRequested) void this.loadSeasonStats();
    } finally {
      if (!this.isDestroyed()) this.busy = false;
    }
  }

  closeGamecast(): void {
    this.gamecast?.destroy();
    this.gamecast = null;
  }

  async loadSeasonStats(): Promise<void> {
    if (this.statsLoading) return;
    this.statsRequested = true;
    this.statsLoading = true;
    this.error = null;
    this.unsupportedSave = false;
    try {
      const results = [];
      for (const summary of this.games) {
        const result = await this.service.readGame({
          gameNumber: summary.gameNumber,
          variant: 'havoc',
        });
        if (result !== null) results.push(result);
      }
      if (this.isDestroyed()) return;
      this.seasonStats = foldHavocSeasonStats(results);
    } catch (error) {
      if (!this.isDestroyed()) this.setError(error);
    } finally {
      if (!this.isDestroyed()) this.statsLoading = false;
    }
  }

  async abandon(): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.error = null;
    this.unsupportedSave = false;
    try {
      const result = await this.service.abandon();
      if (this.isDestroyed()) return false;
      if (result.status === 'rejected') {
        this.error = result.rejection?.message ?? 'The run could not be abandoned.';
        return false;
      }
      this.closeGamecast();
      this.run = null;
      this.games = [];
      this.normalGames = [];
      this.seasonStats = null;
      return true;
    } catch (error) {
      if (!this.isDestroyed()) this.setError(error);
      return false;
    } finally {
      if (!this.isDestroyed()) this.busy = false;
    }
  }

  isUnsupportedVersionError(): boolean {
    return this.unsupportedSave;
  }

  async discardStaleRun(): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.error = null;
    this.unsupportedSave = false;
    try {
      await this.service.discardStaleActiveRun();
      if (this.isDestroyed()) return false;
      this.closeGamecast();
      this.run = null;
      this.games = [];
      this.normalGames = [];
      this.seasonStats = null;
      this.notice = 'The outdated run was discarded. Start a fresh draft.';
      return true;
    } catch (error) {
      if (!this.isDestroyed()) this.setError(error);
      return false;
    } finally {
      if (!this.isDestroyed()) this.busy = false;
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.closeGamecast();
  }
}
