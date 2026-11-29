<script lang="ts">
  import { onMount } from 'svelte';
  import ServiceErrorPanel from '#lib/components/ServiceErrorPanel.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import HoopLegacyDraftView from '#lib/features/hoop-legacy/HoopLegacyDraftView.svelte';
  import HoopLegacyFoundationView from '#lib/features/hoop-legacy/HoopLegacyFoundationView.svelte';
  import HoopLegacyRookieBuilderView from '#lib/features/hoop-legacy/HoopLegacyRookieBuilderView.svelte';
  import HoopLegacyUniverseSetupView from '#lib/features/hoop-legacy/HoopLegacyUniverseSetupView.svelte';
  import { HoopLegacyController } from '#lib/features/hoop-legacy/hoop-legacy-controller.svelte.js';
  import type { HoopLegacyFoundationState } from '#lib/features/hoop-legacy/hoop-legacy-view.js';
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
  const setup = $derived(controller?.setupView ?? null);
  const builder = $derived(controller?.builderView ?? null);
  const draft = $derived(controller?.draftView ?? null);
  const foundation = $derived(view !== null && isFoundationState(view) ? view : null);

  function isFoundationState(state: NonNullable<typeof view>): state is HoopLegacyFoundationState {
    return (
      state.phase === 'loading' ||
      state.phase === 'ready' ||
      state.phase === 'simulating' ||
      state.phase === 'saved' ||
      state.phase === 'error'
    );
  }
</script>

<svelte:head>
  <title>Hoop Legacy · Hoop Rush</title>
</svelte:head>

{#if startupError !== null}
  <PageShell as="section" width="sm" padding="xl">
    <ServiceErrorPanel title="Hoop Legacy could not start" message={startupError} homeLink />
  </PageShell>
{:else if controller !== null && view !== null}
  {#if view.phase === 'setup' && setup !== null}
    <HoopLegacyUniverseSetupView {...setup} />
  {:else if view.phase === 'builder' && builder !== null}
    <HoopLegacyRookieBuilderView {...builder} />
  {:else if view.phase === 'draft' && draft !== null}
    <HoopLegacyDraftView {...draft} />
  {:else if foundation !== null}
    <HoopLegacyFoundationView
      state={foundation}
      manifest={controller.manifest}
      onSimulate={() => void controller?.simulate()}
      onReloadUniverse={() => void controller?.load()}
      onAbandonRun={() => void controller?.abandonRun()}
      onRetry={() => void controller?.retry()}
    />
  {:else}
    <PageShell as="section" width="lg" padding="xl">
      <LoadingState title="Opening Hoop Legacy" message="Loading the next saved checkpoint." />
    </PageShell>
  {/if}
{:else}
  <PageShell as="section" width="lg" padding="xl">
    <LoadingState title="Opening Hoop Legacy" message="Checking this device for your universe." />
  </PageShell>
{/if}
