import { HavocLoadError, type HavocDraftState } from '@hoop-rush/data-contracts';
import type { HavocRunView, HavocService } from '@hoop-rush/application/havoc';
import { SaveLoadError } from '@hoop-rush/persistence';
import { errorMessageOf } from '#lib/errors.js';

export class HavocDraftController {
  run = $state.raw<HavocRunView | null>(null);
  draft = $state.raw<HavocDraftState | null>(null);
  loading = $state(true);
  busy = $state(false);
  error = $state<string | null>(null);
  locked = $state(false);

  private readonly service: HavocService;
  private destroyed = false;
  private unsupportedSave = false;

  constructor(service: HavocService) {
    this.service = service;
  }

  private setError(error: unknown): void {
    this.unsupportedSave =
      (error instanceof HavocLoadError && error.code === 'unsupported') ||
      (error instanceof SaveLoadError && error.kind === 'unsupported');
    this.error = errorMessageOf(error);
  }

  async load(): Promise<void> {
    this.unsupportedSave = false;
    try {
      const snapshot = await this.service.loadActive();
      if (this.destroyed) return;
      this.run = snapshot.run;
      this.draft = snapshot.draft;
    } catch (error) {
      if (!this.destroyed) this.setError(error);
    } finally {
      if (!this.destroyed) this.loading = false;
    }
  }

  private async runCommand(
    command: () => Promise<{
      status: 'accepted' | 'rejected';
      rejection: { message: string } | null;
    }>,
  ): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.error = null;
    this.unsupportedSave = false;
    try {
      const result = await command();
      if (result.status === 'rejected') {
        this.error = result.rejection?.message ?? 'The draft rejected that action.';
        return false;
      }
      await this.load();
      return true;
    } catch (error) {
      this.setError(error);
      return false;
    } finally {
      this.busy = false;
    }
  }

  async createDraft(): Promise<boolean> {
    return this.runCommand(() => this.service.createDraft());
  }

  async reroll(): Promise<boolean> {
    if (this.draft === null || this.draft.rerollUsed) return false;
    return this.runCommand(() => this.service.rerollOffer());
  }

  async pick(cardId: string): Promise<boolean> {
    return this.runCommand(() => this.service.pickCard(cardId));
  }

  async lockLineup(): Promise<boolean> {
    const accepted = await this.runCommand(() => this.service.lockLineup());
    if (accepted) this.locked = true;
    return accepted;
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
      await this.load();
      return true;
    } catch (error) {
      this.setError(error);
      return false;
    } finally {
      this.busy = false;
    }
  }

  destroy(): void {
    this.destroyed = true;
  }
}
