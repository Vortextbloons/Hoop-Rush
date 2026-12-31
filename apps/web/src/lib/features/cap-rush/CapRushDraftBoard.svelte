<script lang="ts">
  import type { CapRushDraftView } from '@hoop-rush/application/cap-rush';
  import {
    CAP_RUSH_CAP_LINE_DOLLARS,
    CAP_RUSH_CONFERENCE_NAMES,
    POSITIONS,
    type CapRushSpinPurchaseId,
    type CapRushSpinReceipt,
    type Position,
  } from '@hoop-rush/data-contracts';
  import { mutationNameOf } from '#lib/features/havoc/havoc-presentation.js';
  import { Check, Lock, Shuffle } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import CapRushCard from './CapRushCard.svelte';
  import CapRushLineup from './CapRushLineup.svelte';
  import CapRushPayroll from './CapRushPayroll.svelte';
  import CapRushSpinDecision from './CapRushSpinDecision.svelte';
  import CapRushSpinReceipts from './CapRushSpinReceipts.svelte';
  import { capRushPlayoffStatusOf } from './cap-rush-playoff-presentation.ts';
  import CapStatusBadge from '#lib/components/CapStatusBadge.svelte';
  import { capStatusShortLabel } from './cap-rush-presentation.ts';
  import type { CapRushArt } from './cap-rush-art.ts';
  import { capRushSpinPurchaseLabel, variantLabel } from './cap-rush-presentation.ts';
  import { formatMillions } from '#lib/format.js';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import StepIndicator, { type StepItem } from '#lib/components/ui/StepIndicator.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import { loadCapRushProfileReferences } from './cap-rush-profile-references.ts';
  import type { PlayerProfileReferences } from '#lib/players/player-profile.js';

  let {
    view,
    busy,
    error,
    unsupported,
    art = null,
    onChoose,
    onReroll,
    onSign,
    onPurchaseSpin,
    onSkipSpin,
    onLock,
    onDiscard,
  }: {
    view: CapRushDraftView;
    busy: boolean;
    error: string | null;
    unsupported: boolean;
    art?: CapRushArt | null;
    onChoose: (slot: Position) => void;
    onReroll: (cardId: string) => void;
    onSign: (cardId: string) => void;
    onPurchaseSpin: (purchase: CapRushSpinPurchaseId, targetCardId: string) => void;
    onSkipSpin: () => void;
    onLock: () => void;
    onDiscard: () => void;
  } = $props();

  let protectMode = $state(false);
  let confirmAbandon = $state(false);
  let references = $state.raw<PlayerProfileReferences | null>(null);
  let referencesError = $state<string | null>(null);
  let referencesRetry = $state(0);

  $effect(() => {
    void referencesRetry;
    let cancelled = false;
    void loadCapRushProfileReferences()
      .then((loaded) => {
        if (!cancelled) {
          references = loaded;
          referencesError = null;
        }
      })
      .catch((cause: unknown) => {
        // Profile references only enrich card/profile details, but a silent
        // miss makes every player look detail-less — surface it with a retry
        // (the loader clears its cache on failure, so retrying re-loads).
        if (!cancelled) {
          referencesError =
            cause instanceof Error && cause.message.length > 0
              ? cause.message
              : 'Player profile details could not be loaded.';
        }
      });
    return () => {
      cancelled = true;
    };
  });

  const draft = $derived(view.draft);
  const offer = $derived(draft.offer);
  const complete = $derived(draft.stage === 'complete');
  const filledBySlot = $derived(new Map(view.slots.map((slot) => [slot.slot, slot.player])));
  const pickedSlots = $derived(new Set(draft.picks.map((pick) => pick.slot)));
  const progressSteps = $derived.by<StepItem[]>(() =>
    POSITIONS.map((slot) => ({
      id: slot,
      label: slot,
      state: pickedSlots.has(slot)
        ? 'complete'
        : !complete && draft.stage === 'review-offer' && offer?.slot === slot
          ? 'current'
          : 'upcoming',
    })),
  );
  const spin = $derived(view.spin);
  const receipts = $derived(
    spin?.state.status === 'purchased'
      ? [spin.state.receipt, ...(spin.state.additionalReceipts ?? [])]
      : [],
  );
  const eligibleTargets = $derived(
    (spin?.targets ?? []).filter(
      (entry) => !receipts.some((receipt) => receipt.target.cardId === entry.cardId),
    ),
  );
  const spinSpend = $derived(receipts.reduce((total, receipt) => total + receipt.priceDollars, 0));
  const mutationBudget = $derived(
    Math.max(0, CAP_RUSH_CAP_LINE_DOLLARS - view.payrollDollars - spinSpend),
  );
  const spinDecisionOpen = $derived(
    spin?.state.status === 'pending' || spin?.state.status === 'purchased',
  );
  const anyPurchaseEligible = $derived((spin?.purchases ?? []).some((option) => option.eligible));
  const allTargetsMutated = $derived(spin !== null && eligibleTargets.length === 0);
  const decisionOpen = $derived(
    spinDecisionOpen && eligibleTargets.length > 0 && anyPurchaseEligible,
  );
  const spinHeading = $derived.by(() => {
    if (spin === null) return 'Draft complete';
    switch (spin.state.status) {
      case 'skipped':
        return 'No mutations purchased';
      case 'unavailable':
        return 'Mutation window closed';
      default:
        return allTargetsMutated ? 'Mutations complete' : 'Build your mutations';
    }
  });
  const spinDescription = $derived.by(() => {
    if (spin === null) return null;
    if (spin.state.status === 'skipped') return 'Your five stay unmutated.';
    if (spin.state.status === 'unavailable') return 'No mutation spin is available for this draft.';
    if (allTargetsMutated) return null;
    return 'Mutation purchases draw from the normal cap. The roster hard limit applies to player payroll.';
  });

  function spinTargetName(cardId: string): string {
    return spin?.targets.find((entry) => entry.cardId === cardId)?.player.displayName ?? cardId;
  }

  function targetFor(cardId: string) {
    return spin?.targets.find((entry) => entry.cardId === cardId) ?? null;
  }

  function mutationNames(receipt: CapRushSpinReceipt): string {
    return [receipt.entry, ...(receipt.additionalEntries ?? [])]
      .map((entry) => mutationNameOf(entry.mutationId))
      .join(' / ');
  }

  function purchaseCostSummary(): string {
    return (spin?.purchases ?? [])
      .map(
        (option) =>
          `${capRushSpinPurchaseLabel(option.purchase)} ${formatMillions(option.priceDollars)}`,
      )
      .join(' · ');
  }

  const spinTargetViews = $derived(
    (spin?.targets ?? []).map((entry) => ({
      key: entry.cardId,
      slotLabel: entry.slot,
      name: entry.player.displayName,
      detail: `${formatMillions(entry.salaryDollars)} · ${String(entry.player.originalOverall)} OVR`,
      mutated: receipts.some((receipt) => receipt.target.cardId === entry.cardId),
      facePlayer: entry.player,
    })),
  );
  const spinPurchaseViews = $derived(
    (spin?.purchases ?? []).map((option) => ({
      purchase: option.purchase,
      eligible: option.eligible,
    })),
  );
  const spinReceiptViews = $derived(
    receipts.map((receipt) => {
      const target = targetFor(receipt.target.cardId);
      return {
        key: receipt.receiptDigest,
        tier: receipt.tier,
        purchase: receipt.purchase,
        priceDollars: receipt.priceDollars,
        slot: receipt.target.slot,
        name: target?.player.displayName ?? spinTargetName(receipt.target.cardId),
        facePlayer: target?.player ?? null,
        mutations: [receipt.entry, ...(receipt.additionalEntries ?? [])],
        mutationNames: mutationNames(receipt),
      };
    }),
  );
  const spinClosedMessage = $derived(
    decisionOpen
      ? null
      : allTargetsMutated
        ? {
            title: 'Every player already has a mutation.',
            body: 'One purchase per player. Lock the lineup to open the season.',
          }
        : {
            title: 'No spin fits the normal cap.',
            body: `${formatMillions(mutationBudget)} mutation budget left. ${purchaseCostSummary()}.`,
          },
  );

  function choose(slot: Position): void {
    protectMode = false;
    onChoose(slot);
  }

  function sign(cardId: string): void {
    protectMode = false;
    onSign(cardId);
  }

  function protect(cardId: string): void {
    protectMode = false;
    onReroll(cardId);
  }
</script>

<PageShell
  width="full"
  padding="none"
  class="px-3 pt-4 pb-[calc(var(--bottom-chrome-height,0px)+1rem)] sm:px-6 md:pb-10"
>
  {#if referencesError !== null}
    <Alert tone="warning" title="Player profile details unavailable" class="mb-4">
      {referencesError} Heights and profile details are limited; drafting and salaries are unaffected.
      {#snippet actions()}
        <Button
          size="sm"
          tone="secondary"
          class="mt-2 min-h-10 px-3 text-xs font-bold"
          onclick={() => referencesRetry++}
        >
          Retry loading details
        </Button>
      {/snippet}
    </Alert>
  {/if}
  {#if view.franchise}
    {@const franchiseIdentity = art === null ? null : art.teamFor(view.franchise.franchiseId)}
    <div
      class="assignment-reveal mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-accent/40 bg-accent/5 px-4 py-3"
      role="status"
    >
      {#if franchiseIdentity !== null && art !== null}
        <TeamLogo
          manifest={art.manifest}
          franchiseId={franchiseIdentity.franchiseId}
          teamExternalId={franchiseIdentity.teamExternalId}
          alt=""
          className="h-9 w-9"
        />
      {/if}
      <div class="min-w-0">
        <p class="ui-label text-accent">Franchise takeover</p>
        <p class="font-display truncate text-lg font-extrabold uppercase">
          {view.franchise.displayName}
        </p>
        <p class="ui-micro">
          {CAP_RUSH_CONFERENCE_NAMES[view.franchise.conference]} · {view.franchise.division}
        </p>
      </div>
    </div>
  {/if}
  <header class="flex flex-wrap items-end justify-between gap-4">
    <div class="min-w-0">
      <p class="ui-label">
        {variantLabel(draft.variant)} · Draft night
      </p>
      <h1
        class="font-display mt-2 text-3xl leading-[0.95] font-extrabold tracking-tight uppercase sm:text-4xl"
      >
        {#if complete}
          Your five are set.
        {:else if draft.stage === 'select-position'}
          Choose your next position.
        {:else}
          Pick your {offer?.slot ?? 'player'}.
        {/if}
      </h1>
      {#if complete}
        <p class="mt-2 hidden max-w-xl text-sm leading-relaxed text-muted-foreground sm:block">
          Every salary is locked. Here is the apron bill and the five you would take into the run.
        </p>
      {/if}
    </div>
    <StepIndicator
      steps={progressSteps}
      variant="chips"
      ariaLabel="Draft progress"
      class="shrink-0"
    />
  </header>

  <div class="mt-4 space-y-3">
    <CapRushPayroll {view} />
    <div class="draft-layout">
      <div id="cap-rush-lineup" class="draft-lineup scroll-mt-20">
        <CapRushLineup
          slots={view.slots}
          {art}
          locked={view.draft.locked}
          payrollDollars={view.payrollDollars}
          {references}
          playoffStatus={capRushPlayoffStatusOf(view.draft)}
        />
      </div>
      <div class="draft-main">
        {#if !complete}
          <div
            class="sticky top-[calc(var(--ui-header-height,3.5rem)+0.35rem)] z-20 mb-3 flex items-center gap-2 rounded-xl border border-border bg-card/95 px-3 py-2 shadow-lg shadow-black/25 backdrop-blur lg:hidden"
            aria-label="Draft budget and lineup summary"
          >
            <div class="min-w-0 flex-1">
              <p class="ui-micro">Cap room</p>
              <p
                class="font-display text-lg leading-none font-extrabold tabular-nums {view.remainingRoomDollars <
                0
                  ? 'text-negative'
                  : ''}"
              >
                {formatMillions(view.remainingRoomDollars)}
              </p>
            </div>
            <CapStatusBadge
              status={view.status}
              shortLabel={capStatusShortLabel(view.status)}
              class="shrink-0 px-1.5 py-0.5 text-[11px]"
            />
            <a
              href="#cap-rush-lineup"
              class="flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-border bg-surface-1 px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`View lineup, ${draft.picks.length} of 5 filled`}
            >
              {#each POSITIONS as slot (slot)}
                {@const filled = pickedSlots.has(slot)}
                <span
                  class="grid h-5 w-5 place-items-center rounded-full font-mono text-[11px] font-bold {filled
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-border text-muted-foreground'}"
                  aria-hidden="true"
                >
                  {filled ? '✓' : slot[0]}
                </span>
              {/each}
            </a>
          </div>
        {/if}
        {#if draft.stage === 'select-position'}
          <Panel as="section" padding="none" class="p-4 sm:p-5" aria-label="Choose a position">
            <div class="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p class="ui-label text-muted-foreground">
                  Round {draft.round} of 5
                </p>
                <h2 class="font-display mt-1 text-xl font-extrabold tracking-tight uppercase">
                  Which slot do you fill?
                </h2>
              </div>
              <span class="font-mono text-[11px] text-muted-foreground">
                {draft.picks.length}/5 signed
              </span>
            </div>
            <div class="mt-4 grid grid-cols-2 gap-2 min-[360px]:grid-cols-3 sm:grid-cols-5">
              {#each POSITIONS as slot (slot)}
                {@const player = filledBySlot.get(slot) ?? null}
                <Button
                  variant="surface"
                  class="group flex min-h-24 flex-col items-start justify-between rounded-xl border p-3 text-left transition-colors {player
                    ? 'border-line-soft bg-surface-1 opacity-60'
                    : 'border-border bg-surface-1 hover:border-primary hover:bg-surface-2'}"
                  disabled={busy || player !== null}
                  onclick={() => choose(slot)}
                >
                  <span class="flex w-full items-center justify-between">
                    <span class="font-display text-2xl font-extrabold">{slot}</span>
                    {#if player}<Check size={14} class="text-primary" aria-hidden="true" />{/if}
                  </span>
                  {#if player}
                    <span class="min-w-0">
                      <span class="block truncate text-[11px] font-semibold">
                        {player.displayName}
                      </span>
                      <span class="ui-micro">Filled</span>
                    </span>
                  {:else}
                    <span class="text-[11px] text-muted-foreground">Open slot</span>
                  {/if}
                </Button>
              {/each}
            </div>
            <p class="mt-3 text-[11px] leading-relaxed text-muted-foreground">
              Choosing a position opens ten cards at that exact slot. You cannot change the position
              after the offer appears.
            </p>
          </Panel>
        {:else if draft.stage === 'review-offer' && offer !== null}
          <section aria-label="Current offer">
            <div class="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p class="ui-label text-muted-foreground">
                  Round {draft.round} of 5 · {offer.slot}
                </p>
                <h2
                  class="font-display mt-1 hidden text-xl font-extrabold tracking-tight uppercase sm:block"
                >
                  Ten cards, one signing
                </h2>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                {#if protectMode}
                  <span class="text-[11px] font-semibold text-accent">Pick one card to keep</span>
                  <Button
                    tone="secondary"
                    size="sm"
                    class="min-h-11"
                    onclick={() => (protectMode = false)}
                  >
                    Cancel
                  </Button>
                {:else if draft.rerollsRemaining > 0}
                  <Button
                    tone="secondary"
                    size="sm"
                    class="min-h-11"
                    disabled={busy}
                    onclick={() => (protectMode = true)}
                  >
                    <Shuffle size={14} aria-hidden="true" />
                    Keep one & reroll
                  </Button>
                {/if}
                <span class="font-mono text-[11px] text-muted-foreground">
                  {draft.rerollsRemaining} of 2 rerolls left
                </span>
              </div>
            </div>

            <div
              class="mt-3 grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:gap-2.5 md:grid-cols-3 xl:grid-cols-4"
            >
              {#each view.cards as entry (entry.card.cardId)}
                <CapRushCard
                  {entry}
                  {protectMode}
                  disabled={busy}
                  {art}
                  {references}
                  onSign={sign}
                  onProtect={protect}
                />
              {/each}
            </div>
            {#if protectMode}
              <p class="mt-3 text-[11px] leading-relaxed text-muted-foreground">
                The protected card keeps its player, salary, bucket and display spot. The other nine
                are replaced, and this reroll cannot be undone.
              </p>
            {/if}
          </section>
        {:else if complete}
          <Panel as="section" padding="none" class="p-4 sm:p-5" aria-label="Draft summary">
            {#if spin !== null}
              <SectionHeading
                eyebrow="Cap Roulette"
                title={spinHeading}
                description={spinDescription}
                level={2}
              />

              {#if spinDecisionOpen}
                <CapRushSpinDecision
                  targets={spinTargetViews}
                  purchases={spinPurchaseViews}
                  receiptsCount={receipts.length}
                  budgetDollars={mutationBudget}
                  spendDollars={spinSpend}
                  roomDollars={view.remainingRoomDollars}
                  roomLabel="Draft payroll room"
                  formatMoney={formatMillions}
                  {art}
                  {busy}
                  {decisionOpen}
                  closedMessage={spinClosedMessage}
                  showSelectionCheck
                  onbuy={onPurchaseSpin}
                />
              {/if}

              {#if spin.state.status === 'pending' || view.canLock}
                <div
                  class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line-soft pt-3"
                >
                  {#if spin.state.status === 'pending'}
                    <Button tone="secondary" disabled={busy} onclick={onSkipSpin}>
                      Skip mutations
                    </Button>
                    <p class="text-xs leading-snug text-muted-foreground">
                      Keep your five unmutated. Lock the lineup after skipping.
                    </p>
                  {:else if view.canLock}
                    <Button tone="primary" disabled={busy} onclick={onLock}>
                      <Lock size={15} aria-hidden="true" />
                      Lock the lineup
                    </Button>
                    <p class="text-xs leading-snug text-muted-foreground">
                      {#if spin.state.status === 'purchased'}
                        Purchases are final. Lock the lineup to open the season.
                      {:else}
                        Lock the lineup to open the season.
                      {/if}
                    </p>
                  {/if}
                </div>
              {/if}

              {#if receipts.length > 0}
                <div class="mt-5 border-t border-line-soft pt-4">
                  <CapRushSpinReceipts
                    receipts={spinReceiptViews}
                    spendDollars={spinSpend}
                    formatMoney={formatMillions}
                    {art}
                  />
                </div>
              {/if}
            {/if}

            {#if spin === null && view.canLock}
              <div
                class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line-soft pt-3"
              >
                <Button tone="primary" disabled={busy} onclick={onLock}>
                  <Lock size={15} aria-hidden="true" />
                  Lock the lineup
                </Button>
                <p class="text-xs leading-snug text-muted-foreground">
                  Five salaries, one apron bill, one target. Lock it in to open the season.
                </p>
              </div>
            {/if}
          </Panel>
        {/if}
      </div>
    </div>

    {#if error !== null}
      <Alert tone="danger">
        <p>{error}</p>
        {#if unsupported || error !== null}
          <Button
            tone="ghost"
            class="mt-3 min-h-10 border border-negative/50 px-3 text-xs font-bold text-negative uppercase"
            disabled={busy}
            onclick={onDiscard}
          >
            Discard draft and start fresh
          </Button>
        {/if}
      </Alert>
    {/if}

    {#if !complete}
      <div>
        {#if confirmAbandon}
          <div class="rounded-xl border border-negative/40 bg-negative/10 p-3">
            <p class="text-xs font-bold text-negative">Discard this draft?</p>
            <p class="mt-1 text-[11px] text-muted-foreground">
              Every pick, salary and reroll in this run is lost.
            </p>
            <div class="mt-2 flex flex-wrap gap-2">
              <Button
                tone="danger"
                class="min-h-11 px-3 text-xs font-bold disabled:opacity-50"
                disabled={busy}
                onclick={onDiscard}
              >
                Discard draft
              </Button>
              <Button
                tone="secondary"
                class="min-h-11 px-3 text-xs font-semibold"
                onclick={() => (confirmAbandon = false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        {:else}
          <Button
            tone="ghost"
            size="sm"
            class="text-[11px] text-muted-foreground underline underline-offset-4 hover:text-negative"
            onclick={() => (confirmAbandon = true)}
          >
            Abandon draft
          </Button>
        {/if}
      </div>
    {/if}
  </div>
</PageShell>

<style>
  .assignment-reveal {
    animation: assignment-in 360ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }
  @keyframes assignment-in {
    from {
      transform: translateY(-6px);
      opacity: 0;
    }
    to {
      transform: none;
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .assignment-reveal {
      animation: none;
    }
  }
  .draft-layout {
    display: grid;
    gap: 1rem;
  }
  .draft-main {
    min-width: 0;
    order: -1;
  }
  @media (min-width: 1100px) {
    .draft-layout {
      grid-template-columns: minmax(300px, 360px) minmax(0, 1fr);
      align-items: start;
    }
    .draft-main {
      order: 0;
    }
    .draft-lineup {
      position: sticky;
      top: 1rem;
    }
  }
</style>
