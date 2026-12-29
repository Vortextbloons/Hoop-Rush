<script lang="ts">
  import type { SimulationPlayer } from '@hoop-rush/data-contracts';
  import { Check, X } from '@lucide/svelte';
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

  const hasExcluded = $derived(players.some((player) => excludedIds.includes(player.playerId)));
</script>

<section class="mt-3 rounded-xl border border-primary/35 bg-surface-2/60 p-3" aria-label={label}>
  <div class="flex items-center justify-between gap-2">
    <div class="min-w-0">
      <p class="ui-label text-primary">{label}</p>
      {#if hasExcluded}
        <p class="ui-micro mt-0.5">Dimmed players are already assigned to another slot.</p>
      {/if}
    </div>
    {#if onClose !== null}
      <IconButton label="Close player picker" size="sm" disabled={locked} onclick={onClose}>
        <X size={14} aria-hidden="true" />
      </IconButton>
    {/if}
  </div>
  <ul
    class="mt-2.5 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,11.5rem),1fr))] gap-1.5 p-0"
  >
    {#each players as player (player.playerId)}
      {@const excluded = excludedIds.includes(player.playerId)}
      {@const selected = selectedId === player.playerId}
      <li>
        <button
          type="button"
          class="flex min-h-12 w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 {selected
            ? 'border-primary bg-primary/12'
            : 'border-line-soft bg-surface-1 hover:border-primary/60'}"
          disabled={locked || excluded}
          aria-pressed={selected}
          title={excluded ? 'Already assigned to another slot' : undefined}
          onclick={() => onSelect(player.playerId)}
        >
          <span
            class="size-8 shrink-0 overflow-hidden rounded-full bg-surface-3 ring-1 ring-line-soft"
          >
            <FullCourtPortrait {player} {art} size="fill" />
          </span>
          <span class="grid min-w-0 flex-1 gap-0.5">
            <span class="truncate text-xs font-bold">{player.displayName}</span>
            <span class="ui-micro truncate">
              {formatPositions(player.positions)}{#if player.overall !== undefined}
                · {player.overall} OVR{/if}
            </span>
          </span>
          {#if selected}
            <Check size={14} class="shrink-0 text-primary" aria-hidden="true" />
          {/if}
        </button>
      </li>
    {/each}
  </ul>
</section>
