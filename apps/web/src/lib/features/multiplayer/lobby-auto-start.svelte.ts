import { LobbyAutoStart, type AutoStartGate } from './lobby-auto-start.js';

/**
 * Reactive owner for one room's shared-lobby automatic start: registers the
 * gate effect with the room component and exposes the failure flag the manual
 * retry button reads. Create it during component setup, like the `$effect`
 * it replaces; the effect cleans up with the component.
 */
export class RoomLobbyAutoStart {
  failed = $state(false);
  private readonly autoStart = new LobbyAutoStart();

  constructor(
    private readonly gate: () => AutoStartGate | null,
    private readonly start: () => Promise<unknown>,
  ) {
    $effect(() => {
      const gate = this.gate();
      if (!gate || !this.autoStart.shouldStart(gate)) return;
      void this.autoStart
        .run(gate.roomKey, this.start)
        .then(() => {
          this.failed = false;
        })
        .catch(() => {
          this.failed = true;
        });
    });
  }

  /** Allow the manual start button to retry after a failed automatic start. */
  retry(roomKey: string): void {
    this.autoStart.retry(roomKey);
  }
}
