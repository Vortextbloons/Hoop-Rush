<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import FranchiseHub from '#lib/features/franchise/FranchiseHub.svelte';
  import FranchiseSetup from '#lib/features/franchise/FranchiseSetup.svelte';
  import { createFranchiseController } from '#lib/franchise/app-controller.svelte.ts';

  const controller = createFranchiseController({ expectedKind: 'franchise' });

  onMount(() => {
    void controller.init();
  });
  onDestroy(() => {
    controller.dispose();
  });
</script>

{#if controller.loading && !controller.initialized}
  <PageShell as="section" width="lg" padding="lg" aria-label="Franchise Universe">
    <LoadingState title="Opening Franchise Universe" message="Loading your saves from this device…" />
  </PageShell>
{:else if controller.state !== null}
  <FranchiseHub {controller} mode="franchise" />
{:else if !controller.initialized}
  <PageShell as="section" width="lg" padding="lg" aria-label="Franchise Universe">
    <LoadingState title="Opening Franchise Universe" message="Loading your saves from this device…" />
  </PageShell>
{:else}
  <PageShell as="section" width="xl" padding="lg" aria-label="Franchise Universe">
    <FranchiseSetup {controller} />
  </PageShell>
{/if}
