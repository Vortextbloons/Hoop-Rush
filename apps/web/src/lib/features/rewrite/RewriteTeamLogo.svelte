<script lang="ts">
  import { resolveLogoUrlsWithHistorical, type RewriteTeam } from '@hoop-rush/data-contracts';
  import { onMount } from 'svelte';
  import { useImageFallback } from '#lib/use-image-fallback.svelte.js';
  import RewriteTeamBadge from './RewriteTeamBadge.svelte';
  import {
    loadRewriteArt,
    rewriteTeamExternalId,
    rewriteTeamLogoCandidates,
    type RewriteArt,
  } from './rewrite-art.js';

  let {
    team,
    seasonKey,
    size = 'md',
    eager = false,
    class: className = '',
  }: {
    team: Pick<RewriteTeam, 'teamId' | 'abbreviation' | 'colors'>;
    seasonKey: string;
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero';
    eager?: boolean;
    class?: string;
  } = $props();

  let art = $state.raw<RewriteArt | null>(null);
  let loadedSrc = $state('');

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

  const externalId = $derived(
    art === null ? null : rewriteTeamExternalId(art.manifest, team.teamId),
  );
  const logoCandidates = $derived(
    art === null ? [] : rewriteTeamLogoCandidates(art.manifest, team.teamId, seasonKey),
  );
  const urls = $derived(
    art === null || externalId === null
      ? []
      : resolveLogoUrlsWithHistorical(art.manifest, team.teamId, externalId, logoCandidates),
  );
  const fallback = useImageFallback({
    urls: () => urls,
    key: () => `${team.teamId}:${seasonKey}:${externalId ?? ''}`,
  });

  const activeSrc = $derived(fallback.src);
  const isLoaded = $derived(Boolean(activeSrc) && loadedSrc === activeSrc);
  const badgeSize = $derived(size === 'xs' || size === 'sm' ? 'sm' : size === 'md' ? 'md' : 'lg');
  const isLegacyRaster = $derived(activeSrc.toLowerCase().endsWith('.gif'));

  function handleError(): void {
    loadedSrc = '';
    fallback.onError();
  }
</script>

<span class={['rw-logo', className]} data-size={size} data-loaded={isLoaded ? 'true' : undefined}>
  {#if !isLoaded}
    <RewriteTeamBadge {team} size={badgeSize} class="rw-logo-fallback" />
  {/if}
  {#if activeSrc}
    <img
      src={activeSrc}
      alt=""
      width="64"
      height="64"
      class={['rw-logo-img', isLegacyRaster && 'rw-logo-img-legacy']}
      data-visible={isLoaded ? 'true' : 'false'}
      loading={eager ? 'eager' : 'lazy'}
      fetchpriority={eager ? 'high' : 'auto'}
      decoding="async"
      referrerpolicy="no-referrer"
      onload={() => (loadedSrc = activeSrc)}
      onerror={handleError}
    />
  {/if}
</span>

<style>
  .rw-logo {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    height: 2.5rem;
    background: transparent;
  }

  .rw-logo[data-size='xs'] {
    width: 1.45rem;
    height: 1.45rem;
  }

  .rw-logo[data-size='sm'] {
    width: 1.85rem;
    height: 1.85rem;
  }

  .rw-logo[data-size='md'] {
    width: 2.5rem;
    height: 2.5rem;
  }

  .rw-logo[data-size='lg'] {
    width: 3.5rem;
    height: 3.5rem;
  }

  .rw-logo[data-size='xl'] {
    width: 4.75rem;
    height: 4.75rem;
  }

  .rw-logo[data-size='hero'] {
    width: 6rem;
    height: 6rem;
  }

  .rw-logo :global(.rw-logo-fallback) {
    width: 100%;
    height: 100%;
  }

  .rw-logo :global(.rw-logo-fallback .rw-team-badge-text) {
    font-size: 0.42em;
  }

  .rw-logo-img {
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

  .rw-logo-img[data-visible='true'] {
    opacity: 1;
  }

  .rw-logo-img-legacy {
    border-radius: 0.35rem;
    filter: drop-shadow(0 2px 6px rgb(0 0 0 / 0.55));
  }

  @media (prefers-reduced-motion: reduce) {
    .rw-logo-img {
      transition: none;
    }
  }
</style>
