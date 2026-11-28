<script lang="ts">
  import type { SimulationPlayer } from '@hoop-rush/data-contracts';
  import { formatPositions } from '#lib/player-positions.js';
  import { replaceFullCourtLineupSlot } from './full-court-coaching-presenter.ts';

  const SLOTS = [0, 1, 2, 3, 4] as const;
  const SELECT_CLASS =
    'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-line-soft bg-surface-2 px-2.5 text-sm font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
  const COMPACT_SELECT_CLASS =
    'mt-1 min-h-9 w-full min-w-0 rounded-lg border border-line-soft bg-surface-2 px-2 text-xs font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

  let {
    playerIds,
    roster,
    labelPrefix = 'Player',
    disabled = false,
    compact = false,
    layout = 'fluid',
    onChange,
  }: {
    playerIds: readonly string[];
    roster: readonly SimulationPlayer[];
    labelPrefix?: string;
    disabled?: boolean;
    compact?: boolean;
    layout?: 'fixed' | 'fluid';
    onChange: (playerIds: string[]) => void;
  } = $props();

  function select(slot: number, playerId: string): void {
    onChange(replaceFullCourtLineupSlot(playerIds, slot, playerId));
  }
</script>

<div
  class={layout === 'fixed'
    ? 'grid gap-2 grid-cols-1 sm:grid-cols-2 lg:grid-cols-5'
    : 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,7.5rem),1fr))] gap-2'}
>
  {#each SLOTS as slot (slot)}
    <label class="min-w-0">
      <span class="ui-micro">{labelPrefix} {slot + 1}</span>
      <select
        class={compact ? COMPACT_SELECT_CLASS : SELECT_CLASS}
        value={playerIds[slot] ?? ''}
        {disabled}
        onchange={(event) => select(slot, event.currentTarget.value)}
      >
        {#each roster as player (player.playerId)}
          <option value={player.playerId}>
            {player.displayName} · {formatPositions(player.positions)}
          </option>
        {/each}
      </select>
    </label>
  {/each}
</div>
