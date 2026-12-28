import { LobbyAutoStart, type AutoStartGate } from './lobby-auto-start.js';

/**
 * Reactive owner for one room's shared-lobby automatic start: registers the
 * gate effect with the room component and exposes the failure flag the manual
 * retry button reads. Automatic and manual starts both go through `attempt` so
 * one room key gets at most one in-flight attempt and failures stay keyed to
 * their room. Create it during component setup, like the `$effect` it replaces;
 * the effect cleans up with the component.
 */
export class RoomLobbyAutoStart {
  private failedRoomKey = $state<string | null>(null);
  private inFlight = $state<string | null>(null);
  private readonly autoStart = new LobbyAutoStart();

  constructor(
    private readonly gate: () => AutoStartGate | null,
    private readonly start: () => Promise<unknown>,
  ) {
    $effect(() => {
      const gate = this.gate();
      const inFlight = this.inFlight;
      if (inFlight !== null || !gate || !this.autoStart.shouldStart(gate)) return;
      void this.attempt(gate.roomKey);
    });
  }

  /** True only while the current room is showing a failed start attempt. */
  get failed(): boolean {
    const gate = this.gate();
    return gate !== null && this.failedRoomKey === gate.roomKey;
  }

  /** Start manually after a failed or explicit-room start, at most once at a time. */
  retry(roomKey: string): Promise<void> {
    if (this.inFlight !== null) return Promise.resolve();
    this.autoStart.retry(roomKey);
    return this.attempt(roomKey);
  }

  private async attempt(roomKey: string): Promise<void> {
    if (this.inFlight !== null) return;
    this.inFlight = roomKey;
    this.failedRoomKey = null;
    try {
      await this.autoStart.run(roomKey, async () => {
        await this.start();
        const gate = this.gate();
        // The real controllers resolve even when they reject or fail to send
        // the start command, so a room still in its lobby did not start.
        if (gate?.roomKey === roomKey && gate.phase === 'lobby') {
          throw new Error('Room did not leave the lobby.');
        }
      });
      this.failedRoomKey = null;
    } catch {
      this.failedRoomKey = roomKey;
    } finally {
      if (this.inFlight === roomKey) this.inFlight = null;
    }
  }
}
