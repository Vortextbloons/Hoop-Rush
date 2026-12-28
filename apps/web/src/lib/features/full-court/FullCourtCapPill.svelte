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
    class: className = '',
  }: {
    status: CapRushPayrollStatus;
    class?: string;
  } = $props();
</script>

<Badge tone={TONES[status]} class={className}>{capStatusLabel(status)}</Badge>
