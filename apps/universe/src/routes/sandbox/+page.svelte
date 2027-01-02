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
  import SandboxDraft from '#lib/features/sandbox/SandboxDraft.svelte';

  const mode = modeById('sandbox');
  const controller = createArcadeController('sandbox');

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
        if (alive) loadError = error instanceof Error ? error.message : 'Could not load the player catalog.';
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
  <div data-mode-accent={mode.accent} style="--mode-accent: var(--mode-sandbox)">
    {#if booting}
      <LoadingState title="Loading Sandbox" message="Opening your saves and the full peak-season pool." />
    {:else if loadError}
      <Alert tone="danger" title="Sandbox couldn't load">{loadError}</Alert>
    {:else if runState === null}
      <h1 class="font-display page-title">Sandbox</h1>
      <p class="page-lede">No draft, no rerolls — pick any five peak seasons and find out what they do over 82 games.</p>
      <StartPanel
        {controller}
        title="Start a Sandbox build"
        blurb="Browse every player-season in the catalog, slot any five into PG, SG, SF, PF, and C (they must be able to play the spot), lock in, and play the season. Finish a run and you can tune the lineup against the exact same league and seeds."
      />
      <p class="cross-link">Prefer the five-round gamble? <a href={resolve('/classic')}>Play Classic</a>.</p>
    {:else if inDraft}
      <h1 class="font-display page-title">Sandbox builder</h1>
      {#if catalog}
        <SandboxDraft {controller} {catalog} {manifest} />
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
