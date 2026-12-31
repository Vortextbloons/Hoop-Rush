<script lang="ts">
  import { resolveLogoUrlsWithHistorical, type HoopRushManifest } from '@hoop-rush/data-contracts';
  import { onMount } from 'svelte';
  import {
    franchiseTeamExternalId,
    isLegacyRasterLogoUrl,
    teamLogoCandidates,
  } from '#lib/assets/team-art.js';
  import {
    loadSharedArt,
    teamBadgeFallback,
    type TeamBadgeFallback,
    type TeamIdentity,
  } from '#lib/assets/shared-art.js';
  import { cachedImageObjectUrl } from '#lib/assets/cached-image.js';
  import { useImageFallback } from '#lib/use-image-fallback.svelte.js';
  import TeamBadge from './TeamBadge.svelte';

  let {
    manifest = undefined,
    franchiseId = undefined,
    team = undefined,
    teamExternalId = undefined,
    logoCandidates = [],
    alt = '',
    className = '',
    eager = false,
    size = undefined,
    seasonKey = undefined,
    fallbackBadge = null,
  }: {
    manifest?: HoopRushManifest | null;
    franchiseId?: string;
    team?: TeamIdentity | null;
    teamExternalId?: string;
    logoCandidates?: string[];
    alt?: string;
    className?: string;
    eager?: boolean;
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero';
    seasonKey?: string;
    fallbackBadge?: TeamBadgeFallback | null;
  } = $props();

  const effectiveFranchiseId = $derived(franchiseId ?? team?.teamId);
  const effectiveFallbackBadge = $derived(
    fallbackBadge ?? (team === undefined || team === null ? null : teamBadgeFallback(team)),
  );

  let loadedManifest = $state.raw<HoopRushManifest | null>(null);
  let loadedSrc = $state('');

  onMount(() => {
    if (manifest !== undefined) return;
    let active = true;
    // Optional art: if the shared manifest fails, keep the badge/empty
    // fallback rendered below instead of blocking the logo slot.
    void loadSharedArt()
      .then((loaded) => {
        if (active) loadedManifest = loaded.manifest;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  });

  const effectiveManifest = $derived(manifest ?? loadedManifest);
  const selfLoadedExternalId = $derived(
    effectiveManifest !== null && effectiveFranchiseId !== undefined
      ? franchiseTeamExternalId(effectiveManifest, effectiveFranchiseId)
      : null,
  );
  const effectiveExternalId = $derived(teamExternalId ?? selfLoadedExternalId);
  const effectiveCandidates = $derived.by((): string[] => {
    if (logoCandidates.length > 0) return logoCandidates;
    if (
      effectiveManifest === null ||
      effectiveFranchiseId === undefined ||
      seasonKey === undefined
    ) {
      return [];
    }
    return teamLogoCandidates(effectiveManifest, effectiveFranchiseId, seasonKey);
  });
  const urls = $derived(
    effectiveManifest === null || effectiveFranchiseId === undefined || effectiveExternalId == null
      ? []
      : resolveLogoUrlsWithHistorical(
          effectiveManifest,
          effectiveFranchiseId,
          effectiveExternalId,
          effectiveCandidates,
        ),
  );
  const fallback = useImageFallback({
    urls: () => urls,
    key: () =>
      `${effectiveFranchiseId ?? ''}:${effectiveExternalId ?? ''}:${effectiveCandidates.join('|')}`,
  });

  const src = $derived(fallback.src);

  // Cache-backed display src (see PlayerPortrait): direct URL paints first,
  // a Cache Storage hit swaps in only while this mount is still loading.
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

  const isLoaded = $derived(Boolean(src) && loadedSrc === src);
  const isLegacyRaster = $derived(isLegacyRasterLogoUrl(src));
  const isSized = $derived(size !== undefined);
  const badgeSize = $derived(size === 'xs' || size === 'sm' ? 'sm' : size === 'md' ? 'md' : 'lg');

  function onError(): void {
    loadedSrc = '';
    fallback.onError();
  }
</script>

{#if isSized}
  <span
    class={['team-logo', className]}
    data-size={size}
    data-loaded={isLoaded ? 'true' : undefined}
  >
    {#if effectiveFallbackBadge !== null && !isLoaded}
      <TeamBadge
        abbreviation={effectiveFallbackBadge.abbreviation}
        primaryColor={effectiveFallbackBadge.primaryColor}
        secondaryColor={effectiveFallbackBadge.secondaryColor}
        size={badgeSize}
        class="team-logo-fallback"
      />
    {/if}
    {#if src}
      <img
        src={displaySrc}
        {alt}
        width="64"
        height="64"
        class={['team-logo-img', isLegacyRaster && 'team-logo-img-legacy']}
        data-visible={isLoaded ? 'true' : 'false'}
        loading={eager ? 'eager' : 'lazy'}
        fetchpriority={eager ? 'high' : 'auto'}
        decoding="async"
        referrerpolicy="no-referrer"
        onload={() => (loadedSrc = src)}
        onerror={onError}
      />
    {/if}
  </span>
{:else}
  <span class="inline-flex shrink-0 items-center justify-center {className || 'h-5 w-5'}">
    {#if effectiveFallbackBadge !== null && !isLoaded}
      <TeamBadge
        abbreviation={effectiveFallbackBadge.abbreviation}
        primaryColor={effectiveFallbackBadge.primaryColor}
        secondaryColor={effectiveFallbackBadge.secondaryColor}
        size="sm"
        class="team-logo-fallback"
      />
    {/if}
    {#if src}
      <img
        src={displaySrc}
        {alt}
        width="20"
        height="20"
        class="h-full w-full object-contain"
        loading={eager ? 'eager' : 'lazy'}
        fetchpriority={eager ? 'high' : 'auto'}
        decoding="async"
        referrerpolicy="no-referrer"
        onload={() => (loadedSrc = src)}
        onerror={onError}
      />
    {/if}
  </span>
{/if}

<style>
  .team-logo {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    height: 2.5rem;
    background: transparent;
  }

  .team-logo[data-size='xs'] {
    width: 1.45rem;
    height: 1.45rem;
  }

  .team-logo[data-size='sm'] {
    width: 1.85rem;
    height: 1.85rem;
  }

  .team-logo[data-size='md'] {
    width: 2.5rem;
    height: 2.5rem;
  }

  .team-logo[data-size='lg'] {
    width: 3.5rem;
    height: 3.5rem;
  }

  .team-logo[data-size='xl'] {
    width: 4.75rem;
    height: 4.75rem;
  }

  .team-logo[data-size='hero'] {
    width: 6rem;
    height: 6rem;
  }

  .team-logo :global(.team-logo-fallback) {
    width: 100%;
    height: 100%;
  }

  .team-logo :global(.team-logo-fallback .team-badge-text) {
    font-size: 0.42em;
  }

  .team-logo-img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    opacity: 0;
    background: transparent;
    filter: drop-shadow(0 2px 6px rgb(0 0 0 / 0.55));
    transition: opacity 180ms ease;
    pointer-events: none;
    user-select: none;
  }

  .team-logo-img[data-visible='true'] {
    opacity: 1;
  }

  .team-logo-img-legacy {
    border-radius: 0.35rem;
    filter: drop-shadow(0 2px 6px rgb(0 0 0 / 0.55));
  }

  @media (prefers-reduced-motion: reduce) {
    .team-logo-img {
      transition: none;
    }
  }
</style>
