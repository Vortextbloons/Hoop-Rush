<script lang="ts">
  import {
    resolveHeadshotUrls,
    shouldStallTimeoutHeadshot,
    type HoopRushManifest,
    type PeakPlayerSeason,
  } from '@hoop-rush/data-contracts';
  import { onMount } from 'svelte';
  import type { PlayerFaceSize } from '#lib/components/player-face-size.js';
  import { loadRewriteArt, rewriteHeadshotPlayer, type RewriteArt } from './rewrite-art.js';

  type HeadshotPlayer = Pick<PeakPlayerSeason, 'playerId' | 'playerExternalId' | 'altIds'>;
  const HEADSHOT_TIMEOUT_MS = 12000;

  let {
    player,
    size = 'sm',
    eager = false,
    class: className = '',
    ring = 'none',
    variant = 'framed',
  }: {
    player: {
      readonly playerId: string;
      readonly playerExternalId: string;
      readonly displayName: string;
    };
    size?: PlayerFaceSize;
    eager?: boolean;
    class?: string;
    ring?: 'none' | 'soft' | 'strong' | 'lime';
    variant?: 'framed' | 'cutout';
  } = $props();

  let art = $state.raw<RewriteArt | null>(null);
  let attempt = $state(0);
  let loadedSrc = $state('');
  let imgEl = $state<HTMLImageElement | null>(null);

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

  const headshotPlayer = $derived<HeadshotPlayer | null>(
    art === null ? null : rewriteHeadshotPlayer(art, player),
  );
  const urls = $derived(
    art === null || headshotPlayer === null
      ? []
      : resolveHeadshotUrls(art.manifest as HoopRushManifest, headshotPlayer),
  );
  const candidateKey = $derived(`${player.playerId}\0${urls.join('\0')}`);
  let lastKey = '';
  $effect(() => {
    if (candidateKey !== lastKey) {
      lastKey = candidateKey;
      attempt = 0;
      loadedSrc = '';
    }
  });

  const src = $derived(urls[attempt] ?? '');
  const isBbref = $derived(src.includes('basketball-reference'));
  const applyStallTimeout = $derived(
    headshotPlayer !== null && shouldStallTimeoutHeadshot(src, urls, attempt, headshotPlayer),
  );
  $effect(() => {
    const current = src;
    if (!eager || !current || !applyStallTimeout) return;
    const timer = setTimeout(() => {
      if (imgEl && !imgEl.complete && imgEl.naturalWidth === 0) {
        onError();
      }
    }, HEADSHOT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  });

  function onError(): void {
    loadedSrc = '';
    if (attempt < urls.length - 1) {
      attempt += 1;
      return;
    }
    attempt = urls.length;
  }

  const isLoaded = $derived(Boolean(src) && loadedSrc === src);
  const intrinsicSize = $derived(
    size === 'xs' ? 32 : size === 'sm' ? 48 : size === 'xl' || size === 'fill' ? 240 : 96,
  );
</script>

<span
  class={['rw-face', className]}
  data-size={size}
  data-ring={ring}
  data-variant={variant}
  data-legacy={isBbref ? 'true' : undefined}
>
  {#if src}
    {#key src}
      <img
        {src}
        bind:this={imgEl}
        alt=""
        width={intrinsicSize}
        height={intrinsicSize}
        class="rw-face-img"
        data-visible={isLoaded ? 'true' : 'false'}
        data-variant={variant}
        data-legacy={isBbref ? 'true' : undefined}
        loading={eager ? 'eager' : 'lazy'}
        fetchpriority={eager ? 'high' : 'auto'}
        decoding="async"
        referrerpolicy="no-referrer"
        onload={() => (loadedSrc = src)}
        onerror={onError}
      />
    {/key}
  {/if}
  {#if !isLoaded}
    <span class="rw-face-fallback" aria-hidden="true">{initials}</span>
  {/if}
</span>

<style>
  .rw-face {
    position: relative;
    display: inline-flex;
    flex: none;
    overflow: hidden;
    border-radius: 0.35rem;
    background: radial-gradient(
      90% 85% at 50% 15%,
      rgb(255 255 255 / 0.09) 0%,
      rgb(23 24 30 / 0.92) 72%,
      #101116 100%
    );
  }

  .rw-face[data-variant='cutout'] {
    border-radius: 0;
    background: transparent;
    overflow: visible;
  }

  .rw-face[data-size='xs'] {
    width: 1.6rem;
    height: 1.6rem;
    border-radius: 999px;
  }

  .rw-face[data-size='sm'] {
    width: 2.35rem;
    height: 2.35rem;
    border-radius: 0.3rem;
  }

  .rw-face[data-size='md'] {
    width: 3.1rem;
    height: 3.1rem;
    border-radius: 0.4rem;
  }

  .rw-face[data-size='court'] {
    width: 3.5rem;
    height: 3.5rem;
    border-radius: 999px;
  }

  .rw-face[data-size='xl'] {
    width: 5.25rem;
    height: 5.25rem;
    border-radius: 0.5rem;
  }

  .rw-face[data-size='fill'] {
    width: 100%;
    height: 100%;
  }

  .rw-face[data-ring='soft'] {
    border: 1.5px solid rgb(255 255 255 / 0.22);
  }

  .rw-face[data-ring='strong'] {
    border: 2px solid #f8f9fb;
    box-shadow: 0 6px 16px rgb(0 0 0 / 0.55);
  }

  .rw-face[data-ring='lime'] {
    border: 2px solid #d4f536;
    box-shadow: 0 0 0 2px rgb(212 245 54 / 0.22);
  }

  .rw-face-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 8%;
    transform: scale(1.16);
    transform-origin: center top;
    background: transparent;
    opacity: 0;
    transition: opacity 200ms ease;
    filter: contrast(1.03) saturate(1.04);
  }

  .rw-face-img[data-variant='cutout'] {
    object-fit: contain;
    object-position: center bottom;
    transform: none;
    filter: drop-shadow(0 12px 26px rgb(0 0 0 / 0.65));
  }

  .rw-face-img[data-legacy='true'] {
    object-position: center 12%;
    border-radius: inherit;
    filter: contrast(1.08) saturate(0.95) brightness(0.92);
    mask-image: radial-gradient(ellipse 76% 82% at 50% 42%, black 50%, transparent 96%);
    -webkit-mask-image: radial-gradient(ellipse 76% 82% at 50% 42%, black 50%, transparent 96%);
  }

  .rw-face-img[data-variant='cutout'][data-legacy='true'] {
    border-radius: 0.5rem;
    mask-image: radial-gradient(ellipse 76% 84% at 50% 45%, black 52%, transparent 96%);
    -webkit-mask-image: radial-gradient(ellipse 76% 84% at 50% 45%, black 52%, transparent 96%);
    filter: contrast(1.06) saturate(0.95) drop-shadow(0 8px 18px rgb(0 0 0 / 0.55));
  }

  .rw-face-img[data-visible='true'] {
    opacity: 1;
  }

  .rw-face-fallback {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: linear-gradient(145deg, #252834, #14151b);
    color: #9aa2b2;
    font-family: var(--font-display);
    font-size: 0.85rem;
    font-weight: 800;
    letter-spacing: 0.04em;
  }

  .rw-face[data-variant='cutout'] .rw-face-fallback {
    background: transparent;
    color: rgb(255 255 255 / 0.14);
    font-size: 5rem;
  }

  @media (prefers-reduced-motion: reduce) {
    .rw-face-img {
      transition: none;
    }
  }
</style>
