<script lang="ts">
  import { onMount } from 'svelte';
  import {
    isNbaCdnHeadshotUrl,
    resolveHeadshotUrls,
    shouldStallTimeoutHeadshot,
    type HoopRushManifest,
    type PeakPlayerSeason,
    type PlayerAppearanceConfig,
  } from '@hoop-rush/data-contracts';
  import {
    HEADSHOT_STALL_TIMEOUT_MS,
    faceEntryFor,
    headshotPlayerFor,
    isLegacyHeadshotUrl,
    loadSharedArt,
    type HeadshotPlayer,
    type SharedArt,
  } from '#lib/assets/shared-art.js';
  import GeneratedPortrait from './GeneratedPortrait.svelte';
  import { initialsOf } from '#lib/branding.js';
  import { cachedImageObjectUrl } from '#lib/assets/cached-image.js';
  import { useImageFallback } from '#lib/use-image-fallback.svelte.js';
  import { playerFaceSizeClass, type PlayerFaceSize } from '../player-face-size.js';

  const NBA_STALL_TIMEOUT_MS = 900;

  interface PlayerFacePlayer {
    readonly playerId: string;
    readonly playerExternalId?: string | null;
    readonly altIds?: PeakPlayerSeason['altIds'] | null;
    readonly displayName?: string;
    readonly playerVersionId?: string | null;
    readonly franchiseId?: string | null;
    readonly seasonKey?: string | null;
  }

  let {
    player = undefined,
    playerId = '',
    displayName = undefined,
    variant = undefined,
    frame = 'hero',
    size = 'md',
    eager = false,
    appearance = undefined,
    jerseyColors = undefined,
    manifest = undefined,
    ring = 'none',
    legacyMask = false,
    fallbackInitials = undefined,
    playerVersionId = undefined,
    franchiseId = undefined,
    seasonKey = undefined,
    class: className = '',
  }: {
    /** Legacy PlayerFace object API; defaults to the framed layout. */
    player?: PlayerFacePlayer;
    playerId?: string;
    displayName?: string;
    /** `framed` is the legacy PlayerFace layout; omit to default by API. */
    variant?: 'circle' | 'cutout' | 'framed';
    frame?: 'hero' | 'thumb' | 'card';
    size?: PlayerFaceSize;
    eager?: boolean;
    /** Permanent Faces.js appearance for generated players; wins over shared-art photos. */
    appearance?: PlayerAppearanceConfig | undefined;
    /** Current-club kit colors re-stamped over the appearance's stored colors. */
    jerseyColors?: readonly [string, string, string] | undefined;
    manifest?: HoopRushManifest | null;
    ring?: 'none' | 'soft' | 'strong' | 'lime';
    legacyMask?: boolean;
    fallbackInitials?: string;
    playerVersionId?: string | null;
    franchiseId?: string | null;
    seasonKey?: string | null;
    class?: string;
  } = $props();

  let art = $state.raw<SharedArt | null>(null);
  let imgEl = $state<HTMLImageElement | null>(null);
  let loadedSrc = $state('');

  onMount(() => {
    if (manifest !== undefined) return;
    let active = true;
    // Optional art: if the shared face index fails, the initials/crest
    // fallback below renders instead of a photo — never block the slot.
    void loadSharedArt()
      .then((loaded) => {
        if (active) art = loaded;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  });

  const isFramed = $derived(player !== undefined);
  const effectiveVariant = $derived(variant ?? (isFramed ? 'framed' : 'circle'));
  const effectiveDisplayName = $derived(displayName ?? player?.displayName ?? '');
  // Scenario imports distinguish duplicate historical versions with a
  // trailing season suffix ("LeBron James '04"); photo lookup uses the real
  // player name so each imported version still resolves shared artwork.
  const artworkLookupName = $derived(effectiveDisplayName.replace(/ '\d{2}$/, ''));
  const effectiveManifest = $derived(manifest ?? art?.manifest ?? null);

  const resolvedEntry = $derived.by(() => {
    if (art === null) return null;
    if (isFramed && player !== undefined) {
      return faceEntryFor(art, {
        playerId: player.playerId,
        playerVersionId: playerVersionId ?? player.playerVersionId,
        displayName: artworkLookupName,
        franchiseId: franchiseId ?? player.franchiseId,
        seasonKey: seasonKey ?? player.seasonKey,
      });
    }
    const entry = faceEntryFor(art, {
      playerId: playerId || null,
      playerVersionId,
      displayName: artworkLookupName,
      franchiseId,
      seasonKey,
    });
    if (entry === null) return null;
    const hasExt = Boolean(entry.playerExternalId);
    const hasPhoto = Boolean(entry.altIds?.photoUrl);
    if (!hasExt && !hasPhoto) return null;
    return entry;
  });

  const headshotPlayer = $derived.by((): HeadshotPlayer | null => {
    if (isFramed && player !== undefined) return headshotPlayerFor(player, resolvedEntry);
    if (resolvedEntry === null) return null;
    return headshotPlayerFor(
      { playerId: resolvedEntry.playerId, playerExternalId: resolvedEntry.playerExternalId, altIds: resolvedEntry.altIds },
      resolvedEntry,
    );
  });

  const urls = $derived.by((): string[] => {
    if (effectiveManifest === null || headshotPlayer === null) return [];
    const resolvedUrls = resolveHeadshotUrls(effectiveManifest, headshotPlayer);
    if (isFramed) return resolvedUrls;
    const all = resolvedUrls.filter((url) => url.length > 0 && !url.endsWith('/.png') && !url.endsWith('/.jpg'));
    const unique = all.filter((url, idx) => all.indexOf(url) === idx);
    if (effectiveVariant === 'cutout' && frame === 'hero') {
      // Hero cutouts only: prefer high-res transparent NBA cutouts (always
      // retaining legacy fallbacks). Everywhere else the 260px primary in
      // resolveHeadshotUrls order wins — 13x fewer bytes for small wells.
      const nbaLarge = unique.filter((url) => isNbaCdnHeadshotUrl(url) && url.includes('/1040x760/'));
      const nbaOther = unique.filter((url) => isNbaCdnHeadshotUrl(url) && !url.includes('/1040x760/'));
      const legacy = unique.filter((url) => !isNbaCdnHeadshotUrl(url));
      return [...nbaLarge, ...nbaOther, ...legacy];
    }
    return unique;
  });

  const fallbackKey = $derived(
    isFramed && player !== undefined
      ? `${player.playerId}\0${urls.join('\0')}`
      : `${resolvedEntry?.playerId ?? effectiveDisplayName}\0${effectiveVariant}\0${urls.join('\0')}`,
  );

  const fallback = useImageFallback({ urls: () => urls, key: () => fallbackKey });

  const src = $derived(fallback.src);
  const isLoaded = $derived(Boolean(src) && loadedSrc === src);
  const isNba = $derived(src !== '' && isNbaCdnHeadshotUrl(src));
  const isLegacyFramed = $derived(!isFramed && effectiveVariant === 'cutout' && isLoaded && !isNba);
  const isLegacyMasked = $derived(legacyMask && src !== '' && (isLegacyHeadshotUrl(src) || !isNbaCdnHeadshotUrl(src)));
  const attempt = $derived(src === '' ? urls.length : urls.indexOf(src));

  // Cache-backed display src: the direct URL paints first; a Cache Storage
  // hit swaps in only if this mount has not loaded yet, so repeat visits
  // resolve locally with no network and no flash for fresh loads.
  let displaySrc = $state('');
  $effect(() => {
    const current = src;
    displaySrc = current;
    if (current === '') return;
    let alive = true;
    void cachedImageObjectUrl(current).then((objectUrl) => {
      if (alive && objectUrl !== null && loadedSrc !== current) {
        displaySrc = objectUrl;
      }
    });
    return () => {
      alive = false;
    };
  });
  const applyFramedStall = $derived(
    isFramed &&
      eager &&
      src !== '' &&
      headshotPlayer !== null &&
      shouldStallTimeoutHeadshot(src, urls, Math.max(attempt, 0), headshotPlayer),
  );
  const portraitStall = $derived.by(() => {
    if (isFramed || src === '' || !isNbaCdnHeadshotUrl(src)) return null;
    const idx = urls.indexOf(src);
    const hasLegacyFallback = idx >= 0 && urls.slice(idx + 1).some((candidate) => !isNbaCdnHeadshotUrl(candidate));
    return hasLegacyFallback ? NBA_STALL_TIMEOUT_MS : null;
  });

  const initials = $derived(fallbackInitials ?? initialsOf(effectiveDisplayName));
  // Generated-face framing by well intent (centralized in GeneratedPortrait):
  // circles are tight face crops that must keep the chin, hero cutouts show
  // the full bust, everything else is a standard portrait crop.
  const generatedFraming = $derived.by((): 'avatar' | 'portrait' | 'bust' => {
    if (effectiveVariant === 'circle') return 'avatar';
    if (effectiveVariant === 'cutout') return frame === 'hero' || frame === 'thumb' ? 'bust' : 'portrait';
    return size === 'xs' || size === 'sm' ? 'avatar' : size === 'xl' || size === 'fill' ? 'bust' : 'portrait';
  });
  const faceSizeClass = $derived(playerFaceSizeClass(size));
  const bgClass = $derived(size === 'fill' || effectiveVariant === 'cutout' ? '' : 'bg-surface-3');
  const intrinsicSize = $derived(size === 'xs' ? 32 : size === 'sm' ? 48 : size === 'xl' || size === 'fill' ? 240 : 96);
  const imgClass = $derived(
    isFramed
      ? effectiveVariant === 'cutout'
        ? 'player-face-img player-face-img-cutout'
        : `player-face-img h-full w-full origin-top object-cover object-top ${size === 'fill' ? 'scale-[1.08]' : 'scale-[1.2]'}`
      : 'hs-portrait-img',
  );
  const rootClass = $derived(
    isFramed
      ? ['player-face relative shrink-0 overflow-hidden', bgClass, faceSizeClass, className]
      : ['player-portrait hs-portrait', className],
  );

  $effect(() => {
    const current = src;
    if (current === '') return;
    if (isFramed) {
      if (!applyFramedStall) return;
      const timer = window.setTimeout(() => {
        if (imgEl !== null && !imgEl.complete && imgEl.naturalWidth === 0) {
          onError();
        }
      }, HEADSHOT_STALL_TIMEOUT_MS);
      return () => window.clearTimeout(timer);
    }
    if (portraitStall === null) return;
    const timer = window.setTimeout(() => {
      if (loadedSrc !== current) fallback.onError();
    }, portraitStall);
    return () => window.clearTimeout(timer);
  });

  function onError(): void {
    loadedSrc = '';
    fallback.onError();
  }
</script>

{#snippet content()}
  {#if appearance !== undefined}
    <GeneratedPortrait
      {appearance}
      {jerseyColors}
      framing={generatedFraming}
      displayName={effectiveDisplayName}
      class="pointer-events-none h-full w-full"
    />
  {:else}
    {#if src !== ''}
      {#key src}
        <img
          bind:this={imgEl}
          src={displaySrc}
          alt=""
          width={isFramed && effectiveVariant !== 'cutout' ? intrinsicSize : undefined}
          height={isFramed && effectiveVariant !== 'cutout' ? intrinsicSize : undefined}
          class={imgClass}
          data-visible={isLoaded ? 'true' : 'false'}
          data-variant={isFramed ? effectiveVariant : undefined}
          data-legacy={isFramed && isLegacyMasked ? 'true' : undefined}
          data-nba={isFramed ? undefined : isNba ? 'true' : 'false'}
          loading={eager ? 'eager' : 'lazy'}
          fetchpriority={eager ? 'high' : 'auto'}
          decoding="async"
          referrerpolicy="no-referrer"
          onload={() => (loadedSrc = src)}
          onerror={onError}
        />
      {/key}
    {/if}
    {#if isFramed}
      {#if src === '' || !isLoaded}
        <span
          class="player-face-fallback absolute inset-0 grid place-items-center font-display font-extrabold text-muted-foreground"
          aria-hidden="true"
        >
          {initials}
        </span>
      {/if}
    {:else if effectiveVariant === 'circle' && (src === '' || !isLoaded)}
      <span class="hs-portrait-fallback" aria-hidden="true">{initials}</span>
    {:else if effectiveVariant === 'cutout' && (src === '' || !isLoaded)}
      <span class="hs-portrait-crest" aria-hidden="true">
        <span class="hs-portrait-crest-initials">{initials}</span>
      </span>
    {/if}
  {/if}
{/snippet}

{#if isFramed}
  <div
    class={rootClass}
    data-size={size}
    data-variant={effectiveVariant}
    data-ring={ring}
    data-legacy-mask={legacyMask ? 'true' : undefined}
  >
    {@render content()}
  </div>
{:else}
  <span
    class={rootClass}
    data-variant={effectiveVariant}
    data-frame={frame}
    data-ring={ring}
    data-legacy={src !== '' && !isNba ? 'true' : undefined}
    data-framed={isLegacyFramed ? 'true' : undefined}
    data-loaded={isLoaded ? 'true' : undefined}
  >
    {@render content()}
  </span>
{/if}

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

  .hs-portrait[data-ring='soft'] {
    border: 1.5px solid rgb(255 255 255 / 0.22);
  }

  .hs-portrait[data-ring='strong'] {
    border: 2px solid #f8f9fb;
    box-shadow: 0 6px 16px rgb(0 0 0 / 0.55);
  }

  .hs-portrait[data-ring='lime'] {
    border: 2px solid #d4f536;
    box-shadow: 0 0 0 2px rgb(212 245 54 / 0.22);
  }

  /* Both source types fill their box the same way: NBA cutouts are landscape
     PNGs with transparent side padding, so cover crops the empty sides instead
     of shrinking the subject to fit. */
  .hs-portrait[data-variant='cutout'] .hs-portrait-img[data-nba='true'] {
    width: 100%;
    height: 100%;
    max-width: 100%;
    max-height: 100%;
    object-fit: cover;
    object-position: center 12%;
    filter: drop-shadow(0 16px 30px rgb(0 0 0 / 0.78));
  }

  /* Legacy BBRef/JPEG fallback in hero: full-bleed framed portrait */
  .hs-portrait[data-variant='cutout'][data-frame='hero'] .hs-portrait-img[data-nba='false'] {
    width: 100%;
    height: 100%;
    aspect-ratio: auto;
    object-fit: cover;
    object-position: center 12%;
    border-radius: 0.9rem;
    border: 2px solid color-mix(in oklab, var(--ui-accent, #64748b) 62%, rgb(243 241 235 / 0.3));
    background: #141821;
    filter: contrast(1.06) saturate(0.94) brightness(0.92);
    box-shadow:
      0 22px 44px -16px rgb(0 0 0 / 0.88),
      0 0 0 6px color-mix(in oklab, var(--ui-accent, #64748b) 16%, transparent),
      inset 0 1px 0 rgb(255 255 255 / 0.2);
  }

  /* Legacy JPEG fallback in scenario strip thumbs: full-bleed portrait */
  .hs-portrait[data-variant='cutout'][data-frame='thumb'] .hs-portrait-img[data-nba='false'] {
    width: 100%;
    height: 100%;
    aspect-ratio: auto;
    object-fit: cover;
    object-position: center 12%;
    border-radius: 0.75rem;
    border: 2px solid color-mix(in oklab, var(--scenario-accent, var(--ui-accent, #64748b)) 58%, rgb(243 241 235 / 0.26));
    background: #141821;
    filter: contrast(1.06) saturate(0.92) brightness(0.92);
    box-shadow: 0 12px 24px -10px rgb(0 0 0 / 0.85);
  }

  /* Full-bleed prospect / pick card: both source types fill the frame */
  .hs-portrait[data-variant='cutout'][data-frame='card'] {
    align-items: flex-end;
    justify-content: center;
    padding: 0;
  }

  .hs-portrait[data-variant='cutout'][data-frame='card'][data-framed='true'] {
    align-items: stretch;
    padding: 0;
  }

  .hs-portrait[data-variant='cutout'][data-frame='card'] .hs-portrait-img[data-nba='false'] {
    width: 100%;
    height: 100%;
    aspect-ratio: auto;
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
    border: 1.5px solid color-mix(in oklab, var(--scenario-accent, var(--ui-accent, #64748b)) 42%, rgb(243 241 235 / 0.16));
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
    width: 100%;
    height: 100%;
    margin-bottom: 0;
  }

  .hs-portrait[data-frame='thumb'] .hs-portrait-crest {
    width: 100%;
    height: 100%;
    border-radius: 0.75rem;
    margin-bottom: 0;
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
    .hs-portrait[data-frame='thumb'] .hs-portrait-crest-initials {
      font-size: 1.8725rem;
    }
    .hs-portrait-fallback {
      font-size: clamp(0.95rem, 40cqw, 2.6rem);
    }
  }

  /* Legacy framed PlayerFace surface (formerly PlayerFace.svelte) */
  .player-face[data-variant='cutout'] {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    overflow: visible;
    border-radius: 0;
    background: transparent;
  }

  .player-face[data-ring='soft'] {
    border: 1.5px solid rgb(255 255 255 / 0.22);
  }

  .player-face[data-ring='strong'] {
    border: 2px solid #f8f9fb;
    box-shadow: 0 6px 16px rgb(0 0 0 / 0.55);
  }

  .player-face[data-ring='lime'] {
    border: 2px solid #d4f536;
    box-shadow: 0 0 0 2px rgb(212 245 54 / 0.22);
  }

  .player-face-img {
    opacity: 0;
    transition: opacity 200ms ease;
  }

  .player-face-img[data-visible='true'] {
    opacity: 1;
  }

  .player-face-img-cutout {
    display: block;
    flex: none;
    width: 100%;
    height: 100%;
    max-width: 100%;
    max-height: 100%;
    object-fit: cover;
    object-position: center 12%;
    transform: none;
    filter: drop-shadow(0 12px 26px rgb(0 0 0 / 0.65));
  }

  .player-face-img[data-legacy='true'] {
    object-position: center 12%;
    filter: contrast(1.08) saturate(0.95) brightness(0.92);
    mask-image: radial-gradient(ellipse 76% 82% at 50% 42%, black 50%, transparent 96%);
    -webkit-mask-image: radial-gradient(ellipse 76% 82% at 50% 42%, black 50%, transparent 96%);
  }

  .player-face-img-cutout[data-legacy='true'] {
    border-radius: 0;
    object-position: center 12%;
    mask-image: radial-gradient(ellipse 72% 86% at 50% 40%, black 46%, transparent 96%);
    -webkit-mask-image: radial-gradient(ellipse 72% 86% at 50% 40%, black 46%, transparent 96%);
    filter: contrast(1.06) saturate(0.95) drop-shadow(0 8px 18px rgb(0 0 0 / 0.55));
  }

  .player-face[data-legacy-mask='true'] {
    background: radial-gradient(90% 85% at 50% 15%, rgb(255 255 255 / 0.09) 0%, rgb(23 24 30 / 0.92) 72%, #101116 100%);
  }

  .player-face[data-variant='cutout'][data-legacy-mask='true'] {
    background: transparent;
  }

  .player-face[data-legacy-mask='true'] .player-face-fallback {
    background: linear-gradient(145deg, #252834, #14151b);
    color: #9aa2b2;
    letter-spacing: 0.04em;
  }

  .player-face[data-variant='cutout'] .player-face-fallback {
    background: transparent;
    color: rgb(255 255 255 / 0.14);
    font-size: 5rem;
  }

  @media (prefers-reduced-motion: reduce) {
    .player-face-img {
      transition: none;
    }
  }
</style>
