/**
 * Reactive controller for the Franchise Universe / Rebuild Rush routes.
 *
 * Owns the session/transport lifecycle and the mirrored UI state (active
 * run, save shelf, scenario records, busy/error/notice, per-revision query
 * cache). Pages stay presentational: they call the narrow methods here and
 * render `state`.
 *
 * Durable-before-visible is the session's contract: a command's new state
 * lands in IndexedDB before `state` adopts it, and a rejected command
 * changes nothing. Query results are cached per state revision and
 * superseded requests are aborted, so a slow shop/trade search can never
 * paint over a newer screen.
 */
import {
  UniverseServiceError,
  type HotSeatScenarioRecord,
  type UniverseCommandDraft,
  type UniverseDispatchOutcome,
  type UniverseSaveSummary,
  type UniverseStartingSeason,
} from '@hoop-rush/application/franchise-universe';
import type { StoredUniverseEditionSummary } from '@hoop-rush/persistence';
import type { UniverseGamePlayback, UniverseSetup, UniverseState } from '@hoop-rush/data-contracts';
import { staticAsset } from '#lib/asset-url.ts';
import { getUniversePersistence, listActiveRunIds, persistenceErrorMessage } from '#lib/persistence.ts';
import { createFranchiseApp, type FranchiseApp } from './app-service.ts';
import type { UniverseCatalogQueryResult, UniverseQueryInput, UniverseQueryKey, UniverseQueryResult } from './franchise-queries.ts';
import {
  kindMismatchNotice,
  runKindOfState,
  stateMatchesExpectedKind,
  summaryMatchesExpectedKind,
  type UniverseRunKind,
} from '#lib/features/franchise/view-models.ts';

export type { UniverseRunKind };

export interface FranchiseControllerOptions {
  /**
   * Route scope: when set, the controller never adopts a run of the other
   * kind as its hub (the active/hinted run stays on the shelf untouched).
   */
  readonly expectedKind?: UniverseRunKind;
}

export function controllerErrorMessage(error: unknown): string {
  if (error instanceof UniverseServiceError) return error.message;
  if (error instanceof Error && error.message.trim() !== '') return error.message;
  return persistenceErrorMessage(error);
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && /cancelled/i.test(error.message);
}

/**
 * The most recently recorded user game, held only in memory for the
 * read-only replay on Home. Never persisted: box scores are the durable
 * record, and this replay is valid only while `revision` still matches
 * the active state (the next sim replaces or clears it).
 */
export interface LastPlayback {
  readonly playback: UniverseGamePlayback;
  readonly runId: string;
  readonly revision: number;
  readonly commandType: string;
  readonly capturedAtIso: string;
}

interface CacheEntry {
  readonly revision: number;
  readonly value: unknown;
}

export class FranchiseController {
  /** Active run state (null = shelf/setup screens). */
  state = $state<UniverseState | null>(null);
  /** Application-level save summaries (session contract), newest first. */
  slots = $state<UniverseSaveSummary[]>([]);
  /** Edition summary rows behind the shelf (full-roster scope only). */
  summaries = $state<StoredUniverseEditionSummary[]>([]);
  /** Durable per-scenario records (survive slot deletion). */
  records = $state<HotSeatScenarioRecord[]>([]);
  activeRunId = $state<string | null>(null);
  /** Run id of an in-flight shelf action (open/delete/rename), for row busy states. */
  activeActionRunId = $state<string | null>(null);
  /** Route scope this controller serves (undefined = either kind). */
  readonly expectedKind: UniverseRunKind | undefined;
  startingSeasons = $state<UniverseStartingSeason[]>([]);
  loading = $state(true);
  initialized = $state(false);
  busyLabel = $state<string | null>(null);
  error = $state<string | null>(null);
  shelfError = $state<string | null>(null);
  notice = $state<string | null>(null);
  /** Transient recorded replay from the latest `record: true` sim (see LastPlayback). */
  lastPlayback = $state.raw<LastPlayback | null>(null);

  constructor(options: FranchiseControllerOptions = {}) {
    this.expectedKind = options.expectedKind;
  }

  private app: FranchiseApp | null = null;
  private readonly queryCache = new Map<string, CacheEntry>();
  private readonly queryControllers = new Map<string, AbortController>();
  private disposed = false;

  get isBusy(): boolean {
    return this.busyLabel !== null;
  }

  get session() {
    return this.app?.session ?? null;
  }

  get transport() {
    return this.app?.transport ?? null;
  }

  get repository() {
    return this.app?.repository ?? null;
  }

  recordFor(scenarioId: string | null | undefined): HotSeatScenarioRecord | null {
    if (scenarioId === null || scenarioId === undefined) return null;
    return this.records.find((record) => record.scenarioId === scenarioId) ?? null;
  }

  /**
   * Browser-only bootstrap: builds the app graph, loads the shelf, then
   * opens the run the `?runId=` hint names (save-manager resume) or the
   * scope's active run. Safe to call once from `onMount`.
   */
  async init(): Promise<void> {
    if (this.initialized || this.app !== null) return;
    this.loading = true;
    try {
      const { repository } = getUniversePersistence();
      this.app = createFranchiseApp(repository, {
        catalogUrl: staticAsset('/data/franchise-universe/catalog.json'),
        manifestUrl: staticAsset('/data/manifest.json'),
      });
      void this.app.transport.warm({ loadCatalog: true }).catch(() => undefined);
      await this.refreshShelf();
      const hintedRunId = runIdHintFromLocation();
      if (hintedRunId !== null) {
        const mismatch = await this.kindMismatchForRun(hintedRunId);
        if (mismatch !== null) {
          // Another mode's save: leave the shelf/setup untouched (no activation).
          this.state = null;
          this.notice = mismatch;
        } else {
          this.state = await this.app.session.selectSlot(hintedRunId);
          this.error = null;
          this.notice = null;
        }
      } else {
        const snapshot = await this.app.session.loadActive();
        const loaded = snapshot.state;
        if (loaded !== null && !stateMatchesExpectedKind(loaded, this.expectedKind)) {
          this.state = null;
          this.notice = kindMismatchNotice(this.expectedKind!, runKindOfState(loaded));
        } else {
          this.state = loaded;
          this.error = null;
          this.notice = null;
        }
      }
    } catch (error) {
      this.state = null;
      this.error = controllerErrorMessage(error);
    } finally {
      this.loading = false;
      this.initialized = true;
    }
  }

  dispose(): void {
    this.lastPlayback = null;
    this.disposed = true;
    for (const controller of this.queryControllers.values()) controller.abort();
    this.queryControllers.clear();
    this.queryCache.clear();
    this.app?.transport.dispose();
    this.app = null;
  }

  /**
   * Returns a mismatch notice when `runId` belongs to the other mode, else
   * null. Peeks the stored state without activating it, so a mismatched run
   * never becomes the active save through this route.
   */
  private async kindMismatchForRun(runId: string): Promise<string | null> {
    if (this.expectedKind === undefined || this.app === null) return null;
    const summary = this.summaries.find((entry) => entry.runId === runId);
    if (summary !== undefined) {
      return summaryMatchesExpectedKind(summary, this.expectedKind)
        ? null
        : kindMismatchNotice(this.expectedKind, summary.kind === 'rebuild-rush' ? 'rebuild-rush' : 'franchise');
    }
    try {
      const peeked = await this.app.repository.loadRun(runId);
      if (peeked !== null && !stateMatchesExpectedKind(peeked, this.expectedKind)) {
        return kindMismatchNotice(this.expectedKind, runKindOfState(peeked));
      }
    } catch {
      // Let the normal select path surface the load error.
    }
    return null;
  }

  /** Reloads shelf summaries + scenario records (errors land in `shelfError`). */
  async refreshShelf(): Promise<void> {
    if (this.app === null) return;
    try {
      const { repository } = getUniversePersistence();
      const [summaries, activeIds] = await Promise.all([repository.listSummaries({ scope: 'full-roster' }), listActiveRunIds()]);
      if (this.disposed) return;
      this.summaries = summaries;
      const active = summaries.find((summary) => activeIds.has(summary.runId) && summaryMatchesExpectedKind(summary, this.expectedKind));
      this.activeRunId = active?.runId ?? null;
      this.records = await this.app.session.listScenarioRecords();
      try {
        this.slots = await this.app.session.listSlots();
      } catch {
        this.slots = [];
      }
      this.shelfError = null;
    } catch (error) {
      if (!this.disposed) this.shelfError = controllerErrorMessage(error);
    }
  }

  /** Returns to the shelf/setup screens without deleting anything. */
  backToShelf(): void {
    this.lastPlayback = null;
    this.state = null;
    this.error = null;
    this.notice = null;
    void this.refreshShelf();
  }

  async selectRun(runId: string): Promise<void> {
    if (this.app === null || this.isBusy) return;
    this.lastPlayback = null;
    this.busyLabel = 'Opening save';
    this.activeActionRunId = runId;
    this.error = null;
    try {
      const mismatch = await this.kindMismatchForRun(runId);
      if (mismatch !== null) {
        this.state = null;
        this.notice = mismatch;
        return;
      }
      const next = await this.app.session.selectSlot(runId);
      if (!stateMatchesExpectedKind(next, this.expectedKind)) {
        this.state = null;
        this.notice = kindMismatchNotice(this.expectedKind!, runKindOfState(next));
        return;
      }
      this.state = next;
      this.queryCache.clear();
      this.notice = null;
      await this.refreshShelf();
    } catch (error) {
      this.error = controllerErrorMessage(error);
    } finally {
      this.busyLabel = null;
      this.activeActionRunId = null;
    }
  }

  /** Alias for `selectRun` (shelf terminology). */
  async openRun(runId: string): Promise<void> {
    await this.selectRun(runId);
  }

  /** Alias for `selectRun` (session terminology). */
  async selectSlot(runId: string): Promise<void> {
    await this.selectRun(runId);
  }

  async deleteRun(runId: string): Promise<void> {
    if (this.app === null || this.isBusy) return;
    this.lastPlayback = null;
    this.busyLabel = 'Deleting save';
    this.activeActionRunId = runId;
    this.error = null;
    try {
      await this.app.session.deleteSlot(runId);
      const snapshot = this.app.session.getSnapshot().state;
      this.state =
        this.expectedKind !== undefined && snapshot !== null && !stateMatchesExpectedKind(snapshot, this.expectedKind) ? null : snapshot;
      this.queryCache.clear();
      await this.refreshShelf();
    } catch (error) {
      this.error = controllerErrorMessage(error);
    } finally {
      this.busyLabel = null;
      this.activeActionRunId = null;
    }
  }

  async renameRun(runId: string, name: string): Promise<void> {
    if (this.app === null || this.isBusy) return;
    this.busyLabel = 'Renaming save';
    this.activeActionRunId = runId;
    this.error = null;
    try {
      await this.app.session.renameSlot(runId, name);
      await this.refreshShelf();
    } catch (error) {
      this.error = controllerErrorMessage(error);
    } finally {
      this.busyLabel = null;
      this.activeActionRunId = null;
    }
  }

  async loadStartingSeasons(force = false): Promise<UniverseStartingSeason[]> {
    if (this.app === null) return [];
    if (!force && this.startingSeasons.length > 0) return this.startingSeasons;
    const seasons = await this.app.session.listStartingSeasons();
    this.startingSeasons = seasons;
    return seasons;
  }

  async listDraftPlayers(seasonKey: string) {
    if (this.app === null) return [];
    return this.app.session.listDraftPlayers(seasonKey);
  }

  async startUniverse(setup: UniverseSetup, name: string): Promise<void> {
    if (this.app === null || this.isBusy) return;
    this.lastPlayback = null;
    this.busyLabel = 'Creating your universe';
    this.error = null;
    this.notice = null;
    try {
      this.state = await this.app.session.startUniverse(setup, name);
      this.queryCache.clear();
      await this.refreshShelf();
    } catch (error) {
      this.error = controllerErrorMessage(error);
    } finally {
      this.busyLabel = null;
    }
  }

  async startFranchise(setup: Extract<UniverseSetup, { kind: 'franchise' }>, name: string): Promise<void> {
    await this.startUniverse(setup, name);
  }

  async startFantasyDraft(setup: Extract<UniverseSetup, { kind: 'fantasy-draft' }>, name: string): Promise<void> {
    await this.startUniverse(setup, name);
  }

  async startRebuildScenario(scenarioId: Extract<UniverseSetup, { kind: 'hot-seat' }>['scenarioId'], name: string): Promise<void> {
    await this.startUniverse({ kind: 'hot-seat', scenarioId }, name);
  }

  /**
   * Dispatches one typed command draft through the session queue. Accepted
   * outcomes adopt + announce; rejections surface their engine message and
   * change nothing; failures (worker/storage) surface and keep the last
   * durable state on screen.
   */
  async dispatch(draft: UniverseCommandDraft, busyLabel = 'Working'): Promise<UniverseDispatchOutcome | null> {
    if (this.app === null || this.state === null || this.isBusy) return null;
    this.busyLabel = busyLabel;
    this.error = null;
    try {
      const outcome = await this.app.session.dispatch(draft);
      this.state = outcome.state;
      this.queryCache.clear();
      // A recorded sim hands back its replay on the command result; any
      // other dispatch moves the revision past it, so it is dropped.
      this.lastPlayback =
        outcome.result.status === 'accepted' && outcome.result.playback !== undefined
          ? {
              playback: outcome.result.playback,
              runId: outcome.result.runId,
              revision: outcome.state.revision,
              commandType: outcome.result.commandType,
              capturedAtIso: new Date().toISOString(),
            }
          : null;
      if (outcome.result.status === 'rejected') {
        this.error = outcome.result.rejection?.message ?? outcome.result.summary;
        this.notice = null;
      } else {
        this.notice = outcome.result.summary;
      }
      await this.refreshShelf();
      return outcome;
    } catch (error) {
      this.error = controllerErrorMessage(error);
      return null;
    } finally {
      this.busyLabel = null;
    }
  }

  /**
   * Runs a worker query against the active state, cached per revision.
   * Superseded in-flight queries for the same key are aborted. Aborted
   * queries resolve to null; other failures throw for the calling section
   * to surface locally.
   */
  async query<K extends UniverseQueryKey>(
    key: K,
    params?: UniverseQueryInput<K>,
    options: { force?: boolean } = {},
  ): Promise<UniverseQueryResult<K> | null> {
    const state = this.state;
    const transport = this.app?.transport ?? null;
    if (state === null || transport === null) return null;
    const cacheKey = `${key}:${params === undefined ? '' : JSON.stringify(params)}`;
    const cached = this.queryCache.get(cacheKey);
    if (cached !== undefined && cached.revision === state.revision && options.force !== true) {
      return cached.value as UniverseQueryResult<K>;
    }
    this.queryControllers.get(cacheKey)?.abort();
    const controller = new AbortController();
    this.queryControllers.set(cacheKey, controller);
    try {
      const value = await transport.query(key, state, params, { signal: controller.signal, expectedRevision: state.revision });
      if (this.state?.revision === state.revision && !controller.signal.aborted) {
        this.queryCache.set(cacheKey, { revision: state.revision, value });
      }
      return value;
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) return null;
      throw error;
    } finally {
      if (this.queryControllers.get(cacheKey) === controller) {
        this.queryControllers.delete(cacheKey);
      }
    }
  }

  /** Catalog query (starting seasons / draft pool) through the transport. */
  async catalogQuery<K extends 'startingSeasons' | 'draftPlayers'>(
    key: K,
    params?: { seasonKey: string },
  ): Promise<UniverseCatalogQueryResult<K> | null> {
    const transport = this.app?.transport ?? null;
    if (transport === null) return null;
    try {
      if (key === 'startingSeasons') {
        return (await transport.listStartingSeasons()) as UniverseCatalogQueryResult<K>;
      }
      return (await transport.listDraftPlayers(params?.seasonKey ?? '')) as UniverseCatalogQueryResult<K>;
    } catch (error) {
      if (isAbortError(error)) return null;
      throw error;
    }
  }

  cancelQuery(key: UniverseQueryKey, params?: unknown): void {
    const cacheKey = `${key}:${params === undefined ? '' : JSON.stringify(params)}`;
    this.queryControllers.get(cacheKey)?.abort();
  }
}

function runIdHintFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const runId = new URLSearchParams(window.location.search).get('runId');
    return runId !== null && runId.trim() !== '' ? runId.trim() : null;
  } catch {
    return null;
  }
}

export function createFranchiseController(options: FranchiseControllerOptions = {}): FranchiseController {
  return new FranchiseController(options);
}
