<script lang="ts">
  import type {
    FullCourtCampFocus,
    FullCourtDraftState,
    FullCourtReportKind,
  } from '@hoop-rush/data-contracts';
  import {
    FULL_COURT_MAX_PERKS,
    FULL_COURT_MAX_PERK_REROLLS,
    FULL_COURT_MIN_ROSTER_SIZE,
    FULL_COURT_PERK_REROLL_PRICE_DOLLARS,
    FULL_COURT_REPORT_PRICES_DOLLARS,
    fullCourtRosterLimit,
  } from '@hoop-rush/data-contracts';
  import { Check, RefreshCw } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import CapStatusBadge from '#lib/components/CapStatusBadge.svelte';
  import { formatMillions } from '#lib/format.js';
  import type { FullCourtDraftSummary } from './full-court-draft-presentation.js';
  import {
    FULL_COURT_CAMP_FOCUS_PRESENTATION,
    FULL_COURT_PERK_CATEGORY_LABELS,
    FULL_COURT_PERK_PRESENTATION,
  } from './full-court-perks.js';

  let {
    draft,
    summary,
    busy,
    onPurchasePerk = () => undefined,
    onRerollPerks = () => undefined,
  }: {
    draft: FullCourtDraftState;
    summary: FullCourtDraftSummary;
    busy: boolean;
    onPurchasePerk?: (kind: FullCourtReportKind, focus?: FullCourtCampFocus) => void;
    onRerollPerks?: () => void;
  } = $props();

  const isSandbox = $derived(draft.variant === 'sandbox');
  const maxRosterSize = $derived(fullCourtRosterLimit(draft.variant));
  const capPct = $derived(
    Math.min(100, (draft.money.capLineDollars / draft.money.hardLimitDollars) * 100),
  );
  const firstApronPct = $derived(
    Math.min(100, (draft.money.firstApronDollars / draft.money.hardLimitDollars) * 100),
  );
  const payrollPct = $derived(
    Math.min(100, (summary.payrollDollars / draft.money.hardLimitDollars) * 100),
  );
  const payrollTiles = $derived([
    {
      label: isSandbox ? 'Perk spend' : 'Room',
      tone: summary.payrollRoomDollars < 0 ? ('negative' as const) : ('default' as const),
      value: formatMillions(isSandbox ? summary.perkSpendDollars : summary.payrollRoomDollars),
    },
    {
      label: isSandbox ? 'Perk allowance' : 'Budget',
      tone: summary.warChestDollars === 0 ? ('negative' as const) : ('default' as const),
      value: formatMillions(summary.warChestDollars),
    },
    { label: 'Spent', tone: 'default' as const, value: formatMillions(summary.spentDollars) },
  ]);
  const capSegments = $derived([
    { left: 0, width: capPct, className: 'bg-positive/70' },
    { left: capPct, width: firstApronPct - capPct, className: 'bg-accent/70' },
    { left: firstApronPct, width: 100 - firstApronPct, className: 'bg-primary/70' },
  ]);
  const depthLabel = $derived.by(() => {
    if (summary.rosterCount >= maxRosterSize) {
      return isSandbox ? 'Ten players. Lock the roster.' : 'Twelve players. Lock the roster.';
    }
    if (isSandbox) return 'Open catalog. No salary cap or completion reserve.';
    const cost = summary.depthForecastDollars;
    if (cost === null) return 'No legal completion remains in the catalog.';
    if (summary.rosterCount < FULL_COURT_MIN_ROSTER_SIZE) {
      return `Cheapest legal finish ${formatMillions(cost)}.`;
    }
    return `Next depth player from ${formatMillions(cost)}.`;
  });
  /**
   * One scouting report covers the whole draft. Owning it unlocks Show playstyle
   * on every card and in the inspector; the price is run-wide.
   */
  const PERK_LABELS: readonly { kind: FullCourtReportKind; label: string }[] = [
    { kind: 'player-scouting', label: 'Scouting' },
    { kind: 'extra-board', label: 'Extra Board' },
    { kind: 'second-opinion', label: 'Second Opinion' },
    { kind: 'lineup-fit', label: 'Front Office' },
    { kind: 'training-camp', label: 'Training Camp' },
    { kind: 'insurance-policy', label: 'Insurance' },
    { kind: 'sports-science', label: 'Sports Science' },
    { kind: 'opponent-film', label: 'Film Room' },
    { kind: 'home-fortress', label: 'Home Fortress' },
  ];
  const ownedKinds = $derived(new Set((draft.reports ?? []).map((report) => report.kind)));
  const ownedPerks = $derived(PERK_LABELS.filter((perk) => ownedKinds.has(perk.kind)));
  const perkOffers = $derived(draft.perkOffers ?? []);
  const perkOffersOpen = $derived(draft.stage === 'drafting' && perkOffers.length > 0);
  const canBuyAnotherPerk = $derived(ownedKinds.size < FULL_COURT_MAX_PERKS);
  const rerollsUsed = $derived(draft.perkRerollsUsed ?? 0);
  const rerollCostDollars = $derived(rerollsUsed === 0 ? 0 : FULL_COURT_PERK_REROLL_PRICE_DOLLARS);
  const rerollDisabled = $derived(busy || rerollsUsed >= FULL_COURT_MAX_PERK_REROLLS);
  let campFocus = $state<FullCourtCampFocus>('conditioning');
  let campFocusOpen = $state(false);

  function purchasePerk(kind: FullCourtReportKind): void {
    if (busy || !canBuyAnotherPerk || ownedKinds.has(kind)) return;
    if (kind === 'training-camp') {
      campFocusOpen = true;
      return;
    }
    onPurchasePerk(kind);
  }

  function confirmCampFocus(): void {
    if (busy) return;
    campFocusOpen = false;
    onPurchasePerk('training-camp', campFocus);
  }
</script>

<Panel as="section" class="px-4 py-3 sm:px-5 sm:py-3.5" aria-label="Draft payroll and budget">
  <div
    class="grid gap-3 lg:grid-cols-[minmax(170px,210px)_minmax(0,1fr)_minmax(260px,auto)] lg:items-center lg:gap-5"
  >
    <div class="flex items-center justify-between gap-3 lg:block">
      <div>
        <p class="ui-label text-muted-foreground">
          {isSandbox ? 'Payroll · no cap' : 'Player payroll'}
        </p>
        <p
          class="font-display mt-0.5 text-3xl font-extrabold tracking-tight tabular-nums {summary.status ===
          'illegal'
            ? 'text-negative'
            : ''}"
        >
          {formatMillions(summary.payrollDollars)}
        </p>
      </div>
      {#if isSandbox}
        <Badge tone="neutral">No salary cap</Badge>
      {:else}
        <CapStatusBadge status={summary.status} class="lg:mt-1" />
      {/if}
    </div>

    <div class="min-w-0">
      {#if isSandbox}
        <p class="text-[11px] leading-snug text-muted-foreground">
          Pick freely from the full catalog. Salary is informational only; run perks draw from a
          separate allowance.
        </p>
      {:else}
        <div class="relative h-2.5 w-full overflow-hidden rounded-full bg-surface-3">
          {#each capSegments as segment (segment.className)}
            <span
              class="absolute inset-y-0 {segment.className}"
              style:left={`${segment.left}%`}
              style:width={`${segment.width}%`}
            ></span>
          {/each}
          {#if payrollPct > 0}
            <span
              class="absolute inset-y-0 w-0.5 bg-foreground"
              style:left={`calc(${payrollPct}% - 1px)`}
            ></span>
          {/if}
        </div>
        <div
          class="mt-1.5 flex font-mono text-[10px] tracking-[0.04em] text-muted-foreground uppercase sm:text-[11px]"
        >
          <span class="flex justify-between" style:width={`${capPct}%`}>
            <span>$0</span><span>{formatMillions(draft.money.capLineDollars)}</span>
          </span>
          <span class="invisible text-center sm:visible" style:width={`${firstApronPct - capPct}%`}>
            {formatMillions(draft.money.firstApronDollars)}
          </span>
          <span class="text-right" style:width={`${100 - firstApronPct}%`}>
            {formatMillions(draft.money.hardLimitDollars)}
          </span>
        </div>
      {/if}
    </div>

    <StatGrid columns={3} mobile={3}>
      {#each payrollTiles as tile (tile.label)}
        <StatTile
          label={tile.label}
          size="sm"
          surface="tile"
          valueClass="font-sans text-[11px] font-extrabold sm:text-xs"
          tone={tile.tone}
          value={tile.value}
        />
      {/each}
    </StatGrid>
  </div>

  <div
    class="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line-soft pt-2.5"
  >
    <p class="text-[11px] font-bold">{depthLabel}</p>
    <p class="ui-micro">
      {FULL_COURT_MIN_ROSTER_SIZE}–{maxRosterSize} players
    </p>
  </div>
  <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
    <span class="ui-micro">
      Run perks
      {summary.perkSpendDollars > 0
        ? `· ${formatMillions(summary.perkSpendDollars)} spent`
        : '· none purchased'}
    </span>
    {#each ownedPerks as perk (perk.kind)}
      <Badge tone="neutral">{perk.label}</Badge>
    {/each}
  </div>
</Panel>

{#if perkOffersOpen}
  <Panel as="section" padding="md" aria-label="Run perks">
    <SectionHeading
      level={2}
      size="sm"
      title="Run perks"
      description="Four offers this run. Buy up to two; every perk lasts the whole run."
    >
      {#snippet actions()}
        <Badge tone={canBuyAnotherPerk ? 'neutral' : 'positive'}>
          {ownedKinds.size} / {FULL_COURT_MAX_PERKS} chosen
        </Badge>
      {/snippet}
    </SectionHeading>

    <div class="mt-3 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 xl:grid-cols-4">
      {#each perkOffers as kind (kind)}
        {@const meta = FULL_COURT_PERK_PRESENTATION[kind]}
        {@const owned = ownedKinds.has(kind)}
        <button
          type="button"
          aria-pressed={owned}
          disabled={busy || owned || !canBuyAnotherPerk}
          onclick={() => purchasePerk(kind)}
          class="flex flex-col items-start rounded-lg border p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed {owned
            ? 'border-primary bg-primary/10'
            : canBuyAnotherPerk
              ? 'border-border bg-surface-1 hover:border-line-strong'
              : 'border-border bg-surface-1 opacity-60'}"
        >
          <div class="flex w-full items-start justify-between gap-2">
            <span class="ui-micro">{FULL_COURT_PERK_CATEGORY_LABELS[meta.category]}</span>
            <span class="font-mono text-[10px] font-bold tabular-nums text-accent">
              {formatMillions(FULL_COURT_REPORT_PRICES_DOLLARS[kind])}
            </span>
          </div>
          <span
            class="font-display mt-0.5 flex items-center gap-1.5 text-sm font-extrabold uppercase"
          >
            {meta.title}
            {#if owned}
              <Check class="text-primary" size={14} aria-hidden="true" />
            {/if}
          </span>
          <p class="mt-1 text-xs leading-snug text-muted-foreground">{meta.description}</p>
        </button>
      {/each}
    </div>

    {#if campFocusOpen}
      <div class="mt-3 rounded-lg border border-primary/40 bg-primary/5 p-3">
        <p class="ui-label">Training camp focus</p>
        <div class="mt-2 grid gap-2 sm:grid-cols-3">
          {#each Object.entries(FULL_COURT_CAMP_FOCUS_PRESENTATION) as [focus, copy] (focus)}
            <button
              type="button"
              aria-pressed={campFocus === focus}
              onclick={() => (campFocus = focus as FullCourtCampFocus)}
              class="rounded-lg border p-2.5 text-left transition-colors {campFocus === focus
                ? 'border-primary bg-primary/10'
                : 'border-border bg-surface-1 hover:border-line-strong'}"
            >
              <span class="font-display text-xs font-extrabold uppercase">{copy.title}</span>
              <p class="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                {copy.description}
              </p>
            </button>
          {/each}
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" tone="primary" loading={busy} onclick={confirmCampFocus}>
            Book camp · {formatMillions(FULL_COURT_REPORT_PRICES_DOLLARS['training-camp'])}
          </Button>
          <Button size="sm" tone="secondary" onclick={() => (campFocusOpen = false)}>Cancel</Button>
        </div>
      </div>
    {/if}

    <div
      class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-3"
    >
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="ui-micro">
          {ownedKinds.size === 0 ? 'No perks chosen' : 'Owned'}
        </span>
        {#each ownedPerks as perk (perk.kind)}
          <Badge tone="positive">{perk.label}</Badge>
        {/each}
      </div>
      <Button
        size="sm"
        tone="secondary"
        loading={busy}
        disabled={rerollDisabled}
        onclick={onRerollPerks}
      >
        <RefreshCw size={14} aria-hidden="true" />
        {rerollsUsed === 0 ? 'Free reroll' : `Reroll · ${formatMillions(rerollCostDollars)}`}
      </Button>
    </div>
  </Panel>
{/if}
