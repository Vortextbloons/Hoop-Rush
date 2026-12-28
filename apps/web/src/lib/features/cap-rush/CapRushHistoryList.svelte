<script lang="ts">
  import { resolve } from '$app/paths';
  import HistoryEntryCard from '#lib/components/basketball/HistoryEntryCard.svelte';
  import LeagueHistoryList from '#lib/components/basketball/LeagueHistoryList.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import type { CapRushHistoryState } from './cap-rush-history-state.svelte.js';
  import {
    capStatusClass,
    capStatusShortLabel,
    postseasonOutcomeLabel,
    postseasonResultClass,
    variantLabel,
  } from './cap-rush-presentation.ts';
  import { formatMillions, recordLabel } from '#lib/format.js';

  let { state }: { state: CapRushHistoryState } = $props();
</script>

<LeagueHistoryList
  eyebrow="Cap Rush · History"
  title="Every five you built."
  description="Completed Cap Rush runs with their regular-season record, cap status and postseason result."
  ariaLabel="Cap Rush history"
  homeHref={resolve('cap-rush/')}
  homeLabel="Cap Rush home"
  loading={state.loading}
  loadingMessage="Reading your Cap Rush runs…"
  error={state.error}
  hasEntries={state.entries.length > 0}
  emptyTitle="No completed runs yet"
  emptyMessage="Draft five players, lock the lineup, and play the 82-game season."
  emptyActionLabel="Start a Cap Rush run"
>
  <ul class="flex flex-col gap-2">
    {#each state.entries as entry (entry.runId)}
      <HistoryEntryCard
        href={resolve('/cap-rush/history/[runId]', { runId: entry.runId })}
        accent="primary"
      >
        {#snippet title()}
          <span class="font-display text-3xl font-extrabold tracking-tight tabular-nums">
            {recordLabel(entry.wins, entry.losses)}
          </span>
        {/snippet}
        {#snippet badges()}
          {#if entry.perfectSeason}
            <Badge tone="accent" class="px-2 py-0.5 text-[9px]">82–0</Badge>
          {/if}
          {#if entry.postseason !== undefined}
            <Badge class="px-2 py-0.5 text-[9px] {postseasonResultClass(entry.postseason)}">
              {postseasonOutcomeLabel(entry.postseason)}
            </Badge>
          {/if}
          <Badge class="px-2 py-0.5 text-[9px] {capStatusClass(entry.payrollStatus)}">
            {capStatusShortLabel(entry.payrollStatus)}
          </Badge>
        {/snippet}
        {#snippet meta()}
          <span class="uppercase">
            {#if entry.franchise}{`${entry.franchise.displayName} · `}{/if}{variantLabel(
              entry.variant,
            )} · {formatMillions(entry.payrollDollars)} payroll ·
            {new Date(entry.completedAtIso).toLocaleDateString()}
            {#if entry.postseason !== undefined && !entry.postseason.isUserChampion}
              · Champion: {entry.postseason.championName}
            {:else if entry.postseason === undefined}
              · Regular-season run
            {/if}
          </span>
        {/snippet}
        {#snippet trailing()}
          <span
            class="inline-flex rounded-lg border border-line-soft bg-surface-1 px-3 py-2 font-mono text-[10px] font-bold text-foreground uppercase"
          >
            Open report →
          </span>
        {/snippet}
      </HistoryEntryCard>
    {/each}
  </ul>
</LeagueHistoryList>
