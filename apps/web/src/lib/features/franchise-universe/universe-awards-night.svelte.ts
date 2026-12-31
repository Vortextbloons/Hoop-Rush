export interface UniverseAwardsNightReplayRequest {
  readonly runId: string;
  readonly seasonKey: string;
  readonly nonce: number;
}

class AwardsNightReplayBus {
  request = $state.raw<UniverseAwardsNightReplayRequest | null>(null);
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

export const universeAwardsNightReplay = new AwardsNightReplayBus();

export function requestUniverseAwardsNightReplay(runId: string, seasonKey: string): void {
  universeAwardsNightReplay.trigger(runId, seasonKey);
}
