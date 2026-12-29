<script lang="ts">
  import { Flame, Sparkles, Zap } from '@lucide/svelte';
  import type { HavocTier } from '@hoop-rush/data-contracts';

  let { tier, size = 'md' }: { tier: HavocTier; size?: 'sm' | 'md' } = $props();
</script>

<span
  data-havoc-tier={tier}
  data-rarity-tier={tier}
  class="rarity-tier-badge inline-flex shrink-0 items-center gap-1 rounded-full border font-mono font-bold tracking-[0.12em] uppercase {size ===
  'sm'
    ? 'px-1.5 py-0.5 text-[10px]'
    : 'px-2 py-0.5 text-[11px]'}"
  aria-label={`Tier ${String(tier)}`}
>
  {#if tier === 1}
    <Sparkles class="h-3 w-3 shrink-0" aria-hidden="true" />
  {:else if tier === 2}
    <Zap class="h-3 w-3 shrink-0" aria-hidden="true" />
  {:else}
    <Flame class="h-3 w-3 shrink-0" aria-hidden="true" />
  {/if}
  Tier {tier}
</span>

<style>
  .rarity-tier-badge {
    --rarity-tier-color: var(--color-tier-3);
    border-color: var(--rarity-tier-color);
    color: var(--rarity-tier-color);
    background: color-mix(in srgb, var(--rarity-tier-color) 12%, transparent);
  }
  .rarity-tier-badge[data-rarity-tier='1'] {
    --rarity-tier-color: var(--color-tier-1);
  }
  .rarity-tier-badge[data-rarity-tier='2'] {
    --rarity-tier-color: var(--color-tier-2);
  }
</style>
