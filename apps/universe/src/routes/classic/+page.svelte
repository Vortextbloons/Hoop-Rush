<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import type { HoopRushManifest, SeasonDraftCatalog } from '@hoop-rush/data-contracts';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import { modeById } from '#lib/modes/catalog.ts';
  import { getDraftCatalog, getManifest } from '#lib/data.ts';
  import { createArcadeController } from '#lib/features/arcade/arcade-controller.svelte.ts';
  import ArcadeLeagueView from '#lib/features/arcade/ArcadeLeagueView.svelte';
  import StartPanel from '#lib/features/arcade/StartPanel.svelte';
  import ClassicDraft from '#lib/features/classic/ClassicDraft.svelte';

  const mode = modeById('classic');
  const controller = createArcadeController('classic');

  let catalog = $state<SeasonDraftCatalog | null>(null);
  let manifest = $state<HoopRushManifest | null>(null);
  let loadError = $state<string | null>(null);
  let booting = $state(true);

  onMount(() => {
    let alive = true;
    void (async () => {
      try {
        const [cat, man] = await Promise.all([getDraftCatalog(), getManifest().catch(() => null)]);
        if (!alive) return;
        catalog = cat;
        manifest = man;
        await controller.init();
        const runId = page.url.searchParams.get('runId');
        if (runId) await controller.attempt(() => controller.openRun(runId));
      } catch (error) {
        if (alive) loadError = error instanceof Error ? error.message : 'Could not load the draft catalog.';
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
  <div data-mode-accent={mode.accent} style="--mode-accent: var(--mode-classic)">
    {#if booting}
      <LoadingState title="Loading Classic" message="Rolling the dice and opening your saves." />
    {:else if loadError}
      <Alert tone="danger" title="Classic couldn't load">{loadError}</Alert>
    {:else if runState === null}
      <h1 class="font-display page-title">Classic</h1>
      <p class="page-lede">
        Five rounds, each pairing a franchise with a decade. One franchise reroll and one era reroll for the whole draft — then take your
        five through 82 games.
      </p>
      <StartPanel
        {controller}
        title="Start a Classic run"
        blurb="Each round rolls a franchise and an era. You pick one player from that pool — or burn a reroll to change the franchise or the era (once each, all draft). Fill PG, SG, SF, PF, and C, lock in, and play the season."
      />
      <p class="cross-link">Want no draft at all? <a href={resolve('/sandbox')}>Build freely in Sandbox</a>.</p>
    {:else if inDraft}
      <h1 class="font-display page-title">Classic draft</h1>
      {#if catalog}
        <ClassicDraft {controller} {catalog} {manifest} />
      {:else}
        <LoadingState title="Loading player pool" variant="text" />
      {/if}
    {:else}
      <ArcadeLeagueView {controller} />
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
