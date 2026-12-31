<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import { teamLabelFor, teamNameFor } from '#lib/branding.js';
  import type { RosterRow } from '#lib/roster-browser.js';
  import { formatPositions } from '#lib/player-positions.js';
  import { oneDecimal, percentOneDecimal } from '#lib/format.js';
  import { X } from '@lucide/svelte';
  import { Dialog } from 'bits-ui';
  import DialogShell from './DialogShell.svelte';
  import PlayerPortrait from './basketball/PlayerPortrait.svelte';
  import { trackBottomChrome } from '#lib/actions/bottom-chrome.js';
  let {
    selected,
    manifest,
    franchiseName,
    eraLabel,
    oncompare,
    onremove,
    onclear,
    detailsError = null,
    onRetry,
  }: {
    selected: RosterRow[];
    manifest: HoopRushManifest;
    franchiseName: Map<string, string>;
    eraLabel: Map<string, string>;
    oncompare: (player: RosterRow) => void;
    onremove: (playerId: string) => void;
    onclear: () => void;
    detailsError?: string | null;
    onRetry?: () => void;
  } = $props();
  let open = $state(false);
  let compareButton = $state<HTMLButtonElement | undefined>(undefined);
  let lastTrigger = $state<HTMLElement | null>(null);
  const ready = $derived(selected.length === 2);
  function selectionKey(player: RosterRow): string {
    return `${player.franchiseId}/${player.eraId}/${player.playerId}`;
  }
  function openComparison() {
    lastTrigger =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : (compareButton ?? null);
    open = true;
  }
  function restoreFocus() {
    const target = lastTrigger ?? compareButton;
    lastTrigger = null;
    queueMicrotask(() => target?.focus());
  }
  function displayName(player: RosterRow): string {
    return player.displayName || `${player.firstName} ${player.lastName}`;
  }
  function isSelected(player: RosterRow): boolean {
    return selected.some((entry) => entry.playerId === player.playerId);
  }
  function optional(value: number | null | undefined, digits = 1): string {
    return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '—';
  }
  function ratio(made: number | null, attempted: number | null): string {
    if (made === null || attempted === null || attempted <= 0) return '—';
    return percentOneDecimal(made / attempted);
  }
  function perGame(
    player: RosterRow,
    key: 'minutes' | 'points' | 'rebounds' | 'assists' | 'steals' | 'blocks',
  ): string {
    const stats = player.detail?.stats;
    if (!stats) return '…';
    const value = stats[key];
    if (typeof value !== 'number' || stats.gamesPlayed <= 0) return '—';
    return oneDecimal(value / stats.gamesPlayed);
  }
  function countValue(
    player: RosterRow,
    key: 'minutes' | 'points' | 'rebounds' | 'assists' | 'steals' | 'blocks',
  ): string {
    const stats = player.detail?.stats;
    if (!stats) return '…';
    const value = stats[key];
    if (typeof value !== 'number') return '—';
    return `${value.toLocaleString()} (${perGame(player, key)}/g)`;
  }
  function metricValue(player: RosterRow, metric: string): string {
    const stats = player.detail?.stats;
    if (!stats) return '…';
    switch (metric) {
      case 'Games':
        return stats.gamesPlayed.toLocaleString();
      case 'Minutes':
        return countValue(player, 'minutes');
      case 'Points':
        return countValue(player, 'points');
      case 'Rebounds':
        return countValue(player, 'rebounds');
      case 'Assists':
        return countValue(player, 'assists');
      case 'Steals':
        return countValue(player, 'steals');
      case 'Blocks':
        return countValue(player, 'blocks');
      case 'FG%':
        return ratio(stats.fieldGoalsMade, stats.fieldGoalsAttempted);
      case '3P%':
        return ratio(stats.threesMade, stats.threesAttempted);
      case 'FT%':
        return ratio(stats.freeThrowsMade, stats.freeThrowsAttempted);
      case 'TS%':
        return stats.tsPct === null ? '—' : percentOneDecimal(stats.tsPct);
      case 'PER':
        return optional(stats.per);
      case 'Usage':
        return stats.usageRate === null ? '—' : `${oneDecimal(stats.usageRate)}%`;
      default:
        return '—';
    }
  }
  const metrics = [
    'Games',
    'Minutes',
    'Points',
    'Rebounds',
    'Assists',
    'Steals',
    'Blocks',
    'FG%',
    '3P%',
    'FT%',
    'TS%',
    'PER',
    'Usage',
  ];
</script>

{#if selected.length > 0}
  <div
    use:trackBottomChrome
    class="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 rounded-xl border border-primary/35 bg-card/95 p-3 shadow-2xl shadow-black/25 backdrop-blur sm:sticky sm:inset-x-auto sm:bottom-5 sm:mt-4 sm:flex sm:items-center sm:gap-4"
  >
    <div class="min-w-0 flex-1">
      <p class="font-mono text-[11px] font-bold tracking-[0.14em] text-primary uppercase">
        Compare tray · {selected.length}/2
      </p>
      <div class="mt-2 flex min-w-0 flex-wrap gap-2">
        {#each selected as player (selectionKey(player))}
          <span
            class="inline-flex max-w-full items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1 text-xs font-semibold"
          >
            <span class="truncate">{displayName(player)}</span>
            <Button
              variant="surface"
              aria-label={`Remove ${displayName(player)} from comparison`}
              onclick={() => onremove(selectionKey(player))}
              class="-my-2 grid min-h-11 min-w-11 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X class="h-4 w-4" />
            </Button>
          </span>
        {/each}
      </div>
    </div>
    <div class="mt-3 flex shrink-0 gap-2 sm:mt-0">
      <Button
        variant="surface"
        bind:ref={compareButton}
        disabled={!ready}
        onclick={openComparison}
        class="min-h-11 flex-1 rounded-md bg-primary px-4 font-mono text-xs font-bold text-primary-foreground outline-none transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none"
      >
        Compare players
      </Button>
      <Button
        variant="surface"
        onclick={onclear}
        class="min-h-11 rounded-md border border-border px-4 font-mono text-xs font-bold text-foreground outline-none transition-colors hover:border-line-strong focus-visible:ring-2 focus-visible:ring-ring"
      >
        Clear
      </Button>
    </div>
    <p class="sr-only" role="status" aria-live="polite">
      {selected.length} player{selected.length === 1 ? '' : 's'} selected for comparison.
    </p>
  </div>
{/if}

<DialogShell
  open={open && ready}
  onOpenChange={(value) => {
    open = value;
    if (!value) restoreFocus();
  }}
  size="lg"
  layout="sheet"
  grabHandle
  closeLabel="Close comparison"
  contentClass="max-h-[90dvh] sm:max-w-3xl"
>
  {#snippet header()}
    <Dialog.Title class="font-display text-xl font-extrabold tracking-tight uppercase">
      Player comparison
    </Dialog.Title>
    <p class="mt-1 text-xs text-muted-foreground">
      Side-by-side facts from the selected player-seasons.
    </p>
  {/snippet}

  <div class="mt-5 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 sm:gap-4">
    {#each selected as player (selectionKey(player))}
      <section class="min-w-0 border-t border-border pt-3 sm:pt-4">
        <div class="flex items-center gap-2.5">
          <PlayerPortrait
            {player}
            {manifest}
            size="sm"
            fallbackInitials={player.firstName[0]! + player.lastName[0]!}
          />
          <div class="min-w-0">
            <h3 class="truncate text-sm font-bold">{displayName(player)}</h3>
            <p class="font-mono text-[11px] text-muted-foreground">
              {teamLabelFor(manifest, player.franchiseId, player.eraId)} · {eraLabel.get(
                player.eraId,
              ) ?? player.eraId}
            </p>
          </div>
        </div>
        <div class="mt-3 flex flex-wrap gap-1.5 font-mono text-[11px]">
          <span class="rounded bg-primary/10 px-1.5 py-0.5 font-bold text-primary">
            Overall {player.overall}
          </span>
          <span class="rounded bg-surface-3 px-1.5 py-0.5">Offense {player.offense}</span>
          <span class="rounded bg-surface-3 px-1.5 py-0.5">Defense {player.defense}</span>
        </div>
        <dl class="mt-3 space-y-1.5 text-[11px]">
          <div class="flex justify-between gap-2">
            <dt class="text-muted-foreground">Franchise</dt>
            <dd class="text-right font-semibold">
              {teamNameFor(manifest, franchiseName, player.franchiseId, player.eraId)}
            </dd>
          </div>
          <div class="flex justify-between gap-2">
            <dt class="text-muted-foreground">Decade</dt>
            <dd class="font-mono font-semibold">
              {eraLabel.get(player.eraId) ?? player.eraId}
            </dd>
          </div>
          <div class="flex justify-between gap-2">
            <dt class="text-muted-foreground">Peak season</dt>
            <dd class="font-mono font-semibold">{player.seasonKey}</dd>
          </div>
          <div class="flex justify-between gap-2">
            <dt class="text-muted-foreground">Positions</dt>
            <dd class="font-mono font-semibold">{formatPositions(player.positionsPlayable)}</dd>
          </div>
        </dl>
      </section>
    {/each}
  </div>

  {#if selected.some((player) => !player.detail)}
    <div
      class="mt-4 flex flex-col gap-2 rounded-lg border border-border bg-surface-1 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
    >
      <p class="font-mono text-xs text-muted-foreground">
        {detailsError ?? 'Loading detailed stats…'}
      </p>
      {#if detailsError && onRetry}
        <Button
          variant="surface"
          onclick={onRetry}
          class="self-start rounded-md border border-border px-3 py-1.5 font-mono text-xs font-bold text-foreground outline-none transition-colors hover:border-line-strong focus-visible:ring-2 focus-visible:ring-ring sm:self-auto"
        >
          Retry
        </Button>
      {/if}
    </div>
  {/if}

  <div class="mt-4 overflow-hidden rounded-lg border border-border">
    <div
      class="grid grid-cols-[minmax(6rem,0.8fr)_minmax(0,1fr)_minmax(0,1fr)] bg-surface-2 font-mono text-[11px] font-bold uppercase"
    >
      <div class="px-2.5 py-2 text-muted-foreground">Stat</div>
      {#each selected as player (selectionKey(player))}
        <div class="truncate px-2.5 py-2 text-right">{displayName(player)}</div>
      {/each}
    </div>
    {#each metrics as metric (metric)}
      <div
        class="grid grid-cols-[minmax(6rem,0.8fr)_minmax(0,1fr)_minmax(0,1fr)] border-t border-border/70 text-xs"
      >
        <div class="px-2.5 py-2 text-muted-foreground">{metric}</div>
        {#each selected as player (selectionKey(player))}
          <div class="px-2.5 py-2 text-right font-mono font-semibold tabular-nums">
            {metricValue(player, metric)}
          </div>
        {/each}
      </div>
    {/each}
  </div>
</DialogShell>
