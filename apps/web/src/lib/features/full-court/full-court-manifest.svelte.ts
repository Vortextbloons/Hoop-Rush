import type { HoopRushManifest } from '@hoop-rush/data-contracts';
import { onMount } from 'svelte';
import { franchiseIdentityOf, type FranchiseIdentity } from '#lib/branding.js';
import { getManifest } from '#lib/data.js';

export interface FullCourtManifestState {
  get manifest(): HoopRushManifest | null;
  /** Franchise identity for a team id, or null until the manifest loads. */
  identityOf(teamId: string): FranchiseIdentity | null;
}

/** Loads the shared manifest once on mount; logos are optional when it fails. */
export function useFullCourtManifest(): FullCourtManifestState {
  let manifest = $state.raw<HoopRushManifest | null>(null);
  onMount(() => {
    let mounted = true;
    void getManifest()
      .then((loaded) => {
        if (mounted) manifest = loaded;
      })
      .catch(() => {
        // Logos are optional; every team still renders by name.
      });
    return () => {
      mounted = false;
    };
  });
  return {
    get manifest() {
      return manifest;
    },
    identityOf(teamId: string) {
      return manifest === null ? null : franchiseIdentityOf(manifest, teamId);
    },
  };
}
