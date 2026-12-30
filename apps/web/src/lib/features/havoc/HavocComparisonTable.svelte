<script lang="ts">
  import type { HavocComparison } from '@hoop-rush/data-contracts';
  import Button from '#lib/components/ui/Button.svelte';

  let {
    comparison,
    selectedGame,
    onSelect,
  }: {
    comparison: HavocComparison;
    selectedGame: number | null;
    onSelect: (gameNumber: number) => void;
  } = $props();
</script>

<div data-havoc-comparison-table>
  <ul class="grid gap-2 md:hidden" aria-label="Matched Havoc and Normal results">
    {#each comparison.games as game (game.gameNumber)}
      <li
        class="rounded-xl border border-border bg-surface-1 p-3"
        data-havoc-matched-game={game.gameNumber}
        aria-current={selectedGame === game.gameNumber ? 'true' : undefined}
      >
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-xs font-bold">
            G{game.gameNumber} · {game.humanHome ? 'Home' : 'Away'} vs {game.opponentId}
          </span>
          <Button
            type="button"
            size="sm"
            tone={selectedGame === game.gameNumber ? 'primary' : 'secondary'}
            aria-pressed={selectedGame === game.gameNumber}
            aria-label="View game {game.gameNumber} details"
            onclick={() => onSelect(game.gameNumber)}
          >
            View
          </Button>
        </div>
        <dl class="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
          <div class="flex justify-between gap-2">
            <dt class="text-muted-foreground">Havoc</dt>
            <dd class="font-mono font-bold">
              {game.havoc.humanScore}–{game.havoc.opponentScore}
              <span class="text-muted-foreground">
                {game.havoc.outcome === 'win' ? 'W' : 'L'}
              </span>
            </dd>
          </div>
          <div class="flex justify-between gap-2">
            <dt class="text-muted-foreground">Normal</dt>
            <dd class="font-mono font-bold">
              {game.normal.humanScore}–{game.normal.opponentScore}
              <span class="text-muted-foreground">
                {game.normal.outcome === 'win' ? 'W' : 'L'}
              </span>
            </dd>
          </div>
          <div class="flex justify-between gap-2">
            <dt class="text-muted-foreground">Δ for</dt>
            <dd class="font-mono">{game.deltas.pointsFor}</dd>
          </div>
          <div class="flex justify-between gap-2">
            <dt class="text-muted-foreground">Δ margin</dt>
            <dd class="font-mono">{game.deltas.margin}</dd>
          </div>
        </dl>
        {#if game.flips.havocWinNormalLoss || game.flips.normalWinHavocLoss}
          <p class="mt-1.5 text-[11px] font-semibold text-accent">
            {#if game.flips.havocWinNormalLoss}
              Havoc win → Normal loss
            {:else}
              Normal win → Havoc loss
            {/if}
          </p>
        {/if}
      </li>
    {/each}
  </ul>
  <div class="havoc-scroll-x hidden overflow-x-auto md:block">
    <table class="w-full min-w-[46rem] text-xs">
      <caption class="sr-only"> Matched Havoc and Normal results for all 82 games </caption>
      <thead>
        <tr
          class="border-b border-border/70 font-mono text-[11px] tracking-[0.1em] text-muted-foreground uppercase"
        >
          <th scope="col" class="px-2 py-1.5 text-left font-medium">Game</th>
          <th scope="col" class="px-2 py-1.5 text-left font-medium">Opponent</th>
          <th scope="col" class="px-2 py-1.5 text-left font-medium">Venue</th>
          <th scope="col" class="px-2 py-1.5 text-right font-medium">Havoc</th>
          <th scope="col" class="px-2 py-1.5 text-right font-medium">Normal</th>
          <th scope="col" class="px-2 py-1.5 text-right font-medium">Δ for</th>
          <th scope="col" class="px-2 py-1.5 text-right font-medium">Δ margin</th>
          <th scope="col" class="px-2 py-1.5 text-left font-medium">Flip</th>
          <th scope="col" class="px-2 py-1.5 text-right font-medium">
            <span class="sr-only">Details</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {#each comparison.games as game (game.gameNumber)}
          <tr
            class="border-b border-border/40"
            data-havoc-matched-game={game.gameNumber}
            aria-current={selectedGame === game.gameNumber ? 'true' : undefined}
          >
            <th scope="row" class="px-2 py-1.5 text-left font-mono">{game.gameNumber}</th>
            <td class="px-2 py-1.5">{game.opponentId}</td>
            <td class="px-2 py-1.5">{game.humanHome ? 'Home' : 'Away'}</td>
            <td class="px-2 py-1.5 text-right font-mono">
              {game.havoc.humanScore}–{game.havoc.opponentScore}
              <span class="text-muted-foreground">{game.havoc.outcome === 'win' ? 'W' : 'L'}</span>
            </td>
            <td class="px-2 py-1.5 text-right font-mono">
              {game.normal.humanScore}–{game.normal.opponentScore}
              <span class="text-muted-foreground">{game.normal.outcome === 'win' ? 'W' : 'L'}</span>
            </td>
            <td class="px-2 py-1.5 text-right font-mono">{game.deltas.pointsFor}</td>
            <td class="px-2 py-1.5 text-right font-mono">{game.deltas.margin}</td>
            <td class="px-2 py-1.5">
              {#if game.flips.havocWinNormalLoss}
                Havoc win → Normal loss
              {:else if game.flips.normalWinHavocLoss}
                Normal win → Havoc loss
              {:else}
                —
              {/if}
            </td>
            <td class="px-2 py-1.5 text-right">
              <Button
                type="button"
                size="sm"
                tone="secondary"
                class="min-h-11 min-w-11"
                aria-pressed={selectedGame === game.gameNumber}
                aria-label="View game {game.gameNumber} details"
                onclick={() => onSelect(game.gameNumber)}
              >
                View
              </Button>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>
