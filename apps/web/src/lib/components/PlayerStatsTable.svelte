<script lang="ts" generics="Row">
  import type { Snippet } from 'svelte';
  import type { PlayerStatColumn, PlayerStatsTotals } from './player-stats-table';
  let {
    columns,
    rows,
    rowKey,
    identity,
    cell = null,
    totals = null,
    playerLabel = 'Player',
    caption = null,
    tableClass = '',
    headClass = '',
    bodyClass = '',
    footClass = '',
    rowClass = null,
    rowAttributes = null,
    onrowselected = null,
    playerCellClass = '',
    statCellClass = '',
    headCellClass = '',
    totalCellClass = '',
    playerTotalCellClass = '',
    playerHeadCellClass = '',
    stickyIdentity = false,
  }: {
    columns: readonly PlayerStatColumn<Row>[];
    rows: readonly Row[];
    rowKey: (row: Row, index: number) => string;
    identity: Snippet<[Row]>;
    cell?: Snippet<[Row, PlayerStatColumn<Row>]> | null;
    totals?: PlayerStatsTotals<Row> | readonly PlayerStatsTotals<Row>[] | null;
    playerLabel?: string;
    caption?: string | null;
    tableClass?: string;
    headClass?: string;
    bodyClass?: string;
    footClass?: string;
    rowClass?: ((row: Row, index: number) => string) | null;
    rowAttributes?: ((row: Row, index: number) => Record<string, string>) | null;
    onrowselected?: ((row: Row, index: number) => void) | null;
    playerCellClass?: string;
    statCellClass?: string;
    headCellClass?: string;
    totalCellClass?: string;
    playerTotalCellClass?: string;
    playerHeadCellClass?: string;
    stickyIdentity?: boolean;
  } = $props();

  const footerRows = $derived(totals === null ? [] : 'value' in totals ? [totals] : totals);
</script>

<table
  class={['ui-stats-table', tableClass]}
  data-player-stats-table
  data-sticky-identity={stickyIdentity ? 'true' : undefined}
>
  {#if caption !== null}
    <caption class="sr-only">{caption}</caption>
  {/if}
  <thead class={headClass}>
    <tr>
      <th scope="col" data-align="start" class={playerHeadCellClass}>{playerLabel}</th>
      {#each columns as column (column.key)}
        <th
          scope="col"
          data-align={column.align ?? 'end'}
          data-hide-below={column.hideBelow}
          class={[headCellClass, column.headClass]}
        >
          {column.label}
        </th>
      {/each}
    </tr>
  </thead>
  <tbody class={bodyClass}>
    {#each rows as row, index (rowKey(row, index))}
      {@const attrs = rowAttributes === null ? {} : rowAttributes(row, index)}
      <tr
        class={rowClass?.(row, index) ?? ''}
        {...attrs}
        data-selectable={onrowselected === null ? undefined : 'true'}
        onclick={onrowselected === null ? undefined : () => onrowselected(row, index)}
      >
        <th scope="row" data-align="start" class={playerCellClass}>{@render identity(row)}</th>
        {#each columns as column (column.key)}
          <td
            data-align={column.align ?? 'end'}
            data-hide-below={column.hideBelow}
            class={[statCellClass, column.cellClass]}
          >
            {#if cell !== null}
              {@render cell(row, column)}
            {:else}
              {column.value(row)}
            {/if}
          </td>
        {/each}
      </tr>
    {/each}
  </tbody>
  {#if footerRows.length > 0}
    <tfoot class={footClass}>
      {#each footerRows as footer (footer)}
        <tr>
          <th scope="row" data-align="start" class={playerTotalCellClass}
            >{footer.label ?? 'Team'}</th
          >
          {#each columns as column (column.key)}
            <td
              data-align={column.align ?? 'end'}
              data-hide-below={column.hideBelow}
              class={[totalCellClass, column.totalClass ?? column.cellClass]}
            >
              {footer.value(column)}
            </td>
          {/each}
        </tr>
      {/each}
    </tfoot>
  {/if}
</table>
