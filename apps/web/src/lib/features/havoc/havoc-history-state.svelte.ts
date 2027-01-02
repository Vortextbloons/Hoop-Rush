import type { HavocComparison, HavocReport } from '@hoop-rush/data-contracts';
import type { HavocHistoryView, HavocRunView, HavocService } from '@hoop-rush/application/havoc';
import { errorMessageOf } from '#lib/errors.js';
import { RunHistoryState } from '#lib/run-history-state.svelte.js';

export interface HavocHistoryDetail {
  run: HavocRunView;
  report: HavocReport | null;
  comparison: HavocComparison | null;
}

export class HavocHistoryState extends RunHistoryState<HavocHistoryView> {
  detail = $state.raw<HavocHistoryDetail | null>(null);
  detailLoading = $state(false);

  private readonly service: HavocService;

  constructor(service: HavocService) {
    super(() => service.listHistory());
    this.service = service;
  }

  async loadRun(runId: string): Promise<void> {
    this.detailLoading = true;
    this.error = null;
    try {
      const detail = await this.service.readCompletedRun(runId);
      if (this.isDestroyed()) return;
      this.detail = detail;
      if (detail === null) this.error = `No completed Havoc run with id ${runId} was found.`;
    } catch (error) {
      if (!this.isDestroyed()) this.error = errorMessageOf(error);
    } finally {
      if (!this.isDestroyed()) this.detailLoading = false;
    }
  }
}
