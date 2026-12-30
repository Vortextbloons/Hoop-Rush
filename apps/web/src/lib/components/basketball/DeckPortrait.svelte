<script lang="ts">
  import type { ProspectPortraitDescriptor } from '@hoop-rush/data-contracts';
  import { initialsOf } from '#lib/branding.js';
  import {
    deckPortraitUrls,
    gearOverlaySrc,
    prettyPortraitTag,
  } from '#lib/features/portrait-creator/portrait-creator.js';
  import { useImageFallback } from '#lib/use-image-fallback.svelte.js';

  /**
   * Renders one portrait-deck descriptor: the slot's real headshot (NBA
   * CDN, then Basketball-Reference, then a locally imported pack — see
   * `deckPortraitUrls`) with the recipe's crop, mirror, and face-gear
   * overlay applied. Photos render naturally — no era/lighting/collar
   * styling — over a monogram well that shows until the photo loads or
   * when the slot has no source.
   */
  let {
    descriptor,
    displayName = '',
    attemptPhoto = true,
    showPlaceholderMeta = false,
    eager = false,
    class: className = '',
  }: {
    descriptor: ProspectPortraitDescriptor;
    displayName?: string;
    attemptPhoto?: boolean;
    showPlaceholderMeta?: boolean;
    eager?: boolean;
    class?: string;
  } = $props();

  const urls = $derived(attemptPhoto ? deckPortraitUrls(descriptor.portraitId) : []);
  const fallback = useImageFallback({
    urls: () => urls,
    key: () => `${descriptor.portraitId}\0${urls.join('\0')}`,
  });
  const src = $derived(fallback.src);
  const recipe = $derived(descriptor.recipe);
  const initials = $derived(initialsOf(displayName.trim() === '' ? 'Prospect' : displayName));
  const gearSrc = $derived(recipe.faceGear === 'none' ? '' : gearOverlaySrc(recipe.faceGear));

  let imgEl = $state<HTMLImageElement | null>(null);
  let loadedSrc = $state('');
  let gearLoaded = $state(false);

  const isLoaded = $derived(src !== '' && loadedSrc === src);

  $effect(() => {
    void src;
    void gearSrc;
    gearLoaded = false;
    if (imgEl !== null && src !== '' && imgEl.complete && imgEl.naturalWidth > 0) {
      loadedSrc = src;
    }
  });

  function onError(): void {
    loadedSrc = '';
    fallback.onError();
  }
</script>

<div
  class={['deck-portrait', className]}
  data-region={descriptor.regionBucket}
  data-crop={recipe.cropVariant}
  data-mirror={recipe.mirror ? 'true' : undefined}
  data-tier={descriptor.tier}
  role="img"
  aria-label={displayName.trim() === '' ? descriptor.portraitId : displayName}
>
  <div class="deck-well" aria-hidden="true">
    <span class="deck-monogram">{initials}</span>
  </div>

  {#if src !== ''}
    {#key src}
      <img
        bind:this={imgEl}
        {src}
        alt=""
        class="deck-photo"
        data-loaded={isLoaded ? 'true' : undefined}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        referrerpolicy="no-referrer"
        onload={() => (loadedSrc = src)}
        onerror={onError}
      />
    {/key}
  {/if}

  {#if recipe.faceGear !== 'none' && gearSrc !== ''}
    <img
      src={gearSrc}
      alt=""
      class="deck-gear"
      aria-hidden="true"
      onload={() => (gearLoaded = true)}
      onerror={() => (gearLoaded = false)}
    />
    {#if !gearLoaded}
      <span class="deck-gear-chip">{prettyPortraitTag(recipe.faceGear)}</span>
    {/if}
  {/if}

  {#if showPlaceholderMeta && !isLoaded}
    <span class="deck-meta">
      {descriptor.portraitId} · {prettyPortraitTag(descriptor.regionBucket)} ·
      {descriptor.styleTag === null ? 'natural hair' : prettyPortraitTag(descriptor.styleTag)}
    </span>
  {/if}
</div>

<style>
  .deck-portrait {
    position: relative;
    width: 100%;
    aspect-ratio: 4 / 5;
    overflow: hidden;
    border-radius: 0.85rem;
    background: radial-gradient(circle at 50% 22%, #2b3142 0%, #12151d 82%);
    container-type: inline-size;
  }

  .deck-well {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
  }

  .deck-monogram {
    font-family: var(--ui-font-display, var(--font-display));
    font-size: clamp(2rem, 34cqw, 4.5rem);
    font-weight: 800;
    letter-spacing: 0.04em;
    color: rgb(243 241 235 / 0.72);
    text-shadow: 0 4px 16px rgb(0 0 0 / 0.65);
  }

  .deck-photo {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 14%;
    opacity: 0;
    transition: opacity 180ms ease;
    transform: scale(var(--deck-scale, 1.08)) scaleX(var(--deck-mirror, 1));
  }

  .deck-photo[data-loaded='true'] {
    opacity: 1;
  }

  .deck-portrait[data-crop='tight'] {
    --deck-scale: 1.28;
  }

  .deck-portrait[data-crop='wide'] {
    --deck-scale: 0.96;
  }

  /* Mirror is only set on symmetrical slots (enforced by the descriptor schema). */
  .deck-portrait[data-mirror='true'] {
    --deck-mirror: -1;
  }

  .deck-gear {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 14%;
    pointer-events: none;
    transform: scale(var(--deck-scale, 1.08)) scaleX(var(--deck-mirror, 1));
    transform-origin: center 14%;
  }

  .deck-gear-chip {
    position: absolute;
    top: 0.5rem;
    right: 0.5rem;
    padding: 0.15rem 0.45rem;
    border-radius: 999px;
    background: rgb(10 11 16 / 0.72);
    color: rgb(243 241 235 / 0.9);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .deck-meta {
    position: absolute;
    left: 0.5rem;
    bottom: 0.45rem;
    max-width: calc(100% - 1rem);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    border-radius: 999px;
    background: rgb(10 11 16 / 0.66);
    color: rgb(243 241 235 / 0.82);
    padding: 0.15rem 0.5rem;
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.03em;
  }

  @media (prefers-reduced-motion: reduce) {
    .deck-photo {
      transition: none;
    }
  }
</style>
