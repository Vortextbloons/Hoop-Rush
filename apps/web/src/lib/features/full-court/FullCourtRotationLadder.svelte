<script lang="ts">
  import type { FullCourtArt } from './full-court-art.ts';
  import type { FullCourtTeamMinutesRow } from './full-court-coaching-presenter.ts';
  import FullCourtMeter from './FullCourtMeter.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';

  let {
    rows,
    art = null,
    onOpenPlayer,
  }: {
    rows: readonly FullCourtTeamMinutesRow[];
    onOpenPlayer?: (playerId: string) => void;
    art?: FullCourtArt | null;
  } = $props();

  // Mirror the minutes board's stable order instead of re-sorting on every
  // slider move, which made the distribution jump while a coach was editing.
  const ordered = $derived(rows.filter((row) => row.minutes > 0));
  const TRACK_STYLE =
    'background-image: repeating-linear-gradient(to right, transparent 0 calc(25% - 1px), color-mix(in srgb, var(--color-line-soft) 85%, transparent) calc(25% - 1px) 25%)';
</script>

{#if ordered.length === 0}
  <p class="text-xs leading-relaxed text-muted-foreground">
    Assign minutes to see the rotation shape.
  </p>
{:else}
  <ul class="grid list-none gap-1.5 p-0" aria-label="Rotation minute distribution">
    {#each ordered as row (row.player.playerId)}
      <li
        class="grid min-w-0 grid-cols-[minmax(6.5rem,9.5rem)_minmax(0,1fr)_1.6rem] items-center gap-2 py-0.5"
        aria-label={`${row.player.displayName}, ${row.minutes} minutes`}
      >
        <span class="flex min-w-0 items-center gap-1.5">
          <FullCourtPortrait player={row.player} {art} size="xs" />
          {#if onOpenPlayer}
            <button
              type="button"
              class="min-w-0 truncate text-left text-[11px] font-semibold underline decoration-dotted underline-offset-2 outline-none hover:decoration-solid focus-visible:ring-2 focus-visible:ring-ring {row.starterSlot !==
              null
                ? 'text-foreground'
                : 'text-muted-foreground'}"
              aria-label={`View profile for ${row.player.displayName}`}
              onclick={() => onOpenPlayer(row.player.playerId)}
            >
              {row.player.displayName}
            </button>
          {:else}
            <span
              class="min-w-0 truncate text-[11px] font-semibold {row.starterSlot !== null
                ? 'text-foreground'
                : 'text-muted-foreground'}"
            >
              {row.player.displayName}
            </span>
          {/if}
        </span>
        <FullCourtMeter
          percent={(row.minutes / 48) * 100}
          trackClass="h-2.5"
          trackStyle={TRACK_STYLE}
          fillClass={`${
            row.starterSlot !== null ? 'bg-gradient-to-r from-primary to-accent' : 'bg-line-strong'
          }${row.closer ? ' ring-1 ring-accent/75 ring-inset' : ''}`}
          ariaHidden
        />
        <span
          class="ui-micro text-right tabular-nums {row.starterSlot !== null
            ? 'text-foreground'
            : ''}"
        >
          {row.minutes}
        </span>
      </li>
    {/each}
  </ul>
  <p
    class="ui-micro mt-2 flex flex-wrap items-center gap-2.5 border-t border-line-soft pt-2"
    aria-hidden="true"
  >
    <span class="inline-flex items-center gap-1.5">
      <i class="block h-2 w-3 rounded-full bg-gradient-to-r from-primary to-accent"></i>Starter
    </span>
    <span class="inline-flex items-center gap-1.5">
      <i class="block h-2 w-3 rounded-full bg-line-strong"></i>Bench
    </span>
    <span class="ml-auto">0–48 min</span>
  </p>
{/if}
