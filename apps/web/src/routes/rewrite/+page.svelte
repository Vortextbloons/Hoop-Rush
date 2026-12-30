<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import RewriteHub from '#lib/features/rewrite/RewriteHub.svelte';
  import RewriteScenarioSelect from '#lib/features/rewrite/RewriteScenarioSelect.svelte';
  import RewriteSeasonReport from '#lib/features/rewrite/RewriteSeasonReport.svelte';
  import { themeVars } from '#lib/features/rewrite/rewrite-presentation.js';
  import { RewriteController } from '#lib/features/rewrite/rewrite-controller.svelte.js';

  let controller = $state.raw<RewriteController | null>(null);
  let startupError = $state<string | null>(null);

  onMount(() => {
    let mounted = true;
    try {
      const instance = new RewriteController();
      controller = instance;
      void instance.load().then(() => {
        if (!mounted) return;
      });
      return () => {
        mounted = false;
        instance.dispose();
      };
    } catch (error) {
      startupError = error instanceof Error ? error.message : String(error);
      return undefined;
    }
  });

  const catalog = $derived(controller?.catalog ?? null);
  const activeRun = $derived(controller?.activeRun ?? null);
  const activeScenario = $derived(controller?.activeScenario() ?? null);
  const isShelf = $derived(
    startupError === null &&
      controller !== null &&
      controller.loaded &&
      controller.error === null &&
      catalog !== null &&
      activeRun === null,
  );

  function startScenario(scenarioId: string): void {
    void controller?.startScenario(scenarioId);
  }

  function resumeRun(runId: string): void {
    void controller?.openRun(runId);
  }

  function replay(scenarioId: string): void {
    void controller?.startScenario(scenarioId);
  }
</script>

<svelte:head>
  <title>Rewrite · Hoop Rush</title>
  <meta
    name="description"
    content="Take over a real NBA team in a real season. Same team. Same season. Different ending."
  />
</svelte:head>

<PageShell
  as="section"
  width="xl"
  padding="none"
  class="px-0 pt-3 pb-[calc(var(--bottom-chrome-height,0px)+1rem)] sm:px-5 sm:pt-5 md:pb-14"
>
  <!--
    The broadcast frame carries the active scenario's team accent. On the
    shelf, RewriteScenarioSelect owns the frame instead (its root is the
    .broadcast-root), so this wrapper steps aside with display:contents.
  -->
  <div
    class={isShelf ? 'contents' : 'broadcast-root'}
    style={activeScenario !== null && !isShelf ? themeVars(activeScenario) : undefined}
  >
    {#if startupError !== null}
      <Alert tone="danger" title="Rewrite could not start">{startupError}</Alert>
    {:else if controller === null || (!controller.loaded && controller.error === null)}
      <div class="rw-mode-loading">
        <LoadingState
          variant="skeleton"
          lines={4}
          title="Opening Rewrite"
          message="Loading scenarios and saved seasons."
        />
      </div>
    {:else if controller.error !== null && catalog === null}
      <Alert tone="danger" title="Rewrite could not load">
        {controller.error}
        {#snippet actions()}
          <Button size="sm" tone="secondary" onclick={() => void controller?.load()}>
            Try again
          </Button>
          <Button size="sm" tone="ghost" onclick={() => goto(resolve('/'))}>Back to home</Button>
        {/snippet}
      </Alert>
    {:else if catalog === null}
      <div class="rw-mode-loading">
        <LoadingState variant="skeleton" lines={4} title="Opening Rewrite" />
      </div>
    {:else if activeRun !== null && activeScenario !== null}
      {#if activeRun.status === 'completed'}
        <RewriteSeasonReport
          scenario={activeScenario}
          run={activeRun}
          backLabel="Scenario shelf"
          onBack={() => controller?.backToShelf()}
          onReplay={() => replay(activeScenario.id)}
        />
      {:else}
        <RewriteHub {controller} scenario={activeScenario} run={activeRun} />
      {/if}
    {:else}
      <RewriteScenarioSelect
        {catalog}
        runs={controller.runs}
        activeRunId={controller.activeRunId}
        busy={controller.busy}
        onstart={startScenario}
        onresume={resumeRun}
      />
    {/if}
  </div>
</PageShell>

<style>
  .rw-mode-loading {
    padding: 2rem 1rem;
  }
</style>
