<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import type {
    ClassicDraftState,
    ClassicPick,
    HoopRushManifest,
    PlayersIndex,
    PlayersIndexEntry,
    PeakPlayerSeason,
    Seed,
    SlotIndex,
  } from '@hoop-rush/data-contracts';
  import { franchiseAbbreviation, resolveEraTeamIdentity } from '@hoop-rush/data-contracts';
  import { classic, createEngineContext } from '@hoop-rush/engine';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import { errorMessageOf } from '#lib/errors.js';
  import { clearDataLoaderCaches } from '#lib/data.js';
  import {
    buildClassicCatalog,
    classicDraftSeed,
    classicPoolRows,
    clearClassicDraftState,
    loadClassicDraftState,
    saveClassicDraftState,
  } from '#lib/classic-draft.js';
  import {
    classicDraftVisibleToGuard,
    registerClassicDraftNavigationGuard,
    setClassicGuardBypass,
    type ClassicGuardTarget,
  } from '#lib/features/challenge/classic-nav-guard.js';
  import { startClassicRun } from '#lib/features/challenge/start-challenge-run.js';
  import QuickPlaySandbox from '#lib/features/challenge/quick-play-sandbox.svelte';
  import { leaguePrecompute } from '#lib/features/challenge/league-precompute.js';
  import { randomUUID } from '#lib/ids.js';
  import { poolSortLabel, presentationForVariant, variantLabel } from '#lib/draft-presentation.js';
  import {
    loadDraftFitContext,
    fitRowsByPoolRow,
    lockedDraftSlots,
    resolveDraftPoolDetails,
    scoreDraftPoolMemo,
    type DraftFitContext,
  } from '#lib/draft-fit.js';
  import { formatPositions } from '#lib/player-positions.js';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import LineupCourt from '#lib/components/LineupCourt.svelte';
  import LineupSummaryNav from '#lib/components/LineupSummaryNav.svelte';
  import DraftValuePanel from '#lib/components/DraftValuePanel.svelte';
  import DraftPoolBrowser from '#lib/components/draft/DraftPoolBrowser.svelte';
  import DraftRoundCard from '#lib/components/draft/DraftRoundCard.svelte';
  import ClassicRollReel from '#lib/components/classic/ClassicRollReel.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import { DraftSlotPickerState, loadManifestAndIndex, useDraftLineupRefs } from '#lib/draft-setup.svelte.js';
  import DraftSlotPickerHost from '#lib/components/draft/DraftSlotPickerHost.svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  type IndexRow = PlayersIndexEntry;
  type Variant = 'ratings' | 'ball-knowledge';
  let manifest = $state.raw<HoopRushManifest | null>(null);
  let manifestError: string | null = $state(null);
  let index = $state.raw<PlayersIndex | null>(null);
  let indexError: string | null = $state(null);
  let draft = $state.raw<ClassicDraftState | null>(null);
  let draftLoaded = $state(false);
  let draftError: string | null = $state(null);
  let setupError: string | null = $state(null);
  let actionError: string | null = $state(null);
  const picker = new DraftSlotPickerState(() => mounted);
  let spinning = $state(false);
  let spinKey = $state(0);
  let reelAxis = $state<'both' | 'franchise' | 'era'>('both');
  let guardOpen = $state(false);
  let guardTarget = $state<ClassicGuardTarget | null>(null);
  let starting = $state(false);
  let launchError: string | null = $state(null);
  let poolDetails = $state.raw<PeakPlayerSeason[]>([]);
  let fitContext = $state.raw<DraftFitContext | null>(null);
  let runSeed = $state<Seed | null>(null);
  $effect(() => {
    if (runSeed !== null) return;
    const seed = classicDraftSeed();
    runSeed = seed;
    leaguePrecompute.prime(seed);
  });
  let mounted = true;
  $effect(() => {
    mounted = true;
    return () => {
      mounted = false;
    };
  });
  let unregister: (() => void) | null = null;
  $effect(() => {
    unregister = registerClassicDraftNavigationGuard(
      () => classicDraftVisibleToGuard(draft, sandboxPreset),
      (target) => {
        guardTarget = target;
        guardOpen = true;
      },
    );
    return () => {
      unregister?.();
      unregister = null;
    };
  });
  let cancelDataLoad: (() => void) | null = null;
  function loadClassicData() {
    manifestError = null;
    indexError = null;
    draftError = null;
    manifest = null;
    index = null;
    draft = null;
    draftLoaded = false;
    cancelDataLoad?.();
    const cancelManifestIndex = loadManifestAndIndex({
      onManifest: (loaded) => {
        manifest = loaded;
      },
      onIndex: (loaded) => {
        index = loaded;
      },
      onManifestError: (message) => {
        manifestError = message;
      },
      onIndexError: (message) => {
        indexError = message;
      },
    });
    let cancelled = false;
    loadClassicDraftState().then(
      (saved) => {
        if (cancelled) return;
        draft = saved;
        draftLoaded = true;
      },
      (error: unknown) => {
        if (cancelled) return;
        draftError = errorMessageOf(error);
        draftLoaded = true;
      },
    );
    cancelDataLoad = () => {
      cancelled = true;
      cancelManifestIndex();
    };
    return () => {
      cancelDataLoad?.();
      cancelDataLoad = null;
    };
  }
  $effect(() => loadClassicData());
  function retryClassicData() {
    clearDataLoaderCaches();
    loadClassicData();
  }
  const catalog = $derived.by(() => (manifest && index ? buildClassicCatalog(manifest, index) : []));
  const presentation = $derived(presentationForVariant(draft?.variant ?? 'ratings'));
  // $state+$effect, not $derived: prerender must never touch url.searchParams, and initial render stays non-sandbox.
  // eslint-disable-next-line svelte/prefer-writable-derived -- prerender-safe client-only preset
  let sandboxPreset = $state(false);
  $effect(() => {
    sandboxPreset = page.url.searchParams.get('variant') === 'sandbox';
  });
  // Remember the last format played so its card is marked on return.
  let lastFormat = $state<string | null>(null);
  $effect(() => {
    try {
      lastFormat = localStorage.getItem('hoop-rush.classic.last-format');
    } catch {
      lastFormat = null;
    }
  });
  function rememberFormat(format: string): void {
    lastFormat = format;
    try {
      localStorage.setItem('hoop-rush.classic.last-format', format);
    } catch {
      // Best-effort only.
    }
  }
  function chooseSandboxFormat() {
    rememberFormat('sandbox');
    void goto(resolve('/classic?variant=sandbox'), { replaceState: true });
  }
  function showClassicFormats() {
    void goto(resolve('/classic'), { replaceState: true });
  }
  const roll = $derived(draft?.roll ?? null);

  const rollFranchise = $derived(roll ? (manifest?.modernFranchiseSlots.find((e) => e.franchiseId === roll.franchiseId) ?? null) : null);

  const rollEra = $derived(roll ? (manifest?.eras.find((e) => e.eraId === roll.eraId) ?? null) : null);

  const rollIdentity = $derived(manifest && roll ? resolveEraTeamIdentity(manifest, roll.franchiseId, roll.eraId) : null);

  const rollRows = $derived(index && roll ? classicPoolRows(index, roll, presentation) : []);
  const poolHeading = $derived(
    roll && rollFranchise && rollEra && rollIdentity
      ? `${rollIdentity.abbreviationLabel ?? franchiseAbbreviation(rollFranchise.franchiseId)} · ${rollEra.label}`
      : 'Draft pool',
  );
  const countLabel = $derived(`${rollRows.length} players · ${poolSortLabel(presentation)}`);

  const reelAnnouncement = $derived(
    roll
      ? `Round ${draft!.round} of 5 · ${rollIdentity?.displayLabel ?? rollFranchise?.displayName ?? roll.franchiseId} · ${rollEra?.label ?? roll.eraId}`
      : '',
  );

  const rowByPickKey = $derived(
    index ? new Map(index.players.map((p) => [`${p.playerId}|${p.franchiseId}|${p.eraId}`, p] as const)) : null,
  );
  function rowForPick(pick: ClassicPick): IndexRow | null {
    return rowByPickKey?.get(`${pick.playerId}|${pick.franchiseId}|${pick.eraId}`) ?? null;
  }
  const slots = $derived.by((): (IndexRow | null)[] => {
    const rows: (IndexRow | null)[] = [null, null, null, null, null];
    if (!draft) return rows;
    for (const pick of draft.picks) {
      rows[pick.slotIndex] = rowForPick(pick);
    }
    return rows;
  });
  const lineup = useDraftLineupRefs(
    () => slots,
    () => manifest,
  );
  $effect(() => {
    const m = manifest;
    const currentRoll = roll;
    if (!m || !currentRoll || presentation !== 'ratings') {
      poolDetails = [];
      fitContext = null;
      return;
    }
    const poolKey = `${currentRoll.franchiseId}/${currentRoll.eraId}`;
    let cancelled = false;
    resolveDraftPoolDetails(m, currentRoll.franchiseId, currentRoll.eraId).then(
      (players) => {
        if (cancelled || `${roll?.franchiseId}/${roll?.eraId}` !== poolKey) return;
        poolDetails = players;
      },
      () => {
        if (!cancelled) poolDetails = [];
      },
    );
    loadDraftFitContext(m, currentRoll.eraId).then(
      (context) => {
        if (cancelled || `${roll?.franchiseId}/${roll?.eraId}` !== poolKey) return;
        fitContext = context;
      },
      () => {
        if (!cancelled) fitContext = null;
      },
    );
    return () => {
      cancelled = true;
    };
  });
  const fitReport = $derived.by(() => {
    if (presentation !== 'ratings' || draft?.status !== 'drafting') return null;
    const context = fitContext;
    if (!context || poolDetails.length === 0 || lineup.players.length === 0) return null;
    try {
      return scoreDraftPoolMemo({ pool: poolDetails, locked: lineup.players, lockedSlots: lockedDraftSlots(slots), context });
    } catch {
      return null;
    }
  });
  const fitByRow = $derived(fitRowsByPoolRow(fitReport, poolDetails));
  const pickedCount = $derived(slots.filter((player) => player !== null).length);
  const franchiseRerollAvailable = $derived(
    draft && catalog.length > 0 ? classic.classicRerollAvailable(draft, 'franchise', catalog) : false,
  );
  const eraRerollAvailable = $derived(draft && catalog.length > 0 ? classic.classicRerollAvailable(draft, 'era', catalog) : false);
  async function persist(next: ClassicDraftState): Promise<ClassicDraftState> {
    await saveClassicDraftState(next);
    return next;
  }
  async function applyRoll(next: ClassicDraftState, axis: 'both' | 'franchise' | 'era') {
    const saved = await persist(next);
    if (!mounted) return;
    draft = saved;
    if (next.roll) {
      reelAxis = axis;
      spinKey += 1;
      launchError = null;
    }
  }
  function onReelSettled() {
    spinning = false;
  }
  async function startDraft(variant: Variant) {
    rememberFormat(variant);
    if (!manifest || !index) return;
    setupError = null;
    actionError = null;
    launchError = null;
    try {
      spinning = true;
      const next = classic.createClassicDraft(
        { draftId: randomUUID(), variant, seed: classicDraftSeed(), dataVersion: manifest.dataVersion, catalog },
        createEngineContext(),
      );
      const saved = await persist(next);
      if (!mounted) return;
      draft = saved;
      if (!mounted) return;
      reelAxis = 'both';
      spinKey += 1;
    } catch (error) {
      spinning = false;
      setupError = errorMessageOf(error);
    }
  }
  async function rerollFranchise() {
    if (!draft || catalog.length === 0 || spinning || starting) return;
    actionError = null;
    try {
      const next = classic.rerollClassicFranchise(draft, catalog, createEngineContext());
      spinning = true;
      await applyRoll(next, 'franchise');
    } catch (error) {
      spinning = false;
      actionError = errorMessageOf(error);
    }
  }
  async function rerollEra() {
    if (!draft || catalog.length === 0 || spinning || starting) return;
    actionError = null;
    try {
      const next = classic.rerollClassicEra(draft, catalog, createEngineContext());
      spinning = true;
      await applyRoll(next, 'era');
    } catch (error) {
      spinning = false;
      actionError = errorMessageOf(error);
    }
  }
  function pickSuggested(playerId: string) {
    if (spinning || starting) return;
    const row = rollRows.find((candidate) => candidate.playerId === playerId);
    if (row) picker.open(row);
  }
  async function placePlayer(player: IndexRow, slotIndex: number) {
    if (!draft || catalog.length === 0 || spinning || starting) return;
    actionError = null;
    try {
      const alreadyDrafted = draft.picks.some((p) => p.playerId === player.playerId);
      const next = alreadyDrafted
        ? classic.repositionClassicPlayer(draft, catalog, { playerId: player.playerId, slotIndex: slotIndex as SlotIndex })
        : classic.draftClassicPlayer(
            draft,
            catalog,
            { playerId: player.playerId, slotIndex: slotIndex as SlotIndex },
            createEngineContext(),
          );
      if (next.status === 'complete' && !alreadyDrafted) {
        starting = true;
        picker.close();
        const saved = await persist(next);
        if (!mounted) return;
        draft = saved;
        void launchRun(next);
      } else {
        spinning = true;
        picker.close();
        await applyRoll(next, 'both');
        if (!mounted) return;
      }
    } catch (error) {
      spinning = false;
      starting = false;
      actionError = errorMessageOf(error);
    }
  }
  async function launchRun(draftToRun: ClassicDraftState) {
    starting = true;
    launchError = null;
    try {
      await startClassicRun(draftToRun, runSeed ?? classicDraftSeed());
    } catch (error) {
      if (!mounted) return;
      launchError = errorMessageOf(error);
      starting = false;
    }
  }
  async function discardAndLeave() {
    const target = guardTarget;
    guardOpen = false;
    setClassicGuardBypass(true);
    await clearClassicDraftState();
    if (!mounted) return;
    const href = target ? `${target.pathname}${target.search}` : resolve('/');
    void goto(resolve(href as any));
  }
</script>

<svelte:head>
  <title>Quick Play | Hoop Rush</title>
</svelte:head>

<PageShell as="section" width="xl" padding="md">
  <PageHeader
    eyebrow="Quick Play"
    title={sandboxPreset ? 'Draft any five' : draft ? `Quick Play · ${variantLabel(draft.variant)}` : 'Pick a format, play 82'}
  >
    {#snippet actions()}
      <ActionLink href={resolve('/')} tone="ghost" size="sm">Back</ActionLink>
    {/snippet}
  </PageHeader>

  {#if manifestError}
    <div class="mt-8">
      <EmptyState kind="error" title="Data unavailable" message="Couldn't load data. Try again." retry={retryClassicData} />
    </div>
  {:else if !manifest}
    <div class="mt-8">
      <EmptyState kind="loading" title="Loading players…" message="Getting rosters ready." />
    </div>
  {:else}
    {#if indexError}
      <div class="mt-8">
        <EmptyState kind="error" title="Players unavailable" message="Couldn't load data. Try again." retry={retryClassicData} />
      </div>
    {:else if !index}
      <div class="mt-8">
        <EmptyState kind="loading" title="Loading players…" message="Getting rosters ready." />
      </div>
    {:else if sandboxPreset}
      <div class="mt-10 flex flex-col gap-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <p class="text-sm text-muted-foreground">
            <span class="font-semibold text-foreground">Sandbox free</span>
            — any five peak seasons. No rounds, no rerolls.
          </p>
          <Button tone="ghost" size="sm" class="text-sm text-primary hover:underline" onclick={showClassicFormats}>
            All Quick Play formats
          </Button>
        </div>
        <QuickPlaySandbox {manifest} {index} />
      </div>
    {:else if draftError}
      <div class="mt-8">
        <EmptyState kind="error" title="Draft unavailable" message={draftError} retry={retryClassicData} />
      </div>
    {:else if !draftLoaded}
      <div class="mt-8">
        <EmptyState kind="loading" title="Loading draft…" message="Picking up your picks." />
      </div>
    {:else if !draft}
      <div class="mt-10 flex flex-col gap-6 pb-10">
        <div>
          <span class="text-label text-muted-foreground"> Choose a format </span>
        </div>
        <div class="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          <Button
            variant="surface"
            onclick={() => startDraft('ratings')}
            class="group flex h-full min-h-44 flex-col border-t-2 border-primary bg-card px-5 py-6 text-left transition-colors hover:bg-surface-2 sm:p-7"
          >
            <h3 class="font-display text-4xl font-extrabold tracking-tight uppercase">Ratings</h3>
            <p class="mt-3 flex-1 text-sm leading-relaxed text-muted-foreground">
              Every rating on the card. Chase the highest-overall five.
            </p>
            <span
              class="mt-4 block rounded-lg border border-line-soft bg-surface-1 px-3 py-2 font-mono text-[11px] tabular-nums text-muted-foreground"
            >
              Sample card · <strong class="text-foreground">97 OVR</strong> · 30.1 PTS · ratings shown
            </span>
            {#if lastFormat === 'ratings'}
              <span class="mt-2 inline-flex w-fit rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground">
                Last played
              </span>
            {/if}
            <span class="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-primary">
              Start Ratings draft
              <span aria-hidden="true" class="transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"> → </span>
            </span>
          </Button>
          <Button
            variant="surface"
            onclick={() => startDraft('ball-knowledge')}
            class="group flex h-full min-h-44 flex-col border-t-2 border-primary bg-card px-5 py-6 text-left transition-colors hover:bg-surface-2 sm:p-7"
          >
            <h3 class="font-display text-4xl font-extrabold tracking-tight uppercase">Ball Knowledge</h3>
            <p class="mt-3 flex-1 text-sm leading-relaxed text-muted-foreground">Ratings hidden. Draft on memory.</p>
            <span
              class="mt-4 block rounded-lg border border-line-soft bg-surface-1 px-3 py-2 font-mono text-[11px] tabular-nums text-muted-foreground"
            >
              Sample card · <strong class="text-foreground">OVR ?</strong> · 30.1 PTS · name + counting stats only
            </span>
            {#if lastFormat === 'ball-knowledge'}
              <span class="mt-2 inline-flex w-fit rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground">
                Last played
              </span>
            {/if}
            <span class="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-primary">
              Start Ball Knowledge draft
              <span aria-hidden="true" class="transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"> → </span>
            </span>
          </Button>
          <Button
            variant="surface"
            onclick={chooseSandboxFormat}
            class="group flex h-full min-h-44 flex-col border-t-2 border-primary bg-card px-5 py-6 text-left transition-colors hover:bg-surface-2 sm:p-7"
          >
            <h3 class="font-display text-4xl font-extrabold tracking-tight uppercase">Sandbox Free</h3>
            <p class="mt-3 flex-1 text-sm leading-relaxed text-muted-foreground">
              Any five peak seasons. No rounds, no rerolls — you choose every slot.
            </p>
            <span
              class="mt-4 block rounded-lg border border-line-soft bg-surface-1 px-3 py-2 font-mono text-[11px] tabular-nums text-muted-foreground"
            >
              Sample build · <strong class="text-foreground">PG + SG + SF + PF + C</strong> · you fill every slot
            </span>
            {#if lastFormat === 'sandbox'}
              <span class="mt-2 inline-flex w-fit rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground">
                Last played
              </span>
            {/if}
            <span class="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-primary">
              Start Sandbox free draft
              <span aria-hidden="true" class="transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"> → </span>
            </span>
          </Button>
        </div>
        {#if setupError}
          <p class="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
            {setupError}
          </p>
        {/if}
      </div>
    {:else}
      <div class="mt-10 flex flex-col gap-6 pb-[calc(var(--bottom-chrome-height,0px)+1rem)] sm:pb-4">
        {#if draft.status === 'drafting' && roll}
          {#if rollFranchise && rollEra}
            <DraftRoundCard
              label={`Round ${draft.round} of 5`}
              round={draft.round}
              ariaLabel={`Round ${draft.round} of 5 · ${rollIdentity?.displayLabel ?? rollFranchise.displayName} · ${rollEra.label}`}
              {manifest}
              franchiseId={roll.franchiseId}
              teamExternalId={rollFranchise.teamExternalId}
              logoCandidates={rollIdentity?.logoCandidates ?? []}
              franchiseAbbreviation={rollIdentity?.abbreviationLabel ?? franchiseAbbreviation(roll.franchiseId)}
              franchiseDisplayName={rollIdentity?.displayLabel ?? rollFranchise.displayName}
              eraLabel={rollEra.label}
              {franchiseRerollAvailable}
              franchiseRerollSpent={draft.rerolls.franchiseSpent}
              {eraRerollAvailable}
              eraRerollSpent={draft.rerolls.eraSpent}
              controlsDisabled={spinning || starting}
              onRerollFranchise={rerollFranchise}
              onRerollEra={rerollEra}
            />
          {/if}
          <ClassicRollReel
            {manifest}
            franchiseId={roll.franchiseId}
            eraId={roll.eraId}
            franchiseOptions={manifest.modernFranchiseSlots.map((f) => f.franchiseId)}
            eraOptions={manifest.eras.map((e) => e.eraId)}
            axis={reelAxis}
            {spinKey}
            announceText={reelAnnouncement}
            roundLabel={`Round ${draft.round} of 5`}
            onSettled={onReelSettled}
          />
        {/if}

        {#if draft.status === 'drafting' && roll && !starting}
          <DraftPoolBrowser
            heading={poolHeading}
            rows={rollRows}
            {slots}
            {countLabel}
            {manifest}
            {presentation}
            filtersEditable={true}
            allowDisplacement
            {fitByRow}
            error={actionError}
            emptyMessage="No players in this pool."
            onpick={(player) => picker.open(player)}
          />
        {:else if draft.status === 'complete'}
          {@const completeDraft = draft}

          {#if launchError}
            <div class="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
              <p class="font-semibold">The season could not start</p>
              <p class="mt-1 text-muted-foreground">{launchError}</p>
            </div>
          {/if}
          {#if actionError}
            <p class="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              {actionError}
            </p>
          {/if}
          <div class="border-t-2 border-primary bg-card">
            <div class="px-3 py-3 sm:px-4">
              <h3 class="font-display text-lg font-extrabold tracking-tight uppercase">Your five</h3>
            </div>
            <ul class="flex flex-col divide-y divide-border/60">
              {#each draft.picks as pick (pick.round)}
                {@const row = rowForPick(pick)}
                <li class="flex items-start gap-3 px-3 py-3 sm:px-4">
                  <span class="mt-1 w-14 shrink-0 font-mono text-[11px] font-bold tracking-[0.14em] text-muted-foreground uppercase">
                    Round {pick.round}
                  </span>
                  {#if row}
                    <PlayerPortrait player={row} {manifest} size="sm" fallbackInitials={row.firstName[0]! + row.lastName[0]!} />

                    <span class="min-w-0 flex-1">
                      <span class="block truncate text-sm font-bold">{row.displayName}</span>
                      <span class="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground">
                        {row.seasonKey} · {formatPositions(row.positionsPlayable)} · {resolveEraTeamIdentity(
                          manifest!,
                          row.franchiseId,
                          row.eraId,
                        ).abbreviationLabel ?? franchiseAbbreviation(row.franchiseId)}
                      </span>
                    </span>
                  {:else}
                    <span class="min-w-0 flex-1 truncate text-sm font-bold">
                      {pick.playerId}
                    </span>
                  {/if}
                </li>
              {/each}
            </ul>
          </div>
          <div class="flex flex-col gap-3">
            <Button
              tone="primary"
              onclick={() => launchRun(completeDraft)}
              disabled={starting}
              class="min-h-12 w-full px-5 py-3 font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {starting ? 'Starting…' : launchError ? 'Try again' : 'Start season'}
            </Button>
          </div>
        {/if}

        <LineupCourt
          {slots}
          {manifest}
          ready={draft.status === 'complete'}
          allowRemove={false}
          onmove={(player) => picker.open(player)}
          onremove={() => undefined}
        />
        <DraftValuePanel
          players={lineup.players}
          {presentation}
          poolScores={fitReport?.scores ?? null}
          missingNeeds={fitReport?.missingNeeds ?? []}
          refinedCount={fitReport?.refinedCount ?? 0}
          onSuggestionPick={pickSuggested}
        />

        <LineupSummaryNav {slots} {pickedCount} />
      </div>
    {/if}
  {/if}

  <DraftSlotPickerHost
    player={picker.player}
    {slots}
    manifest={manifest!}
    {presentation}
    onplace={placePlayer}
    onclose={() => picker.close()}
  />

  <ConfirmDialog
    open={guardOpen}
    onOpenChange={(open) => {
      if (!open) guardOpen = false;
    }}
    title="Leave the draft?"
    description="Leaving now discards this draft and its rerolls."
    confirmLabel="Leave and discard"
    cancelLabel="Stay"
    tone="primary"
    onConfirm={discardAndLeave}
  />
</PageShell>
