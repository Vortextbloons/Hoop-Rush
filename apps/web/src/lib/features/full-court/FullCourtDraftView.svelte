<script lang="ts">
  import type {
    CapRushSourcePlayer,
    FullCourtCampFocus,
    FullCourtDraftState,
    FullCourtReportKind,
    Position,
  } from '@hoop-rush/data-contracts';
  import {
    FULL_COURT_MIN_ROSTER_SIZE,
    POSITIONS,
    franchiseAbbreviation,
    fullCourtRosterLimit,
  } from '@hoop-rush/data-contracts';
  import { fullCourtSalaryDollarsOf, type FullCourtCatalogIndex } from '@hoop-rush/engine';
  import { onMount, untrack } from 'svelte';
  import { Dialog } from 'bits-ui';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { trackBottomChrome } from '#lib/actions/bottom-chrome.js';
  import PlayerProfileDialog from '#lib/components/PlayerProfileDialog.svelte';
  import type { ProfileTab } from '#lib/components/PlayerProfileSheet.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import { teamLabelFor } from '#lib/branding.js';
  import { buildSourcePlayerProfile } from '#lib/players/source-player-profile.js';
  import { formatMillions } from '#lib/format.js';
  import { loadFullCourtArt, type FullCourtArt } from './full-court-art.js';
  import {
    FULL_COURT_CATALOG_PAGE_SIZE,
    fullCourtCatalogPage,
    fullCourtCatalogRowForPlayer,
    fullCourtDraftSummary,
    fullCourtProfileReferences,
    fullCourtVariantLabel,
    type FullCourtCatalogRow,
    type FullCourtCatalogSort,
  } from './full-court-draft-presentation.js';
  import FullCourtAbandonRun from './FullCourtAbandonRun.svelte';
  import FullCourtDraftBudgetPanel from './FullCourtDraftBudgetPanel.svelte';
  import FullCourtDraftPoolPanel from './FullCourtDraftPoolPanel.svelte';
  import FullCourtDraftRailPanel from './FullCourtDraftRailPanel.svelte';

  let {
    draft,
    index,
    busy,
    onPick,
    onRemove,
    onFinish,
    onAbandon,
    onPurchasePerk = () => undefined,
    onRerollPerks = () => undefined,
    onRerollDraftOffer = () => undefined,
  }: {
    draft: FullCourtDraftState;
    index: FullCourtCatalogIndex;
    busy: boolean;
    onPick: (versionId: string) => void;
    onRemove: (versionId: string) => void;
    onFinish: () => void;
    onAbandon?: () => void;
    onPurchasePerk?: (kind: FullCourtReportKind, focus?: FullCourtCampFocus) => void;
    onRerollPerks?: () => void;
    onRerollDraftOffer?: () => void;
  } = $props();

  const isSandbox = $derived(draft.variant === 'sandbox');
  const maxRosterSize = $derived(fullCourtRosterLimit(draft.variant));
  const ROSTER_TICKS = $derived(Array.from({ length: maxRosterSize }, (_, slot) => slot));

  let art = $state.raw<FullCourtArt | null>(null);
  let search = $state('');
  let position = $state<Position | null>(null);
  let sort = $state<FullCourtCatalogSort>('default');
  let signableOnly = $state(false);
  let pageIndex = $state(0);
  let selectedVersionId = $state<string | null>(null);
  let inspectorPanel = $state<HTMLDivElement>();
  let mobileInspectorPanel = $state<HTMLDivElement>();
  let mobileInspectorOpen = $state(false);
  let profileVersionId = $state<string | null>(null);
  let profileTab = $state<ProfileTab>('details');
  let previousPickCount = untrack(() => draft.picks.length);

  function isNarrowViewport(): boolean {
    return !window.matchMedia('(min-width: 64rem)').matches;
  }

  function scrollToPool(): void {
    document.getElementById('draft-pool')?.scrollIntoView({ block: 'start' });
  }

  function scrollToSelectedCard(): void {
    const selected = document.querySelector<HTMLElement>(
      '#draft-pool article button[aria-pressed="true"]',
    );
    (selected ?? document.getElementById('draft-pool'))?.scrollIntoView({ block: 'center' });
  }

  $effect(() => {
    const count = draft.picks.length;
    if (count > previousPickCount && isNarrowViewport()) scrollToPool();
    previousPickCount = count;
  });

  $effect(() => {
    if (profileVersionId === null) profileTab = 'details';
  });

  onMount(() => {
    let mounted = true;
    void loadFullCourtArt()
      .then((loaded) => {
        if (mounted) art = loaded;
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  });

  const summary = $derived(fullCourtDraftSummary(draft, index));
  const roundOffer = $derived(draft.offer ?? null);
  const catalogPage = $derived(
    roundOffer !== null
      ? { rows: [], total: 0 }
      : fullCourtCatalogPage(index, draft, {
          search,
          position,
          sort,
          signableOnly,
          limit: FULL_COURT_CATALOG_PAGE_SIZE,
          offset: pageIndex * FULL_COURT_CATALOG_PAGE_SIZE,
        }),
  );
  const candidateRows = $derived(
    roundOffer === null
      ? catalogPage.rows.map((row) => ({ row, bucket: undefined }))
      : roundOffer.cards.map(({ player, bucket }) => ({
          row: fullCourtCatalogRowForPlayer(index, draft, player),
          bucket,
        })),
  );
  const DRAFT_POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  const positionCounts = $derived(
    DRAFT_POSITIONS.map((position) => ({
      position,
      count: draft.picks.filter((pick) => pick.player.positions.includes(position)).length,
    })),
  );
  const pageCount = $derived(
    Math.max(1, Math.ceil(catalogPage.total / FULL_COURT_CATALOG_PAGE_SIZE)),
  );
  const pageStart = $derived(
    catalogPage.total === 0 ? 0 : pageIndex * FULL_COURT_CATALOG_PAGE_SIZE + 1,
  );
  const pageEnd = $derived(pageIndex * FULL_COURT_CATALOG_PAGE_SIZE + catalogPage.rows.length);

  const scoutingOwned = $derived(
    (draft.reports ?? []).some((report) => report.kind === 'player-scouting'),
  );
  // Detail is withheld while the draft is live; the season player sheet keeps
  // the same scouting gate for the run.
  const draftScoutingLocked = $derived(draft.stage === 'drafting' && !scoutingOwned);
  const profileTabs = $derived<ProfileTab[]>(
    draftScoutingLocked ? ['details'] : ['details', 'tendencies', 'ratings'],
  );
  const selectedProfile = $derived.by(() => {
    if (profileVersionId === null) return null;
    const player = index.byVersionId.get(profileVersionId);
    if (player === undefined) return null;
    return {
      player,
      view: buildSourcePlayerProfile(player, teamLabel(player), fullCourtProfileReferences(index)),
      face: art?.faceFor(player) ?? null,
      salaryDollars: fullCourtSalaryDollarsOf(player),
      signed: draft.picks.some((pick) => pick.player.playerVersionId === player.playerVersionId),
    };
  });
  const inspectedRow = $derived(
    (
      candidateRows.find(({ row }) => row.player.playerVersionId === selectedVersionId) ??
      candidateRows[0]
    )?.row ?? null,
  );
  const inspectedProfile = $derived(
    !scoutingOwned || inspectedRow === null
      ? null
      : buildSourcePlayerProfile(
          inspectedRow.player,
          teamLabel(inspectedRow.player),
          fullCourtProfileReferences(index),
        ),
  );

  function updateSearch(value: string): void {
    search = value;
    pageIndex = 0;
  }

  function selectPosition(index: number | null): void {
    position = index === null ? null : (POSITIONS[index] ?? null);
    pageIndex = 0;
  }

  function updateSort(next: FullCourtCatalogSort): void {
    sort = next;
    pageIndex = 0;
  }

  function toggleSignableOnly(): void {
    signableOnly = !signableOnly;
    pageIndex = 0;
  }

  function previousPage(): void {
    pageIndex = Math.max(0, pageIndex - 1);
  }

  function nextPage(): void {
    pageIndex = Math.min(pageCount - 1, pageIndex + 1);
  }

  function selectPlayer(versionId: string): void {
    selectedVersionId = versionId;
    if (isNarrowViewport()) mobileInspectorOpen = true;
  }

  function closeMobileInspector(): void {
    mobileInspectorOpen = false;
    scrollToSelectedCard();
  }

  function teamLabel(player: CapRushSourcePlayer): string {
    return art === null
      ? franchiseAbbreviation(player.franchiseId)
      : teamLabelFor(art.manifest, player.franchiseId, player.eraId);
  }

  function openProfile(versionId: string, tab: ProfileTab = 'details'): void {
    profileVersionId = versionId;
    profileTab = tab;
  }
</script>

<PageShell
  width="full"
  padding="none"
  class="px-3 pt-4 pb-[calc(var(--bottom-chrome-height,0px)+1rem)] sm:px-6 lg:pb-10"
  aria-busy={busy ? 'true' : undefined}
>
  <header class="flex flex-wrap items-end justify-between gap-4">
    <div class="min-w-0">
      <p class="ui-label">
        {fullCourtVariantLabel(draft)} · {roundOffer !== null
          ? `Round ${String(roundOffer.round + 1)}`
          : 'Draft night'}
      </p>
      <h1
        class="font-display mt-2 text-3xl leading-[0.95] font-extrabold tracking-tight uppercase sm:text-4xl"
      >
        {#if roundOffer !== null}
          Pick your next player.
        {:else}
          Build your roster
        {/if}
      </h1>
      <p class="mt-1.5 max-w-2xl text-sm text-muted-foreground">
        {#if isSandbox}
          Sign 6–10 players from the full catalog. No salary cap; perks use a separate allowance.
        {:else if roundOffer !== null}
          Sign 6–12 players under the {formatMillions(draft.money.hardLimitDollars)} hard limit.
        {:else}
          Sign 6–12 up to the second apron.
        {/if}
      </p>
    </div>

    <div class="w-full max-w-56">
      <div class="flex items-baseline justify-between gap-3">
        <span class="ui-label text-muted-foreground">Roster</span>
        <span class="font-mono text-sm font-bold tabular-nums">
          {summary.rosterCount} / {maxRosterSize}
        </span>
      </div>
      <div
        class="mt-1.5 flex h-2.5 items-stretch gap-0.5"
        role="img"
        aria-label={`${String(summary.rosterCount)} of ${String(maxRosterSize)} roster places filled; six are needed to lock`}
      >
        {#each ROSTER_TICKS as tick (tick)}
          <span
            class="flex-1 rounded-[2px] {tick < summary.rosterCount
              ? 'bg-primary'
              : 'bg-surface-3'} {tick === FULL_COURT_MIN_ROSTER_SIZE - 1 ? 'mr-1.5' : ''}"
          ></span>
        {/each}
      </div>
      <dl class="mt-2 grid grid-cols-5 gap-1 text-center" aria-label="Roster position coverage">
        {#each positionCounts as { position, count } (position)}
          <div class="rounded-md bg-surface-2 py-1">
            <dt class="ui-micro">{position}</dt>
            <dd class="font-mono text-sm font-semibold tabular-nums">{count}</dd>
          </div>
        {/each}
      </dl>
      <p class="mt-1 text-xs text-muted-foreground">Players count at every listed position.</p>
      <p class="ui-micro mt-1.5">Six needed to lock</p>
    </div>
  </header>

  <div class="mt-4 space-y-3">
    <FullCourtDraftBudgetPanel {draft} {summary} {busy} {onPurchasePerk} {onRerollPerks} />

    <div
      class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(300px,370px)] xl:grid-cols-[minmax(0,1fr)_400px]"
    >
      <FullCourtDraftPoolPanel
        {draft}
        {roundOffer}
        {candidateRows}
        {inspectedRow}
        {art}
        {search}
        {position}
        {sort}
        {signableOnly}
        {catalogPage}
        {pageIndex}
        {pageCount}
        {pageStart}
        {pageEnd}
        {busy}
        onSearch={updateSearch}
        onPosition={selectPosition}
        onSort={updateSort}
        onToggleSignableOnly={toggleSignableOnly}
        onSelectPlayer={selectPlayer}
        onPreviousPage={previousPage}
        onNextPage={nextPage}
        {onRerollDraftOffer}
      />

      <div class="hidden lg:block">
        <FullCourtDraftRailPanel
          bind:inspectorPanel
          {draft}
          {summary}
          {maxRosterSize}
          {isSandbox}
          {inspectedRow}
          {inspectedProfile}
          {art}
          {busy}
          {scoutingOwned}
          {draftScoutingLocked}
          onPick={(versionId) => {
            mobileInspectorOpen = false;
            onPick(versionId);
          }}
          {onRemove}
          {onFinish}
          onOpenProfile={openProfile}
          onBackToPlayers={scrollToSelectedCard}
        />
      </div>
    </div>

    <div
      use:trackBottomChrome
      class="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-line-strong bg-card/95 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden"
    >
      <div class="min-w-0 flex-1">
        <p class="ui-micro">Budget · Roster</p>
        <p class="truncate font-display text-base font-extrabold tabular-nums">
          {formatMillions(summary.warChestDollars)} · {summary.rosterCount}/{maxRosterSize}
        </p>
      </div>
      <Button
        tone="primary"
        disabled={inspectedRow === null}
        onclick={() => (mobileInspectorOpen = true)}
      >
        Review pick
      </Button>
    </div>

    {#if onAbandon !== undefined}
      <div class="border-t border-line-soft pt-3">
        <FullCourtAbandonRun {busy} {onAbandon} />
      </div>
    {/if}
  </div>
</PageShell>

<DialogShell
  open={mobileInspectorOpen && inspectedRow !== null}
  onOpenChange={(open) => {
    mobileInspectorOpen = open;
  }}
  layout="sheet"
  size="md"
  grabHandle
  closeLabel="Close player inspector"
  contentClass="max-h-[85dvh] overflow-y-auto"
  headerClass="mb-3"
>
  {#snippet header()}
    <Dialog.Title class="font-display text-xl font-extrabold tracking-tight uppercase">
      {inspectedRow?.player.displayName ?? 'Player details'}
    </Dialog.Title>
  {/snippet}
  <FullCourtDraftRailPanel
    bind:inspectorPanel={mobileInspectorPanel}
    {draft}
    {summary}
    {maxRosterSize}
    {isSandbox}
    {inspectedRow}
    {inspectedProfile}
    {art}
    {busy}
    {scoutingOwned}
    {draftScoutingLocked}
    onPick={(versionId) => {
      mobileInspectorOpen = false;
      onPick(versionId);
    }}
    {onRemove}
    {onFinish}
    onOpenProfile={openProfile}
    onBackToPlayers={closeMobileInspector}
  />
</DialogShell>

{#if selectedProfile !== null}
  <!-- No apron tab: Cap Rush's apron view keys off its fixed cap constants, not this draft's pinned money. -->
  <PlayerProfileDialog
    profile={selectedProfile.view}
    face={selectedProfile.face}
    manifest={art?.manifest ?? null}
    money={{
      salaryLabel: formatMillions(selectedProfile.salaryDollars),
      statusLabel: selectedProfile.signed ? 'Signed' : 'Projected',
      note: null,
    }}
    tabs={profileTabs}
    bind:tab={profileTab}
    open
    onOpenChange={(open) => {
      if (!open) profileVersionId = null;
    }}
  />
{/if}
