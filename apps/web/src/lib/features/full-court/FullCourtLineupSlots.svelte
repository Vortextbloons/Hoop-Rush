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

<div class="lineup-slots" data-layout={layout}>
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

<style>
  .lineup-slots {
    display: grid;
    gap: 0.5rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 7.5rem), 1fr));
  }

  .lineup-slots[data-layout='fixed'] {
    gap: 0.5rem;
    grid-template-columns: minmax(0, 1fr);
  }

  @media (min-width: 640px) {
    .lineup-slots[data-layout='fixed'] {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1024px) {
    .lineup-slots[data-layout='fixed'] {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
  }
</style>
