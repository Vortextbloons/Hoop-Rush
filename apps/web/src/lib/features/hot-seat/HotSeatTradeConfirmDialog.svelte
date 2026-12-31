<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type {
    FranchiseId,
    HotSeatState,
    HotSeatTeamTradeEvaluationView,
    PlayerId,
    TradeProposal,
  } from '@hoop-rush/data-contracts';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import HotSeatTradeCapLines from './HotSeatTradeCapLines.svelte';
  import HotSeatTradeClosenessBar from './HotSeatTradeClosenessBar.svelte';
  import HotSeatTradePackage from './HotSeatTradePackage.svelte';
  import { ownerAbbrOf } from './hot-seat-presentation-teams.ts';
  import { teamPayrollDollarsOf } from './hot-seat-presentation.js';
  import { CircleAlert, Sparkles } from '@lucide/svelte';
  import {
    tradeCapLinesOf,
    tradePartnerClosenessOf,
    tradeProposalLines,
    type TradeBlockerView,
    type TradeCapLineDisplay,
  } from './hot-seat-trade.js';

  let {
    run,
    open,
    onOpenChange,
    title,
    description,
    confirmLabel = 'Execute trade',
    cancelLabel = 'Cancel',
    busy = false,
    proposal,
    partnerEvaluation = null,
    blockers = [],
    canExecute = true,
    onAskCounters = undefined,
    onConfirm,
  }: {
    run: HotSeatState;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description: string;
    confirmLabel?: string;
    cancelLabel?: string;
    busy?: boolean;
    proposal: TradeProposal | null;
    /** Rival GM evaluation for builder deals, when the room already priced it. */
    partnerEvaluation?: HotSeatTeamTradeEvaluationView | null;
    /** Rule violations and vetoes freezing this package, shown in review mode. */
    blockers?: readonly TradeBlockerView[];
    /** False in review mode: the confirm button stays disabled with its reasons listed. */
    canExecute?: boolean;
    /** When set (and the deal cannot execute), offers the counters pop-up instead. */
    onAskCounters?: (() => void) | undefined;
    onConfirm: () => void;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);
  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const playerById = $derived(new Map(run.players.map((player) => [player.playerId, player])));
  const assetById = $derived(new Map(run.draftAssets.map((asset) => [asset.pickId, asset])));

  function abbrOf(id: string): string {
    return ownerAbbrOf(id, teamById.get(id as FranchiseId));
  }

  const lines = $derived(
    proposal === null
      ? { sent: [], received: [] }
      : tradeProposalLines(proposal, run.userTeamId, playerById, assetById, abbrOf, scenarioId),
  );
  const capLines: TradeCapLineDisplay[] = $derived(
    proposal === null
      ? []
      : tradeCapLinesOf(
          proposal,
          (teamId) => teamPayrollDollarsOf(run, teamId),
          (playerId) => playerById.get(playerId as PlayerId)?.contract.salaryDollars,
        ).map((line) => ({ label: abbrOf(line.teamId), ...line })),
  );
  const closeness = $derived(tradePartnerClosenessOf(partnerEvaluation));
  const partnerLabel = $derived(
    partnerEvaluation === null
      ? null
      : (teamById.get(partnerEvaluation.teamId)?.abbreviation ?? abbrOf(partnerEvaluation.teamId)),
  );

  function cancel(): void {
    onOpenChange(false);
  }
</script>

<DialogShell
  {open}
  {onOpenChange}
  size="md"
  layout="sheet"
  zLayer="top"
  grabHandle
  closeLabel={cancelLabel}
  contentClass="hs-theme trade-confirm-dialog"
  overlayClass="hs-dialog-overlay"
>
  {#snippet header()}
    <Dialog.Title class="trade-confirm-title">{title}</Dialog.Title>
    <Dialog.Description class="trade-confirm-description">
      {description}
    </Dialog.Description>
  {/snippet}

  <div class="trade-confirm-body">
    {#if proposal !== null}
      <HotSeatTradePackage sent={lines.sent} received={lines.received} compact />
    {/if}
    {#if blockers.length > 0}
      <ul class="trade-confirm-blockers" aria-label="Rule violations and rival vetoes">
        {#each blockers as blocker (blocker.message)}
          <li>
            <CircleAlert size={13} aria-hidden="true" />
            <span>
              {#if blocker.teamId !== null}<strong>{abbrOf(blocker.teamId)}</strong>
                ·{/if}
              {blocker.message}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
    {#if proposal !== null}
      <HotSeatTradeCapLines lines={capLines} {scenarioId} />
    {/if}
    {#if closeness !== null && partnerLabel !== null}
      <HotSeatTradeClosenessBar {closeness} teamLabel={partnerLabel} />
    {/if}
  </div>

  {#snippet footer()}
    <div class="trade-confirm-actions">
      {#if !canExecute && onAskCounters !== undefined}
        <Button
          tone="secondary"
          class="flex-1 sm:flex-initial"
          disabled={busy}
          onclick={() => onAskCounters?.()}
        >
          <Sparkles size={14} aria-hidden="true" /> Ask counters
        </Button>
      {/if}
      <Button tone="secondary" class="flex-1 sm:flex-initial" disabled={busy} onclick={cancel}>
        {cancelLabel}
      </Button>
      <Button
        tone="primary"
        class="flex-1 sm:flex-initial"
        loading={busy}
        disabled={!canExecute}
        onclick={onConfirm}
      >
        {confirmLabel}
      </Button>
    </div>
  {/snippet}
</DialogShell>

<style>
  :global(.trade-confirm-dialog) {
    border-radius: 0.6rem;
    background: radial-gradient(60% 40% at 0% 0%, rgb(255 218 70 / 0.06), transparent 54%), #0b0f16;
    border-color: color-mix(in oklab, var(--hs-rim, #007ac1) 38%, rgb(243 241 235 / 0.18));
  }

  .trade-confirm-title {
    margin: 0;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.55rem;
    font-weight: 800;
    line-height: 0.98;
    text-transform: uppercase;
  }

  .trade-confirm-description {
    margin: 0.45rem 0 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.84rem;
    line-height: 1.45;
  }

  .trade-confirm-body {
    display: grid;
    gap: 0.7rem;
    margin-top: 0.9rem;
    min-width: 0;
  }

  .trade-confirm-blockers {
    display: grid;
    gap: 0.3rem;
    margin: 0;
    padding: 0.55rem 0.7rem;
    border: 1px solid rgb(239 77 77 / 0.3);
    border-radius: 0.4rem;
    background: rgb(239 77 77 / 0.08);
    list-style: none;
  }

  .trade-confirm-blockers li {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    min-width: 0;
    color: #fca5a5;
    font-size: 0.76rem;
    line-height: 1.4;
  }

  .trade-confirm-blockers li :global(svg) {
    flex: none;
    margin-top: 0.1rem;
  }

  .trade-confirm-blockers strong {
    color: #fecaca;
    font-weight: 800;
  }

  .trade-confirm-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
    width: 100%;
  }
</style>
