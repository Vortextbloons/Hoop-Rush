<script lang="ts">
  import type { HavocTier } from '@hoop-rush/data-contracts';
  import RarityTierBadge from '#lib/components/RarityTierBadge.svelte';

  let { tier, size = 'md' }: { tier: HavocTier; size?: 'sm' | 'md' } = $props();
</script>

<RarityTierBadge {tier} {size} />
