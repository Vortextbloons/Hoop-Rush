<script lang="ts">
  import type { SimulationPlayer } from '@hoop-rush/data-contracts';
  import { X } from '@lucide/svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import IconButton from '#lib/components/ui/IconButton.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtPortrait from './FullCourtPortrait.svelte';

  let {
    players,
    label,
    art = null,
    selectedId = null,
    excludedIds = [],
    locked = false,
    onSelect,
    onClose = null,
  }: {
    players: readonly SimulationPlayer[];
    label: string;
    art?: FullCourtArt | null;
    selectedId?: string | null;
    excludedIds?: readonly string[];
    locked?: boolean;
    onSelect: (playerId: string) => void;
    onClose?: (() => void) | null;
  } = $props();
</script>

<section class="mt-3 rounded-xl border border-primary/30 bg-surface-1 p-3" aria-label={label}>
  <div class="flex items-center justify-between gap-2">
    <p class="ui-label">{label}</p>
    {#if onClose !== null}
      <IconButton label="Close player picker" size="sm" disabled={locked} onclick={onClose}>
        <X size={14} aria-hidden="true" />
      </IconButton>
    {/if}
  </div>
  <ul
    class="mt-2.5 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-1.5 p-0"
  >
    {#each players as player (player.playerId)}
      {@const excluded = excludedIds.includes(player.playerId)}
      {@const selected = selectedId === player.playerId}
      <li>
        <button
          type="button"
          class="flex min-h-11 w-full items-center gap-2 rounded-lg border border-line-soft bg-surface-2 px-2 py-1.5 text-left outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 {selected
            ? 'border-primary bg-primary/10'
            : ''}"
          disabled={locked || excluded}
          aria-pressed={selected}
          onclick={() => onSelect(player.playerId)}
        >
          <FullCourtPortrait {player} {art} size="sm" />
          <span class="grid min-w-0 gap-0.5">
            <span class="truncate text-xs font-bold">{player.displayName}</span>
            <span class="ui-micro truncate">
              {formatPositions(player.positions)}{#if player.overall !== undefined}
                · {player.overall} OVR{/if}
            </span>
          </span>
        </button>
      </li>
    {/each}
  </ul>
</section>
