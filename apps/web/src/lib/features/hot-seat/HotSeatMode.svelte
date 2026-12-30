<script lang="ts">
  import { onMount } from 'svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import HotSeatArenaBackdrop from './HotSeatArenaBackdrop.svelte';
  import HotSeatAwardsNight from './HotSeatAwardsNight.svelte';
  import HotSeatEntry from './HotSeatEntry.svelte';
  import HotSeatHub from './HotSeatHub.svelte';
  import HotSeatReport from './HotSeatReport.svelte';
  import { HotSeatController } from './hot-seat-controller.svelte.js';
  import { themeVarsForScenario } from './hot-seat-presentation.js';
  import './hot-seat.css';

  let controller = $state.raw<HotSeatController | null>(null);
  let startupError = $state<string | null>(null);

  onMount(() => {
    let mounted = true;
    try {
      const instance = new HotSeatController();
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

  const activeRun = $derived(controller?.run ?? null);
  const activeScenarioId = $derived(
    activeRun?.header.scenarioId ?? controller?.selectedScenarioId ?? 'okc-2012',
  );
  const backdropMode = $derived<'entry' | 'hub'>(
    controller?.viewMode === 'hub' && activeRun !== null ? 'hub' : 'entry',
  );
</script>

<PageShell
  as="section"
  width="full"
  padding="none"
  class="px-3 pt-3 pb-[calc(var(--bottom-chrome-height,0px)+1.75rem)] sm:px-5 sm:pt-4 md:px-6 md:pb-14"
>
  <div
    class="hs-root hs-shell"
    data-scenario={activeScenarioId}
    style={themeVarsForScenario(activeScenarioId)}
  >
    <HotSeatArenaBackdrop mode={backdropMode} />

    {#if startupError !== null}
      <Alert tone="danger" title="Hot Seat could not start">
        {startupError}
      </Alert>
    {:else if controller === null || !controller.loaded}
      <div class="py-12">
        <LoadingState
          variant="skeleton"
          lines={5}
          title="Opening Hot Seat"
          message="Loading saved franchise state and records."
        />
      </div>
    {:else if controller.error !== null && activeRun === null && controller.viewMode !== 'shelf'}
      <Alert tone="danger" title="Hot Seat failed to load">
        {controller.error}
        {#snippet actions()}
          <Button size="sm" tone="secondary" onclick={() => void controller?.load()}>Retry</Button>
        {/snippet}
      </Alert>
    {:else if controller.viewMode === 'report' && activeRun !== null}
      <HotSeatReport
        {controller}
        run={activeRun}
        onBackToShelf={() => controller?.backToShelf()}
        onReplay={() =>
          void controller?.startScenario(
            (activeRun.header.scenarioId ?? 'okc-2012') as
              'okc-2012' | 'phi-2013' | 'bkn-2013' | 'sas-2023',
            true,
          )}
        onReturnToHub={() => controller?.openActiveRun()}
      />
    {:else if controller.viewMode === 'hub' && activeRun !== null}
      <HotSeatHub {controller} run={activeRun} />
      <HotSeatAwardsNight run={activeRun} />
    {:else}
      <HotSeatEntry
        {activeRun}
        selectedId={controller.selectedScenarioId}
        records={controller.records}
        busy={controller.busy}
        onSelect={(id) => controller?.selectScenario(id)}
        onStart={(id, replace) => void controller?.startScenario(id, replace)}
        onResume={() => controller?.openActiveRun()}
        onOpenFrozenReport={() => controller?.openFrozenReport()}
      />
    {/if}
  </div>
</PageShell>
