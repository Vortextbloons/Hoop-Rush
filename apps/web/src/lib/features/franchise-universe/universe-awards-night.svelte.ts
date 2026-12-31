export interface HotSeatAwardsNightReplayRequest {
  readonly runId: string;
  readonly seasonKey: string;
  readonly nonce: number;
}

class AwardsNightReplayBus {
  request = $state.raw<HotSeatAwardsNightReplayRequest | null>(null);
  private counter = 0;

  trigger(runId: string, seasonKey: string): void {
    this.counter += 1;
    this.request = {
      runId,
      seasonKey,
      nonce: this.counter,
    };
  }

  clear(nonce: number): void {
    if (this.request?.nonce === nonce) {
      this.request = null;
    }
  }
}

export const hotSeatAwardsNightReplay = new AwardsNightReplayBus();

export function requestHotSeatAwardsNightReplay(runId: string, seasonKey: string): void {
  hotSeatAwardsNightReplay.trigger(runId, seasonKey);
}
