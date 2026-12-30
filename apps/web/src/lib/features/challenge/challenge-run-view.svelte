<script lang="ts">
  import { browser } from '$app/env';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import type { ChallengeRun, HoopRushManifest, PeakPlayerSeason } from '@hoop-rush/data-contracts';
  import type { RouteId } from '$app/types';
  import { clearDataLoaderCaches, getManifest } from '#lib/data.js';
  import { variantLabel } from '#lib/draft-presentation.js';
  import { loadRunPlayersById } from './sandbox-lineup';
  import { ChallengeRunPresenter } from './challenge-session.svelte.js';
  import ChallengeOverlay from './challenge-overlay.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  const presenter = new ChallengeRunPresenter();
  let manifest = $state.raw<HoopRushManifest | null>(null);
  let manifestError = $state<string | null>(null);
  let byId = $state<Map<string, PeakPlayerSeason> | null>(null);
  let retryCount = $state(0);
  let announcedCount = 0;
  const ANNOUNCEMENT_EVERY = 10;
  let announcedGameNumber = 0;
  let announcementRunId: string | null = null;
  let finalePlayedFor: string | null = null;
  $effect(() => {
    if (!browser) return;
    presenter.init();
    return () => {
      presenter.dispose();
    };
  });
  $effect(() => {
    if (!browser) return;
    if (presenter.phase === 'idle' && presenter.run !== null) {
      presenter.start();
    }
  });
  $effect(() => {
    if (!browser) return;
    void retryCount;
    let cancelled = false;
    manifest = null;
    manifestError = null;
    getManifest().then(
      (loaded) => {
        if (!cancelled) manifest = loaded;
      },
      () => {
        if (!cancelled) manifestError = 'Data unavailable. Try again.';
      },
    );
    return () => {
      cancelled = true;
    };
  });
  $effect(() => {
    const current = presenter.run;
    if (!browser || !current) return;
    if (announcementRunId !== current.runId) {
      announcementRunId = current.runId;
      announcedGameNumber = 0;
      announcedCount = 0;
    }
    while (announcedGameNumber < current.games.length) {
      announcedGameNumber += 1;
      announcedCount += 1;
      if (announcedCount % ANNOUNCEMENT_EVERY === 0) {
        announceProgress(current);
      }
    }
  });
  $effect(() => {
    const current = presenter.run;
    if (!browser || presenter.phase !== 'finished' || !current) return;
    if (finalePlayedFor !== current.runId) {
      finalePlayedFor = current.runId;
    }
    void goto(resolve(resultHrefFor(current) as any));
  });
  $effect(() => {
    const current = presenter.run;
    const loaded = manifest;
    if (!browser || !current || !loaded) return;
    if (byId !== null) return;
    let cancelled = false;
    loadRunPlayersById(current, loaded).then(
      (map) => {
        if (!cancelled) byId = map;
      },
      () => {
        if (!cancelled) byId = new Map();
      },
    );
    return () => {
      cancelled = true;
    };
  });
  function retryChallenge() {
    clearDataLoaderCaches();
    byId = null;
    retryCount += 1;
    presenter.reload();
  }
  function announceProgress(current: ChallengeRun): void {
    const record = current.aggregates.team;
    const live = document.getElementById('challenge-announcer');
    if (!live) return;
    live.textContent = `Game ${current.games.length} of 82: record ${record.wins}-${record.losses}.`;
  }
  function resultHrefFor(current: ChallengeRun): RouteId {
    const runId = encodeURIComponent(current.runId);
    return `/classic/result?runId=${runId}` as any;
  }
  const draftPath = $derived<'/classic' | '/classic?variant=sandbox'>(
    presenter.run?.mode === 'sandbox' ? '/classic?variant=sandbox' : '/classic',
  );
  const modeLabel = $derived(
    presenter.run?.mode === 'sandbox'
      ? 'Sandbox'
      : presenter.run
        ? `Classic · ${variantLabel(presenter.run.variant ?? 'ratings')}`
        : 'Quick Play',
  );
  const resultHref = $derived(presenter.run ? resultHrefFor(presenter.run) : null);
  const loadError = $derived(manifestError ?? presenter.loadError);
</script>

<p id="challenge-announcer" class="sr-only" aria-live="polite"></p>

<PageShell as="section" width="xl" padding="lg">
  {#if loadError}
    <div class="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
      <EmptyState
        kind="error"
        title="Challenge unavailable"
        message={loadError}
        retry={retryChallenge}
      />
      <a
        href={resolve(draftPath)}
        class="mt-3 inline-flex rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground"
      >
        Back to the draft
      </a>
    </div>
  {:else if !presenter.run}
    <div class="mt-8">
      <EmptyState kind="loading" title="Loading season…" message="Getting your run ready." />
    </div>
  {:else if presenter.phase === 'starting' || presenter.phase === 'idle'}
    <div class="mt-8">
      <EmptyState kind="loading" title="Warming up…" message="Simulating games." />
    </div>
  {:else}
    <ChallengeOverlay
      {manifest}
      run={presenter.run}
      phase={presenter.phase}
      error={presenter.error}
      {modeLabel}
      draftHref={draftPath}
      {resultHref}
      onCancel={() => presenter.cancel()}
      onResume={() => presenter.resume()}
    />
  {/if}
</PageShell>
