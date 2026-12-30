<script lang="ts">
  import type {
    CapRushBucket,
    FullCourtDraftState,
    FullCourtRoundOffer,
    Position,
  } from '@hoop-rush/data-contracts';
  import { FULL_COURT_MAX_BOARD_REROLLS, POSITIONS } from '@hoop-rush/data-contracts';
  import { RefreshCw } from '@lucide/svelte';
  import DraftPoolFilters from '#lib/components/draft/DraftPoolFilters.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import type { FullCourtArt } from './full-court-art.js';
  import type {
    FullCourtCatalogPage,
    FullCourtCatalogRow,
    FullCourtCatalogSort,
  } from './full-court-draft-presentation.js';
  import FullCourtDraftCard from './FullCourtDraftCard.svelte';

  let {
    draft,
    roundOffer,
    candidateRows,
    inspectedRow,
    art,
    search,
    position,
    sort,
    signableOnly,
    catalogPage,
    pageIndex,
    pageCount,
    pageStart,
    pageEnd,
    busy,
    onSearch,
    onPosition,
    onSort,
    onToggleSignableOnly,
    onSelectPlayer,
    onPreviousPage,
    onNextPage,
    onRerollDraftOffer,
  }: {
    draft: FullCourtDraftState;
    roundOffer: FullCourtRoundOffer | null;
    candidateRows: readonly { row: FullCourtCatalogRow; bucket: CapRushBucket | undefined }[];
    inspectedRow: FullCourtCatalogRow | null;
    art: FullCourtArt | null;
    search: string;
    position: Position | null;
    sort: FullCourtCatalogSort;
    signableOnly: boolean;
    catalogPage: FullCourtCatalogPage;
    pageIndex: number;
    pageCount: number;
    pageStart: number;
    pageEnd: number;
    busy: boolean;
    onSearch: (value: string) => void;
    onPosition: (index: number | null) => void;
    onSort: (next: FullCourtCatalogSort) => void;
    onToggleSignableOnly: () => void;
    onSelectPlayer: (versionId: string) => void;
    onPreviousPage: () => void;
    onNextPage: () => void;
    onRerollDraftOffer: () => void;
  } = $props();

  const SORT_OPTIONS: readonly { value: FullCourtCatalogSort; label: string }[] = [
    { value: 'default', label: 'Pool' },
    { value: 'overall-desc', label: 'OVR' },
    { value: 'salary-asc', label: '$ Low' },
    { value: 'salary-desc', label: '$ High' },
  ];
  const catalogCountLabel = $derived.by(() => {
    const filtered = search.trim() !== '' || position !== null || signableOnly;
    const noun = catalogPage.total === 1 ? 'player' : 'players';
    return `${String(catalogPage.total)} ${filtered ? 'matching' : 'available'} ${noun}`;
  });
  const secondOpinionOwned = $derived(
    (draft.reports ?? []).some((report) => report.kind === 'second-opinion'),
  );
  const boardRerollsLeft = $derived(FULL_COURT_MAX_BOARD_REROLLS - (draft.boardRerollsUsed ?? 0));
</script>

<Panel
  as="section"
  padding="none"
  id="draft-pool"
  class="scroll-mt-4"
  aria-label={roundOffer !== null
    ? 'Current round offer'
    : draft.pool === undefined
      ? 'Open player catalog'
      : 'Draft player pool'}
>
  {#if roundOffer === null}
    <div class="border-b border-line-soft p-3 sm:p-4">
      <SectionHeading
        level={2}
        size="sm"
        title={draft.pool === undefined ? 'Open catalog' : 'Draft pool'}
        description={draft.pool === undefined
          ? 'Search all eligible historical seasons.'
          : `${String(draft.pool.playerVersionIds.length)}-player pool for this run.`}
      >
        {#snippet actions()}
          <span class="ui-micro">{catalogCountLabel}</span>
        {/snippet}
      </SectionHeading>

      <div class="mt-3 space-y-2.5">
        <DraftPoolFilters
          {search}
          position={position === null ? null : POSITIONS.indexOf(position)}
          onsearch={onSearch}
          onposition={onPosition}
        />

        <div class="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl
            label="Sort players"
            value={sort}
            onchange={onSort}
            options={SORT_OPTIONS}
          />
          <Button
            size="sm"
            tone={signableOnly ? 'primary' : 'secondary'}
            aria-pressed={signableOnly}
            onclick={onToggleSignableOnly}
          >
            Signable only
          </Button>
        </div>
      </div>
    </div>
  {:else}
    <div class="border-b border-line-soft p-3 sm:p-4">
      <SectionHeading
        level={2}
        size="sm"
        title="Round offer"
        description="Select a player to see the cost and sign them."
      >
        {#snippet actions()}
          {#if secondOpinionOwned}
            <Button
              size="sm"
              tone="secondary"
              loading={busy}
              disabled={busy || boardRerollsLeft <= 0}
              onclick={onRerollDraftOffer}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {boardRerollsLeft <= 0 ? 'No board rerolls' : `Reroll board · ${boardRerollsLeft}`}
            </Button>
          {/if}
        {/snippet}
      </SectionHeading>
    </div>
  {/if}
  {#if candidateRows.length === 0}
    <EmptyState
      surface="none"
      title="No players match this view"
      message="Clear the search, position filter, or signable toggle."
    />
  {:else}
    <ul
      class="grid grid-cols-1 gap-2 p-2.5 min-[360px]:grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] sm:gap-2.5 sm:p-3"
    >
      {#each candidateRows as { row, bucket } (row.player.playerVersionId)}
        <li class="min-w-0">
          <FullCourtDraftCard
            {row}
            {bucket}
            {art}
            selected={inspectedRow?.player.playerVersionId === row.player.playerVersionId}
            onSelect={() => onSelectPlayer(row.player.playerVersionId)}
          />
        </li>
      {/each}
    </ul>
  {/if}
  {#if roundOffer === null && candidateRows.length > 0}
    <div
      class="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft p-2.5 sm:px-4"
    >
      <p class="ui-micro">
        {#if catalogPage.total === 0}
          No players on this page
        {:else}
          Showing {pageStart}–{pageEnd} of {catalogPage.total}
        {/if}
      </p>
      <div class="flex items-center gap-2">
        <Button size="sm" tone="secondary" disabled={pageIndex === 0} onclick={onPreviousPage}>
          Previous
        </Button>
        <span class="ui-micro tabular-nums">Page {pageIndex + 1} of {pageCount}</span>
        <Button
          size="sm"
          tone="secondary"
          disabled={pageIndex >= pageCount - 1}
          onclick={onNextPage}
        >
          Next
        </Button>
      </div>
    </div>
  {/if}
</Panel>
