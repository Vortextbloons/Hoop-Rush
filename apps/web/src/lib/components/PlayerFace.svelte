<script lang="ts">
  import {
    resolveHeadshotUrls,
    shouldStallTimeoutHeadshot,
    type HoopRushManifest,
  } from '@hoop-rush/data-contracts';
  import type { PeakPlayerSeason } from '@hoop-rush/data-contracts';
  import { playerFaceSizeClass, type PlayerFaceSize } from './player-face-size.js';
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
    size?: PlayerFaceSize;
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
  const faceClass = $derived(playerFaceSizeClass(size));
  const bgClass = $derived(size === 'fill' ? 'bg-transparent' : 'bg-surface-3');
  const intrinsicSize = $derived(
    size === 'xs' ? 24 : size === 'sm' ? 36 : size === 'xl' || size === 'fill' ? 96 : 48,
  );
</script>

<div class="relative shrink-0 overflow-hidden {bgClass} {faceClass}">
  {#if src}
    {#key src}
      <img
        {src}
        bind:this={imgEl}
        alt=""
        width={intrinsicSize}
        height={intrinsicSize}
        class={[
          'h-full w-full origin-top object-cover object-top',
          size === 'fill' ? 'scale-[1.08]' : 'scale-[1.2]',
        ]}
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
