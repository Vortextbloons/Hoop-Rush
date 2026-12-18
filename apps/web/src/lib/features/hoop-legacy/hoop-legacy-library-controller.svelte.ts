import {
  archiveHoopLegacyUniverse,
  createHoopLegacyUniverseInLibrary,
  exportHoopLegacyUniverse,
  importHoopLegacyUniverse,
  listHoopLegacyUniverses,
  openHoopLegacyUniverse,
  resumeHoopLegacyUniverse,
  type HoopLegacyLibraryRepositoryPort,
  type HoopLegacySeasonRepositoryPort,
  type HoopLegacyUniverseSnapshot,
} from '@hoop-rush/application/hoop-legacy';
import {
  HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES,
  idSchema,
  isHoopLegacyUnavailableUniverseLibraryEntry,
  type HoopLegacyUnavailableUniverseLibraryEntry,
  type HoopLegacyUniverseLibraryEntry,
  type HoopLegacyUniverseLibraryItem,
} from '@hoop-rush/data-contracts';
import { randomHex } from '#lib/ids.js';
import { getPersistence } from '#lib/persistence.js';
import {
  HoopLegacyController,
  type HoopLegacyUniverseCreationRequest,
} from './hoop-legacy-controller.svelte.js';
import type { HoopLegacyControllerDependencies } from './hoop-legacy-controller.svelte.js';
import {
  hoopLegacyInitialUniverseId,
  hoopLegacyIsQuotaError,
  hoopLegacyLibraryErrorMessage,
  hoopLegacyLibrarySavesOf,
  hoopLegacyUniqueUniverseName,
} from './hoop-legacy-library-presenter.js';
import type {
  HoopLegacyBackupFile,
  HoopLegacyLibraryFeedbackView,
  HoopLegacyLibraryViewProps,
  HoopLegacySaveBarViewProps,
} from './hoop-legacy-library-view.js';
import { hoopLegacyEraLabel } from './hoop-legacy-presenter.js';
import { hoopLegacyCareerModeLabel } from './hoop-legacy-setup-view.js';
import { runHoopLegacyTask } from './hoop-legacy-controller-lifecycle.js';

export const HOOP_LEGACY_SELECTION_STORAGE_KEY = 'hoop-rush:hoop-legacy:selected-universe';

export type HoopLegacyLibraryUniverseRepository = HoopLegacySeasonRepositoryPort & {
  delete(universeId: string): Promise<void>;
  deleteUnavailable(universeId: string): Promise<boolean>;
};

export interface HoopLegacySelectionStore {
  read(): string | null;
  write(universeId: string): void;
  clear(): void;
}

export interface HoopLegacyBackupDownload {
  readonly fileName: string;
  readonly json: string;
}

type JourneyDependencies = Omit<
  HoopLegacyControllerDependencies,
  'repository' | 'universeId' | 'createUniverse' | 'onUniverseAbandoned'
>;

export interface HoopLegacyLibraryControllerDependencies {
  readonly universeRepository?: HoopLegacyLibraryUniverseRepository;
  readonly libraryRepository?: HoopLegacyLibraryRepositoryPort;
  readonly selection?: HoopLegacySelectionStore;
  readonly createUniverseId?: () => string;
  readonly downloadFile?: (file: HoopLegacyBackupDownload) => void;
  /** Loaders, worker, seed, clock, and builder overrides for opened saves. */
  readonly journey?: JourneyDependencies;
}

function browserSelectionStore(): HoopLegacySelectionStore {
  function storage(): Storage | null {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  }
  return {
    read: () => {
      const raw = storage()?.getItem(HOOP_LEGACY_SELECTION_STORAGE_KEY) ?? null;
      if (raw === null) return null;
      const parsed = idSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    },
    write: (universeId) => {
      storage()?.setItem(HOOP_LEGACY_SELECTION_STORAGE_KEY, universeId);
    },
    clear: () => {
      storage()?.removeItem(HOOP_LEGACY_SELECTION_STORAGE_KEY);
    },
  };
}

function downloadBackupFile(file: HoopLegacyBackupDownload): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('This browser cannot save a backup file.');
  }
  const url = URL.createObjectURL(new Blob([file.json], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}

function byteSizeLabel(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${String(Math.max(1, Math.round(bytes / (1024 * 1024))))} MB`;
}

/**
 * Owns the local save shelf. Each opened universe gets its own journey
 * controller, so switching saves never inherits another universe's builder,
 * decision, or playback state. The selected universe id is stored so a reload
 * returns to the same durable save rather than the first row in the list.
 */
export class HoopLegacyLibraryController {
  #entries = $state.raw<readonly HoopLegacyUniverseLibraryItem[]>([]);
  #loading = $state(false);
  #loaded = $state(false);
  #busy = $state(false);
  #busyLabel = $state<string | null>(null);
  #feedback = $state.raw<HoopLegacyLibraryFeedbackView | null>(null);
  #active = $state.raw<HoopLegacyController | null>(null);
  #activeUniverseId = $state.raw<string | null>(null);
  #selectedUniverseId = $state.raw<string | null>(null);

  #dependencies: HoopLegacyLibraryControllerDependencies;
  #libraryRepository: HoopLegacyLibraryRepositoryPort | null = null;
  #universeRepository: HoopLegacyLibraryUniverseRepository | null = null;
  #selection: HoopLegacySelectionStore;
  #nowIso: () => string;
  #createUniverseId: () => string;
  #downloadFile: (file: HoopLegacyBackupDownload) => void;
  #disposed = false;

  constructor(dependencies: HoopLegacyLibraryControllerDependencies = {}) {
    this.#dependencies = dependencies;
    this.#selection = dependencies.selection ?? browserSelectionStore();
    this.#nowIso = dependencies.journey?.nowIso ?? (() => new Date().toISOString());
    this.#createUniverseId =
      dependencies.createUniverseId ?? (() => idSchema.parse(`hoop-legacy-${randomHex(12)}`));
    this.#downloadFile = dependencies.downloadFile ?? downloadBackupFile;
  }

  get phase(): 'loading' | 'library' | 'journey' {
    if (this.#active !== null) return 'journey';
    if (!this.#loaded || this.#loading) return 'loading';
    return 'library';
  }

  get journey(): HoopLegacyController | null {
    return this.#active;
  }

  get libraryView(): HoopLegacyLibraryViewProps {
    const saves = hoopLegacyLibrarySavesOf(this.#entries, this.#selectedUniverseId);
    return {
      saves,
      currentUniverseId: this.#selectedUniverseId,
      loading: this.#loading && !this.#loaded,
      busy: this.#busy || this.#loading,
      busyLabel: this.#busyLabel ?? (this.#loading ? 'Reading your saves' : null),
      feedback: this.#feedback,
      onOpen: (universeId) => {
        void this.openUniverse(universeId);
      },
      onCreate: () => this.newUniverse(),
      onArchive: (universeId) => {
        void this.setArchived(universeId, true);
      },
      onResume: (universeId) => {
        void this.setArchived(universeId, false);
      },
      onExport: (universeId) => {
        void this.exportBackup(universeId);
      },
      onImport: (file) => {
        void this.importBackup(file);
      },
      onDeleteUnavailable: (universeId) => {
        void this.deleteUnavailable(universeId);
      },
      onRetry: () => this.load(),
      onDismissFeedback: () => {
        this.#feedback = null;
      },
    };
  }

  get saveBarView(): HoopLegacySaveBarViewProps | null {
    const active = this.#active;
    if (active === null) return null;
    const entry = this.#entryOf(this.#activeUniverseId);
    const setup = active.view.phase === 'setup';
    return {
      name: setup ? null : (entry?.name ?? null),
      metaLabel: setup
        ? 'Not created yet'
        : entry === null
          ? 'Saved universe'
          : `${entry.seasonKey} · ${entry.universeKind === 'custom' ? 'The Lab' : 'Standard league'}`,
      archived: entry?.archived ?? false,
      busy: this.#busy,
      onOpenLibrary: () => {
        this.openLibrary();
      },
      onResume: () => {
        if (entry !== null) void this.setArchived(entry.universeId, false);
      },
    };
  }

  load(): Promise<void> {
    if (this.#isDisposed() || this.#busy) return Promise.resolve();
    this.#loading = true;
    this.#feedback = null;
    return runHoopLegacyTask({
      isDisposed: () => this.#isDisposed(),
      execute: async () => {
        const entries = await this.#list();
        if (this.#isDisposed()) return;
        this.#entries = entries;
        const stored = this.#selection.read();
        const initial = hoopLegacyInitialUniverseId(entries, stored);
        if (initial === null) {
          if (
            stored !== null &&
            !entries.some(
              (entry) =>
                !isHoopLegacyUnavailableUniverseLibraryEntry(entry) && entry.universeId === stored,
            )
          ) {
            this.#selection.clear();
          }
          return;
        }
        await this.#openJourney(initial, { persist: true });
      },
      onResult: () => {},
      onError: (error) => {
        this.#feedback = {
          tone: 'danger',
          title: 'Saves could not be read',
          message: hoopLegacyLibraryErrorMessage(error),
        };
      },
      onFinish: () => {
        this.#loading = false;
        this.#loaded = true;
      },
    });
  }

  async openUniverse(universeId: string): Promise<void> {
    if (this.#busy || this.#isDisposed()) return;
    const entry = this.#entryOf(universeId);
    if (entry === null) {
      const unavailable = this.#entries.some(
        (item) =>
          isHoopLegacyUnavailableUniverseLibraryEntry(item) && item.universeId === universeId,
      );
      this.#feedback = unavailable
        ? {
            tone: 'danger',
            title: 'That save needs a new career',
            message:
              'It was created with an earlier save format. V1.5 needs a new career; this save stays on this device until you delete it.',
          }
        : {
            tone: 'danger',
            title: 'That save is no longer on this device',
            message: 'Choose another save or start a new universe.',
          };
      return;
    }
    await this.#withBusy(`Opening ${entry.name}`, async () => {
      await this.#openJourney(entry.universeId, { persist: true });
      this.#feedback = null;
    });
  }

  async newUniverse(): Promise<void> {
    if (this.#busy || this.#isDisposed()) return;
    this.#active?.dispose();
    this.#activeUniverseId = null;
    const controller = this.#createController(idSchema.parse(`hoop-legacy-draft-${randomHex(8)}`));
    this.#active = controller;
    this.#feedback = null;
    await controller.load();
  }

  openLibrary(): void {
    if (this.#busy) return;
    this.#active?.dispose();
    this.#active = null;
    this.#activeUniverseId = null;
    this.#feedback = null;
  }

  async setArchived(universeId: string, archived: boolean): Promise<void> {
    if (this.#busy || this.#isDisposed()) return;
    const entry = this.#entryOf(universeId);
    if (entry === null) return;
    await this.#withBusy(archived ? 'Archiving save' : 'Resuming save', async () => {
      const updated = archived
        ? await archiveHoopLegacyUniverse({ universeId }, this.#libraryDependencies())
        : await resumeHoopLegacyUniverse({ universeId }, this.#libraryDependencies());
      this.#upsertEntry(updated);
      this.#feedback = {
        tone: 'positive',
        title: archived ? 'Save archived' : 'Save resumed',
        message: archived
          ? `“${updated.name}” moved off the active shelf. It stays on this device.`
          : `“${updated.name}” is back on the active shelf.`,
      };
    });
  }

  /** Deletes only the incompatible save the player confirmed, never anything else. */
  async deleteUnavailable(universeId: string): Promise<void> {
    if (this.#busy || this.#isDisposed()) return;
    const entry = this.#entries.find(
      (item): item is HoopLegacyUnavailableUniverseLibraryEntry =>
        isHoopLegacyUnavailableUniverseLibraryEntry(item) && item.universeId === universeId,
    );
    if (entry === undefined) return;
    await this.#withBusy('Deleting unavailable save', async () => {
      const deleted = await this.#universeRepositoryOf().deleteUnavailable(universeId);
      if (!deleted) {
        this.#entries = await this.#list();
        this.#feedback = {
          tone: 'danger',
          title: 'Save not deleted',
          message:
            'This save changed or was removed elsewhere, so nothing was deleted. The library has been refreshed.',
        };
        return;
      }
      this.#entries = this.#entries.filter((item) => item.universeId !== universeId);
      if (this.#selectedUniverseId === universeId) {
        this.#selectedUniverseId = null;
        this.#selection.clear();
      }
      this.#feedback = {
        tone: 'positive',
        title: 'Save deleted',
        message: `“${entry.label}” was removed from this device. Your other saves are unchanged.`,
      };
    });
  }

  async exportBackup(universeId: string): Promise<void> {
    if (this.#busy || this.#isDisposed()) return;
    const entry = this.#entryOf(universeId);
    if (entry === null) return;
    await this.#withBusy('Preparing backup', async () => {
      const exported = await exportHoopLegacyUniverse({ universeId }, this.#libraryDependencies());
      this.#downloadFile({ fileName: exported.fileName, json: exported.json });
      this.#feedback = {
        tone: 'positive',
        title: 'Backup downloaded',
        message: `${exported.fileName} (${byteSizeLabel(exported.byteLength)}). Keep it with your other saves.`,
      };
    });
  }

  async importBackup(file: HoopLegacyBackupFile): Promise<void> {
    if (this.#busy || this.#isDisposed()) return;
    this.#feedback = null;
    if (file.size > HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES) {
      this.#feedback = {
        tone: 'danger',
        title: 'Backup is too large',
        message: `This file is ${byteSizeLabel(file.size)}. Hoop Legacy backups are capped at ${byteSizeLabel(HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES)}.`,
      };
      return;
    }
    await this.#withBusy('Restoring backup', async () => {
      let json: string;
      try {
        json = await file.text();
      } catch (error) {
        this.#feedback = {
          tone: 'danger',
          title: 'Backup could not be read',
          message: hoopLegacyLibraryErrorMessage(error),
        };
        return;
      }
      const result = await importHoopLegacyUniverse({ json }, this.#libraryDependencies());
      if (result.status === 'rejected') {
        const conflict = result.reason === 'conflict';
        const details = [
          ...(result.diagnostics ?? []),
          ...(result.conflictingIds ?? []).map((id) => `Existing record: ${id}`),
        ];
        this.#feedback = {
          tone: 'danger',
          title: conflict ? 'This backup is already saved' : 'Backup not restored',
          message: conflict
            ? `${result.message}. No existing save was overwritten.`
            : result.message,
          ...(details.length === 0 ? {} : { details }),
        };
        return;
      }
      this.#upsertEntry(result.entry);
      this.#feedback = {
        tone: 'positive',
        title: 'Backup restored',
        message: `“${result.entry.name}” is on this device. Open it from the list when you are ready.`,
      };
    });
  }

  dispose(): void {
    this.#disposed = true;
    this.#active?.dispose();
    this.#active = null;
  }

  #isDisposed(): boolean {
    return this.#disposed;
  }

  async #openJourney(universeId: string, options: { readonly persist: boolean }): Promise<void> {
    this.#active?.dispose();
    const controller = this.#createController(universeId);
    this.#active = controller;
    this.#activeUniverseId = universeId;
    this.#selectedUniverseId = universeId;
    if (options.persist) this.#selection.write(universeId);
    await controller.load();
  }

  #createController(universeId: string): HoopLegacyController {
    return new HoopLegacyController({
      ...this.#dependencies.journey,
      universeId,
      repository: this.#universeRepositoryOf(),
      createUniverse: (input) => this.#createUniverseInLibrary(input),
      onUniverseAbandoned: () => {
        this.#handleUniverseAbandoned();
      },
    });
  }

  async #createUniverseInLibrary(
    input: HoopLegacyUniverseCreationRequest,
  ): Promise<HoopLegacyUniverseSnapshot> {
    this.#busy = true;
    this.#busyLabel = 'Creating the league';
    try {
      return await this.#createUniverseInLibraryOnce(input);
    } finally {
      if (!this.#isDisposed()) {
        this.#busy = false;
        this.#busyLabel = null;
      }
    }
  }

  async #createUniverseInLibraryOnce(
    input: HoopLegacyUniverseCreationRequest,
  ): Promise<HoopLegacyUniverseSnapshot> {
    const { setup, ...creationInput } = input;
    const universeId = this.#nextUniverseId();
    const baseName = `${hoopLegacyCareerModeLabel(setup.mode)} ${hoopLegacyEraLabel(creationInput.profile.eraId)}`;
    const name = hoopLegacyUniqueUniverseName(
      baseName,
      this.#entries
        .filter(
          (item): item is HoopLegacyUniverseLibraryEntry =>
            !isHoopLegacyUnavailableUniverseLibraryEntry(item),
        )
        .map((entry) => entry.name),
    );
    try {
      const creation = await createHoopLegacyUniverseInLibrary(
        { ...creationInput, universeId, name },
        {
          universe: this.#universeRepositoryOf(),
          library: this.#libraryRepositoryOf(),
          nowIso: this.#nowIso,
        },
      );
      this.#upsertEntry(creation.entry);
      this.#rememberCreated(creation.snapshot.universe.universeId);
      return creation.snapshot;
    } catch (error) {
      /**
       * The universe write and its label write are separate. If only the label
       * failed, the save is still readable and listed under its derived name.
       */
      const listed = await this.#list().catch(() => null);
      const found =
        listed?.find(
          (entry): entry is HoopLegacyUniverseLibraryEntry =>
            !isHoopLegacyUnavailableUniverseLibraryEntry(entry) && entry.universeId === universeId,
        ) ?? null;
      const snapshot =
        found === null
          ? null
          : await openHoopLegacyUniverse(
              { universeId },
              { repository: this.#universeRepositoryOf() },
            ).catch(() => null);
      if (found === null || snapshot === null) {
        if (hoopLegacyIsQuotaError(error)) {
          throw new Error(hoopLegacyLibraryErrorMessage(error));
        }
        throw error;
      }
      this.#upsertEntry(found);
      this.#rememberCreated(found.universeId);
      return snapshot;
    }
  }

  #rememberCreated(universeId: string): void {
    this.#activeUniverseId = universeId;
    this.#selectedUniverseId = universeId;
    this.#selection.write(universeId);
  }

  #handleUniverseAbandoned(): void {
    const deleted = this.#activeUniverseId;
    if (deleted !== null) {
      this.#entries = this.#entries.filter((entry) => entry.universeId !== deleted);
    }
    this.#activeUniverseId = null;
    this.#selectedUniverseId = null;
    this.#selection.clear();
  }

  #nextUniverseId(): string {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = this.#createUniverseId();
      if (!this.#entries.some((entry) => entry.universeId === candidate)) return candidate;
    }
    throw new Error('Hoop Legacy could not reserve a new save identity.');
  }

  #upsertEntry(entry: HoopLegacyUniverseLibraryEntry): void {
    this.#entries = [
      ...this.#entries.filter((candidate) => candidate.universeId !== entry.universeId),
      entry,
    ];
  }

  #entryOf(universeId: string | null): HoopLegacyUniverseLibraryEntry | null {
    if (universeId === null) return null;
    const entry = this.#entries.find((item) => item.universeId === universeId);
    return entry === undefined || isHoopLegacyUnavailableUniverseLibraryEntry(entry) ? null : entry;
  }

  #list(): Promise<HoopLegacyUniverseLibraryItem[]> {
    return listHoopLegacyUniverses({}, this.#libraryDependencies());
  }

  #libraryDependencies(): {
    readonly repository: HoopLegacyLibraryRepositoryPort;
    readonly nowIso: () => string;
  } {
    return { repository: this.#libraryRepositoryOf(), nowIso: this.#nowIso };
  }

  #libraryRepositoryOf(): HoopLegacyLibraryRepositoryPort {
    this.#libraryRepository ??=
      this.#dependencies.libraryRepository ?? getPersistence().hoopLegacyLibraryRepository;
    return this.#libraryRepository;
  }

  #universeRepositoryOf(): HoopLegacyLibraryUniverseRepository {
    this.#universeRepository ??=
      this.#dependencies.universeRepository ?? getPersistence().hoopLegacyUniverseRepository;
    return this.#universeRepository;
  }

  #withBusy(label: string, action: () => Promise<void>): Promise<void> {
    if (this.#busy || this.#isDisposed()) return Promise.resolve();
    this.#busy = true;
    this.#busyLabel = label;
    return runHoopLegacyTask({
      isDisposed: () => this.#isDisposed(),
      execute: action,
      onResult: () => {},
      onError: (error) => {
        this.#feedback = {
          tone: 'danger',
          title: 'That action did not finish',
          message: hoopLegacyLibraryErrorMessage(error),
        };
      },
      onFinish: () => {
        this.#busy = false;
        this.#busyLabel = null;
      },
    });
  }
}
