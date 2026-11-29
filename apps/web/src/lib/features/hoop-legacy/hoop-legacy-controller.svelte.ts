import {
  advanceHoopLegacyFixture,
  createHoopLegacyUniverse,
  hoopLegacyNextFixture,
  openHoopLegacyCareer,
  openHoopLegacyUniverse,
  signHoopLegacyUndraftedProspect,
  startHoopLegacyCareer,
  type HoopLegacyCareerSnapshot,
  type HoopLegacyCareerRepositoryPort,
  type HoopLegacyFixtureSimulator,
  type HoopLegacyUniverseRepositoryPort,
  type HoopLegacyUniverseSnapshot,
  type SignHoopLegacyUndraftedProspectInput,
} from '@hoop-rush/application/hoop-legacy';
import {
  HOOP_LEGACY_CREATION_RULES,
  generateHoopLegacyDraftClass,
  hoopLegacyProspectPlayerId,
  previewHoopLegacyBuild,
  type HoopLegacyProspect,
} from '@hoop-rush/engine';
import {
  HOOP_LEGACY_DRAFT_CLASS_SIZE,
  POSITIONS,
  portraitIdSchema,
  type CommandId,
  type EraSimulationProfile,
  type HoopLegacyScheduledFixture,
  type HoopLegacyUndraftedContractKind,
  type HoopRushManifest,
  type ModernRoster,
  type PortraitLibrary,
  type Seed,
} from '@hoop-rush/data-contracts';
import { SaveLoadError } from '@hoop-rush/persistence';
import { errorMessageOf } from '#lib/errors.js';
import { newSeasonId, seasonRootSeed } from '#lib/ids.js';
import { getPersistence } from '#lib/persistence.js';
import {
  HOOP_LEGACY_ERA_IDS,
  loadHoopLegacyManifest,
  loadHoopLegacyPortraitLibrary,
  loadHoopLegacySimulationProfile,
  loadHoopLegacyStartingRoster,
} from './hoop-legacy-assets.js';
import {
  hoopLegacyBuilderInput,
  hoopLegacyBuilderViewOf,
  hoopLegacyHighestAffordableRating,
  hoopLegacyInitialBuilderDraft,
  type HoopLegacyBuilderDraft,
} from './hoop-legacy-builder-presenter.js';
import type {
  HoopLegacyBuilderStageId,
  HoopLegacyBuilderViewProps,
  HoopLegacyIdentityPatch,
  HoopLegacyMeasurementEdit,
  HoopLegacyRatingEdit,
  HoopLegacyRatingNotice,
} from './hoop-legacy-builder-view.js';
import type { HoopLegacyDraftViewProps } from './hoop-legacy-draft-view.js';
import {
  hoopLegacyDraftViewOf,
  hoopLegacyEraOptionsOf,
  hoopLegacyFixtureViewOf,
  hoopLegacyPortraitViewOf,
  hoopLegacyScoreViewOf,
  hoopLegacyUniverseViewOf,
} from './hoop-legacy-presenter.js';
import type {
  HoopLegacyEraOptionView,
  HoopLegacySetupErrorView,
  HoopLegacyUniverseSetupViewProps,
} from './hoop-legacy-setup-view.js';
import type { HoopLegacyViewState } from './hoop-legacy-view.js';
import {
  createHoopLegacyWorkerRunner,
  type HoopLegacyWorkerRunner,
} from './hoop-legacy-worker-runner.js';

/** The foundation keeps one stable local universe until multiple universes arrive. */
export const HOOP_LEGACY_FOUNDATION_UNIVERSE_ID = 'hoop-legacy-foundation';

type HoopLegacyLocalRepository = HoopLegacyUniverseRepositoryPort &
  HoopLegacyCareerRepositoryPort & {
    delete(universeId: string): Promise<void>;
  };

type RetryKind = 'load' | 'create' | 'career' | 'sign' | 'simulate';

interface HoopLegacyUiError {
  readonly message: string;
  readonly recoverable: boolean;
}

export interface HoopLegacyControllerDependencies {
  readonly repository?: HoopLegacyLocalRepository;
  readonly universeId?: string;
  readonly loadManifest?: () => Promise<HoopRushManifest>;
  readonly loadRoster?: (eraId: string) => Promise<ModernRoster>;
  readonly loadProfile?: (eraId: string) => Promise<EraSimulationProfile>;
  readonly loadPortraitLibrary?: () => Promise<PortraitLibrary | null>;
  readonly simulateFixture?: HoopLegacyFixtureSimulator;
  readonly createWorker?: () => HoopLegacyWorkerRunner;
  readonly createSeed?: () => Seed;
  readonly nowIso?: () => string;
  readonly commandIdFor?: (revision: number) => CommandId;
  readonly initialBuild?: HoopLegacyBuilderDraft;
}

/**
 * Owns the single durable Hoop Legacy journey: era setup, rookie build, draft
 * entry or undrafted signing, then the career home and fixture loop. Opening
 * reads only Dexie; packaged roster, profile, and portrait data load when the
 * journey needs them. Advancing uses the pinned copies stored with the universe.
 */
export class HoopLegacyController {
  #snapshot = $state.raw<HoopLegacyUniverseSnapshot | null>(null);
  #careerSnapshot = $state.raw<HoopLegacyCareerSnapshot | null>(null);
  #manifest = $state.raw<HoopRushManifest | null>(null);
  #portraitLibrary = $state.raw<PortraitLibrary | null>(null);
  #eraOptions = $state.raw<readonly HoopLegacyEraOptionView[]>([]);
  #selectedEraId = $state<string | null>(null);
  #builderDraft = $state.raw<HoopLegacyBuilderDraft>(hoopLegacyInitialBuilderDraft());
  #builderStage = $state.raw<HoopLegacyBuilderStageId>('player');
  #revealDraft = $state(false);
  #loaded = $state(false);
  #loading = $state(false);
  #loadingMessage = $state<string | null>(null);
  #simulating = $state(false);
  #simulationFixture = $state.raw<HoopLegacyScheduledFixture | null>(null);
  #error = $state<string | null>(null);
  #recoverable = $state(true);
  #setupError = $state.raw<HoopLegacySetupErrorView | null>(null);
  #builderError = $state.raw<HoopLegacyUiError | null>(null);
  #ratingNotice = $state.raw<HoopLegacyRatingNotice | null>(null);
  #draftError = $state.raw<HoopLegacyUiError | null>(null);

  #repository: HoopLegacyLocalRepository | null;
  #repositoryPort: HoopLegacyLocalRepository | null = null;
  #universeId: string;
  #loadManifest: () => Promise<HoopRushManifest>;
  #loadRoster: (eraId: string) => Promise<ModernRoster>;
  #loadProfile: (eraId: string) => Promise<EraSimulationProfile>;
  #loadPortraitLibrary: () => Promise<PortraitLibrary | null>;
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
  #classSeed: Seed | null = null;
  #classProspects: readonly HoopLegacyProspect[] = [];
  #initialBuild: HoopLegacyBuilderDraft;
  #pendingSigning: Pick<
    SignHoopLegacyUndraftedProspectInput,
    'franchiseId' | 'contractKind'
  > | null = null;

  constructor(dependencies: HoopLegacyControllerDependencies = {}) {
    this.#repository = dependencies.repository ?? null;
    this.#universeId = dependencies.universeId ?? HOOP_LEGACY_FOUNDATION_UNIVERSE_ID;
    this.#loadManifest = dependencies.loadManifest ?? loadHoopLegacyManifest;
    this.#loadRoster = dependencies.loadRoster ?? loadHoopLegacyStartingRoster;
    this.#loadProfile = dependencies.loadProfile ?? loadHoopLegacySimulationProfile;
    this.#loadPortraitLibrary = dependencies.loadPortraitLibrary ?? loadHoopLegacyPortraitLibrary;
    this.#simulateFixture = dependencies.simulateFixture ?? null;
    this.#createWorker = dependencies.createWorker ?? createHoopLegacyWorkerRunner;
    this.#createSeed = dependencies.createSeed ?? seasonRootSeed;
    this.#nowIso = dependencies.nowIso ?? (() => new Date().toISOString());
    this.#commandIdFor =
      dependencies.commandIdFor ?? ((revision) => newSeasonId(`hoop-legacy-r${String(revision)}`));
    this.#initialBuild = dependencies.initialBuild ?? hoopLegacyInitialBuilderDraft();
    this.#builderDraft = this.#initialBuild;
  }

  get manifest(): HoopRushManifest | null {
    return this.#manifest;
  }

  get setupView(): HoopLegacyUniverseSetupViewProps {
    return {
      eras: this.#eraOptions,
      selectedEraId: this.#selectedEraId,
      manifest: this.#manifest,
      busy: this.#busy && this.#retryKind === 'create',
      busyLabel: 'Creating the league…',
      error: this.#setupError,
      onSelectEra: (eraId) => {
        this.selectEra(eraId);
      },
      onContinue: () => this.continueFromSetup(),
      onRetry: () => this.retry(),
    };
  }

  get builderView(): HoopLegacyBuilderViewProps | null {
    const universe = this.#snapshot?.universe ?? null;
    if (universe === null || this.#careerSnapshot?.career != null) return null;
    const portraitPlayerId = hoopLegacyProspectPlayerId(universe.seed, 0);
    const displayName =
      `${this.#builderDraft.firstName} ${this.#builderDraft.lastName}`.trim() || 'Your prospect';
    return hoopLegacyBuilderViewOf({
      stage: this.#builderStage,
      draft: this.#builderDraft,
      seed: universe.seed,
      generatedClass: this.#generatedClassFor(universe.seed),
      manifest: this.#manifest,
      leagueLabel: this.#leagueLabelOf(),
      portrait: hoopLegacyPortraitViewOf(
        this.#portraitLibrary,
        portraitPlayerId,
        displayName,
        this.#builderDraft.portraitId,
      ),
      portraitLibrary: this.#portraitLibrary,
      busy: this.#busy && this.#retryKind === 'career',
      error: this.#builderError,
      ratingNotice: this.#ratingNotice,
      handlers: {
        onStageChange: (stage) => {
          this.setStage(stage);
        },
        onIdentityChange: (patch) => {
          this.setIdentity(patch);
        },
        onPositionChange: (positionId) => {
          this.setPosition(positionId);
        },
        onPortraitSelect: (portraitId) => {
          this.setPortrait(portraitId);
        },
        onMeasurementChange: (edit) => {
          this.setMeasurement(edit);
        },
        onRatingChange: (edit) => {
          this.adjustRating(edit);
        },
        onResetStage: () => {
          this.resetStage();
        },
        onResetBuild: () => {
          this.resetBuild();
        },
        onComplete: () => this.startCareer(),
        onRetry: () => this.retry(),
      },
    });
  }

  get draftView(): HoopLegacyDraftViewProps | null {
    const careerSnapshot = this.#careerSnapshot;
    const universe = this.#snapshot?.universe ?? null;
    if (careerSnapshot === null || universe === null || careerSnapshot.career === null) return null;
    if (careerSnapshot.career.status !== 'awaiting-signing' && !this.#revealDraft) return null;
    return hoopLegacyDraftViewOf({
      universe,
      careerSnapshot,
      manifest: this.#manifest,
      portraitLibrary: this.#portraitLibrary,
      busy: this.#busy && this.#retryKind === 'sign',
      error: this.#draftError,
      onSign: (franchiseId, contractKind) => this.signUndrafted(franchiseId, contractKind),
      onContinue: () => {
        this.continueToCareer();
      },
      onRetry: () => this.retry(),
    });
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
    const careerSnapshot = this.#careerSnapshot;
    if (snapshot === null) return { phase: 'setup' };
    if (careerSnapshot?.career == null) return { phase: 'builder' };
    const career = careerSnapshot.career;
    if (career.status === 'awaiting-signing') return { phase: 'draft' };
    if (this.#revealDraft && careerSnapshot.draft !== null) return { phase: 'draft' };
    const universe = hoopLegacyUniverseViewOf(
      snapshot.universe,
      this.#manifest,
      careerSnapshot,
      this.#portraitLibrary,
    );
    if (this.#simulating) {
      const fixture = this.#simulationFixture;
      if (fixture === null) return { phase: 'loading' };
      return {
        phase: 'simulating',
        universe,
        fixture: hoopLegacyFixtureViewOf(snapshot.universe, fixture, this.#manifest),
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
        fixture: hoopLegacyFixtureViewOf(snapshot.universe, savedFixture, this.#manifest),
        score: hoopLegacyScoreViewOf(facts),
        nextFixture:
          snapshot.nextFixture === null
            ? null
            : hoopLegacyFixtureViewOf(snapshot.universe, snapshot.nextFixture, this.#manifest),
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
      fixture: hoopLegacyFixtureViewOf(snapshot.universe, snapshot.nextFixture, this.#manifest),
    };
  }

  load(): Promise<void> {
    return this.#runLoad('Opening your universe', async () => {
      const universe = await this.#open();
      if (universe === null) {
        const [manifest, profiles] = await Promise.all([
          this.#loadManifest(),
          Promise.all(HOOP_LEGACY_ERA_IDS.map((eraId) => this.#loadProfile(eraId))),
        ]);
        if (this.#isDisposed()) return;
        this.#manifest = manifest;
        this.#eraOptions = hoopLegacyEraOptionsOf(manifest, profiles);
        this.#selectedEraId =
          this.#eraOptions.find((option) => option.available !== false)?.id ?? null;
        this.#applySnapshot(null, null);
        this.#loaded = true;
        this.#loadPortraits();
        return;
      }
      this.#manifest = await this.#loadManifest().catch(() => null);
      const careerSnapshot = await this.#openCareer();
      if (this.#isDisposed()) return;
      this.#applySnapshot(universe, careerSnapshot);
      this.#loaded = true;
      this.#loadPortraits();
    });
  }

  abandonRun(): Promise<void> {
    return this.#runLoad('Abandoning your run', async () => {
      await this.#requireRepository().delete(this.#universeId);
      if (this.#isDisposed()) return;
      this.#applySnapshot(null, null);
      this.#builderDraft = this.#initialBuild;
      this.#builderStage = 'player';
      this.#commandIds.clear();
      this.#pendingSigning = null;
      if (this.#eraOptions.length === 0) {
        const [manifest, profiles] = await Promise.all([
          this.#loadManifest(),
          Promise.all(HOOP_LEGACY_ERA_IDS.map((eraId) => this.#loadProfile(eraId))),
        ]);
        if (this.#isDisposed()) return;
        this.#manifest = manifest;
        this.#eraOptions = hoopLegacyEraOptionsOf(manifest, profiles);
        this.#selectedEraId =
          this.#eraOptions.find((option) => option.available !== false)?.id ?? null;
      }
      this.#loaded = true;
    });
  }

  selectEra(eraId: string): void {
    if (this.#busy) return;
    if (!this.#eraOptions.some((option) => option.id === eraId && option.available !== false)) {
      return;
    }
    this.#selectedEraId = eraId;
    this.#setupError = null;
  }

  continueFromSetup(): Promise<void> {
    if (this.#busy || this.#disposed) return Promise.resolve();
    const option = this.#eraOptions.find((entry) => entry.id === this.#selectedEraId) ?? null;
    if (option === null || option.available === false) {
      this.#setupError = { message: 'Choose an available era to continue.', recoverable: true };
      return Promise.resolve();
    }
    this.#busy = true;
    this.#retryKind = 'create';
    this.#setupError = null;
    return (async () => {
      try {
        const [roster, profile] = await Promise.all([
          this.#loadRoster(option.id),
          this.#loadProfile(option.id),
        ]);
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
          const careerSnapshot = await this.#openCareer();
          created = existing;
          if (this.#isDisposed()) return;
          this.#applySnapshot(created, careerSnapshot);
          this.#loaded = true;
          this.#retryKind = 'load';
          return;
        }
        if (this.#isDisposed()) return;
        this.#applySnapshot(created, null);
        this.#builderDraft = this.#initialBuild;
        this.#builderStage = 'player';
        this.#revealDraft = false;
        this.#loaded = true;
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#setupError = {
          message: errorMessageOf(error),
          recoverable: !(error instanceof SaveLoadError),
        };
        this.#retryKind = 'create';
      } finally {
        if (!this.#isDisposed()) this.#busy = false;
      }
    })();
  }

  setStage(stage: HoopLegacyBuilderStageId): void {
    if (this.#busy) return;
    if (stage !== this.#builderStage) this.#ratingNotice = null;
    this.#builderStage = stage;
  }

  setIdentity(patch: HoopLegacyIdentityPatch): void {
    if (this.#busy) return;
    this.#builderDraft = {
      ...this.#builderDraft,
      ...(patch.firstName === undefined ? {} : { firstName: patch.firstName }),
      ...(patch.lastName === undefined ? {} : { lastName: patch.lastName }),
      ...(patch.age === undefined ? {} : { age: patch.age }),
    };
    this.#builderError = null;
  }

  setPosition(positionId: string): void {
    if (this.#busy) return;
    if (!POSITIONS.includes(positionId as (typeof POSITIONS)[number])) return;
    this.#builderDraft = {
      ...this.#builderDraft,
      position: positionId as (typeof POSITIONS)[number],
    };
    this.#builderError = null;
  }

  setPortrait(portraitId: string): void {
    if (this.#busy) return;
    const parsed = portraitIdSchema.safeParse(portraitId);
    if (!parsed.success) return;
    this.#builderDraft = { ...this.#builderDraft, portraitId: parsed.data };
    this.#builderError = null;
  }

  setMeasurement(edit: HoopLegacyMeasurementEdit): void {
    if (this.#busy) return;
    if (edit.id === 'heightInches') {
      const value = Math.round(edit.value);
      if (!Number.isFinite(value)) return;
      this.#builderDraft = { ...this.#builderDraft, heightInches: value };
    } else if (edit.id === 'weightLbs') {
      const value = Math.round(edit.value);
      if (!Number.isFinite(value)) return;
      this.#builderDraft = { ...this.#builderDraft, weightLbs: value };
    }
    this.#builderError = null;
  }

  adjustRating(edit: HoopLegacyRatingEdit): void {
    if (this.#busy) return;
    const current = this.#builderDraft.ratings[edit.key];
    const requested = edit.value ?? current + (edit.delta ?? 0);
    if (!Number.isFinite(requested)) return;
    const preview = previewHoopLegacyBuild(hoopLegacyBuilderInput(this.#builderDraft));
    const min = HOOP_LEGACY_CREATION_RULES.ratingMinimum;
    const max = Math.min(preview.ratingsCap[edit.key], HOOP_LEGACY_CREATION_RULES.ratingMaximum);
    const rounded = Math.round(requested);
    let target = Math.min(max, Math.max(min, rounded));
    if (target > current) {
      target = Math.min(
        target,
        hoopLegacyHighestAffordableRating(edit.key, current, preview.remaining),
      );
    }
    const notice =
      rounded > max && target === max
        ? `${String(rounded)} is above the ${String(max)} rating cap. Kept at ${String(target)}.`
        : rounded > target
          ? `${String(rounded)} needs more budget than remains. Highest affordable is ${String(target)}.`
          : rounded < min
            ? `${String(rounded)} is below the ${String(min)} rating minimum. Kept at ${String(target)}.`
            : null;
    this.#ratingNotice = notice === null ? null : { key: edit.key, message: notice };
    if (target === current) return;
    this.#builderDraft = {
      ...this.#builderDraft,
      ratings: { ...this.#builderDraft.ratings, [edit.key]: target },
    };
    this.#builderError = null;
  }

  resetStage(): void {
    if (this.#busy) return;
    this.#ratingNotice = null;
    switch (this.#builderStage) {
      case 'player':
        this.#builderDraft = {
          ...this.#builderDraft,
          firstName: '',
          lastName: '',
          age: this.#initialBuild.age,
          portraitId: this.#initialBuild.portraitId,
        };
        break;
      case 'body':
        this.#builderDraft = {
          ...this.#builderDraft,
          position: this.#initialBuild.position,
          heightInches: this.#initialBuild.heightInches,
          weightLbs: this.#initialBuild.weightLbs,
        };
        break;
      case 'game':
        this.#builderDraft = {
          ...this.#builderDraft,
          ratings: { ...this.#initialBuild.ratings },
        };
        break;
      case 'future':
        break;
    }
  }

  resetBuild(): void {
    if (this.#busy) return;
    this.#ratingNotice = null;
    this.#builderDraft = this.#initialBuild;
    this.#builderStage = 'player';
  }

  startCareer(): Promise<void> {
    if (this.#busy || this.#isDisposed()) return Promise.resolve();
    const universe = this.#snapshot?.universe ?? null;
    const builder = this.builderView;
    if (universe === null || builder === null || !builder.validation.valid)
      return Promise.resolve();
    const expectedRevision = universe.revision;
    this.#busy = true;
    this.#retryKind = 'career';
    this.#builderError = null;
    return (async () => {
      try {
        const outcome = await startHoopLegacyCareer(
          {
            universeId: universe.universeId,
            expectedRevision,
            commandId: this.#commandIdOf(expectedRevision),
            build: hoopLegacyBuilderInput(this.#builderDraft),
            ...(this.#builderDraft.portraitId === null
              ? {}
              : { portraitId: this.#builderDraft.portraitId }),
            startedAtIso: this.#nowIso(),
          },
          { repository: this.#requireRepository() },
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          await this.#reloadSaved();
          return;
        }
        this.#applyCareerOutcome(outcome);
        this.#revealDraft = true;
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#builderError = {
          message: errorMessageOf(error),
          recoverable: !(error instanceof SaveLoadError),
        };
      } finally {
        if (!this.#isDisposed()) this.#busy = false;
      }
    })();
  }

  signUndrafted(franchiseId: string, contractKind: HoopLegacyUndraftedContractKind): Promise<void> {
    if (this.#busy || this.#isDisposed()) return Promise.resolve();
    const universe = this.#snapshot?.universe ?? null;
    const careerSnapshot = this.#careerSnapshot;
    const draft = careerSnapshot?.draft ?? null;
    const career = careerSnapshot?.career ?? null;
    if (universe === null || draft === null || career === null) return Promise.resolve();
    this.#pendingSigning = { franchiseId, contractKind };
    const expectedRevision = universe.revision;
    this.#busy = true;
    this.#retryKind = 'sign';
    this.#draftError = null;
    return (async () => {
      try {
        const outcome = await signHoopLegacyUndraftedProspect(
          {
            universeId: universe.universeId,
            expectedRevision,
            commandId: this.#commandIdOf(expectedRevision),
            draftId: draft.draftId,
            franchiseId,
            contractKind,
            signedAtIso: this.#nowIso(),
          },
          { repository: this.#requireRepository() },
        );
        if (this.#isDisposed()) return;
        if (outcome.kind === 'stale') {
          await this.#reloadSaved();
          return;
        }
        this.#applyCareerOutcome(outcome);
        this.#pendingSigning = null;
        this.#revealDraft = false;
        this.#retryKind = 'load';
      } catch (error) {
        if (this.#isDisposed()) return;
        this.#draftError = {
          message: errorMessageOf(error),
          recoverable: !(error instanceof SaveLoadError),
        };
      } finally {
        if (!this.#isDisposed()) this.#busy = false;
      }
    })();
  }

  continueToCareer(): void {
    if (this.#careerSnapshot?.career?.status === 'active') {
      this.#revealDraft = false;
    }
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
          const careerSnapshot = await this.#openCareer();
          if (this.#isDisposed()) return;
          this.#applySnapshot(current, careerSnapshot);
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
          await this.#reloadSaved();
        } else {
          this.#snapshot = {
            universe: outcome.universe,
            nextFixture: outcome.nextFixture,
            latestFacts: outcome.latestFacts,
          };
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
    if (this.#retryKind === 'create') return this.continueFromSetup();
    if (this.#retryKind === 'career') return this.startCareer();
    if (this.#retryKind === 'sign' && this.#pendingSigning !== null) {
      const pending = this.#pendingSigning;
      return this.signUndrafted(pending.franchiseId, pending.contractKind);
    }
    if (this.#retryKind === 'simulate') return this.simulate();
    return this.load();
  }

  dispose(): void {
    this.#disposed = true;
    this.#worker?.dispose();
    this.#worker = null;
  }

  #leagueLabelOf(): string | null {
    const universe = this.#snapshot?.universe ?? null;
    if (universe === null) return null;
    const era = universe.pinnedProfile.eraId === '2020s' ? 'Modern' : universe.pinnedProfile.eraId;
    return `${era} · ${universe.seasonKey}`;
  }

  #generatedClassFor(seed: Seed): readonly HoopLegacyProspect[] {
    if (this.#classSeed !== seed) {
      this.#classSeed = seed;
      this.#classProspects = generateHoopLegacyDraftClass({
        seed,
        size: HOOP_LEGACY_DRAFT_CLASS_SIZE - 1,
      });
    }
    return this.#classProspects;
  }

  #isDisposed(): boolean {
    return this.#disposed;
  }

  #applySnapshot(
    snapshot: HoopLegacyUniverseSnapshot | null,
    careerSnapshot: HoopLegacyCareerSnapshot | null,
  ): void {
    this.#snapshot = snapshot;
    this.#careerSnapshot = careerSnapshot;
    this.#revealDraft = false;
    this.#error = null;
    this.#setupError = null;
    this.#builderError = null;
    this.#draftError = null;
  }

  #applyCareerOutcome(outcome: {
    readonly universe: HoopLegacyUniverseSnapshot['universe'];
    readonly career: HoopLegacyCareerSnapshot['career'];
    readonly draft: HoopLegacyCareerSnapshot['draft'];
    readonly pendingSigning: HoopLegacyCareerSnapshot['pendingSigning'];
  }): void {
    this.#snapshot = {
      universe: outcome.universe,
      nextFixture: hoopLegacyNextFixture(outcome.universe),
      latestFacts: null,
    };
    this.#careerSnapshot = {
      universe: outcome.universe,
      career: outcome.career,
      draft: outcome.draft,
      pendingSigning: outcome.pendingSigning,
    };
    this.#error = null;
    this.#builderError = null;
    this.#draftError = null;
  }

  async #reloadSaved(): Promise<void> {
    const snapshot = await this.#open();
    const careerSnapshot = snapshot === null ? null : await this.#openCareer();
    if (this.#isDisposed()) return;
    this.#applySnapshot(snapshot, careerSnapshot);
  }

  #runLoad(message: string, action: () => Promise<void>): Promise<void> {
    if (this.#busy || this.#isDisposed()) return Promise.resolve();
    this.#busy = true;
    this.#error = null;
    this.#recoverable = true;
    this.#retryKind = 'load';
    this.#loading = true;
    this.#loadingMessage = message;
    return (async () => {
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
    })();
  }

  #loadPortraits(): void {
    if (typeof document === 'undefined') return;
    void this.#loadPortraitLibrary()
      .then((library) => {
        if (!this.#isDisposed()) this.#portraitLibrary = library;
      })
      .catch(() => null);
  }

  #open(): Promise<HoopLegacyUniverseSnapshot | null> {
    return openHoopLegacyUniverse(
      { universeId: this.#universeId },
      { repository: this.#requireRepository() },
    );
  }

  #openCareer(): Promise<HoopLegacyCareerSnapshot | null> {
    return openHoopLegacyCareer(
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
