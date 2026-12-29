<script lang="ts">
  import type { CapRushPayrollStatus } from '@hoop-rush/data-contracts';
  import Badge from '#lib/components/ui/Badge.svelte';
  import type { BadgeTone } from '#lib/components/ui/types.js';
  import { capStatusLabel } from '#lib/features/cap-rush/cap-rush-presentation.js';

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
    /** Full label override; defaults to the shared cap status label. */
    label?: string;
    /** When set, renders the short label on small screens and the full label above `sm`. */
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
