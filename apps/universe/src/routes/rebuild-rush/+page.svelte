<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import FranchiseHub from '#lib/features/franchise/FranchiseHub.svelte';
  import RebuildShelf from '#lib/features/rebuild/RebuildShelf.svelte';
  import { createFranchiseController } from '#lib/franchise/app-controller.svelte.ts';

  const controller = createFranchiseController({ expectedKind: 'rebuild-rush' });

  onMount(() => {
    void controller.init();
  });
  onDestroy(() => {
    controller.dispose();
  });
</script>

{#if controller.loading && !controller.initialized}
  <PageShell as="section" width="lg" padding="lg" aria-label="Rebuild Rush">
    <LoadingState title="Opening Rebuild Rush" message="Loading your saves and scenario records…" />
  </PageShell>
{:else if controller.state !== null}
  <FranchiseHub {controller} mode="rebuild-rush" />
{:else if !controller.initialized}
  <PageShell as="section" width="lg" padding="lg" aria-label="Rebuild Rush">
    <LoadingState title="Opening Rebuild Rush" message="Loading your saves and scenario records…" />
  </PageShell>
{:else}
  <PageShell as="section" width="xl" padding="lg" aria-label="Rebuild Rush">
    <RebuildShelf {controller} />
  </PageShell>
{/if}
