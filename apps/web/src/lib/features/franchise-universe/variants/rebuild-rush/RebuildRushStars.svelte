<script lang="ts">
  import { Star } from '@lucide/svelte';

  let {
    earned,
    total,
    size = 13,
    label,
    decorative = false,
    class: className = '',
  }: { earned: number; total: number; size?: number; label?: string; decorative?: boolean; class?: string } = $props();

  const displayLabel = $derived(label ?? `${String(earned)} of ${String(total)} bonus stars earned`);
  const stars = $derived(Array.from({ length: Math.max(0, total) }, (_, index) => index < earned));
</script>

{#if decorative}
  <span class={['rr-stars', className]} aria-hidden="true">
    {#each stars as lit, index (index)}
      <Star {size} class={lit ? 'rr-star-lit' : 'rr-star-dim'} aria-hidden="true" />
    {/each}
  </span>
{:else}
  <span class={['rr-stars', className]} role="img" aria-label={displayLabel}>
    {#each stars as lit, index (index)}
      <Star {size} class={lit ? 'rr-star-lit' : 'rr-star-dim'} aria-hidden="true" />
    {/each}
  </span>
{/if}

<style>
  .rr-stars {
    display: inline-flex;
    align-items: center;
    gap: 0.18rem;
  }
  .rr-star-lit {
    color: var(--rr-accent, var(--hs-gold-bright));
    fill: var(--rr-accent, var(--hs-gold-bright));
  }
  .rr-star-dim {
    color: rgb(243 241 235 / 0.22);
  }
</style>
