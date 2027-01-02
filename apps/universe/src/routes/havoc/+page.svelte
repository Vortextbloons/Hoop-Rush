<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import { HAVOC_MUTATION_DEFINITIONS } from '@hoop-rush/engine';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import { modeById } from '#lib/modes/catalog.ts';
  import { getManifest } from '#lib/data.ts';
  import ArcadeLeagueView from '#lib/features/arcade/ArcadeLeagueView.svelte';
  import { createHavocController } from '#lib/features/havoc/havoc-controller.svelte.ts';
  import HavocDraft from '#lib/features/havoc/HavocDraft.svelte';
  import HavocComparison from '#lib/features/havoc/HavocComparison.svelte';
  import HavocStartPanel from '#lib/features/havoc/HavocStartPanel.svelte';

  const mode = modeById('havoc');
  const controller = createHavocController();
  const definitions = HAVOC_MUTATION_DEFINITIONS;

  let manifest = $state<HoopRushManifest | null>(null);
  let loadError = $state<string | null>(null);
  let booting = $state(true);

  onMount(() => {
    let alive = true;
    void (async () => {
      try {
        manifest = await getManifest().catch(() => null);
        if (!alive) return;
        await controller.init();
        const runId = page.url.searchParams.get('runId');
        if (runId) await controller.attempt(() => controller.openRun(runId));
      } catch (error) {
        if (alive) loadError = error instanceof Error ? error.message : 'Could not load Hoop Havoc.';
      } finally {
        if (alive) booting = false;
      }
    })();
    return () => {
      alive = false;
      controller.dispose();
    };
  });

  const runState = $derived(controller.state);
  const inDraft = $derived(runState?.phase === 'draft');
</script>

<PageShell as="main" width="xl">
  <div data-mode-accent={mode.accent} style="--mode-accent: var(--mode-havoc)">
    {#if booting}
      <LoadingState title="Loading Hoop Havoc" message="Shuffling the mutation deck and opening your saves." />
    {:else if loadError}
      <Alert tone="danger" title="Havoc couldn't load">{loadError}</Alert>
    {:else if runState === null}
      <h1 class="font-display page-title">Hoop Havoc</h1>
      <p class="page-lede">
        Draft five mutated freaks, let the 82-game season run, then flip the powers off and replay it to see what actually mattered.
      </p>
      <HavocStartPanel {controller} />
      <p class="cross-link">Want the gamble without the lab accidents? <a href={resolve('/classic')}>Play Classic</a>.</p>
    {:else if inDraft}
      <h1 class="font-display page-title">Hoop Havoc draft</h1>
      <HavocDraft {controller} {definitions} {manifest} />
    {:else}
      <ArcadeLeagueView {controller}>
        {#snippet recapExtra()}
          <HavocComparison {controller} {definitions} />
        {/snippet}
      </ArcadeLeagueView>
    {/if}
  </div>
</PageShell>

<style>
  .page-title {
    font-size: 2rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: -0.01em;
    margin: 0 0 0.5rem;
  }
  .page-lede {
    color: var(--color-muted-foreground);
    max-width: 44rem;
    margin: 0 0 1.25rem;
  }
  .cross-link {
    color: var(--color-muted-foreground);
    margin-top: 1rem;
  }
  .cross-link a {
    color: var(--mode-accent, var(--color-primary));
    font-weight: 600;
  }
</style>
