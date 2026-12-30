<script lang="ts" generics="Row">
  import type { Snippet } from 'svelte';
  import PlayerStatsTable from '#lib/components/PlayerStatsTable.svelte';
  import type { PlayerStatColumn } from '#lib/components/player-stats-table.js';
  import Panel from '#lib/components/ui/Panel.svelte';

  import type { LeagueBoxTeam } from './league-box.js';

  type Columns<Row> =
    | readonly PlayerStatColumn<Row>[]
    | ((team: LeagueBoxTeam<Row>) => readonly PlayerStatColumn<Row>[]);

  let {
    label,
    teams,
    userTeamId = null,
    overtimePeriods = 0,
    showHeader = true,
    columns,
    rowKey,
    identity: identitySnippet,
    cell: cellSnippet = null,
    rowAttributes = null,
    tableClass = 'min-w-[44rem] text-[11px]',
  }: {
    label: string;
    teams: readonly LeagueBoxTeam<Row>[];
    userTeamId?: string | null;
    overtimePeriods?: number;
    showHeader?: boolean;
    columns: Columns<Row>;
    rowKey: (row: Row) => string;
    identity: Snippet<[Row]>;
    cell?: Snippet<[Row, PlayerStatColumn<Row>]> | null;
    rowAttributes?: ((row: Row) => Record<string, string>) | null;
    tableClass?: string;
  } = $props();

  const periods = $derived(
    teams.reduce((max, team) => Math.max(max, team.periods?.length ?? 0), 0),
  );
  const periodNumbers = $derived(Array.from({ length: periods }, (_, index) => index + 1));

  function teamClass(team: LeagueBoxTeam<Row>): string {
    return team.teamId === userTeamId ? 'text-primary' : 'text-foreground';
  }

  function columnsFor(team: LeagueBoxTeam<Row>): readonly PlayerStatColumn<Row>[] {
    return typeof columns === 'function'
      ? (columns as (team: LeagueBoxTeam<Row>) => readonly PlayerStatColumn<Row>[])(team)
      : columns;
  }
</script>

<Panel as="section" padding="none" class="overflow-hidden" aria-label={label}>
  {#if showHeader && teams.length === 2}
    {@const firstTeam = teams[0]!}
    {@const secondTeam = teams[1]!}
    <div class="border-b border-line-soft px-4 py-3 sm:px-5">
      <p class="ui-label text-muted-foreground">{label}</p>
      <div class="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <span
          class="truncate text-sm font-bold {teamClass(firstTeam)}"
          title={firstTeam.displayName}
        >
          {firstTeam.displayName}
        </span>
        <span class="font-display text-2xl font-extrabold tabular-nums">
          {firstTeam.points}–{secondTeam.points}
        </span>
        <span
          class="truncate text-right text-sm font-bold {teamClass(secondTeam)}"
          title={secondTeam.displayName}
        >
          {secondTeam.displayName}
        </span>
      </div>
      {#if overtimePeriods > 0}
        <p class="mt-1 text-center font-mono text-[11px] text-muted-foreground uppercase">
          {overtimePeriods > 1 ? `${overtimePeriods} overtimes` : 'Overtime'}
        </p>
      {/if}
    </div>
  {/if}

  {#if periods > 0}
    <div class="overflow-x-auto" aria-label={`${label} period scoring`}>
      <table class="w-full min-w-[26rem] border-collapse text-left">
        <caption class="sr-only">{label} scoring by period</caption>
        <thead>
          <tr class="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
            <th scope="col" class="sticky left-0 z-10 bg-card px-3 py-2 font-bold">Team</th>
            {#each periodNumbers as period (period)}
              <th scope="col" class="px-2 py-2 text-right font-bold">
                {period <= 4 ? period : `OT${period - 4}`}
              </th>
            {/each}
            <th scope="col" class="px-3 py-2 text-right font-bold">T</th>
          </tr>
        </thead>
        <tbody>
          {#each teams as team (team.teamId)}
            <tr class="border-t border-line-soft/60">
              <th
                scope="row"
                class="sticky left-0 z-10 max-w-40 truncate bg-card px-3 py-1.5 text-[11px] font-bold {teamClass(
                  team,
                )}"
                title={team.displayName}
              >
                {team.displayName}
              </th>
              {#each periodNumbers as period (period)}
                <td class="px-2 py-1.5 text-right font-mono text-[11px] tabular-nums">
                  {team.periods?.[period - 1] ?? '—'}
                </td>
              {/each}
              <td class="px-3 py-1.5 text-right font-mono text-[11px] font-bold tabular-nums">
                {team.points}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  {#each teams as team (team.teamId)}
    {#if team.participants !== undefined && team.participants.length > 0}
      <div class="border-t border-line-soft {showHeader || periods > 0 ? '' : 'border-t-0'}">
        <div class="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2 sm:px-5">
          <h3 class="text-sm font-bold {teamClass(team)}">{team.displayName}</h3>
          {#if team.footnotes !== undefined && team.footnotes.length > 0}
            <p class="font-mono text-[11px] text-muted-foreground uppercase">
              {team.footnotes.join(' · ')}
            </p>
          {/if}
        </div>
        <div class="ui-stats-scroll" aria-label={`${team.displayName} player box score`}>
          <PlayerStatsTable
            columns={columnsFor(team)}
            rows={team.participants}
            {rowKey}
            caption={`${team.displayName} player box score`}
            {tableClass}
            statCellClass="font-mono"
            playerCellClass="ui-stats-player-cell"
            playerHeadCellClass="ui-stats-player-cell"
            stickyIdentity
            rowAttributes={rowAttributes ?? undefined}
          >
            {#snippet identity(row: Row)}
              {@render identitySnippet(row)}
            {/snippet}
            {#snippet cell(row: Row, column: PlayerStatColumn<Row>)}
              {#if cellSnippet !== null}
                {@render cellSnippet(row, column)}
              {:else}
                {column.value(row)}
              {/if}
            {/snippet}
          </PlayerStatsTable>
        </div>
        {#if team.footer !== undefined && team.footer !== null}
          <p class="px-4 py-2 font-mono text-[11px] text-muted-foreground uppercase sm:px-5">
            {team.footer}
          </p>
        {/if}
      </div>
    {/if}
  {/each}
</Panel>
