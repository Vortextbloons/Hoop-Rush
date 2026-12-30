<script lang="ts">
  import { onMount } from 'svelte';
  import { isNbaCdnHeadshotUrl, resolveHeadshotUrls } from '@hoop-rush/data-contracts';
  import {
    faceEntryFor,
    headshotPlayerFor,
    loadSharedArt,
    type SharedArt,
  } from '#lib/assets/shared-art.js';
  import { initialsOf } from '#lib/branding.js';
  import { useImageFallback } from '#lib/use-image-fallback.svelte.js';

  let {
    playerId = '',
    displayName,
    variant = 'circle',
    eager = false,
    class: className = '',
  }: {
    playerId?: string;
    displayName: string;
    variant?: 'circle' | 'cutout';
    eager?: boolean;
    class?: string;
  } = $props();

  let art = $state.raw<SharedArt | null>(null);
  let imgEl = $state<HTMLImageElement | null>(null);
  let loadedSrc = $state('');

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

  const resolved = $derived.by(() => {
    if (art === null) return null;
    const entry = faceEntryFor(art, {
      playerId: playerId || null,
      displayName,
    });
    if (entry === null) return null;
    const hasExt = Boolean(entry.playerExternalId);
    const hasPhoto = Boolean(entry.altIds?.photoUrl);
    if (!hasExt && !hasPhoto) return null;
    return entry;
  });

  const urls = $derived.by((): string[] => {
    if (art === null || resolved === null) return [];
    const candidate = headshotPlayerFor(
      {
        playerId: resolved.playerId,
        playerExternalId: resolved.playerExternalId,
        altIds: resolved.altIds,
      },
      resolved,
    );
    const all = resolveHeadshotUrls(art.manifest, candidate).filter(
      (url) => url.length > 0 && !url.endsWith('/.png') && !url.endsWith('/.jpg'),
    );
    if (variant === 'cutout') {
      // Prefer transparent NBA CDN cutouts; avoid white-box BBRef JPEGs for cutout hero slots.
      const nbaUrls = all.filter((url) => isNbaCdnHeadshotUrl(url));
      if (nbaUrls.length > 0) return nbaUrls;
    }
    return all;
  });

  const fallback = useImageFallback({
    urls: () => urls,
    key: () => `${resolved?.playerId ?? displayName}\0${variant}\0${urls.join('\0')}`,
  });

  const src = $derived(fallback.src);
  const isLoaded = $derived(Boolean(src) && loadedSrc === src);
  const isNba = $derived(src !== '' && isNbaCdnHeadshotUrl(src));
  const initials = $derived(initialsOf(displayName));

  $effect(() => {
    const current = src;
    if (imgEl !== null && current !== '' && imgEl.complete && imgEl.naturalWidth > 0) {
      loadedSrc = current;
    }
  });

  function onError(): void {
    loadedSrc = '';
    fallback.onError();
  }
</script>

<span
  class={['hs-portrait', className]}
  data-variant={variant}
  data-legacy={src !== '' && !isNba ? 'true' : undefined}
>
  {#if src !== ''}
    {#key src}
      <img
        bind:this={imgEl}
        {src}
        alt=""
        class="hs-portrait-img"
        data-visible={isLoaded ? 'true' : 'false'}
        data-nba={isNba ? 'true' : 'false'}
        loading={eager ? 'eager' : 'lazy'}
        fetchpriority={eager ? 'high' : 'auto'}
        decoding="async"
        referrerpolicy="no-referrer"
        onload={() => (loadedSrc = src)}
        onerror={onError}
      />
    {/key}
  {/if}
  {#if variant === 'circle' && (src === '' || !isLoaded)}
    <span class="hs-portrait-fallback" aria-hidden="true">{initials}</span>
  {:else if variant === 'cutout' && (src === '' || !isLoaded)}
    <span class="hs-portrait-silhouette" aria-hidden="true"></span>
  {/if}
</span>

<style>
  .hs-portrait {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }

  .hs-portrait[data-variant='circle'] {
    border-radius: 999px;
    background: radial-gradient(circle at 50% 25%, #2a3040 0%, #12151d 85%);
  }

  .hs-portrait[data-variant='cutout'] {
    align-items: flex-end;
    overflow: visible;
    background: transparent;
  }

  .hs-portrait-img {
    display: block;
    opacity: 0;
    transition: opacity 180ms ease;
    pointer-events: none;
    user-select: none;
  }

  .hs-portrait-img[data-visible='true'] {
    opacity: 1;
  }

  .hs-portrait[data-variant='circle'] .hs-portrait-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 14%;
    transform: scale(1.16);
    transform-origin: center top;
  }

  .hs-portrait[data-variant='circle'] .hs-portrait-img[data-nba='false'] {
    filter: contrast(1.06) saturate(0.92) brightness(0.92);
    transform: scale(1.06);
  }

  .hs-portrait[data-variant='cutout'] .hs-portrait-img {
    max-width: 100%;
    max-height: 100%;
    width: auto;
    height: auto;
    object-fit: contain;
    object-position: center bottom;
    filter: drop-shadow(0 14px 26px rgb(0 0 0 / 0.72));
  }

  .hs-portrait[data-variant='cutout'] .hs-portrait-img[data-nba='false'] {
    border-radius: 999px;
    aspect-ratio: 1 / 1;
    object-fit: cover;
    object-position: center 16%;
    border: 2px solid rgb(255 255 255 / 0.22);
    filter: contrast(1.05) saturate(0.94) brightness(0.9) drop-shadow(0 12px 24px rgb(0 0 0 / 0.65));
  }

  .hs-portrait-silhouette {
    position: absolute;
    inset: 14% 18% 0;
    border-radius: 50% 50% 0 0;
    background: radial-gradient(
      60% 70% at 50% 35%,
      color-mix(in oklab, var(--hs-rim, #64748b) 22%, rgb(255 255 255 / 0.08)) 0%,
      rgb(255 255 255 / 0.02) 60%,
      transparent 100%
    );
    pointer-events: none;
  }

  .hs-portrait-fallback {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    color: var(--hs-muted, #9fa6b4);
  }

  .hs-portrait[data-variant='cutout'] .hs-portrait-fallback {
    color: rgb(255 255 255 / 0.16);
    font-size: 3.5rem;
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-portrait-img {
      transition: none;
    }
  }
</style>
