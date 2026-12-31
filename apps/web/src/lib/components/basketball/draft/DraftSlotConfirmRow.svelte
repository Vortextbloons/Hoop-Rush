<script module lang="ts">
  export type DraftSlotConfirmState =
    'open' | 'displace' | 'swap' | 'self' | 'blocked' | 'cant-play';
</script>

<script lang="ts">
  import { ArrowRight, Check, Lock, Plus } from '@lucide/svelte';
  import PositionOptionRow from '../../PositionOptionRow.svelte';

  let {
    slotLabel,
    state,
    ariaLabel,
    incumbent = null,
    emptyLabel,
    movesLabel = null,
    onSelect,
  }: {
    slotLabel: string;
    state: DraftSlotConfirmState;
    ariaLabel: string;
    incumbent?: { name: string; meta: string } | null;
    emptyLabel: string;
    movesLabel?: string | null;
    onSelect: () => void;
  } = $props();

  const tone = $derived(
    state === 'open'
      ? 'open'
      : state === 'displace' || state === 'swap'
        ? 'move'
        : state === 'self'
          ? 'self'
          : 'muted',
  );
  const disabled = $derived(state === 'self' || state === 'blocked' || state === 'cant-play');
</script>

<PositionOptionRow {slotLabel} {ariaLabel} {disabled} {tone} {incumbent} {emptyLabel} {onSelect}>
  {#snippet trailing()}
    {#if state === 'self'}
      <Check class="h-4 w-4 text-primary" />
      <span class="font-mono text-[11px] tracking-wide uppercase">Current</span>
    {:else if state === 'displace' && movesLabel !== null}
      <ArrowRight class="h-4 w-4 shrink-0 text-accent" />
      <span
        class="min-w-0 text-right font-mono text-[11px] leading-tight tracking-wide uppercase text-accent"
      >
        {movesLabel}
      </span>
    {:else if state === 'swap'}
      <ArrowRight class="h-4 w-4 shrink-0 text-accent" />
      <span class="font-mono text-[11px] tracking-wide uppercase text-accent">Swap</span>
    {:else if state === 'blocked'}
      <Lock class="h-4 w-4 shrink-0" />
      <span class="font-mono text-[11px] tracking-wide uppercase">Occupied</span>
    {:else if state === 'cant-play'}
      <span class="font-mono text-[11px] tracking-wide uppercase">Can't play</span>
    {:else}
      <Plus class="h-4 w-4 shrink-0 text-primary" />
    {/if}
  {/snippet}
</PositionOptionRow>
