<script lang="ts">
  import { resolve } from '$app/paths';
  import { onMount } from 'svelte';
  import HistoryEntryCard from '#lib/components/basketball/HistoryEntryCard.svelte';
  import LeagueHistoryList from '#lib/components/basketball/LeagueHistoryList.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { errorMessageOf } from '#lib/errors.js';
  import {
    presentFullCourtHistoryEntry,
    type FullCourtHistoryEntryView,
  } from '#lib/features/full-court/full-court-history-presentation.js';
  import { getPersistence } from '#lib/persistence.js';

  let loading = $state(true);
  let error = $state<string | null>(null);
  let entries = $state.raw<FullCourtHistoryEntryView[]>([]);

  onMount(() => {
    let active = true;
    void getPersistence()
      .fullCourtHistoryRepository.list()
      .then((records) => {
        if (!active) return;
        entries = records.map(presentFullCourtHistoryEntry);
      })
      .catch((cause) => {
        if (!active) return;
        error = errorMessageOf(cause);
      })
      .finally(() => {
        if (active) loading = false;
      });
    return () => {
      active = false;
    };
  });
</script>

<svelte:head>
  <title>Full Court History · Hoop Rush</title>
</svelte:head>

<LeagueHistoryList
  eyebrow="Full Court · History"
  title="Completed seasons."
  description="Finished Full Court runs with their record, cap status, playoff finish, and strategy."
  ariaLabel="Full Court history"
  homeHref={resolve('/full-court')}
  homeLabel="Full Court home"
  {loading}
  loadingMessage="Reading your completed Full Court runs…"
  {error}
  hasEntries={entries.length > 0}
  emptyTitle="No completed Full Court runs yet"
  emptyMessage="Complete the 82-game regular season and playoffs in Full Court to archive a run here."
  emptyActionLabel="Open Full Court"
>
  <ul class="flex flex-col gap-2">
    {#each entries as entry (entry.runId)}
      <HistoryEntryCard
        href={resolve('/full-court/report/[runId]', { runId: entry.runId })}
        accent="primary"
      >
        {#snippet title()}
          <span class="font-display text-3xl font-extrabold tracking-tight tabular-nums">
            {entry.regularRecordLabel}
          </span>
        {/snippet}
        {#snippet badges()}
          <Badge tone={entry.playoffTone} class="px-2 py-0.5 text-[9px]">
            {entry.playoffLabel}
          </Badge>
          <Badge class="px-2 py-0.5 text-[9px] {entry.capStatusClass}">
            {entry.capStatusLabel}
          </Badge>
          {#if entry.achievements.length > 0}
            <Badge tone="accent" class="px-2 py-0.5 text-[9px]">
              {entry.achievements.length} award{entry.achievements.length === 1 ? '' : 's'}
            </Badge>
          {/if}
        {/snippet}
        {#snippet meta()}
          <span class="uppercase">
            {entry.teamName} · {entry.variantLabel} · {entry.payrollLabel} payroll ·
            {entry.pointDiffLabel} diff · {entry.completedDateLabel}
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
