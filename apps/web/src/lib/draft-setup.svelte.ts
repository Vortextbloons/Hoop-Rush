import type {
  HoopRushManifest,
  PeakPlayerSeason,
  PlayersIndex,
  PlayersIndexEntry,
} from '@hoop-rush/data-contracts';
import { getManifest, getPlayersIndex } from '#lib/data.js';
import { errorMessageOf } from '#lib/errors.js';
import { lazyModule } from '#lib/lazy-module.js';
import { resolvePlayerRefs, type PlayerRef } from '#lib/player-refs.js';

export function draftSlotRefs(slots: readonly (PlayersIndexEntry | null)[]): PlayerRef[] {
  return slots
    .filter((player): player is PlayersIndexEntry => player !== null)
    .map((player) => ({
      playerId: player.playerId,
      franchiseId: player.franchiseId,
      eraId: player.eraId,
    }));
}

export function useDraftLineupRefs(
  getSlots: () => readonly (PlayersIndexEntry | null)[],
  getManifest: () => HoopRushManifest | null,
) {
  let players = $state.raw<PeakPlayerSeason[]>([]);
  $effect(() => {
    const manifest = getManifest();
    const refs = draftSlotRefs(getSlots());
    if (!manifest || refs.length === 0) {
      players = [];
      return;
    }
    let cancelled = false;
    resolvePlayerRefs(refs, manifest).then(
      (resolved) => {
        if (!cancelled) players = resolved;
      },
      () => {
        if (!cancelled) players = [];
      },
    );
    return () => {
      cancelled = true;
    };
  });
  return {
    get players() {
      return players;
    },
  };
}

export class DraftSlotPickerState {
  player = $state.raw<PlayersIndexEntry | null>(null);
  private trigger: HTMLElement | null = null;
  private fallbackId: string | null = null;
  constructor(private readonly isMounted: () => boolean) {}

  open(player: PlayersIndexEntry): void {
    this.trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.fallbackId = this.trigger?.closest<HTMLElement>('[id^="court-slot-"]')?.id ?? null;
    this.player = player;
  }

  close(): void {
    if (!this.isMounted()) return;
    this.player = null;
    const trigger = this.trigger;
    const fallback = this.fallbackId;
    this.trigger = null;
    this.fallbackId = null;
    queueMicrotask(() => {
      if (!this.isMounted()) return;
      if (trigger?.isConnected) {
        trigger.focus();
      } else if (fallback) {
        document.getElementById(fallback)?.focus();
      }
    });
  }
}

export const loadSlotPickerDialog = lazyModule(
  () => import('#lib/components/draft/SlotPickerDialog.svelte'),
);

export interface ManifestIndexHandlers {
  onManifest: (manifest: HoopRushManifest) => void;
  onIndex: (index: PlayersIndex) => void;
  onManifestError: (message: string) => void;
  onIndexError: (message: string) => void;
}

/**
 * Loads the manifest and players index every draft surface needs, with the
 * cancellation discipline the route pages used to hand-roll twice: a
 * cancelled or superseded load never writes state. The returned function
 * cancels; keep it and call it before starting a replacement load (retries)
 * and from the effect cleanup.
 */
export function loadManifestAndIndex(handlers: ManifestIndexHandlers): () => void {
  let cancelled = false;
  getManifest().then(
    (manifest) => {
      if (!cancelled) handlers.onManifest(manifest);
    },
    (error: unknown) => {
      if (!cancelled) handlers.onManifestError(errorMessageOf(error));
    },
  );
  getPlayersIndex().then(
    (index) => {
      if (!cancelled) handlers.onIndex(index);
    },
    (error: unknown) => {
      if (!cancelled) handlers.onIndexError(errorMessageOf(error));
    },
  );
  return () => {
    cancelled = true;
  };
}
