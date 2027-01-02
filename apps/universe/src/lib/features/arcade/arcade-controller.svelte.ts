/**
 * Per-page controller composing persistence + arcade worker transport +
 * UniverseArcadeSession. Construct inside onMount (browser only), dispose
 * on teardown. Reactive snapshot is mirrored from the session subscription.
 */
import {
  UniverseArcadeSession,
  type UniverseArcadePresetId,
  type UniverseArcadeSnapshot,
  type UniverseEditionHistorySummary,
  type UniverseEditionSaveSummary,
} from '@hoop-rush/application/universe';
import type {
  UniverseEditionArcadeCommand,
  UniverseEditionArcadeCommandResult,
  FranchiseId,
  Seed,
  SeasonKey,
} from '@hoop-rush/data-contracts';
import { getUniversePersistence } from '../../persistence.ts';
import { universeAssetUrls } from '../../data.ts';
import { ArcadeWorkerTransport } from '../../universe/arcade-worker-transport.ts';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { generateRunSeed, sandboxTuneSetupFrom, classicRerunSetupFrom, DEFAULT_SEASON_KEY } from './arcade-view-models.ts';

let counter = 0;
function mintId(prefix: string): string {
  counter += 1;
  const uuid = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${counter}`;
  return `${prefix}-${uuid}`;
}

const clock = { nowIso: () => new Date().toISOString() };
const ids = {
  newRunId: () => mintId('run'),
  newCommandId: () => mintId('cmd'),
  newRequestId: (prefix?: string) => mintId(prefix ?? 'req'),
};

export interface ArcadeStartOptions {
  presetId: UniverseArcadePresetId;
  seasonKey?: SeasonKey;
  runSeed?: Seed;
  userTeamId?: FranchiseId;
  name?: string;
}

export class ArcadeController {
  snapshot = $state<UniverseArcadeSnapshot | null>(null);
  slots = $state<UniverseEditionSaveSummary[]>([]);
  history = $state<UniverseEditionHistorySummary[]>([]);
  busy = $state(false);
  actionError = $state<string | null>(null);
  private session: UniverseArcadeSession | null = null;
  private unsubscribe: (() => void) | null = null;
  private readonly presetId: UniverseArcadePresetId;

  constructor(presetId: UniverseArcadePresetId) {
    this.presetId = presetId;
  }

  get state() {
    return this.snapshot?.state ?? null;
  }
  get summary() {
    return this.snapshot?.summary ?? null;
  }
  get preset() {
    return this.presetId;
  }

  async init(): Promise<void> {
    if (this.session) return;
    const { repository } = getUniversePersistence();
    const urls = universeAssetUrls();
    const transport = new ArcadeWorkerTransport({
      createWorker: () => new Worker(new URL('../../../workers/arcade-worker.ts', import.meta.url), { type: 'module' }),
      catalogUrl: urls.draftCatalogUrl,
      manifestUrl: urls.manifestUrl,
    });
    this.session = new UniverseArcadeSession({ repository, worker: transport, clock, ids });
    this.unsubscribe = this.session.subscribe((snap) => {
      this.snapshot = snap;
    });
    this.snapshot = this.session.getSnapshot();
    await this.runBusy(async () => {
      await this.session!.load(this.presetId);
      await this.refreshShelf();
    });
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.session?.dispose();
    this.session = null;
  }

  private async runBusy<T>(fn: () => Promise<T>): Promise<T | undefined> {
    this.busy = true;
    this.actionError = null;
    try {
      const out = await fn();
      return out;
    } catch (error) {
      this.actionError = error instanceof Error ? error.message : 'Something went wrong. Your save was not changed.';
      throw error;
    } finally {
      this.busy = false;
    }
  }

  /** Non-throwing busy runner for UI callbacks. */
  async attempt<T>(fn: () => Promise<T>): Promise<boolean> {
    try {
      await this.runBusy(fn);
      return true;
    } catch {
      return false;
    }
  }

  async refreshShelf(): Promise<void> {
    if (!this.session) return;
    try {
      this.slots = (await this.session.listSlots()).filter((s) => s.kind === this.presetId);
    } catch {
      this.slots = [];
    }
    try {
      const hist = await this.session.listHistory(24);
      this.history = hist.filter((h) => h.kind === this.presetId);
    } catch {
      this.history = [];
    }
  }

  async start(options: ArcadeStartOptions = { presetId: this.presetId }): Promise<void> {
    await this.runBusy(async () => {
      await this.session!.start({
        presetId: options.presetId,
        seasonKey: options.seasonKey ?? DEFAULT_SEASON_KEY,
        runSeed: options.runSeed ?? generateRunSeed(),
        ...(options.userTeamId ? { userTeamId: options.userTeamId } : {}),
        ...(options.name ? { name: options.name } : {}),
      });
      await this.refreshShelf();
    });
  }

  async dispatch(command: UniverseEditionArcadeCommand): Promise<UniverseEditionArcadeCommandResult | undefined> {
    return this.runBusy(async () => {
      const result = await this.session!.dispatch(command);
      if (!result.ok) this.actionError = result.message;
      else await this.refreshShelf();
      return result;
    });
  }

  async advance(rounds: number): Promise<void> {
    await this.dispatch({ kind: 'advance-rounds', rounds });
  }
  async advancePlayoffs(rounds: number): Promise<void> {
    await this.dispatch({ kind: 'advance-playoffs', rounds });
  }

  /** Havoc only: simulate the 82-game power-off baseline and persist the comparison. */
  async runComparison(): Promise<UniverseEditionArcadeCommandResult | undefined> {
    return this.session
      ? this.runBusy(async () => {
          const result = await this.session!.runComparison();
          if (!result.ok) this.actionError = result.message;
          else await this.refreshShelf();
          return result;
        })
      : undefined;
  }

  async selectRun(runId: string): Promise<void> {
    await this.runBusy(async () => {
      await this.session!.selectRun(runId);
      await this.refreshShelf();
    });
  }
  async openRun(runId: string): Promise<void> {
    await this.runBusy(async () => {
      // Shelf-known mismatch is rejected before the session is touched;
      // the session re-checks the loaded run's preset authoritatively.
      const known = this.slots.find((slot) => slot.runId === runId);
      if (known !== undefined && known.kind !== this.presetId) {
        throw new Error(`that save is a ${known.kind} run, not a ${this.presetId} run`);
      }
      await this.session!.openRun(runId);
      await this.refreshShelf();
    });
  }
  async renameSlot(runId: string, name: string): Promise<void> {
    await this.runBusy(async () => {
      await this.session!.renameSlot(runId, name);
      await this.refreshShelf();
    });
  }
  async deleteSlot(runId: string): Promise<void> {
    await this.runBusy(async () => {
      await this.session!.deleteSlot(runId);
      await this.refreshShelf();
    });
  }
  async startPrecompute(): Promise<void> {
    await this.attempt(async () => {
      await this.session!.startPrecompute();
    });
  }
  cancelPrecompute(): void {
    this.session?.cancelPrecompute();
  }

  /** New havoc run with identical runSeed/season/user team (fresh mutation draft). */
  async startHavocRerun(): Promise<void> {
    const state = this.state;
    if (!state) return;
    await this.runBusy(async () => {
      await this.session!.start({
        presetId: 'havoc',
        seasonKey: state.seasonKey,
        runSeed: state.runSeed,
        userTeamId: state.userTeamId,
        name: 'Havoc run-back',
      });
      await this.refreshShelf();
      if (this.presetId !== 'havoc') await goto(resolve('/havoc'));
    });
  }

  /** New sandbox run, same seed/league as a completed run, prefilled lineup. */
  async startSandboxTune(): Promise<void> {
    const state = this.state;
    if (!state) return;
    const setup = sandboxTuneSetupFrom(state);
    await this.runBusy(async () => {
      await this.session!.start({
        presetId: 'sandbox',
        seasonKey: setup.seasonKey,
        runSeed: setup.runSeed,
        userTeamId: setup.userTeamId,
        name: 'Sandbox tune-up',
      });
      for (const p of setup.placements) {
        const result = await this.session!.dispatch({ kind: 'sandbox-add', playerVersionId: p.playerVersionId, slotIndex: p.slotIndex });
        if (!result.ok) throw new Error(result.message);
      }
      await this.refreshShelf();
      if (this.presetId !== 'sandbox') await goto(resolve('/sandbox'));
    });
  }

  /** New classic run with identical runSeed/season/user team. */
  async startClassicRerun(): Promise<void> {
    const state = this.state;
    if (!state) return;
    const setup = classicRerunSetupFrom(state);
    await this.runBusy(async () => {
      await this.session!.start({
        presetId: 'classic',
        seasonKey: setup.seasonKey,
        runSeed: setup.runSeed,
        userTeamId: setup.userTeamId,
        name: 'Classic run-back',
      });
      await this.refreshShelf();
      if (this.presetId !== 'classic') await goto(resolve('/classic'));
    });
  }
}

export function createArcadeController(presetId: UniverseArcadePresetId): ArcadeController {
  return new ArcadeController(presetId);
}
