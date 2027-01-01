<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type { FranchiseId, UniverseState, UniverseTeamTradeEvaluationView, PlayerId, TradeProposal } from '@hoop-rush/data-contracts';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import FranchiseUniversePlayerProfileDialog from './FranchiseUniversePlayerProfileDialog.svelte';
  import FranchiseUniverseTradeCapLines from './FranchiseUniverseTradeCapLines.svelte';
  import FranchiseUniverseTradeClosenessBar from './FranchiseUniverseTradeClosenessBar.svelte';
  import FranchiseUniverseTradePackage from './FranchiseUniverseTradePackage.svelte';
  import { ownerAbbrOf } from './universe-presentation-teams.ts';
  import { teamPayrollDollarsOf } from './universe-presentation.js';
  import { ArrowRight, CircleAlert, Sparkles } from '@lucide/svelte';
  import {
    tradeCapLinesOf,
    tradePartnerClosenessOf,
    tradeProposalLines,
    type TradeBlockerView,
    type TradeCapLineDisplay,
  } from './universe-trade-verdict.ts';
  import { GraduationCap } from '@lucide/svelte';
  import { mentorTradeImpactOf } from './universe-trade-mentor.ts';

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
    statLineByPlayerId = undefined,
    onConfirm,
  }: {
    run: UniverseState;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description: string;
    confirmLabel?: string;
    cancelLabel?: string;
    busy?: boolean;
    proposal: TradeProposal | null;
    /** Rival GM evaluation for builder deals, when the room already priced it. */
    partnerEvaluation?: UniverseTeamTradeEvaluationView | null;
    /** Rule violations and vetoes freezing this package, shown in review mode. */
    blockers?: readonly TradeBlockerView[];
    /** False in review mode: the confirm button stays disabled with its reasons listed. */
    canExecute?: boolean;
    /** When set (and the deal cannot execute), offers the counters pop-up instead. */
    onAskCounters?: (() => void) | undefined;
    /** Optional stat context so package lines match the builder rows. */
    statLineByPlayerId?: ReadonlyMap<string, string> | undefined;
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
      : tradeProposalLines(proposal, run.userTeamId, playerById, assetById, abbrOf, scenarioId, { statLineByPlayerId }),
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
  const mentorImpact = $derived(mentorTradeImpactOf(run, proposal));
  const partnerLabel = $derived(
    partnerEvaluation === null ? null : (teamById.get(partnerEvaluation.teamId)?.abbreviation ?? abbrOf(partnerEvaluation.teamId)),
  );
  const sentTeam = $derived(teamById.get(run.userTeamId) ?? null);
  const receivedTeam = $derived.by(() => {
    if (proposal === null || proposal.sides.length < 2) return null;
    const userIndex = proposal.sides.findIndex((side) => side.teamId === run.userTeamId);
    if (userIndex < 0) return null;
    const predecessor = proposal.sides[(userIndex - 1 + proposal.sides.length) % proposal.sides.length];
    return predecessor === undefined ? null : (teamById.get(predecessor.teamId) ?? null);
  });

  function cancel(): void {
    onOpenChange(false);
  }

  // Clicking a player in the deal summary opens their profile on top.
  let profilePlayerId = $state<string | null>(null);
  const profilePlayer = $derived(
    profilePlayerId === null ? null : (run.players.find((player) => player.playerId === profilePlayerId) ?? null),
  );
</script>

<DialogShell
  {open}
  {onOpenChange}
  size="lg"
  layout="sheet"
  zLayer="top"
  grabHandle
  closeLabel={cancelLabel}
  contentClass="hs-theme trade-confirm-dialog"
  overlayClass="hs-dialog-overlay"
>
  {#snippet header()}
    <div class="trade-confirm-head">
      <div class="min-w-0">
        <p class="hs-kicker">Front office · {abbrOf(run.userTeamId)}</p>
        <Dialog.Title class="trade-confirm-title m-0 font-extrabold uppercase">{title}</Dialog.Title>
        <Dialog.Description class="trade-confirm-description">
          {description}
        </Dialog.Description>
      </div>
      {#if blockers.length > 0}
        <span class="trade-confirm-badge">
          <Badge tone="negative">
            {blockers.length} blocker{blockers.length === 1 ? '' : 's'}
          </Badge>
        </span>
      {:else if canExecute}
        <span class="trade-confirm-badge">
          <Badge tone="positive">Legal</Badge>
        </span>
      {/if}
    </div>
  {/snippet}

  <div class="trade-confirm-body">
    {#if proposal !== null}
      <FranchiseUniverseTradePackage
        sent={lines.sent}
        received={lines.received}
        compact
        {sentTeam}
        {receivedTeam}
        seasonKey={run.seasonKey}
        onViewPlayer={(playerId) => (profilePlayerId = playerId)}
      />
    {/if}
    {#if blockers.length > 0}
      <Alert tone="danger" title="Trade is illegal">
        {#snippet icon()}
          <CircleAlert size={16} aria-hidden="true" />
        {/snippet}
        <ul class="trade-confirm-blocker-list" aria-label="Rule violations and rival vetoes">
          {#each blockers as blocker (blocker.message)}
            <li>
              {#if blocker.teamId !== null}<strong>{abbrOf(blocker.teamId)}</strong> ·{/if}
              {blocker.message}
            </li>
          {/each}
        </ul>
      </Alert>
    {/if}
    {#if proposal !== null}
      <FranchiseUniverseTradeCapLines lines={capLines} {scenarioId} />
    {/if}
    {#if closeness !== null && partnerLabel !== null}
      <FranchiseUniverseTradeClosenessBar {closeness} teamLabel={partnerLabel} />
    {/if}
    {#if mentorImpact !== null}
      <Alert tone={mentorImpact.tone === 'warning' ? 'warning' : 'success'} title={mentorImpact.headline}>
        {#snippet icon()}
          <GraduationCap size={16} aria-hidden="true" />
        {/snippet}
        {mentorImpact.detail}
      </Alert>
    {/if}
  </div>

  {#snippet footer()}
    <div class="trade-confirm-actions">
      {#if !canExecute && onAskCounters !== undefined}
        <Button size="sm" tone="secondary" class="flex-1 sm:flex-initial" disabled={busy} onclick={() => onAskCounters?.()}>
          <Sparkles size={14} aria-hidden="true" /> Ask counters
        </Button>
      {/if}
      <Button size="sm" tone="secondary" class="flex-1 sm:flex-initial" disabled={busy} onclick={cancel}>
        {cancelLabel}
      </Button>
      <Button
        size="sm"
        tone="primary"
        class="flex-1 sm:flex-initial"
        loading={busy}
        disabled={!canExecute}
        title={canExecute ? undefined : 'Fix the violations above, then submit'}
        onclick={onConfirm}
      >
        {confirmLabel}
        {#if canExecute}
          <ArrowRight size={13} aria-hidden="true" />
        {/if}
      </Button>
    </div>
  {/snippet}
</DialogShell>

<FranchiseUniversePlayerProfileDialog {run} player={profilePlayer} zLayer="top" onClose={() => (profilePlayerId = null)} />

<style>
  :global(.trade-confirm-dialog) {
    border-radius: 0.6rem;
    background: radial-gradient(60% 40% at 0% 0%, rgb(255 218 70 / 0.06), transparent 54%), #0b0f16;
    border-color: color-mix(in oklab, var(--hs-rim) 38%, rgb(243 241 235 / 0.18));
  }

  :global(.trade-confirm-title) {
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.55rem;
    line-height: 0.98;
  }

  :global(.trade-confirm-description) {
    margin: 0.45rem 0 0;
    color: var(--hs-muted);
    font-size: 0.84rem;
    line-height: 1.45;
  }

  .trade-confirm-body {
    display: grid;
    gap: 0.7rem;
    margin-top: 0.9rem;
    min-width: 0;
  }

  .trade-confirm-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem 1rem;
    min-width: 0;
  }

  .trade-confirm-badge {
    flex: none;
    padding-top: 0.35rem;
    white-space: nowrap;
  }

  .trade-confirm-blocker-list {
    display: grid;
    gap: 0.3rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .trade-confirm-blocker-list li {
    min-width: 0;
    font-size: 0.76rem;
    line-height: 1.45;
  }

  .trade-confirm-blocker-list strong {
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
