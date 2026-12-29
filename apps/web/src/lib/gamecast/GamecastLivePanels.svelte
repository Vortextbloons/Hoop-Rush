<script lang="ts" module>
  import type { Snippet } from 'svelte';

  /** The stats every broadcast side panel shows. */
  export interface GamecastLivePanelRow {
    readonly key: string;
    readonly displayName: string;
    readonly points: number;
    readonly rebounds: number;
    readonly assists: number;
    readonly turnovers: number;
    readonly fieldGoalsMade: number;
    readonly fieldGoalsAttempted: number;
    readonly freeThrowsMade: number;
    readonly freeThrowsAttempted: number;
    readonly threesMade?: number;
    readonly threesAttempted?: number;
    /** Secondary line under the name, e.g. `PG · starter`. */
    readonly detail: string;
  }

  export interface GamecastLivePanelSide<Row extends GamecastLivePanelRow> {
    readonly side: 'home' | 'away';
    readonly label: string;
    readonly score: number;
    readonly bonusPoints?: number;
    readonly rows: readonly Row[];
    /** When set, each player identity becomes a button. */
    readonly onselect?: ((row: Row) => void) | null;
  }
</script>

<script lang="ts" generics="Row extends GamecastLivePanelRow">
  import { ratioPct } from '#lib/format.js';
  import './gamecast-broadcast.css';

  let {
    sides,
    avatar,
    secondaryStat = 'freeThrows',
    detailExtra = null,
  }: {
    sides: readonly GamecastLivePanelSide<Row>[];
    /** Per-row portrait; each mode supplies its own art lookup. */
    avatar: Snippet<[Row]>;
    /** Last stat column: free-throw or three-point percentage. */
    secondaryStat?: 'freeThrows' | 'threes';
    /** Optional mark rendered before the detail text, e.g. a team logo. */
    detailExtra?: Snippet<[Row]> | null;
  } = $props();

  const topPointsOf = (side: GamecastLivePanelSide<Row>): number =>
    Math.max(0, ...side.rows.map((row) => row.points));
</script>

{#snippet rowContent(row: Row, hot: boolean)}
  <span class="bc-ident">
    {@render avatar(row)}
    <span class="bc-ident-text">
      <span class="bc-name">{row.displayName}</span>
      <span class="bc-sub">
        {#if detailExtra}{@render detailExtra(row)}{/if}
        <span class="bc-sub-detail">{row.detail}</span>
        {#if hot}<span class="bc-hot">Top scorer</span>{/if}
      </span>
    </span>
  </span>
  <span class="bc-stat big" data-stat="pts">{row.points}</span>
  <span class="bc-stat" data-stat="reb">{row.rebounds}</span>
  <span class="bc-stat" data-stat="ast">{row.assists}</span>
  <span class="bc-stat" data-stat="tov">{row.turnovers}</span>
  <span class="bc-stat" data-stat="fg">
    {ratioPct(row.fieldGoalsMade, row.fieldGoalsAttempted)}
  </span>
  {#if secondaryStat === 'threes'}
    <span class="bc-stat" data-stat="tp">
      {ratioPct(row.threesMade ?? 0, row.threesAttempted ?? 0)}
    </span>
  {:else}
    <span class="bc-stat" data-stat="ft">
      {ratioPct(row.freeThrowsMade, row.freeThrowsAttempted)}
    </span>
  {/if}
{/snippet}

<div class="bc-panels">
  {#each sides as side (side.side)}
    {@const topPoints = topPointsOf(side)}
    {@const bonus = side.bonusPoints ?? 0}
    <section class="bc-panel" aria-label={`${side.label} player stats`}>
      <header class="bc-panel-head">
        <span class="bc-panel-team" data-side={side.side}>{side.label}</span>
        <strong class="bc-panel-score">{side.score}</strong>
      </header>
      <div class="bc-panel-cols" aria-hidden="true">
        <span>Player</span><span>PTS</span><span>REB</span><span>AST</span><span>TO</span><span>
          FG%
        </span><span>{secondaryStat === 'threes' ? '3P%' : 'FT%'}</span>
      </div>
      <ul class="bc-rows">
        {#each side.rows as row (row.key)}
          {@const hot = row.points > 0 && row.points === topPoints}
          {#if side.onselect}
            <li class="bc-row-item">
              <button
                type="button"
                class="bc-row bc-row-button"
                class:hot
                data-role="player-row"
                aria-haspopup="dialog"
                aria-label={`View ${row.displayName} player profile`}
                onclick={() => side.onselect?.(row)}
              >
                {@render rowContent(row, hot)}
              </button>
            </li>
          {:else}
            <li class="bc-row" class:hot data-role="player-row">
              {@render rowContent(row, hot)}
            </li>
          {/if}
        {/each}
      </ul>
      <p
        class="px-4 py-2 font-mono text-xs text-muted-foreground {bonus === 0 ? 'invisible' : ''}"
        aria-hidden={bonus === 0}
      >
        Team bonus {bonus > 0 ? '+' : ''}{bonus}
      </p>
    </section>
  {/each}
</div>
