<script lang="ts">
  import type {
    CapRushMultiplayerSeatId,
    CapRushMultiplayerState,
    CapRushSpinPurchaseId,
    CapRushSpinReceipt,
  } from '@hoop-rush/data-contracts';
  import {
    CAP_RUSH_CAP_LINE_DOLLARS,
    CAP_RUSH_SPIN_PURCHASES,
    REQUIRED_RATING_KEYS,
  } from '@hoop-rush/data-contracts';
  import { capRushSpinEligibility } from '@hoop-rush/engine';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { havocFieldLabel, mutationNameOf } from '#lib/features/havoc/havoc-presentation.js';
  import type { CapRushArt } from '../cap-rush/cap-rush-art.js';
  import {
    capRushSpinPurchaseLabel,
    capStatusClass,
    capStatusLabel,
  } from '../cap-rush/cap-rush-presentation.js';
  import CapRushSpinDecision from '../cap-rush/CapRushSpinDecision.svelte';
  import CapRushSpinReceipts from '../cap-rush/CapRushSpinReceipts.svelte';
  import type { CapRushSpinReceiptView } from '../cap-rush/cap-rush-spin-workspace.js';
  import CapRushMultiplayerRoster from './CapRushMultiplayerRoster.svelte';
  import {
    exactMoney,
    money,
    positionLabel,
    seatLabelFor,
    seatOrder,
    seatPayrollSummary,
  } from './cap-rush-multiplayer-presentation.js';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';

  const PURCHASE_OPTIONS: readonly CapRushSpinPurchaseId[] = ['standard', 'surge'];

  let {
    state: game,
    localSeat,
    art = null,
    busy = false,
    onpurchasemutation,
    onskipmutation,
    onconfirmlock,
  }: {
    state: CapRushMultiplayerState;
    localSeat: CapRushMultiplayerSeatId;
    art?: CapRushArt | null;
    busy?: boolean;
    onpurchasemutation: (purchase: 'standard' | 'surge', targetPlayerId: string) => void;
    onskipmutation: () => void;
    onconfirmlock: () => void;
  } = $props();

  const variant = $derived(game.locked?.variant ?? 'clash');
  const seats = $derived(seatOrder(localSeat));
  const localLock = $derived(game.locked?.seats[localSeat] ?? null);
  const picks = $derived(localLock?.picks ?? []);
  const localPayroll = $derived(localLock?.payrollDollars ?? 0);
  const localSummary = $derived(seatPayrollSummary(game, localSeat));
  const mutationWindow = $derived(
    game.locked !== null &&
      game.recruitment !== null &&
      game.locked.variant === 'roulette' &&
      game.phase === 'preparation',
  );
  const receipts = $derived.by<CapRushSpinReceipt[]>(() => {
    if (localLock === null || localLock.spin === null) return [];
    return [localLock.spin, ...(localLock.additionalSpins ?? [])];
  });
  const spinSpend = $derived(receipts.reduce((total, receipt) => total + receipt.priceDollars, 0));
  const mutationBudget = $derived(
    Math.max(0, CAP_RUSH_CAP_LINE_DOLLARS - localPayroll - spinSpend),
  );
  const availablePicks = $derived(
    picks.filter((pick) => !receipts.some((receipt) => receipt.target.cardId === pick.cardId)),
  );
  const allTargetsMutated = $derived(picks.length > 0 && availablePicks.length === 0);
  const purchasesLeft = $derived(receipts.length < 5);
  const anyPurchaseEligible = $derived(
    PURCHASE_OPTIONS.some(
      (option) => capRushSpinEligibility(localPayroll + spinSpend, option).eligible,
    ),
  );
  const decisionOpen = $derived(
    mutationWindow &&
      localLock !== null &&
      purchasesLeft &&
      availablePicks.length > 0 &&
      !allTargetsMutated &&
      anyPurchaseEligible,
  );
  const localConfirmed = $derived(game.lockConfirmations[localSeat] !== null);
  const opponentSeat = $derived(seats[1]);
  const opponentConfirmed = $derived(game.lockConfirmations[opponentSeat] !== null);

  function marketPlayer(playerId: string | null) {
    if (playerId === null) return null;
    return game.recruitment?.market.players.find((player) => player.playerId === playerId) ?? null;
  }

  function playerName(playerId: string | null): string {
    return marketPlayer(playerId)?.displayName ?? 'Unlisted player';
  }

  function pickForReceipt(receipt: CapRushSpinReceipt) {
    return picks.find((pick) => pick.cardId === receipt.target.cardId) ?? null;
  }

  function receiptName(receipt: CapRushSpinReceipt): string {
    return playerName(pickForReceipt(receipt)?.playerId ?? null);
  }

  function mutationNames(receipt: CapRushSpinReceipt): string {
    return [receipt.entry, ...(receipt.additionalEntries ?? [])]
      .map((entry) => mutationNameOf(entry.mutationId))
      .join(' / ');
  }

  function purchaseCostSummary(): string {
    return PURCHASE_OPTIONS.map(
      (option) =>
        `${capRushSpinPurchaseLabel(option)} ${exactMoney(CAP_RUSH_SPIN_PURCHASES[option].priceDollars)}`,
    ).join(' · ');
  }

  function ratingChanges(
    receipt: CapRushSpinReceipt,
  ): { label: string; from: number; to: number }[] {
    const baseline = marketPlayer(pickForReceipt(receipt)?.playerId ?? null)?.source.profile
      .ratings;
    if (baseline === undefined) return [];
    return REQUIRED_RATING_KEYS.filter(
      (key) => baseline[key] !== receipt.effective.ratings[key],
    ).map((key) => ({
      label: havocFieldLabel(key),
      from: baseline[key],
      to: receipt.effective.ratings[key],
    }));
  }

  function franchiseOf(seat: CapRushMultiplayerSeatId) {
    return game.locked?.seats[seat].franchise ?? game.franchises?.[seat] ?? null;
  }

  const spinTargetViews = $derived(
    picks.map((pick) => ({
      key: pick.playerId,
      slotLabel: null,
      name: playerName(pick.playerId),
      detail: `${pick.slot} · ${positionLabel(pick.slot)} · ${money(pick.salaryDollars)}`,
      mutated: receipts.some((receipt) => receipt.target.cardId === pick.cardId),
      facePlayer: marketPlayer(pick.playerId)?.source ?? null,
    })),
  );
  const spinPurchaseViews = $derived(
    PURCHASE_OPTIONS.map((purchase) => ({
      purchase,
      eligible: capRushSpinEligibility(localPayroll + spinSpend, purchase).eligible,
    })),
  );
  const spinReceiptViews = $derived(
    receipts.map((receipt) => ({
      key: receipt.receiptDigest,
      tier: receipt.tier,
      purchase: receipt.purchase,
      priceDollars: receipt.priceDollars,
      slot: receipt.target.slot,
      name: receiptName(receipt),
      facePlayer: marketPlayer(pickForReceipt(receipt)?.playerId ?? null)?.source ?? null,
      mutations: [receipt.entry, ...(receipt.additionalEntries ?? [])],
      mutationNames: mutationNames(receipt),
    })),
  );
  const spinClosedMessage = $derived(
    decisionOpen
      ? null
      : !purchasesLeft || allTargetsMutated
        ? {
            title: 'All five mutation purchases are used.',
            body: 'Confirm your roster to close the mutation window.',
          }
        : {
            title: 'No spin fits the normal cap.',
            body: `${exactMoney(mutationBudget)} mutation budget left. ${purchaseCostSummary()}.`,
          },
  );
</script>

<div class="flex flex-col gap-4">
  {#snippet spinEffects(view: CapRushSpinReceiptView)}
    {@const receipt = receipts.find((entry) => entry.receiptDigest === view.key)}
    {#if receipt !== undefined}
      {@const changes = ratingChanges(receipt)}
      {@const physical = receipt.effective.physical}
      {#if changes.length > 0 || physical.heightInches !== physical.baselineHeightInches || physical.wingspanDeltaInches !== 0}
        <dl
          class="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-line-soft pt-1.5 text-[11px]"
        >
          {#each changes as change (change.label)}
            <div class="flex items-baseline gap-1">
              <dt class="text-muted-foreground">{change.label}</dt>
              <dd class="font-mono font-semibold tabular-nums">
                {change.from}<span aria-hidden="true">→</span>{change.to}
              </dd>
            </div>
          {/each}
          {#if physical.heightInches !== physical.baselineHeightInches}
            <div class="flex items-baseline gap-1">
              <dt class="text-muted-foreground">Height</dt>
              <dd class="font-mono font-semibold tabular-nums">
                {physical.baselineHeightInches}″<span aria-hidden="true">
                  →
                </span>{physical.heightInches}″
              </dd>
            </div>
          {/if}
          {#if physical.wingspanDeltaInches !== 0}
            <div class="flex items-baseline gap-1">
              <dt class="text-muted-foreground">Wingspan</dt>
              <dd class="font-mono font-semibold tabular-nums">
                +{physical.wingspanDeltaInches}″
              </dd>
            </div>
          {/if}
        </dl>
      {/if}
    {/if}
  {/snippet}

  <SectionHeading
    eyebrow="Preparation"
    title={variant === 'roulette' ? 'Mutation window' : 'Roster lock'}
    level={2}
  />

  <div class="grid gap-3 lg:grid-cols-2">
    {#each seats as seat (seat)}
      {@const summary = seatPayrollSummary(game, seat)}
      {@const franchise = franchiseOf(seat)}
      {@const team = franchise !== null && art !== null ? art.teamFor(franchise.franchiseId) : null}
      <Panel as="section" padding="none" class="flex min-w-0 flex-col gap-2.5 p-3">
        <header class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex min-w-0 items-center gap-2">
            {#if team !== null && art !== null}
              <TeamLogo
                manifest={art.manifest}
                franchiseId={team.franchiseId}
                teamExternalId={team.teamExternalId}
                className="h-7 w-7"
              />
            {/if}
            <div class="min-w-0">
              <p class="truncate font-display text-base font-extrabold tracking-tight uppercase">
                {franchise?.displayName ?? seatLabelFor(seat, localSeat)}
              </p>
              <p class="ui-micro">
                {franchise === null ? seatLabelFor(seat, localSeat) : franchise.conference}
              </p>
            </div>
          </div>
          <span
            class="inline-flex shrink-0 rounded-full border px-1.5 py-0.5 text-right font-mono text-[11px] leading-tight font-bold tracking-[0.04em] uppercase {capStatusClass(
              summary.status,
            )}"
          >
            {capStatusLabel(summary.status)}
          </span>
        </header>

        <CapRushMultiplayerRoster state={game} {seat} {localSeat} {art} />

        <dl
          class="flex flex-col gap-1 rounded-lg bg-surface-1 px-2.5 py-2 text-[11px] leading-snug"
        >
          <div class="flex items-baseline justify-between gap-2">
            <dt class="text-muted-foreground">Signed payroll</dt>
            <dd class="font-mono font-semibold tabular-nums">
              {exactMoney(summary.signedPayrollDollars)}
            </dd>
          </div>
          {#if summary.payrollDollars !== summary.signedPayrollDollars}
            <div class="flex items-baseline justify-between gap-2">
              <dt class="text-muted-foreground">Total commitments</dt>
              <dd class="font-mono font-semibold tabular-nums">
                {exactMoney(summary.payrollDollars)}
              </dd>
            </div>
          {/if}
          <div class="flex items-baseline justify-between gap-2">
            <dt class="text-muted-foreground">Remaining to limit</dt>
            <dd class="font-mono font-semibold tabular-nums">
              {exactMoney(summary.headroomDollars)}
            </dd>
          </div>
        </dl>
      </Panel>
    {/each}
  </div>

  {#if mutationWindow && localLock !== null}
    <Panel
      as="section"
      padding="none"
      class="flex flex-col gap-3 p-3 sm:p-4"
      aria-label="Mutations"
    >
      <SectionHeading
        eyebrow="Cap Roulette"
        title="Mutation spins"
        description="Mutation purchases draw from the normal cap. The roster hard limit applies to player payroll."
        level={3}
        align="center"
      >
        {#snippet actions()}
          <span class="ui-micro">{receipts.length} of 5 purchases used</span>
        {/snippet}
      </SectionHeading>

      <CapRushSpinDecision
        targets={spinTargetViews}
        purchases={spinPurchaseViews}
        receiptsCount={receipts.length}
        budgetDollars={mutationBudget}
        spendDollars={spinSpend}
        roomDollars={localSummary.headroomDollars}
        roomLabel="Payroll room to limit"
        formatMoney={exactMoney}
        {art}
        {busy}
        {decisionOpen}
        closedMessage={spinClosedMessage}
        tileSize="sm"
        targetGridClass="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5"
        spaced={false}
        onbuy={onpurchasemutation}
      />

      <div class="flex flex-wrap items-center gap-2">
        <Button tone="secondary" disabled={busy} onclick={onskipmutation}>Skip mutations</Button>
        <p class="ui-micro">Total spending {exactMoney(localPayroll + spinSpend)}</p>
      </div>
    </Panel>
  {/if}

  <Panel as="section" padding="none" class="flex flex-col gap-2 p-3 sm:p-4">
    <SectionHeading level={3} size="sm" title="Lock the rosters" align="center" />
    <div class="flex flex-wrap items-center gap-3">
      <Button tone="primary" disabled={busy || localConfirmed} onclick={onconfirmlock}>
        {localConfirmed ? 'You confirmed' : 'Confirm roster'}
      </Button>
      <p class="text-xs leading-snug" role="status">
        {#if localConfirmed}
          You confirmed · {opponentConfirmed ? 'Opponent confirmed' : 'Waiting for opponent'}
        {:else if opponentConfirmed}
          Opponent confirmed · Waiting for you
        {:else}
          Waiting for both seats
        {/if}
      </p>
    </div>
  </Panel>

  {#if mutationWindow && receipts.length > 0}
    <Panel as="section" padding="none" class="flex flex-col gap-2 p-3 sm:p-4">
      <CapRushSpinReceipts
        receipts={spinReceiptViews}
        spendDollars={spinSpend}
        formatMoney={exactMoney}
        {art}
        previousGridClass="sm:grid-cols-2"
        receiptEffects={spinEffects}
      />
    </Panel>
  {/if}
</div>
