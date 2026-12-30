<script lang="ts">
  import type { CapRushBucket } from '@hoop-rush/data-contracts';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { bucketClass, bucketLabel } from '#lib/features/cap-rush/cap-rush-presentation.js';
  import { formatMillions } from '#lib/format.js';
  import type { FullCourtArt } from './full-court-art.js';
  import CapStatusBadge from '#lib/components/CapStatusBadge.svelte';
  import type { FullCourtCatalogRow } from './full-court-draft-presentation.js';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import RatingBadge from '#lib/components/RatingBadge.svelte';
  import FullCourtTeamMeta from './FullCourtTeamMeta.svelte';

  let {
    row,
    bucket,
    art = null,
    selected,
    onSelect,
  }: {
    row: FullCourtCatalogRow;
    bucket?: CapRushBucket;
    art?: FullCourtArt | null;
    selected: boolean;
    onSelect: () => void;
  } = $props();

  const player = $derived(row.player);
</script>

<article
  class="flex h-full min-w-0 flex-col overflow-hidden rounded-xl border bg-card transition-colors {selected
    ? 'border-primary bg-surface-2/70'
    : 'border-border hover:border-line-strong'} {!row.assessment.legal && !row.onRoster
    ? 'opacity-75'
    : ''}"
>
  <button
    type="button"
    class="flex min-w-0 flex-1 flex-col gap-2 p-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
    aria-label={`${player.displayName} details`}
    aria-pressed={selected}
    onclick={onSelect}
  >
    <div class="flex min-w-0 items-start gap-2">
      <FullCourtPortrait {player} {art} size="sm" />
      <div class="min-w-0 flex-1">
        <p class="font-display truncate text-xs leading-tight font-extrabold sm:text-sm">
          {player.displayName}
        </p>
        <FullCourtTeamMeta {player} {art} class="mt-0.5" />
      </div>
      <div class="shrink-0">
        <RatingBadge value={player.originalOverall} size="md" layout="stacked" />
      </div>
    </div>

    <div class="flex min-h-5 flex-wrap items-center gap-1">
      <span
        class="rounded border border-line-soft bg-surface-1 px-1.5 py-0.5 font-mono text-[11px] font-bold tracking-[0.06em] text-muted-foreground uppercase"
      >
        {player.positions.join('/')}
      </span>
      {#if bucket !== undefined}
        <span
          class="rounded border px-1 py-0.5 font-mono text-[11px] font-bold uppercase {bucketClass(
            bucket,
          )}"
        >
          {bucketLabel(bucket)}
        </span>
      {/if}
      {#if row.onRoster}
        <Badge tone="positive">Signed</Badge>
      {:else if row.playerRostered}
        <Badge tone="neutral">Rostered</Badge>
      {/if}
    </div>

    <div
      class="mt-auto flex flex-wrap items-end justify-between gap-x-2 gap-y-1 border-t border-line-soft pt-2"
    >
      <div class="min-w-0">
        <span class="ui-micro">Salary</span>
        <p
          class="font-display mt-0.5 text-base leading-none font-extrabold tracking-tight tabular-nums"
        >
          {formatMillions(row.salaryDollars)}
        </p>
      </div>
      <CapStatusBadge status={row.statusAfterPick} class="shrink-0" />
    </div>
  </button>
</article>
