<script lang="ts">
  import { browser } from '$app/env';
  import { resolve } from '$app/paths';
  import type { ActiveRunCheckpoint, CompletedRunIndex } from '@hoop-rush/persistence';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import { errorMessageOf } from '#lib/errors.js';
  import { clearDataLoaderCaches, getManifest } from '#lib/data.js';
  import { challengeRepository } from './challenge-repo';
  import LeagueHistoryList from '#lib/components/basketball/LeagueHistoryList.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import HistoryList from './challenge-history-list.svelte';
  const eyebrow = 'Quick Play · Challenge history';
  let manifest = $state<HoopRushManifest | null>(null);
  let rows = $state.raw<CompletedRunIndex[]>([]);
  let active = $state.raw<ActiveRunCheckpoint | null>(null);
  let error = $state<string | null>(null);
  let loading = $state(true);
  let retryCount = $state(0);
  function loadHistory() {
    loading = true;
    error = null;
    let cancelled = false;
    Promise.all([
      getManifest(),
      challengeRepository.listCompletedRuns(),
      challengeRepository.loadActiveRunCheckpoint(),
    ]).then(
      ([m, history, activeCheckpoint]) => {
        if (cancelled) return;
        manifest = m;
        rows = history;
        active = activeCheckpoint;
        loading = false;
      },
      (e: unknown) => {
        if (cancelled) return;
        error = errorMessageOf(e);
        loading = false;
      },
    );
    return () => {
      cancelled = true;
    };
  }
  $effect(() => {
    if (!browser) return;
    void retryCount;
    return loadHistory();
  });
  function retryHistory() {
    clearDataLoaderCaches();
    retryCount += 1;
  }
  const modeLabel = 'Quick Play';
  const continueHref = $derived(active ? '/classic/challenge' : null);
</script>

<LeagueHistoryList
  {eyebrow}
  title="Challenge history"
  homeHref={resolve('/')}
  homeLabel="Back"
  {loading}
  loadingMessage="Reading completed runs…"
  error={null}
  hasEntries={true}
  emptyTitle="No completed challenges yet."
  emptyActionLabel="Start a Quick Play challenge"
>
  {#if error}
    <EmptyState
      kind="error"
      title="History unavailable"
      message={`Failed to load challenge history: ${error}`}
      retry={retryHistory}
    />
  {:else}
    <HistoryList
      {manifest}
      {rows}
      {active}
      {modeLabel}
      emptyTitle="No completed challenges yet."
      emptyHref="/classic"
      emptyCta="Start a Quick Play challenge"
      {continueHref}
    />
  {/if}
</LeagueHistoryList>
