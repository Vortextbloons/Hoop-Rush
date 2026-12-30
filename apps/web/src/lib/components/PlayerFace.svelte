<script lang="ts">
  import {
    isNbaCdnHeadshotUrl,
    resolveHeadshotUrls,
    shouldStallTimeoutHeadshot,
    type HoopRushManifest,
    type PeakPlayerSeason,
  } from '@hoop-rush/data-contracts';
  import { onMount } from 'svelte';
  import {
    HEADSHOT_STALL_TIMEOUT_MS,
    faceEntryFor,
    headshotPlayerFor,
    isLegacyHeadshotUrl,
    loadSharedArt,
    type SharedArt,
  } from '#lib/assets/shared-art.js';
  import { initialsOf } from '#lib/branding.js';
  import { useImageFallback } from '#lib/use-image-fallback.svelte.js';
  import { playerFaceSizeClass, type PlayerFaceSize } from './player-face-size.js';

  type HeadshotPlayer = Pick<PeakPlayerSeason, 'playerId' | 'playerExternalId' | 'altIds'>;

  /**
   * The smallest player shape a face needs. Callers that already resolved a
   * catalog entry pass its external id/alt ids; callers with only a person id
   * (and optionally version/franchise/season) let the shared lookup fill them.
   */
  export interface PlayerFacePlayer {
    readonly playerId: string;
    readonly playerExternalId?: string | null;
    readonly altIds?: PeakPlayerSeason['altIds'] | null;
    readonly displayName?: string;
    readonly playerVersionId?: string | null;
    readonly franchiseId?: string | null;
    readonly seasonKey?: string | null;
  }

  let {
    player,
    manifest = undefined,
    size = 'md',
    eager = false,
    fallbackInitials = undefined,
    displayName = undefined,
    playerVersionId = undefined,
    franchiseId = undefined,
    seasonKey = undefined,
    variant = 'framed',
    ring = 'none',
    legacyMask = false,
    class: className = '',
  }: {
    player: PlayerFacePlayer;
    /** Omit to self-load the shared manifest + face index. */
    manifest?: HoopRushManifest | null;
    size?: PlayerFaceSize;
    eager?: boolean;
    fallbackInitials?: string;
    displayName?: string;
    playerVersionId?: string | null;
    franchiseId?: string | null;
    seasonKey?: string | null;
    variant?: 'framed' | 'cutout';
    ring?: 'none' | 'soft' | 'strong' | 'lime';
    /** Soften/mask legacy basketball-reference portraits (hero surfaces). */
    legacyMask?: boolean;
    class?: string;
  } = $props();

  let art = $state.raw<SharedArt | null>(null);
  let imgEl = $state<HTMLImageElement | null>(null);
  let loadedSrc = $state('');

  onMount(() => {
    if (manifest !== undefined) return;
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

  const effectiveManifest = $derived(manifest ?? art?.manifest ?? null);
  const resolvedEntry = $derived(
    art === null
      ? null
      : faceEntryFor(art, {
          playerId: player.playerId,
          playerVersionId: playerVersionId ?? player.playerVersionId,
          displayName: displayName ?? player.displayName ?? '',
          franchiseId: franchiseId ?? player.franchiseId,
          seasonKey: seasonKey ?? player.seasonKey,
        }),
  );
  const headshotPlayer = $derived<HeadshotPlayer>(headshotPlayerFor(player, resolvedEntry));
  const urls = $derived(
    effectiveManifest === null ? [] : resolveHeadshotUrls(effectiveManifest, headshotPlayer),
  );
  const fallback = useImageFallback({
    urls: () => urls,
    key: () => `${player.playerId}\0${urls.join('\0')}`,
  });
  const src = $derived(fallback.src);
  const attempt = $derived(src === '' ? urls.length : urls.indexOf(src));
  const isLegacy = $derived(
    legacyMask && src !== '' && (isLegacyHeadshotUrl(src) || !isNbaCdnHeadshotUrl(src)),
  );
  const imgClass = $derived(
    variant === 'cutout'
      ? 'player-face-img player-face-img-cutout'
      : `player-face-img h-full w-full origin-top object-cover object-top ${size === 'fill' ? 'scale-[1.08]' : 'scale-[1.2]'}`,
  );
  const applyStallTimeout = $derived(
    shouldStallTimeoutHeadshot(src, urls, Math.max(attempt, 0), headshotPlayer),
  );

  $effect(() => {
    const current = src;
    if (!eager || !current || !applyStallTimeout) return;
    const timer = setTimeout(() => {
      if (imgEl !== null && !imgEl.complete && imgEl.naturalWidth === 0) {
        onError();
      }
    }, HEADSHOT_STALL_TIMEOUT_MS);
    return () => clearTimeout(timer);
  });

  function onError(): void {
    loadedSrc = '';
    fallback.onError();
  }

  const isLoaded = $derived(Boolean(src) && loadedSrc === src);
  const faceClass = $derived(playerFaceSizeClass(size));
  const bgClass = $derived(size === 'fill' || variant === 'cutout' ? '' : 'bg-surface-3');
  const intrinsicSize = $derived(
    size === 'xs' ? 32 : size === 'sm' ? 48 : size === 'xl' || size === 'fill' ? 240 : 96,
  );
  const initials = $derived(
    fallbackInitials ?? initialsOf(displayName ?? player.displayName ?? ''),
  );
</script>

<div
  class={['player-face relative shrink-0 overflow-hidden', bgClass, faceClass, className]}
  data-size={size}
  data-variant={variant}
  data-ring={ring}
  data-legacy-mask={legacyMask ? 'true' : undefined}
>
  {#if src}
    {#key src}
      <img
        {src}
        bind:this={imgEl}
        alt=""
        width={variant === 'cutout' ? undefined : intrinsicSize}
        height={variant === 'cutout' ? undefined : intrinsicSize}
        class={imgClass}
        data-visible={isLoaded ? 'true' : 'false'}
        data-variant={variant}
        data-legacy={isLegacy ? 'true' : undefined}
        loading={eager ? 'eager' : 'lazy'}
        fetchpriority={eager ? 'high' : 'auto'}
        decoding="async"
        referrerpolicy="no-referrer"
        onload={() => (loadedSrc = src)}
        onerror={onError}
      />
    {/key}
  {/if}
  {#if !src || !isLoaded}
    <span
      class="player-face-fallback absolute inset-0 grid place-items-center font-display font-extrabold text-muted-foreground"
      aria-hidden="true"
    >
      {initials}
    </span>
  {/if}
</div>

<style>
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
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    object-position: center bottom;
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
    object-position: center bottom;
    mask-image: radial-gradient(ellipse 72% 86% at 50% 40%, black 46%, transparent 96%);
    -webkit-mask-image: radial-gradient(ellipse 72% 86% at 50% 40%, black 46%, transparent 96%);
    filter: contrast(1.06) saturate(0.95) drop-shadow(0 8px 18px rgb(0 0 0 / 0.55));
  }

  .player-face[data-legacy-mask='true'] {
    background: radial-gradient(
      90% 85% at 50% 15%,
      rgb(255 255 255 / 0.09) 0%,
      rgb(23 24 30 / 0.92) 72%,
      #101116 100%
    );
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
