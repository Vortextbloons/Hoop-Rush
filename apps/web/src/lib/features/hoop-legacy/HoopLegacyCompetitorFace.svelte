<script lang="ts">
  import { onMount } from 'svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import {
    playerFaces,
    resolvePlayerFace,
    type PlayerFaceIndex,
  } from '#lib/assets/player-face-lookup.js';
  import { getManifest } from '#lib/data.js';
  import { initialsOf } from '#lib/branding.js';
  import PlayerFace from '#lib/components/PlayerFace.svelte';

  let {
    playerId,
    displayName,
    manifest: manifestProp = null,
  }: {
    readonly playerId: string;
    readonly displayName: string;
    /** Supplied by the caller when available; otherwise loaded once, cached. */
    readonly manifest?: HoopRushManifest | null;
  } = $props();

  let loadedManifest = $state.raw<HoopRushManifest | null>(null);
  let faceIndex = $state.raw<PlayerFaceIndex | null>(null);
  const manifest = $derived(manifestProp ?? loadedManifest);
  // Person-level lookup only: the competitor view carries no era/season tuple,
  // so no display-name guessing is used to fill the gap.
  const entry = $derived(
    faceIndex ? resolvePlayerFace(faceIndex, { playerId, displayName }) : null,
  );

  onMount(() => {
    let mounted = true;
    void Promise.allSettled([
      manifestProp !== null ? Promise.resolve(manifestProp) : getManifest(),
      playerFaces.load(),
    ]).then(([branding, players]) => {
      if (!mounted) return;
      if (branding.status === 'fulfilled') loadedManifest = branding.value;
      if (players.status === 'fulfilled') faceIndex = players.value;
    });
    return () => {
      mounted = false;
    };
  });
</script>

{#if manifest && entry?.playerExternalId}
  <PlayerFace
    player={{
      playerId: entry.playerId,
      playerExternalId: entry.playerExternalId,
      altIds: entry.altIds,
    }}
    {manifest}
    size="sm"
    fallbackInitials={initialsOf(displayName)}
  />
{:else}
  <span class="hl-competitor-initials" aria-hidden="true">{initialsOf(displayName)}</span>
{/if}

<style>
  .hl-competitor-initials {
    display: grid;
    width: 2.25rem;
    height: 2.25rem;
    flex: none;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.5rem;
    background: var(--hl-surface-3);
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: 0.8rem;
    font-weight: 800;
  }
</style>
