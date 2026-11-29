<script lang="ts">
  import { onMount } from 'svelte';
  import ServiceErrorPanel from '#lib/components/ServiceErrorPanel.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import HoopLegacyFoundationView from '#lib/features/hoop-legacy/HoopLegacyFoundationView.svelte';
  import { HoopLegacyController } from '#lib/features/hoop-legacy/hoop-legacy-controller.svelte.js';
  import { openService } from '#lib/service-state.js';

  let controller = $state.raw<HoopLegacyController | null>(null);
  let startupError = $state<string | null>(null);

  onMount(() => {
    const opened = openService(() => new HoopLegacyController());
    if (!opened.ok) {
      startupError = opened.error;
      return;
    }
    const instance = opened.value;
    controller = instance;
    void instance.load();
    return () => instance.dispose();
  });

  const view = $derived(controller?.view ?? null);
</script>

<svelte:head>
  <title>Hoop Legacy · Hoop Rush</title>
</svelte:head>

{#if startupError !== null}
  <PageShell as="section" width="sm" padding="xl">
    <ServiceErrorPanel title="Hoop Legacy could not start" message={startupError} homeLink />
  </PageShell>
{:else if controller !== null && view !== null}
  <HoopLegacyFoundationView
    state={view}
    onCreateUniverse={() => void controller?.createUniverse()}
    onSimulate={() => void controller?.simulate()}
    onReloadUniverse={() => void controller?.load()}
    onAbandonRun={() => void controller?.abandonRun()}
    onRetry={() => void controller?.retry()}
  />
{:else}
  <PageShell as="section" width="lg" padding="xl">
    <LoadingState title="Opening Hoop Legacy" message="Checking this device for your universe." />
  </PageShell>
{/if}
