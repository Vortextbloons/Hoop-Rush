<script lang="ts">
  import type { SimulationPlayer } from '@hoop-rush/data-contracts';
  import { formatPositions } from '#lib/player-positions.js';
  import { replaceFullCourtLineupSlot } from './full-court-coaching-presenter.ts';
  import FullCourtSelect from './FullCourtSelect.svelte';

  const SLOTS = [0, 1, 2, 3, 4] as const;

  let {
    playerIds,
    roster,
    labelPrefix = 'Player',
    disabled = false,
    onChange,
  }: {
    playerIds: readonly string[];
    roster: readonly SimulationPlayer[];
    labelPrefix?: string;
    disabled?: boolean;
    onChange: (playerIds: string[]) => void;
  } = $props();
</script>

<div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
  {#each SLOTS as slot (slot)}
    <FullCourtSelect
      label={`${labelPrefix} ${slot + 1}`}
      value={playerIds[slot] ?? ''}
      {disabled}
      onchange={(playerId) => onChange(replaceFullCourtLineupSlot(playerIds, slot, playerId))}
    >
      {#each roster as player (player.playerId)}
        <option value={player.playerId}>
          {player.displayName} · {formatPositions(player.positions)}
        </option>
      {/each}
    </FullCourtSelect>
  {/each}
</div>
