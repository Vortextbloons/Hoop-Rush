<script lang="ts">
  import type { ProspectPortraitDescriptor } from '@hoop-rush/data-contracts';
  import { initialsOf } from '#lib/branding.js';
  import {
    gearOverlaySrc,
    portraitImageSrc,
    prettyPortraitTag,
  } from '#lib/features/portrait-creator/portrait-creator.js';

  /**
   * Renders one portrait-deck descriptor: the deck photo at
   * `/portraits/{portraitId}.webp` with the recipe applied (mirror, crop,
   * lighting, era, collar, face-gear overlay), falling back to a monogram
   * well when the photo pack has not been imported yet. Set
   * `attemptPhoto={false}` in dense grids before the pack exists so the
   * browser does not fire hundreds of doomed image requests.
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

  const src = $derived(attemptPhoto ? portraitImageSrc(descriptor.portraitId) : '');
  const recipe = $derived(descriptor.recipe);
  const initials = $derived(initialsOf(displayName.trim() === '' ? 'Prospect' : displayName));
  const gearSrc = $derived(recipe.faceGear === 'none' ? '' : gearOverlaySrc(recipe.faceGear));

  let photoLoaded = $state(false);
  let photoFailed = $state(false);
  let gearLoaded = $state(false);

  $effect(() => {
    // Reset per-photo state whenever the resolved photo changes.
    void src;
    void gearSrc;
    photoLoaded = false;
    photoFailed = false;
    gearLoaded = false;
  });

  const showPhoto = $derived(src !== '' && !photoFailed);
</script>

<div
  class={['deck-portrait', className]}
  data-region={descriptor.regionBucket}
  data-crop={recipe.cropVariant}
  data-lighting={recipe.lightingMood}
  data-era={recipe.eraFilter}
  data-collar={recipe.collarVibe}
  data-mirror={recipe.mirror ? 'true' : undefined}
  data-tier={descriptor.tier}
  role="img"
  aria-label={displayName.trim() === '' ? descriptor.portraitId : displayName}
>
  <div class="deck-well" aria-hidden="true">
    <span class="deck-monogram">{initials}</span>
  </div>

  {#if showPhoto}
    {#key src}
      <img
        {src}
        alt=""
        class="deck-photo"
        data-loaded={photoLoaded ? 'true' : undefined}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onload={() => (photoLoaded = true)}
        onerror={() => (photoFailed = true)}
      />
    {/key}
  {/if}

  <div class="deck-lighting" aria-hidden="true"></div>
  <div class="deck-collar" aria-hidden="true"></div>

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

  {#if showPlaceholderMeta && !photoLoaded}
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

  .deck-portrait[data-era] .deck-photo {
    filter: none;
  }

  .deck-portrait[data-era='1990s'] .deck-photo {
    filter: sepia(0.35) contrast(1.06) brightness(0.94);
  }

  .deck-portrait[data-era='2000s'] .deck-photo {
    filter: contrast(1.1) saturate(1.15);
  }

  .deck-portrait[data-era='2030s'] .deck-photo {
    filter: saturate(0.92) contrast(1.04) hue-rotate(-6deg);
  }

  .deck-portrait[data-era='2040s'] .deck-photo {
    filter: saturate(0.88) contrast(1.02) hue-rotate(8deg) brightness(1.03);
  }

  .deck-lighting {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .deck-portrait[data-lighting='team-glow'] .deck-lighting {
    background: radial-gradient(80% 60% at 50% 30%, rgb(255 176 84 / 0.16), transparent 70%);
  }

  .deck-portrait[data-lighting='90s-flash'] .deck-lighting {
    background: radial-gradient(90% 70% at 50% 40%, rgb(255 255 255 / 0.14), transparent 75%);
  }

  .deck-portrait[data-lighting='cold-villain-red'] .deck-lighting {
    background:
      radial-gradient(70% 55% at 78% 22%, rgb(255 64 64 / 0.22), transparent 70%),
      linear-gradient(180deg, transparent 55%, rgb(60 0 0 / 0.25));
  }

  .deck-portrait[data-lighting='midnight-ice'] .deck-lighting {
    background:
      radial-gradient(70% 55% at 78% 22%, rgb(120 190 255 / 0.2), transparent 70%),
      linear-gradient(180deg, rgb(10 20 50 / 0.18), transparent 45%);
  }

  /* Jersey/collar suggestion along the bottom edge, like a cutout crop. */
  .deck-collar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 17%;
    pointer-events: none;
    background: linear-gradient(180deg, transparent, rgb(16 18 24 / 0.92) 45%);
    clip-path: polygon(38% 28%, 62% 28%, 78% 100%, 22% 100%);
  }

  .deck-portrait[data-collar='compression-tee'] .deck-collar {
    height: 22%;
    clip-path: polygon(34% 18%, 66% 18%, 80% 100%, 20% 100%);
    background: linear-gradient(180deg, transparent, rgb(8 9 13 / 0.95) 45%);
  }

  .deck-portrait[data-collar='hoodie'] .deck-collar {
    height: 20%;
    clip-path: polygon(32% 22%, 68% 22%, 84% 100%, 16% 100%);
    background:
      radial-gradient(circle at 46% 62%, rgb(243 241 235 / 0.85) 0 2px, transparent 3px),
      radial-gradient(circle at 54% 62%, rgb(243 241 235 / 0.85) 0 2px, transparent 3px),
      linear-gradient(180deg, transparent, rgb(52 56 66 / 0.95) 45%);
  }

  .deck-portrait[data-collar='draft-suit-cap'] .deck-collar {
    height: 21%;
    clip-path: polygon(30% 16%, 70% 16%, 86% 100%, 14% 100%);
    background:
      linear-gradient(105deg, transparent 42%, rgb(243 241 235 / 0.92) 50%, transparent 58%),
      linear-gradient(180deg, transparent, rgb(10 11 16 / 0.97) 45%);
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
