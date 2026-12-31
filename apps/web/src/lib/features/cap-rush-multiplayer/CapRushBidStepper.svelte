<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { CapRushBidDraft } from './cap-rush-bid-draft.svelte.js';

  let {
    draft,
    disabled = false,
    pending = false,
  }: {
    draft: CapRushBidDraft;
    disabled?: boolean;
    pending?: boolean;
  } = $props();

  const steps = [
    { delta: -100000, label: '−$100K' },
    { delta: 100000, label: '+$100K' },
    { delta: 500000, label: '+$500K' },
    { delta: 1000000, label: '+$1M' },
  ];
  const atMinimum = $derived((draft.proposedTotal ?? draft.minimumDollars) <= draft.minimumDollars);
</script>

<div class="grid grid-cols-4 gap-1.5" aria-label="Adjust bid amount">
  {#each steps as step (step.delta)}
    <Button
      variant="chip"
      class="min-h-12 min-w-0 w-full px-1 font-mono text-xs"
      disabled={disabled || pending || (step.delta < 0 && atMinimum)}
      aria-label={step.delta < 0 && atMinimum ? 'Already at the minimum bid' : undefined}
      onclick={() => draft.adjust(step.delta)}
    >
      {step.delta < 0 && atMinimum ? 'Min bid' : step.label}
    </Button>
  {/each}
</div>
