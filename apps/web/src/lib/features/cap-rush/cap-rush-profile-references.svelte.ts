import { buildPlayerProfileReferences } from '#lib/players/player-profile.js';
import type { PlayerProfileReferences } from '#lib/players/player-profile.js';
import { loadDraftCatalog } from '#lib/data-assets.js';

let cached: Promise<PlayerProfileReferences> | null = null;

export function loadCapRushProfileReferences(): Promise<PlayerProfileReferences> {
  if (cached !== null) return cached;
  const promise = loadDraftCatalog().then((catalog) =>
    buildPlayerProfileReferences(
      catalog.candidates.map((candidate) => ({
        positions: candidate.positions.playable,
        playerId: candidate.playerId,
        heightInches: candidate.heightInches,
        ratings: candidate.detailedRatings,
        tendencies: candidate.tendencies,
      })),
    ),
  );
  cached = promise;
  promise.catch(() => {
    if (cached === promise) cached = null;
  });
  return promise;
}

/** Optional profile-detail references with a surfaced error and retry counter. */
export function useCapRushProfileReferences(): {
  readonly references: PlayerProfileReferences | null;
  readonly error: string | null;
  retry(): void;
} {
  let references = $state.raw<PlayerProfileReferences | null>(null);
  let error = $state<string | null>(null);
  let retry = $state(0);
  $effect(() => {
    void retry;
    let cancelled = false;
    void loadCapRushProfileReferences()
      .then((loaded) => {
        if (!cancelled) {
          references = loaded;
          error = null;
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          error = cause instanceof Error && cause.message.length > 0 ? cause.message : 'Player profile details could not be loaded.';
        }
      });
    return () => {
      cancelled = true;
    };
  });
  return {
    get references(): PlayerProfileReferences | null {
      return references;
    },
    get error(): string | null {
      return error;
    },
    retry(): void {
      retry += 1;
    },
  };
}
