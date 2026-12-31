import { onMount } from 'svelte';
import { loadSharedArt, type SharedArt } from './shared-art.js';

/** Loads optional manifest/face-index art after mount; stays null when art fails. */
export function useSharedArt(): { readonly current: SharedArt | null } {
  let art = $state.raw<SharedArt | null>(null);
  onMount(() => {
    let active = true;
    void loadSharedArt()
      .then((loaded) => {
        if (active) art = loaded;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  });
  return {
    get current(): SharedArt | null {
      return art;
    },
  };
}
