<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import { ArrowRight } from '@lucide/svelte';
  import type {
    HoopRushManifest,
    PeakPlayerSeason,
    PlayersIndex,
    PlayersIndexEntry,
    Seed,
  } from '@hoop-rush/data-contracts';
  import {
    franchiseAbbreviation,
    resolveEraTeamIdentity,
    LINEUP_STRUCTURE,
  } from '@hoop-rush/data-contracts';
  import { validateLineup } from '@hoop-rush/engine';
  import { errorMessageOf } from '#lib/errors.js';
  import { getPool } from '#lib/data.js';
  import { resolvePlayerRefs } from '#lib/player-refs.js';
  import { generateSeed, parseQuickPlayUrl } from '#lib/quick-play-url.js';
  import { startSandboxRun } from './start-challenge-run.js';
  import { leaguePrecompute } from './league-precompute.js';
  import { sortDraftRows } from '#lib/draft-presentation.js';
  import {
    heuristicDraftPoolReport,
    fitRowsByPoolRow,
    lockedDraftSlots,
    loadDraftFitContext,
    nextPageWindow,
    poolRowKey,
    scoreDraftPoolMemo,
    type DraftFitContext,
    type DraftFitScore,
    type DraftFitNeed,
    type DraftFitRow,
  } from '#lib/draft-fit.js';
  import RosterFilters from '#lib/components/RosterFilters.svelte';
  import LineupCourt from '#lib/components/LineupCourt.svelte';
  import LineupSummaryNav from '#lib/components/LineupSummaryNav.svelte';
  import DraftValuePanel from '#lib/components/DraftValuePanel.svelte';
  import DraftPoolBrowser from '#lib/components/draft/DraftPoolBrowser.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import { DraftSlotPickerState, useDraftLineupRefs } from '#lib/draft-setup.svelte.js';
  import DraftSlotPickerHost from '#lib/components/draft/DraftSlotPickerHost.svelte';
  import { planPlayerMove } from '#lib/draft-slots.js';
  type IndexRow = PlayersIndexEntry;
  type SlotRef = {
    playerId: string;
    franchiseId: string;
    eraId: string;
  };
  let {
    manifest,
    index,
  }: {
    manifest: HoopRushManifest;
    index: PlayersIndex;
  } = $props();
  let runError: string | null = $state(null);
  let preloadError: string | null = $state(null);
  let starting = $state(false);
  let mounted = true;
  $effect(() => {
    mounted = true;
    return () => {
      mounted = false;
    };
  });
  let slots = $state<(IndexRow | null)[]>([null, null, null, null, null]);
  let runSeed = $state<Seed | null>(null);
  $effect(() => {
    if (runSeed !== null) return;
    const seed = generateSeed();
    runSeed = seed;
    leaguePrecompute.prime(seed);
  });
  let sandboxFitContext = $state.raw<DraftFitContext | null>(null);
  let pageDots = $state.raw<ReadonlyMap<string, DraftFitRow> | null>(null);
  let pageScores = $state.raw<DraftFitScore[] | null>(null);
  let pageRefinedCount = $state(0);
  let pageNeeds = $state.raw<DraftFitNeed[]>([]);
  const detailCache = new Map<string, PeakPlayerSeason>();
  let lastVisible: IndexRow[] = [];
  let lastVisibleKey = '';
  let pageScoreGen = 0;
  const picker = new DraftSlotPickerState(() => mounted);
  let franchiseFilter = $state('');
  let eraFilter = $state('');
  const lineup = useDraftLineupRefs(
    () => slots,
    () => manifest,
  );
  $effect(() => {
    const m = manifest;
    const eraId = eraFilter;
    if (!m || eraId === '') {
      sandboxFitContext = null;
      return;
    }
    let cancelled = false;
    loadDraftFitContext(m, eraId).then(
      (context) => {
        if (!cancelled) {
          sandboxFitContext = context;
          preloadError = null;
        }
      },
      () => {
        if (!cancelled) {
          sandboxFitContext = null;
          // Fit hints degrade to heuristics on failure; say so instead of
          // silently dropping the refined dots.
          preloadError =
            'Draft fit hints could not be preloaded for this era — fit dots and needs are limited.';
        }
      },
    );
    return () => {
      cancelled = true;
    };
  });
  async function ensureDetails(rows: readonly IndexRow[]): Promise<void> {
    const m = manifest;
    if (!m) return;
    const missing = rows.filter((row) => !detailCache.has(poolRowKey(row)));
    if (missing.length === 0) return;
    try {
      const resolved = await resolvePlayerRefs(
        missing.map((row) => ({
          playerId: row.playerId,
          franchiseId: row.franchiseId,
          eraId: row.eraId,
        })),
        m,
      );
      resolved.forEach((player, offset) => {
        const row = missing[offset];
        if (row) detailCache.set(poolRowKey(row), player);
      });
      if (mounted) preloadError = null;
    } catch {
      // A failed detail preload only costs fit hints; keep browsing usable
      // but tell the player the hints may be stale/missing.
      if (mounted) {
        preloadError =
          'Player details could not be preloaded — fit hints may be missing. They retry as you browse.';
      }
      return;
    }
  }
  function detailsFor(rows: readonly IndexRow[]): PeakPlayerSeason[] {
    const seen = new Set<string>();
    const details: PeakPlayerSeason[] = [];
    for (const row of rows) {
      if (seen.has(row.playerId)) continue;
      seen.add(row.playerId);
      const detail = detailCache.get(poolRowKey(row));
      if (detail) details.push(detail);
    }
    return details;
  }
  async function refreshPageFit(): Promise<void> {
    const gen = ++pageScoreGen;
    if (lastVisible.length === 0) {
      pageScores = null;
      pageRefinedCount = 0;
      return;
    }
    await ensureDetails(lastVisible);
    if (gen !== pageScoreGen || !mounted) return;
    const details = detailsFor(lastVisible);
    if (details.length === 0) return;
    try {
      const context =
        sandboxFitContext !== null &&
        details.every((player) => player.eraId === sandboxFitContext?.eraProfile.eraId)
          ? sandboxFitContext
          : null;
      const fit = { pool: details, locked: lineup.players, lockedSlots: lockedDraftSlots(slots) };
      const report =
        context === null ? heuristicDraftPoolReport(fit) : scoreDraftPoolMemo({ ...fit, context });
      if (gen !== pageScoreGen || !mounted) return;
      pageDots = fitRowsByPoolRow(report, details);
      pageScores = report.scores;
      pageRefinedCount = report.refinedCount;
      pageNeeds = report.missingNeeds;
    } catch {
      if (gen === pageScoreGen && mounted) {
        pageDots = null;
        pageScores = null;
        pageRefinedCount = 0;
        pageNeeds = [];
        preloadError =
          'Player details could not be preloaded — fit hints may be missing. They retry as you browse.';
      }
    }
  }
  function handleVisiblePage(rows: IndexRow[]) {
    const key = rows.map((row) => poolRowKey(row)).join(',');
    if (key === lastVisibleKey) return;
    lastVisibleKey = key;
    lastVisible = rows;
    pageDots = null;
    pageScores = null;
    pageRefinedCount = 0;
    pageNeeds = [];
    void refreshPageFit();
    const upcoming = nextPageWindow(sortedRows, rows);
    if (upcoming.length > 0) {
      void ensureDetails(upcoming).catch(() => {
        if (mounted) {
          preloadError =
            'Player details could not be preloaded — fit hints may be missing. They retry as you browse.';
        }
      });
    }
  }
  $effect(() => {
    void lineup.players;
    void sandboxFitContext;
    void manifest;
    void eraFilter;
    if (lastVisible.length === 0) return;
    void refreshPageFit();
  });
  let restoredFromUrl = false;
  $effect(() => {
    if (restoredFromUrl) return;
    if (slots.some((p) => p !== null)) {
      restoredFromUrl = true;
      return;
    }
    if (typeof window === 'undefined') return;
    const result = parseQuickPlayUrl(new URL(window.location.href), manifest, index);
    if (!result.ok || !result.state) return;
    restoredFromUrl = true;
    const rows = result.state.slots.map((sel) =>
      index.players.find(
        (p) =>
          p.playerId === sel.playerId && p.franchiseId === sel.franchiseId && p.eraId === sel.eraId,
      ),
    );
    if (rows.some((row) => row === undefined)) return;
    const filled = rows.filter((row): row is IndexRow => row !== undefined);
    resolveRefsToPlayers(result.state.slots).then(
      () => {
        if (!mounted) return;
        slots = slots.map((current, i) => current ?? filled[i] ?? null);
        picker.player = null;
      },
      () => {
        if (mounted) {
          preloadError =
            'The lineup in this link could not be restored — pick your five to start fresh.';
        }
      },
    );
  });
  const franchise = $derived(
    manifest?.modernFranchiseSlots.find((e) => e.franchiseId === franchiseFilter) ?? null,
  );
  const era = $derived(manifest?.eras.find((e) => e.eraId === eraFilter) ?? null);
  const eraIdentity = $derived(
    manifest && franchise && era
      ? resolveEraTeamIdentity(manifest, franchise.franchiseId, era.eraId)
      : null,
  );
  const poolRows = $derived.by(() => {
    let list = index?.players ?? [];
    if (franchiseFilter) list = list.filter((p) => p.franchiseId === franchiseFilter);
    if (eraFilter) list = list.filter((p) => p.eraId === eraFilter);
    return list;
  });
  const sortedRows = $derived(sortDraftRows(poolRows, 'sandbox'));
  const poolHeading = $derived(
    franchise && era && eraIdentity
      ? `${eraIdentity.abbreviationLabel ?? franchiseAbbreviation(franchise.franchiseId)} · ${era.label}`
      : franchise
        ? franchiseAbbreviation(franchise.franchiseId)
        : era
          ? era.label
          : 'All players',
  );
  const countLabel = $derived(`${poolRows.length} players`);
  function selectFranchise(id: string) {
    franchiseFilter = id;
  }
  function selectEra(id: string) {
    eraFilter = id;
  }
  function placePlayer(subject: IndexRow, slotIndex: number) {
    const plan = planPlayerMove(slots, subject, slotIndex);
    if (plan === null) return;
    const rowsById = new Map(
      slots
        .filter((player): player is IndexRow => player !== null)
        .concat(subject)
        .map((player) => [player.playerId, player]),
    );
    const next: (IndexRow | null)[] = [null, null, null, null, null];
    for (const placement of plan.placements) {
      const player = rowsById.get(placement.playerId);
      if (!player) return;
      next[placement.slotIndex] = player;
    }
    slots = next;
    if (manifest) {
      const entry = manifest.pools.find(
        (p) => p.franchiseId === subject.franchiseId && p.eraId === subject.eraId,
      );
      if (entry) {
        void getPool(entry).catch(() => {
          if (mounted) {
            preloadError =
              'That pool could not be preloaded — details for its players retry as you browse.';
          }
        });
      }
    }
    picker.close();
  }
  function pickSuggested(playerId: string) {
    if (starting) return;
    const row = lastVisible.find((candidate) => candidate.playerId === playerId);
    if (row) picker.open(row);
  }
  function removePlayer(slotIndex: number) {
    slots[slotIndex] = null;
    queueMicrotask(() => document.getElementById(`court-slot-${String(slotIndex)}`)?.focus());
  }
  const pickedCount = $derived(slots.filter((p) => p !== null).length);
  const lineupIsLegal = $derived.by(() => {
    if (slots.some((p) => p === null)) return false;
    return validateLineup({
      structure: [...LINEUP_STRUCTURE],
      assignments: slots.map((player, slotIndex) => ({
        slotIndex: slotIndex as 0 | 1 | 2 | 3 | 4,
        playerId: player!.playerId,
        positions: player!.positionsPlayable,
      })),
    }).ok;
  });
  const ready = $derived(lineupIsLegal && manifest !== null && index !== null);
  async function resolveRefsToPlayers(refs: SlotRef[]): Promise<PeakPlayerSeason[]> {
    const m = manifest;
    if (!m) throw new Error('The manifest is unavailable.');
    return resolvePlayerRefs(refs, m);
  }
  async function play82() {
    if (!ready || !index || !manifest) return;
    starting = true;
    runError = null;
    try {
      const picked = slots.filter((p): p is IndexRow => p !== null);
      const refs = picked.map((p) => ({
        playerId: p.playerId,
        franchiseId: p.franchiseId,
        eraId: p.eraId,
      }));
      const resolved = await resolveRefsToPlayers(refs);
      if (!mounted) return;
      await startSandboxRun(resolved, runSeed ?? generateSeed());
      if (!mounted) return;
      starting = false;
    } catch (e) {
      if (!mounted) return;
      runError = errorMessageOf(e);
      starting = false;
    }
  }
</script>

<div class="flex flex-col gap-6 pb-[calc(var(--bottom-chrome-height,0px)+1rem)] sm:pb-4">
  <div class="border-t-2 border-primary bg-card px-3 py-4 sm:px-4">
    <RosterFilters
      {manifest}
      franchiseId={franchiseFilter}
      eraId={eraFilter}
      idPrefix="sandbox"
      franchiseLabel="Team"
      franchisePlaceholder="Any team…"
      anyFranchiseLabel="Any team"
      compact
      onSelectFranchise={selectFranchise}
      onSelectEra={selectEra}
    />
  </div>

  {#if preloadError !== null}
    <Alert tone="warning" title="Some draft details could not be preloaded">
      {preloadError}
    </Alert>
  {/if}

  <DraftPoolBrowser
    heading={poolHeading}
    rows={sortedRows}
    {slots}
    {countLabel}
    {manifest}
    presentation="sandbox"
    filtersEditable
    fitByRow={pageDots}
    error={null}
    emptyMessage="No players match."
    onpick={(player) => picker.open(player)}
    onvisible={handleVisiblePage}
  />

  {#if runError}
    <EmptyState
      kind="error"
      title="Run could not start"
      message={runError}
      retry={play82}
      retryLabel="Try again"
    />
  {/if}

  <LineupCourt
    {slots}
    {manifest}
    ready={lineupIsLegal}
    onmove={(player) => picker.open(player)}
    onremove={removePlayer}
  />
  <DraftValuePanel
    players={lineup.players}
    presentation="sandbox"
    poolScores={pageScores}
    missingNeeds={pageNeeds}
    refinedCount={pageRefinedCount}
    onSuggestionPick={pickSuggested}
  />
  {#if ready}
    <div class="flex flex-col gap-3">
      <Button tone="primary" class="min-h-12 w-full" onclick={play82} disabled={starting}>
        {starting ? 'Starting…' : 'Play 82 games'}
        <ArrowRight class="h-4 w-4" />
      </Button>
    </div>
  {/if}
</div>

<LineupSummaryNav {slots} {pickedCount} />

<DraftSlotPickerHost
  player={picker.player}
  {slots}
  {manifest}
  presentation="sandbox"
  onplace={placePlayer}
  onclose={() => picker.close()}
/>
