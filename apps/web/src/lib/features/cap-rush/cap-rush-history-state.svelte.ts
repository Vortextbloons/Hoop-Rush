import type { CapRushHistoryEntry } from '@hoop-rush/data-contracts';
import type { CapRushService } from '@hoop-rush/application/cap-rush';
import { RunHistoryState } from '#lib/run-history-state.svelte.js';

export class CapRushHistoryState extends RunHistoryState<CapRushHistoryEntry> {
  constructor(service: CapRushService) {
    super(() => service.listHistory());
  }
}
