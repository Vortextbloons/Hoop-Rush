<script lang="ts">
  import { untrack } from 'svelte';

  let {
    overall,
    variant,
    ariaLabel = undefined,
  }: {
    readonly overall: number | string;
    readonly variant: 'draft' | 'athlete' | 'fa' | 'player' | 'action';
    readonly ariaLabel?: string;
  } = $props();

  const chipClass = $derived(
    `hl-ovr${['draft', 'athlete', 'player'].includes(variant) ? ' hl-ovr--abs' : ''}${
      variant === 'action' ? ' hl-ovr--sm' : ''
    }`,
  );

  let shown = $state<number | string>(untrack(() => overall));
  let lastNumeric: number | null = untrack(() => (typeof overall === 'number' ? overall : null));

  $effect(() => {
    const target = typeof overall === 'number' ? overall : null;
    if (target === null) {
      shown = overall;
      lastNumeric = null;
      return;
    }
    const from = lastNumeric ?? target;
    lastNumeric = target;
    if (
      from === target ||
      typeof window === 'undefined' ||
      typeof requestAnimationFrame === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      shown = target;
      return;
    }
    let frame = 0;
    const startedAt = performance.now();
    const duration = 280;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      shown = Math.round(from + (target - from) * eased);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  });
</script>

<span class={chipClass} aria-label={ariaLabel}>
  <strong>{shown}</strong>
  <span>OVR</span>
</span>
