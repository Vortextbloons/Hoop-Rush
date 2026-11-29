import {
  advanceHoopLegacyFixture,
  createHoopLegacyUniverse,
  openHoopLegacyUniverse,
  type HoopLegacyFixtureSimulator,
  type HoopLegacyUniverseRepositoryPort,
  type HoopLegacyUniverseSnapshot,
} from '@hoop-rush/application/hoop-legacy';
import type {
  CommandId,
  EraSimulationProfile,
  HoopLegacyScheduledFixture,
  ModernRoster,
  Seed,
} from '@hoop-rush/data-contracts';
import { SaveLoadError } from '@hoop-rush/persistence';
import { errorMessageOf } from '#lib/errors.js';
import { newSeasonId, seasonRootSeed } from '#lib/ids.js';
import { getPersistence } from '#lib/persistence.js';
import { loadHoopLegacySimulationProfile } from './hoop-legacy-assets.js';
import {
  hoopLegacyFixtureViewOf,
  hoopLegacyScoreViewOf,
  hoopLegacyUniverseViewOf,
} from './hoop-legacy-presenter.js';
import type { HoopLegacyViewState } from './hoop-legacy-view.js';
import { loadModernRoster } from './modern-roster.js';
import {
  createHoopLegacyWorkerRunner,
  type HoopLegacyWorkerRunner,
} from './hoop-legacy-worker-runner.js';

/** The foundation keeps one stable local universe until multiple universes arrive. */
export const HOOP_LEGACY_FOUNDATION_UNIVERSE_ID = 'hoop-legacy-foundation';

type HoopLegacyLocalRepository = HoopLegacyUniverseRepositoryPort & {
  delete(universeId: string): Promise<void>;
};

type RetryKind = 'load' | 'create' | 'simulate';

export interface HoopLegacyControllerDependencies {
  readonly repository?: HoopLegacyLocalRepository;
  readonly universeId?: string;
  readonly loadRoster?: () => Promise<ModernRoster>;
  readonly loadProfile?: () => Promise<EraSimulationProfile>;
  readonly simulateFixture?: HoopLegacyFixtureSimulator;
  readonly createWorker?: () => HoopLegacyWorkerRunner;
  readonly createSeed?: () => Seed;
  readonly nowIso?: () => string;
  readonly commandIdFor?: (revision: number) => CommandId;
}

/**
 * Owns the foundation route's single durable universe. Opening only reads Dexie;
 * packaged roster and profile data load when the league is created. Advancing
 * uses the pinned copies stored with the universe.
 */
export class HoopLegacyController {
  #snapshot = $state.raw<HoopLegacyUniverseSnapshot | null>(null);
  #loaded = $state(false);
  #loading = $state(false);
  #loadingMessage = $state<string | null>(null);
  #simulating = $state(false);
  #simulationFixture = $state.raw<HoopLegacyScheduledFixture | null>(null);
  #error = $state<string | null>(null);
  #recoverable = $state(true);

  #repository: HoopLegacyLocalRepository | null;
  #repositoryPort: HoopLegacyLocalRepository | null = null;
  #universeId: string;
  #loadRoster: () => Promise<ModernRoster>;
  #loadProfile: () => Promise<EraSimulationProfile>;
  #simulateFixture: HoopLegacyFixtureSimulator | null;
  #createWorker: () => HoopLegacyWorkerRunner;
  #worker: HoopLegacyWorkerRunner | null = null;
  #createSeed: () => Seed;
  #nowIso: () => string;
  #commandIdFor: (revision: number) => CommandId;

  #retryKind: RetryKind = 'load';
  #busy = false;
  #disposed = false;
  #commandIds = new Map<number, CommandId>();

  constructor(dependencies: HoopLegacyControllerDependencies = {}) {
    this.#repository = dependencies.repository ?? null;
    this.#universeId = dependencies.universeId ?? HOOP_LEGACY_FOUNDATION_UNIVERSE_ID;
    this.#loadRoster = dependencies.loadRoster ?? loadModernRoster;
    this.#loadProfile = dependencies.loadProfile ?? loadHoopLegacySimulationProfile;
    this.#simulateFixture = dependencies.simulateFixture ?? null;
    this.#createWorker = dependencies.createWorker ?? createHoopLegacyWorkerRunner;
    this.#createSeed = dependencies.createSeed ?? seasonRootSeed;
    this.#nowIso = dependencies.nowIso ?? (() => new Date().toISOString());
    this.#commandIdFor =
      dependencies.commandIdFor ?? ((revision) => newSeasonId(`hoop-legacy-r${String(revision)}`));
  }

  get view(): HoopLegacyViewState {
    if (this.#error !== null) {
      return { phase: 'error', message: this.#error, recoverable: this.#recoverable };
    }
    if (this.#loading || !this.#loaded) {
      return {
        phase: 'loading',
        ...(this.#loadingMessage === null ? {} : { message: this.#loadingMessage }),
      };
    }
    const snapshot = this.#snapshot;
    if (snapshot === null) return { phase: 'launch' };
    const universe = hoopLegacyUniverseViewOf(snapshot.universe);
    if (this.#simulating) {
      const fixture = this.#simulationFixture;
      if (fixture === null) return { phase: 'loading' };
      return {
        phase: 'simulating',
        universe,
        fixture: hoopLegacyFixtureViewOf(snapshot.universe, fixture),
        progress: null,
      };
    }
    const facts = snapshot.latestFacts;
    if (facts !== null) {
      const savedFixture = snapshot.universe.fixtures[facts.scheduleOrder];
      if (savedFixture === undefined) {
        return {
          phase: 'error',
          message: 'The saved result does not match the league schedule.',
          recoverable: false,
        };
      }
      return {
        phase: 'saved',
        universe,
        fixture: hoopLegacyFixtureViewOf(snapshot.universe, savedFixture),
        score: hoopLegacyScoreViewOf(facts),
        nextFixture:
          snapshot.nextFixture === null
            ? null
            : hoopLegacyFixtureViewOf(snapshot.universe, snapshot.nextFixture),
      };
    }
    if (snapshot.nextFixture === null) {
      return {
        phase: 'error',
        message: 'The league has no scheduled game.',
        recoverable: true,
      };
    }
    return {
      phase: 'ready',
      universe,
      fixture: hoopLegacyFixtureViewOf(snapshot.universe, snapshot.nextFixture),
    };
  }

  load(): Promise<void> {
    return this.#run('load', 'Opening your universe', async () => {
      const snapshot = await this.#open();
      if (this.#isDisposed()) return;
      this.#applySnapshot(snapshot);
      this.#loaded = true;
    });
  }

  abandonRun(): Promise<void> {
    return this.#run('load', 'Abandoning your run', async () => {
      await this.#requireRepository().delete(this.#universeId);
      if (this.#isDisposed()) return;
      this.#applySnapshot(null);
      this.#commandIds.clear();
      this.#loaded = true;
    });
  }

  createUniverse(): Promise<void> {
    return this.#run('create', 'Creating the modern league', async () => {
      if (this.#snapshot !== null) return;
      const [roster, profile] = await Promise.all([this.#loadRoster(), this.#loadProfile()]);
      if (this.#isDisposed()) return;
      let created: HoopLegacyUniverseSnapshot;
      try {
        created = await createHoopLegacyUniverse(
          {
            universeId: this.#universeId,
            universeKind: 'standard',
            seed: this.#createSeed(),
            roster,
            profile,
            createdAtIso: this.#nowIso(),
          },
          { repository: this.#requireRepository() },
        );
      } catch (error) {
        const existing = await this.#open();
        if (existing === null) throw error;
        created = existing;
      }
      if (this.#isDisposed()) return;
      this.#applySnapshot(created);
      this.#loaded = true;
    });
  }

  simulate(): Promise<void> {
    if (this.#busy || this.#isDisposed()) return Promise.resolve();
    const snapshot = this.#snapshot;
    const fixture = snapshot?.nextFixture ?? null;
    if (snapshot === null || fixture === null) return Promise.resolve();
    this.#busy = true;
    this.#error = null;
    this.#recoverable = true;
    this.#retryKind = 'simulate';
    this.#simulating = true;
    this.#simulationFixture = fixture;
    const expectedRevision = snapshot.universe.revision;
    return (async () => {
      try {
        // A retry after a committed-but-unconfirmed write, or another tab's
        // advance, must publish the stored checkpoint instead of simulating again.
        const current = await this.#open();
        if (this.#isDisposed()) return;
        if (current !== null && current.universe.revision !== expectedRevision) {
          this.#applySnapshot(current);
          this.#retryKind = 'load';
          return;
        }
        const outcome = await advanceHoopLegacyFixture(
          {
            universeId: snapshot.universe.universeId,
            expectedRevision,
            commandId: this.#commandIdOf(expectedRevision),
          },
          {
            repository: this.#requireRepository(),
            simulateFixture: this.#simulator(),
          },
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          this.#applySnapshot((await this.#open()) ?? snapshot);
        } else {
          this.#applySnapshot({
            universe: outcome.universe,
            nextFixture: outcome.nextFixture,
            latestFacts: outcome.latestFacts,
          });
        }
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#error = errorMessageOf(error);
        this.#recoverable = !(error instanceof SaveLoadError);
      } finally {
        if (!this.#isDisposed()) {
          this.#busy = false;
          this.#simulating = false;
          this.#simulationFixture = null;
        }
      }
    })();
  }

  retry(): Promise<void> {
    if (this.#busy) return Promise.resolve();
    this.#error = null;
    if (this.#retryKind === 'simulate') return this.simulate();
    if (this.#retryKind === 'create') return this.createUniverse();
    return this.load();
  }

  dispose(): void {
    this.#disposed = true;
    this.#worker?.dispose();
    this.#worker = null;
  }

  #isDisposed(): boolean {
    return this.#disposed;
  }

  #applySnapshot(snapshot: HoopLegacyUniverseSnapshot | null): void {
    this.#snapshot = snapshot;
  }

  async #run(kind: RetryKind, message: string, action: () => Promise<void>): Promise<void> {
    if (this.#busy || this.#isDisposed()) return;
    this.#busy = true;
    this.#error = null;
    this.#recoverable = true;
    this.#retryKind = kind;
    this.#loading = true;
    this.#loadingMessage = message;
    try {
      await action();
    } catch (error) {
      if (!this.#isDisposed()) {
        this.#error = errorMessageOf(error);
        this.#recoverable = !(error instanceof SaveLoadError);
      }
    } finally {
      if (!this.#isDisposed()) {
        this.#busy = false;
        this.#loading = false;
        this.#loadingMessage = null;
      }
    }
  }

  #open(): Promise<HoopLegacyUniverseSnapshot | null> {
    return openHoopLegacyUniverse(
      { universeId: this.#universeId },
      { repository: this.#requireRepository() },
    );
  }

  #requireRepository(): HoopLegacyLocalRepository {
    this.#repositoryPort ??= this.#repository ?? getPersistence().hoopLegacyUniverseRepository;
    return this.#repositoryPort;
  }

  #simulator(): HoopLegacyFixtureSimulator {
    if (this.#simulateFixture !== null) return this.#simulateFixture;
    this.#worker ??= this.#createWorker();
    return this.#worker;
  }

  #commandIdOf(revision: number): CommandId {
    let commandId = this.#commandIds.get(revision);
    if (commandId === undefined) {
      commandId = this.#commandIdFor(revision);
      this.#commandIds.set(revision, commandId);
    }
    return commandId;
  }
}
