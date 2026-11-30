<script lang="ts">
  import { untrack } from 'svelte';
  import type { PortraitId } from '@hoop-rush/data-contracts';
  import { resolvePortraitAssets } from '#lib/portraits/portrait-assets.js';
  import { loadPortraitAsset } from '#lib/portraits/portrait-cache.js';
  import {
    MIN_ENHANCEMENT_DISPLAY_PIXELS,
    enhancePortrait,
  } from '#lib/portraits/portrait-enhancement.js';
  import { jerseyForFranchise, type JerseyVariant } from '#lib/portraits/jersey-palettes.js';
  import {
    recolourJersey,
    type JerseyColor,
    type RgbaImage,
  } from '#lib/portraits/portrait-recolour.js';

  type PortraitStatus = 'idle' | 'loading' | 'ready' | 'failed';

  let {
    portraitId,
    jersey = null,
    franchiseId = null,
    jerseyVariant = 'home',
    size = 'md',
    class: className = '',
    enhance = false,
    fallbackInitials,
  }: {
    portraitId: PortraitId | null | undefined;
    /** Explicit fabric colour; overrides `franchiseId`. */
    jersey?: JerseyColor | null;
    /** Franchise whose palette tints the jersey; null keeps the neutral white jersey. */
    franchiseId?: string | null;
    jerseyVariant?: JerseyVariant;
    size?: 'xs' | 'sm' | 'md' | 'court' | 'xl' | 'fill';
    /** Extra classes for the frame; `fill` expects the caller to size it. */
    class?: string;
    /** Allow the on-demand 2x model for a large, low-resolution frame. */
    enhance?: boolean;
    fallbackInitials: string;
  } = $props();

  const jerseyColour = $derived(jersey ?? jerseyForFranchise(franchiseId, jerseyVariant));

  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let status = $state<PortraitStatus>('idle');
  let generation = 0;

  const frameClass = $derived(
    size === 'fill'
      ? ''
      : size === 'xs'
        ? 'h-6 w-6 shrink-0 rounded-full text-[9px]'
        : size === 'sm'
          ? 'h-9 w-9 shrink-0 rounded-md text-xs'
          : size === 'court'
            ? 'h-12 w-12 shrink-0 rounded-full text-xs lg:h-14 lg:w-14 lg:text-sm'
            : size === 'xl'
              ? 'h-20 w-20 shrink-0 rounded-2xl text-xl md:h-24 md:w-24'
              : 'h-12 w-12 shrink-0 rounded-lg text-sm',
  );

  function paint(target: HTMLCanvasElement, image: RgbaImage): void {
    if (target.width !== image.width) target.width = image.width;
    if (target.height !== image.height) target.height = image.height;
    target
      .getContext('2d')
      ?.putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
  }

  function read(target: HTMLCanvasElement, bitmap: ImageBitmap): ImageData | null {
    target.width = bitmap.width;
    target.height = bitmap.height;
    const context = target.getContext('2d', { willReadFrequently: true });
    if (context === null) return null;
    context.clearRect(0, 0, bitmap.width, bitmap.height);
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height);
  }

  function watchVisible(target: HTMLElement, start: () => void): () => void {
    if (typeof IntersectionObserver === 'undefined') {
      start();
      return () => {};
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        start();
      },
      { rootMargin: '200px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }

  $effect(() => {
    const id = portraitId;
    const colour = jerseyColour;
    const target = canvasEl;
    const wantsEnhancement = enhance;
    const current = ++generation;
    let stopEnhancement: (() => void) | null = null;

    if (typeof document === 'undefined') return;
    if (target === null) {
      status = 'idle';
      return;
    }
    if (!id) {
      status = 'idle';
      return;
    }

    // Keep the previous render visible while a recolour of the same portrait
    // is recomputed; only a first load shows the initials placeholder.
    if (untrack(() => status) !== 'ready') status = 'loading';
    const cancelled = (): boolean => current !== generation;

    const run = async (): Promise<void> => {
      const urls = await resolvePortraitAssets(id);
      if (cancelled()) return;
      if (urls === null) {
        status = 'failed';
        return;
      }
      const portraitUrl = urls.portrait;
      const [portraitBytes, maskBytes] = await Promise.all([
        loadPortraitAsset(portraitUrl),
        colour === null ? null : loadPortraitAsset(urls.mask),
      ]);
      if (cancelled()) return;
      const portrait = await createImageBitmap(portraitBytes);
      let mask: ImageBitmap | null = null;
      try {
        if (cancelled()) return;
        if (maskBytes !== null) {
          mask = await createImageBitmap(maskBytes);
        }
        if (cancelled()) return;

        const scratch = document.createElement('canvas');
        const base = read(scratch, portrait);
        if (base === null) {
          status = 'failed';
          return;
        }
        if (mask !== null && colour !== null) {
          const coverage = read(scratch, mask);
          if (coverage !== null) {
            paint(target, recolourJersey(base, coverage, colour));
          } else {
            paint(target, base);
          }
        } else {
          paint(target, base);
        }
        status = 'ready';

        if (!wantsEnhancement) return;
        const rect = target.getBoundingClientRect();
        const devicePixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        const displayPixels = Math.max(rect.width, rect.height) * devicePixelRatio;
        if (displayPixels < MIN_ENHANCEMENT_DISPLAY_PIXELS) return;

        const stop = watchVisible(target, () => {
          if (cancelled()) return;
          void enhancePortrait({
            portraitUrl,
            maskUrl: colour === null ? null : urls.mask,
            jersey: colour,
            displayPixels,
            isCancelled: cancelled,
          }).then((improved) => {
            if (improved !== null && !cancelled() && target.isConnected) paint(target, improved);
          });
        });
        if (cancelled()) stop();
        else stopEnhancement = stop;
      } finally {
        portrait.close();
        mask?.close();
      }
    };

    run().catch(() => {
      // A failure after the original painted must not replace it with initials.
      if (!cancelled() && status !== 'ready') status = 'failed';
    });

    return () => stopEnhancement?.();
  });
</script>

<div
  class="relative overflow-hidden {size === 'fill' ? '' : 'bg-surface-3'} {frameClass} {className}"
>
  <canvas
    bind:this={canvasEl}
    class="h-full w-full object-cover object-top"
    width="192"
    height="192"
    aria-hidden="true"
    hidden={status !== 'ready'}
  ></canvas>
  {#if status !== 'ready'}
    <span
      class="absolute inset-0 grid place-items-center font-display font-extrabold text-muted-foreground"
    >
      {fallbackInitials}
    </span>
  {/if}
</div>
