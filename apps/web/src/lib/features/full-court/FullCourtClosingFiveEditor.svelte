<script lang="ts">
  import type { SimulationPlayer } from '@hoop-rush/data-contracts';
  import FullCourtLineupSlots from './FullCourtLineupSlots.svelte';

  let {
    enabled,
    playerIds,
    roster,
    locked,
    onToggle,
    onLineup,
  }: {
    enabled: boolean;
    playerIds: readonly string[];
    roster: readonly SimulationPlayer[];
    locked: boolean;
    onToggle: (enabled: boolean) => void;
    onLineup: (playerIds: string[]) => void;
  } = $props();
</script>

<div class="mt-4 border-t border-line-soft pt-3">
  <label class="flex items-center gap-2 text-sm font-semibold">
    <input
      type="checkbox"
      class="size-4 accent-primary"
      checked={enabled}
      disabled={locked}
      onchange={(event) => onToggle(event.currentTarget.checked)}
    />
    Set a closing five
  </label>
  <p class="mt-1 text-[11px] leading-snug text-muted-foreground">
    Optional. Used in late, close games.
  </p>
  {#if enabled}
    <div class="mt-2">
      <FullCourtLineupSlots
        {playerIds}
        {roster}
        labelPrefix="Closer"
        layout="fixed"
        disabled={locked}
        onChange={onLineup}
      />
    </div>
  {/if}
</div>
