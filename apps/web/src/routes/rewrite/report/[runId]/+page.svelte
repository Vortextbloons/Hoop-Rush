<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import RewriteSeasonReport from '#lib/features/rewrite/RewriteSeasonReport.svelte';
  import { themeVars } from '#lib/features/rewrite/rewrite-presentation.js';
  import { loadRewriteCatalog } from '#lib/features/rewrite/rewrite-catalog.js';
  import { getPersistence } from '#lib/persistence.js';
  import { errorMessageOf } from '#lib/errors.js';
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';

  const runId = $derived(page.params.runId ?? '');

  let loading = $state(true);
  let error = $state<string | null>(null);
  let missing = $state(false);
  let inProgress = $state(false);
  let run = $state.raw<RewriteRunState | null>(null);
  let scenario = $state.raw<RewriteScenario | null>(null);

  let loadGeneration = 0;

  async function loadReport(id: string): Promise<void> {
    const generation = ++loadGeneration;
    loading = true;
    error = null;
    missing = false;
    inProgress = false;
    try {
      const [catalog, savedRun, activeRunId] = await Promise.all([
        loadRewriteCatalog(),
        getPersistence().rewriteRepository.loadRun(id),
        getPersistence().rewriteRepository.loadActiveRunId(),
      ]);
      if (generation !== loadGeneration) return;
      if (savedRun === null) {
        missing = true;
        return;
      }
      const found = catalog.scenarios.find((entry) => entry.id === savedRun.scenarioId) ?? null;
      if (found === null) {
        throw new Error('This season report references a scenario that is no longer packaged.');
      }
      const isActive = activeRunId === id || savedRun.status === 'active';
      if (savedRun.status !== 'completed' && isActive) {
        inProgress = true;
        return;
      }
      run = savedRun;
      scenario = found;
    } catch (cause) {
      if (generation !== loadGeneration) return;
      error = errorMessageOf(cause);
    } finally {
      if (generation === loadGeneration) loading = false;
    }
  }

  async function resumeInProgress(): Promise<void> {
    await getPersistence().rewriteRepository.setActiveRunId(runId);
    await goto(resolve('/rewrite'));
  }

  $effect(() => {
    void loadReport(runId);
    return () => {
      loadGeneration += 1;
    };
  });
</script>

<svelte:head>
  <title>Rewrite season report · Hoop Rush</title>
</svelte:head>

<PageShell
  as="section"
  width="xl"
  padding="none"
  class="px-0 pt-3 pb-[calc(var(--bottom-chrome-height,0px)+1rem)] sm:px-5 sm:pt-5 md:pb-14"
>
  <div class="broadcast-root" style={scenario !== null ? themeVars(scenario) : undefined}>
    {#if loading}
      <div class="rw-mode-loading">
        <LoadingState variant="skeleton" lines={4} title="Opening season report" />
      </div>
    {:else if error !== null}
      <EmptyState kind="error" title="Season report unavailable" message={error}>
        {#snippet actions()}
          <Button tone="secondary" onclick={() => void loadReport(runId)}>Try again</Button>
          <ActionLink href={resolve('/rewrite')}>Back to Rewrite</ActionLink>
        {/snippet}
      </EmptyState>
    {:else if inProgress}
      <EmptyState
        title="This season is still in progress"
        message="Finish the regular season and playoffs to unlock the awards ceremony, fidelity grade, and Real vs Sim report."
      >
        {#snippet actions()}
          <Button tone="primary" onclick={() => void resumeInProgress()}>Resume season</Button>
          <ActionLink href={resolve('/rewrite')} tone="secondary">Back to Rewrite</ActionLink>
        {/snippet}
      </EmptyState>
    {:else if missing || run === null || scenario === null}
      <EmptyState
        title="Season report not found"
        message={`No saved Rewrite season with id ${runId} was found in this browser.`}
      >
        {#snippet actions()}
          <ActionLink href={resolve('/rewrite')}>Back to scenario shelf</ActionLink>
        {/snippet}
      </EmptyState>
    {:else}
      <RewriteSeasonReport
        {scenario}
        {run}
        backLabel="Scenario shelf"
        onBack={() => goto(resolve('/rewrite'))}
      />
    {/if}
  </div>
</PageShell>

<style>
  .rw-mode-loading {
    padding: 2rem 1rem;
  }
</style>
