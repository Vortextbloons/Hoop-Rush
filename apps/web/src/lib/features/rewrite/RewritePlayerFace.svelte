<script lang="ts">
  import { onMount } from 'svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import type { PlayerFaceSize } from '#lib/components/player-face-size.js';
  import { loadRewriteArt, rewriteHeadshotPlayer, type RewriteArt } from './rewrite-art.js';

  let {
    player,
    size = 'sm',
    eager = false,
    class: className = '',
    ring = 'none',
  }: {
    player: {
      readonly playerId: string;
      readonly playerExternalId: string;
      readonly displayName: string;
    };
    size?: PlayerFaceSize;
    eager?: boolean;
    class?: string;
    ring?: 'none' | 'soft' | 'strong';
  } = $props();

  let art = $state.raw<RewriteArt | null>(null);

  onMount(() => {
    let active = true;
    void loadRewriteArt()
      .then((loaded) => {
        if (active) art = loaded;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  });

  const initials = $derived.by(() => {
    const parts = player.displayName.split(/\s+/).filter(Boolean);
    const first = parts[0]?.[0] ?? '';
    const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '';
    return `${first}${last}`.toUpperCase() || '?';
  });
  const headshotPlayer = $derived(art === null ? null : rewriteHeadshotPlayer(art, player));
</script>

<span class={['rw-face', className]} data-size={size} data-ring={ring}>
  {#if art !== null && headshotPlayer !== null}
    <PlayerFace
      player={headshotPlayer}
      manifest={art.manifest}
      {size}
      {eager}
      fallbackInitials={initials}
    />
  {:else}
    <span class="rw-face-fallback" aria-hidden="true">{initials}</span>
  {/if}
</span>

<style>
  .rw-face {
    position: relative;
    display: inline-flex;
    flex: none;
    overflow: hidden;
    border-radius: 0.55rem;
    background: #1a2631;
  }

  .rw-face[data-size='xs'] {
    width: 1.5rem;
    height: 1.5rem;
    border-radius: 999px;
  }

  .rw-face[data-size='sm'] {
    width: 2.25rem;
    height: 2.25rem;
    border-radius: 0.45rem;
  }

  .rw-face[data-size='md'] {
    width: 3rem;
    height: 3rem;
    border-radius: 0.55rem;
  }

  .rw-face[data-size='court'] {
    width: 3.25rem;
    height: 3.25rem;
    border-radius: 999px;
  }

  .rw-face[data-size='xl'] {
    width: 5rem;
    height: 5rem;
    border-radius: 0.75rem;
  }

  .rw-face[data-ring='soft'] {
    border: 2px solid rgb(255 255 255 / 0.55);
  }

  .rw-face[data-ring='strong'] {
    border: 2px solid #fff;
    box-shadow: 0 5px 14px rgb(27 14 2 / 0.42);
  }

  .rw-face :global(div) {
    width: 100%;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(145deg, #253442, #131c25);
  }

  .rw-face :global(img) {
    object-position: center top;
    background: linear-gradient(180deg, #e9edf1 0%, #cdd6de 100%);
  }

  .rw-face-fallback {
    display: grid;
    width: 100%;
    height: 100%;
    place-items: center;
    background: linear-gradient(145deg, #253442, #131c25);
    color: #c9d4de;
    font-family: var(--font-display);
    font-size: 0.8rem;
    font-weight: 800;
    letter-spacing: 0.04em;
  }
</style>
