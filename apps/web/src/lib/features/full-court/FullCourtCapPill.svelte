<script lang="ts">
  import type { CapRushPayrollStatus } from '@hoop-rush/data-contracts';
  import CapStatusBadge from '#lib/components/CapStatusBadge.svelte';

  let {
    status,
    class: className = '',
  }: {
    status: CapRushPayrollStatus;
    class?: string;
  } = $props();
</script>

<CapStatusBadge {status} class={className} />
