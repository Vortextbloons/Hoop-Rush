<script lang="ts">
  import { browser } from '$app/env';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import type {
    ChallengeRun,
    HoopRushManifest,
    PeakPlayerSeason,
    PlayersIndexEntry,
    Seed,
  } from '@hoop-rush/data-contracts';
  import { variantLabel } from '#lib/draft-presentation.js';
  import {
    buildQuickPlaySandboxHref,
    generateSeed,
    type QuickPlayHref,
  } from '#lib/quick-play-url.js';
  import { errorMessageOf } from '#lib/errors.js';
  import { clearDataLoaderCaches, getManifest, getPlayersIndex } from '#lib/data.js';
  import { challengeRepository } from './challenge-repo';
  import { lineupPlayersFromRun, loadRunPlayersById } from './sandbox-lineup';
  import { startSandboxRun } from './start-challenge-run.js';
  import { leaguePrecompute } from './league-precompute.js';
  import ChallengeReport from '#lib/components/ChallengeReport.svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  let {
    onRunAgain,
  }: {
    onRunAgain: () => Promise<void>;
  } = $props();
  let manifest = $state.raw<HoopRushManifest | null>(null);
  let byId = $state<Map<string, PeakPlayerSeason> | null>(null);
  let indexById = $state.raw<Map<string, PlayersIndexEntry> | null>(null);
  let run = $state.raw<ChallengeRun | null>(null);
  let error = $state<string | null>(null);
  let running = $state(false);
  let loading = $state(true);
  let retryCount = $state(0);
  let manifestLoaded = false;
  let runLoaded = false;
  function markLoaded() {
    if (manifestLoaded && runLoaded) loading = false;
  }
  const { url } = $derived(page);
  const isSandboxRun = $derived(run?.mode === 'sandbox');
  const modeLabel = $derived(
    run?.mode === 'sandbox'
      ? 'Sandbox'
      : run
        ? `Classic · ${variantLabel(run.variant ?? 'ratings')}`
        : 'Quick Play',
  );
  const eyebrow = $derived(isSandboxRun ? 'Sandbox · Result' : 'Classic · Result');
  const editTeamHref = $derived<QuickPlayHref | null>(
    run && run.mode === 'sandbox' && run.selections
      ? buildQuickPlaySandboxHref(run.selections)
      : null,
  );
  let retrySeed = $state<Seed | null>(null);
  $effect(() => {
    if (retrySeed !== null) return;
    const seed = generateSeed();
    retrySeed = seed;
    leaguePrecompute.prime(seed);
  });
  async function runRetrySameTeam(
    currentRun: ChallengeRun,
    playersById: Map<string, PeakPlayerSeason>,
  ) {
    const players = lineupPlayersFromRun(currentRun, playersById);
    if (!players) {
      throw new Error('Could not restore the lineup for another run.');
    }
    await startSandboxRun(players, retrySeed ?? generateSeed());
  }
  $effect(() => {
    if (!browser) return;
    void retryCount;
    let cancelled = false;
    manifestLoaded = false;
    runLoaded = false;
    loading = true;
    error = null;
    manifest = null;
    run = null;
    byId = null;
    const runId = new URL(url.toString()).searchParams.get('runId');
    getManifest().then(
      (m) => {
        if (cancelled) return;
        manifest = m;
        manifestLoaded = true;
        markLoaded();
        getPlayersIndex().then(
          (ix) => {
            if (!cancelled) {
              indexById = new Map(ix.players.map((p) => [p.playerId, p]));
            }
          },
          () => {},
        );
      },
      () => {
        if (!cancelled) {
          error = 'The manifest is unavailable.';
          loading = false;
        }
      },
    );
    const loadRun = (id: string | null) => {
      const promise = id
        ? challengeRepository.loadCompletedRun(id)
        : challengeRepository.listCompletedRuns().then((rows) => {
            const latest = rows[0];
            return latest ? challengeRepository.loadCompletedRun(latest.runId) : null;
          });
      promise.then(
        (record) => {
          if (cancelled) return;
          if (!record) {
            error = 'No completed challenge found. Run one first.';
            loading = false;
            return;
          }
          run = record.run;
          runLoaded = true;
          markLoaded();
        },
        (e: unknown) => {
          if (!cancelled) {
            error = errorMessageOf(e);
            loading = false;
          }
        },
      );
    };
    loadRun(runId);
    return () => {
      cancelled = true;
    };
  });
  function retryResult() {
    clearDataLoaderCaches();
    retryCount += 1;
  }
  $effect(() => {
    const currentRun = run;
    const m = manifest;
    if (!browser || !currentRun || !m) return;
    let cancelled = false;
    loadRunPlayersById(currentRun, m).then(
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
  function retrySameTeam() {
    if (!isSandboxRun || !run || !byId || running) return;
    running = true;
    error = null;
    Promise.resolve(runRetrySameTeam(run, byId))
      .catch((e: unknown) => {
        error = errorMessageOf(e);
      })
      .finally(() => {
        running = false;
      });
  }
</script>

<PageShell as="section" width="xl" padding="lg">
  <p class="ui-label">{eyebrow}</p>

  {#if error}
    <EmptyState class="mt-8" kind="error" title="Result unavailable" message={error}>
      {#snippet actions()}
        <Button size="sm" onclick={retryResult}>Try again</Button>
        <ActionLink href={resolve('classic/history/')} tone="primary">Challenge history</ActionLink>
      {/snippet}
    </EmptyState>
  {:else if loading || !run}
    <EmptyState
      class="mt-8"
      kind="loading"
      title="Loading result"
      message="Reading the completed run…"
    />
  {:else}
    <ChallengeReport
      {manifest}
      {run}
      {byId}
      {indexById}
      {modeLabel}
      {running}
      {onRunAgain}
      onRetrySameTeam={isSandboxRun ? retrySameTeam : null}
      {editTeamHref}
    />
  {/if}
</PageShell>
