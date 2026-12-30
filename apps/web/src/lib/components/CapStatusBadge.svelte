<script lang="ts">
  import type { CapRushPayrollStatus } from '@hoop-rush/data-contracts';
  import Badge from '#lib/components/ui/Badge.svelte';
  import type { BadgeTone } from '#lib/components/ui/types.js';
  import { capStatusLabel } from '#lib/players/player-apron.js';

  const TONES: Record<CapRushPayrollStatus, BadgeTone> = {
    'under-cap': 'positive',
    'first-apron': 'accent',
    'second-apron': 'primary',
    illegal: 'negative',
  };

  let {
    status,
    label = undefined,
    shortLabel = undefined,
    class: className = '',
  }: {
    status: CapRushPayrollStatus;
    label?: string;
    shortLabel?: string;
    class?: string;
  } = $props();

  const fullLabel = $derived(label ?? capStatusLabel(status));
</script>

<Badge tone={TONES[status]} class={className}>
  {#if shortLabel !== undefined}
    <span class="sm:hidden">{shortLabel}</span>
    <span class="hidden sm:inline">{fullLabel}</span>
  {:else}
    {fullLabel}
  {/if}
</Badge>
