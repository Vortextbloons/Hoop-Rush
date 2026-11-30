<script lang="ts">
  import { onMount } from 'svelte';
  import ServiceErrorPanel from '#lib/components/ServiceErrorPanel.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import HoopLegacyCareerView from '#lib/features/hoop-legacy/HoopLegacyCareerView.svelte';
  import HoopLegacyDraftView from '#lib/features/hoop-legacy/HoopLegacyDraftView.svelte';
  import HoopLegacyLibraryView from '#lib/features/hoop-legacy/HoopLegacyLibraryView.svelte';
  import HoopLegacyRookieBuilderView from '#lib/features/hoop-legacy/HoopLegacyRookieBuilderView.svelte';
  import HoopLegacySaveBar from '#lib/features/hoop-legacy/HoopLegacySaveBar.svelte';
  import HoopLegacyUniverseSetupView from '#lib/features/hoop-legacy/HoopLegacyUniverseSetupView.svelte';
  import { HoopLegacyLibraryController } from '#lib/features/hoop-legacy/hoop-legacy-library-controller.svelte.js';
  import { openService } from '#lib/service-state.js';

  let controller = $state.raw<HoopLegacyLibraryController | null>(null);
  let startupError = $state<string | null>(null);

  onMount(() => {
    const opened = openService(() => new HoopLegacyLibraryController());
    if (!opened.ok) {
      startupError = opened.error;
      return;
    }
    const instance = opened.value;
    controller = instance;
    void instance.load();
    return () => instance.dispose();
  });

  const phase = $derived(controller?.phase ?? 'loading');
  const library = $derived(controller?.libraryView ?? null);
  const journey = $derived(controller?.journey ?? null);
  const journeyView = $derived(journey?.view ?? null);
  const saveBar = $derived(controller?.saveBarView ?? null);
  const setup = $derived(journey?.setupView ?? null);
  const builder = $derived(journey?.builderView ?? null);
  const draft = $derived(journey?.draftView ?? null);
  const career = $derived(journey?.careerView ?? null);
</script>

<svelte:head>
  <title>Hoop Legacy — Hoop Rush</title>
</svelte:head>

{#if startupError !== null}
  <PageShell as="section" width="sm" padding="xl">
    <ServiceErrorPanel title="Hoop Legacy could not start" message={startupError} homeLink />
  </PageShell>
{:else if controller === null || phase === 'loading'}
  <PageShell as="section" width="lg" padding="xl">
    <LoadingState title="Opening Hoop Legacy" message="Checking this device for your universes." />
  </PageShell>
{:else if phase === 'library' && library !== null}
  <HoopLegacyLibraryView {...library} />
{:else if journey !== null && journeyView !== null}
  {#if saveBar !== null}
    <HoopLegacySaveBar {...saveBar} />
  {/if}

  {#if journeyView.phase === 'setup' && setup !== null}
    <HoopLegacyUniverseSetupView {...setup} />
  {:else if journeyView.phase === 'builder' && builder !== null}
    <HoopLegacyRookieBuilderView {...builder} />
  {:else if journeyView.phase === 'draft' && draft !== null}
    <HoopLegacyDraftView {...draft} />
  {:else if journeyView.phase === 'career' && career !== null}
    <HoopLegacyCareerView {...career} />
  {:else if journeyView.phase === 'error'}
    <PageShell as="section" width="sm" padding="xl">
      <ServiceErrorPanel
        title="Hoop Legacy could not open this save"
        message={journeyView.message}
        homeLink
      />
      <div class="mt-4">
        <Button
          tone="danger"
          onclick={() => {
            if (window.confirm('Permanently delete this Hoop Legacy run and all its progress?')) {
              void journey.abandonRun();
            }
          }}>Abandon run</Button
        >
      </div>
    </PageShell>
  {:else}
    <PageShell as="section" width="lg" padding="xl">
      <LoadingState title="Opening your save" message="Loading the next saved checkpoint." />
    </PageShell>
  {/if}
{:else}
  <PageShell as="section" width="lg" padding="xl">
    <LoadingState title="Opening Hoop Legacy" message="Checking this device for your universes." />
  </PageShell>
{/if}
