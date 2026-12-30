<script lang="ts">
  import { onMount } from 'svelte';
  import {
    isNbaCdnHeadshotUrl,
    resolveHeadshotUrls,
    type ProspectPortraitDescriptor,
  } from '@hoop-rush/data-contracts';
  import {
    faceEntryFor,
    headshotPlayerFor,
    loadSharedArt,
    type SharedArt,
  } from '#lib/assets/shared-art.js';
  import DeckPortrait from './DeckPortrait.svelte';
  import { initialsOf } from '#lib/branding.js';
  import { useImageFallback } from '#lib/use-image-fallback.svelte.js';

  const NBA_STALL_TIMEOUT_MS = 2200;

  let {
    playerId = '',
    displayName,
    variant = 'circle',
    frame = 'hero',
    eager = false,
    descriptor = undefined,
    class: className = '',
  }: {
    playerId?: string;
    displayName: string;
    /** Dealt deck portrait for generated players; wins over shared-art photos. */
    descriptor?: ProspectPortraitDescriptor | undefined;
    variant?: 'circle' | 'cutout';
    frame?: 'hero' | 'thumb' | 'card';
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
    const unique = all.filter((url, idx) => all.indexOf(url) === idx);
    if (variant === 'cutout') {
      // Prefer high-res transparent NBA cutouts, but always retain legacy fallbacks.
      const nbaLarge = unique.filter(
        (url) => isNbaCdnHeadshotUrl(url) && url.includes('/1040x760/'),
      );
      const nbaOther = unique.filter(
        (url) => isNbaCdnHeadshotUrl(url) && !url.includes('/1040x760/'),
      );
      const legacy = unique.filter((url) => !isNbaCdnHeadshotUrl(url));
      return [...nbaLarge, ...nbaOther, ...legacy];
    }
    return unique;
  });

  const fallback = useImageFallback({
    urls: () => urls,
    key: () => `${resolved?.playerId ?? displayName}\0${variant}\0${urls.join('\0')}`,
  });

  const src = $derived(fallback.src);
  const isLoaded = $derived(Boolean(src) && loadedSrc === src);
  const isNba = $derived(src !== '' && isNbaCdnHeadshotUrl(src));
  const isLegacyFramed = $derived(variant === 'cutout' && isLoaded && !isNba);
  const initials = $derived(initialsOf(displayName));

  $effect(() => {
    const current = src;
    if (imgEl !== null && current !== '' && imgEl.complete && imgEl.naturalWidth > 0) {
      loadedSrc = current;
      return;
    }
    if (current === '' || !isNbaCdnHeadshotUrl(current)) return;
    const idx = urls.indexOf(current);
    const hasLegacyFallback =
      idx >= 0 && urls.slice(idx + 1).some((candidate) => !isNbaCdnHeadshotUrl(candidate));
    if (!hasLegacyFallback) return;
    const timer = window.setTimeout(() => {
      if (loadedSrc !== current) fallback.onError();
    }, NBA_STALL_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  });

  function onError(): void {
    loadedSrc = '';
    fallback.onError();
  }
</script>

<span
  class={['player-portrait hs-portrait', className]}
  data-variant={variant}
  data-frame={frame}
  data-legacy={src !== '' && !isNba ? 'true' : undefined}
  data-framed={isLegacyFramed ? 'true' : undefined}
  data-loaded={isLoaded ? 'true' : undefined}
>
  {#if descriptor !== undefined}
    <DeckPortrait {descriptor} {displayName} {eager} class="pointer-events-none h-full w-full" />
  {:else}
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
      <span class="hs-portrait-crest" aria-hidden="true">
        <span class="hs-portrait-crest-initials">{initials}</span>
      </span>
    {/if}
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
    /* Fallback initials size themselves to the well via cqw units. */
    container-type: inline-size;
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

  .hs-portrait[data-variant='cutout'][data-framed='true'][data-frame='hero'] {
    align-items: center;
    padding-bottom: 0.75rem;
  }

  .hs-portrait[data-variant='cutout'][data-framed='true'][data-frame='thumb'] {
    align-items: center;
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

  .hs-portrait[data-variant='cutout'] .hs-portrait-img[data-nba='true'] {
    max-width: 100%;
    max-height: 100%;
    width: auto;
    height: auto;
    object-fit: contain;
    object-position: center bottom;
    filter: drop-shadow(0 16px 30px rgb(0 0 0 / 0.78));
  }

  /* Intentional editorial portrait frame when legacy BBRef/JPEG fallback is used in hero */
  .hs-portrait[data-variant='cutout'][data-frame='hero'] .hs-portrait-img[data-nba='false'] {
    width: clamp(11.25rem, 19vw, 13.75rem);
    aspect-ratio: 4 / 5;
    object-fit: cover;
    object-position: center 14%;
    border-radius: 0.9rem;
    border: 2px solid color-mix(in oklab, var(--ui-accent, #64748b) 62%, rgb(243 241 235 / 0.3));
    background: #141821;
    filter: contrast(1.06) saturate(0.94) brightness(0.92);
    box-shadow:
      0 22px 44px -16px rgb(0 0 0 / 0.88),
      0 0 0 6px color-mix(in oklab, var(--ui-accent, #64748b) 16%, transparent),
      inset 0 1px 0 rgb(255 255 255 / 0.2);
  }

  .hs-portrait[data-variant='cutout'][data-frame='hero'][data-framed='true']::after {
    content: '';
    position: absolute;
    left: 50%;
    bottom: 0.75rem;
    width: clamp(11.25rem, 19vw, 13.75rem);
    aspect-ratio: 4 / 5;
    border-radius: 0.9rem;
    transform: translateX(-50%);
    background: linear-gradient(
      180deg,
      transparent 48%,
      color-mix(in oklab, var(--ui-accent, #64748b) 20%, rgb(9 11 15 / 0.72)) 100%
    );
    pointer-events: none;
  }

  /* Intentional portrait medallion when legacy JPEG fallback is used in scenario strip thumbs */
  .hs-portrait[data-variant='cutout'][data-frame='thumb'] .hs-portrait-img[data-nba='false'] {
    width: 4.9rem;
    height: 4.9rem;
    object-fit: cover;
    object-position: center 14%;
    border-radius: 999px;
    border: 2px solid
      color-mix(
        in oklab,
        var(--scenario-accent, var(--ui-accent, #64748b)) 58%,
        rgb(243 241 235 / 0.26)
      );
    background: #141821;
    filter: contrast(1.06) saturate(0.92) brightness(0.92);
    box-shadow: 0 12px 24px -10px rgb(0 0 0 / 0.85);
  }

  /* Full-bleed prospect / pick card: cutouts rise from the frame, legacy photos fill it */
  .hs-portrait[data-variant='cutout'][data-frame='card'] {
    align-items: flex-end;
    justify-content: center;
    padding: 0 0.35rem;
  }

  .hs-portrait[data-variant='cutout'][data-frame='card'] .hs-portrait-img[data-nba='true'] {
    width: auto;
    height: 100%;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    object-position: center bottom;
    filter: drop-shadow(0 22px 34px rgb(0 0 0 / 0.72));
  }

  .hs-portrait[data-variant='cutout'][data-frame='card'][data-framed='true'] {
    align-items: stretch;
    padding: 0;
  }

  .hs-portrait[data-variant='cutout'][data-frame='card'] .hs-portrait-img[data-nba='false'] {
    width: 100%;
    height: 100%;
    aspect-ratio: 4 / 5;
    object-fit: cover;
    object-position: center 12%;
    border-radius: 0.85rem 0.85rem 0.35rem 0.35rem;
    border: 1px solid rgb(243 241 235 / 0.22);
    background: #141821;
    filter: contrast(1.06) saturate(0.94) brightness(0.92);
    box-shadow:
      0 22px 40px -18px rgb(0 0 0 / 0.9),
      inset 0 1px 0 rgb(255 255 255 / 0.16);
  }

  .hs-portrait[data-variant='cutout'][data-frame='card'][data-framed='true']::after {
    content: '';
    position: absolute;
    inset: auto 0 0 0;
    height: 42%;
    border-radius: 0 0 0.35rem 0.35rem;
    background: linear-gradient(180deg, transparent 0%, rgb(7 9 13 / 0.72) 100%);
    pointer-events: none;
  }

  .hs-portrait[data-frame='card'] .hs-portrait-crest {
    width: 100%;
    height: 100%;
    margin: 0;
    border-radius: 0.85rem 0.85rem 0.35rem 0.35rem;
  }

  .hs-portrait[data-frame='card'] .hs-portrait-crest-initials {
    font-size: clamp(2.8rem, 6vw, 4.6rem);
  }

  /* Graceful monogram crest fallback when all external headshots fail or before load */
  .hs-portrait-crest {
    display: grid;
    place-items: center;
    border-radius: 0.85rem;
    border: 1.5px solid
      color-mix(
        in oklab,
        var(--scenario-accent, var(--ui-accent, #64748b)) 42%,
        rgb(243 241 235 / 0.16)
      );
    background: radial-gradient(
      75% 75% at 50% 25%,
      color-mix(in oklab, var(--scenario-accent, var(--ui-accent, #64748b)) 26%, #1f2532) 0%,
      rgb(12 15 21 / 0.86) 80%
    );
    box-shadow:
      0 18px 36px -18px rgb(0 0 0 / 0.85),
      inset 0 1px 0 rgb(255 255 255 / 0.12);
    pointer-events: none;
  }

  .hs-portrait[data-frame='hero'] .hs-portrait-crest {
    width: clamp(10.5rem, 17vw, 12.75rem);
    aspect-ratio: 4 / 5;
    margin-bottom: 0.75rem;
  }

  .hs-portrait[data-frame='thumb'] .hs-portrait-crest {
    width: 4.5rem;
    height: 4.5rem;
    border-radius: 999px;
    margin-bottom: 0.45rem;
  }

  .hs-portrait-crest-initials {
    font-family: var(--ui-font-display, var(--font-display));
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.03em;
    color: rgb(243 241 235 / 0.78);
    text-shadow: 0 4px 16px rgb(0 0 0 / 0.65);
  }

  .hs-portrait[data-frame='hero'] .hs-portrait-crest-initials {
    font-size: clamp(3.25rem, 5.5vw, 4.4rem);
  }

  .hs-portrait[data-frame='thumb'] .hs-portrait-crest-initials {
    font-size: 1.75rem;
  }

  .hs-portrait-fallback {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-family: var(--ui-font-display, var(--font-display));
    font-size: clamp(0.8rem, 40cqw, 2.25rem);
    font-weight: 800;
    letter-spacing: 0.04em;
    color: var(--ui-muted, #a8b0be);
  }

  .hs-portrait-fallback,
  .hs-portrait-crest {
    animation: ui-fade-in 180ms ease backwards;
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-portrait-img {
      transition: none;
    }

    .hs-portrait-fallback,
    .hs-portrait-crest {
      animation: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-portrait[data-variant='cutout'][data-framed='true'][data-frame='hero'] {
      padding-bottom: 0.915rem;
    }
    .hs-portrait[data-variant='cutout'][data-frame='thumb'] .hs-portrait-img[data-nba='false'] {
      width: 6.076rem;
      height: 6.076rem;
    }
    .hs-portrait[data-variant='cutout'][data-frame='card'] {
      padding: 0 0.427rem;
    }
    .hs-portrait[data-frame='thumb'] .hs-portrait-crest {
      width: 5.58rem;
      height: 5.58rem;
    }
    .hs-portrait[data-frame='thumb'] .hs-portrait-crest-initials {
      font-size: 1.8725rem;
    }
    .hs-portrait-fallback {
      font-size: clamp(0.95rem, 40cqw, 2.6rem);
    }
  }
</style>
