<script lang="ts">
  import { resolve } from '$app/paths';
  import HistoryEntryCard from '#lib/components/basketball/HistoryEntryCard.svelte';
  import LeagueHistoryList from '#lib/components/basketball/LeagueHistoryList.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import type { HavocHistoryState } from './havoc-history-state.svelte.js';
  import { havocCompletionStateLabel, havocRecordLabel } from './havoc-presentation';

  let { state }: { state: HavocHistoryState } = $props();
</script>

<LeagueHistoryList
  eyebrow="Hoop Havoc · Hall of Freaks"
  title="Hall of Freaks"
  description="Every squad has a story. Revisit your seasons, wildest powers, and greatest runs."
  homeHref={resolve('havoc/')}
  homeLabel="Back to Havoc"
  loading={state.loading}
  loadingMessage="Reading your Havoc runs…"
  error={state.error}
  hasEntries={state.entries.length > 0}
  emptyTitle="No Havoc runs yet"
  emptyMessage="Draft a lineup and play the 82-game challenge."
  emptyActionLabel="Start a Havoc run"
  shellAttributes={{ 'data-havoc-history': true }}
>
  <ul class="flex flex-col gap-3">
    {#each state.entries as entry (entry.runId)}
      <HistoryEntryCard
        href={resolve('/havoc/history/[runId]', { runId: entry.runId })}
        data-havoc-history-entry={entry.runId}
      >
        {#snippet title()}
          <span class="font-display text-lg font-extrabold tracking-tight uppercase">
            {havocRecordLabel(entry.havocWins, entry.havocLosses)}
            {#if entry.perfectSeason}
              <span class="text-primary">· 82–0</span>
            {/if}
          </span>
        {/snippet}
        {#snippet badges()}
          <Badge tone={entry.comparisonStatus === 'complete' ? 'primary' : 'neutral'}>
            {entry.comparisonStatus === 'complete' ? 'Report ready' : 'Report partial'}
          </Badge>
        {/snippet}
        {#snippet meta()}
          <span class="block">
            {new Date(entry.createdAtIso).toLocaleDateString()}
          </span>
          <span class="block">
            {havocCompletionStateLabel(entry.completionState)} · comparison:
            {entry.comparisonStatus} · updated
            {new Date(entry.updatedAtIso).toLocaleDateString()}
          </span>
        {/snippet}
      </HistoryEntryCard>
    {/each}
  </ul>
</LeagueHistoryList>
