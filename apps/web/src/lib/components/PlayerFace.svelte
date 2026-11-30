<script lang="ts">
  import {
    resolveHeadshotUrls,
    shouldStallTimeoutHeadshot,
    type HoopRushManifest,
  } from '@hoop-rush/data-contracts';
  import type { PeakPlayerSeason } from '@hoop-rush/data-contracts';
  type HeadshotPlayer = Pick<PeakPlayerSeason, 'playerId' | 'playerExternalId' | 'altIds'>;
  const HEADSHOT_TIMEOUT_MS = 15000;
  let {
    player,
    manifest,
    size = 'md',
    eager = false,
    fallbackInitials,
  }: {
    player: HeadshotPlayer;
    manifest: HoopRushManifest;
    size?: 'xs' | 'sm' | 'md' | 'court' | 'xl';
    eager?: boolean;
    fallbackInitials: string;
  } = $props();
  const urls = $derived(resolveHeadshotUrls(manifest, player));
  let attempt = $state(0);
  let imgEl = $state<HTMLImageElement | null>(null);
  let loadedSrc = $state('');
  const candidateKey = $derived(`${player.playerId}\0${urls.join('\0')}`);
  let lastCandidateKey = '';
  $effect(() => {
    if (candidateKey !== lastCandidateKey) {
      lastCandidateKey = candidateKey;
      attempt = 0;
      loadedSrc = '';
    }
  });
  const src = $derived(urls[attempt] ?? '');
  const applyStallTimeout = $derived(shouldStallTimeoutHeadshot(src, urls, attempt, player));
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
  function onError() {
    if (attempt < urls.length - 1) {
      attempt += 1;
      return;
    }
    attempt = urls.length;
  }
  const faceClass = $derived(
    size === 'xs'
      ? 'h-6 w-6 rounded-full text-[9px]'
      : size === 'sm'
        ? 'h-9 w-9 rounded-md text-xs'
        : size === 'court'
          ? 'h-12 w-12 rounded-full text-xs lg:h-14 lg:w-14 lg:text-sm'
          : size === 'xl'
            ? 'h-20 w-20 rounded-2xl text-xl md:h-24 md:w-24'
            : 'h-12 w-12 rounded-lg text-sm',
  );
</script>

<div class="relative shrink-0 overflow-hidden bg-surface-3 {faceClass}">
  {#if src}
    {#key src}
      <img
        {src}
        bind:this={imgEl}
        alt=""
        width={size === 'xs' ? 24 : size === 'sm' ? 36 : size === 'xl' ? 96 : 48}
        height={size === 'xs' ? 24 : size === 'sm' ? 36 : size === 'xl' ? 96 : 48}
        class="h-full w-full origin-top scale-[1.2] object-cover object-top"
        loading={eager ? 'eager' : 'lazy'}
        fetchpriority={eager ? 'high' : 'auto'}
        decoding="async"
        referrerpolicy="no-referrer"
        onload={() => (loadedSrc = src)}
        onerror={onError}
      />
    {/key}
  {/if}
  {#if !src || loadedSrc !== src}
    <span
      class="absolute inset-0 grid place-items-center font-display font-extrabold text-muted-foreground"
    >
      {fallbackInitials}
    </span>
  {/if}
</div>
