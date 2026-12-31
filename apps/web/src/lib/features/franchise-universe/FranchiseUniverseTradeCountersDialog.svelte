<script lang="ts">
  import type {
    FranchiseId,
    UniverseState,
    UniverseTradeCounter,
    PlayerId,
    TradeProposal,
  } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import FranchiseUniverseOfferDeckDialog from './FranchiseUniverseOfferDeckDialog.svelte';
  import FranchiseUniverseTradeCapLines from './FranchiseUniverseTradeCapLines.svelte';
  import FranchiseUniverseTradePackage from './FranchiseUniverseTradePackage.svelte';
  import { ownerAbbrOf } from './universe-presentation-teams.ts';
  import { teamPayrollDollarsOf } from './universe-presentation.js';
  import {
    formatSignedValue,
    tradeCapLinesOf,
    tradeProposalLines,
    type TradeCapLineDisplay,
  } from './universe-trade.js';

  let {
    run,
    open,
    onOpenChange,
    busy,
    error,
    counters,
    playerValueById = undefined,
    assetValueById = undefined,
    statLineByPlayerId = undefined,
    onLoad,
    onRetry,
  }: {
    run: UniverseState;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    busy: boolean;
    error: string | null;
    counters: readonly UniverseTradeCounter[];
    /** Optional pricing/stat context so package lines match the builder rows. */
    playerValueById?: ReadonlyMap<string, number> | undefined;
    assetValueById?: ReadonlyMap<string, number> | undefined;
    statLineByPlayerId?: ReadonlyMap<string, string> | undefined;
    onLoad: (counter: UniverseTradeCounter) => void;
    onRetry: () => void;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);
  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const playerById = $derived(new Map(run.players.map((player) => [player.playerId, player])));
  const assetById = $derived(new Map(run.draftAssets.map((asset) => [asset.pickId, asset])));

  function abbrOf(id: string): string {
    return ownerAbbrOf(id, teamById.get(id as FranchiseId));
  }

  function capLinesOf(proposal: TradeProposal): TradeCapLineDisplay[] {
    return tradeCapLinesOf(
      proposal,
      (teamId) => teamPayrollDollarsOf(run, teamId),
      (playerId) => playerById.get(playerId as PlayerId)?.contract.salaryDollars,
    ).map((line) => ({ label: abbrOf(line.teamId), ...line }));
  }

  function kindLabel(kind: UniverseTradeCounter['kind']): string {
    if (kind === 'add-sweetener') return 'Add sweetener';
    if (kind === 'three-team-package') return 'Three-team package';
    return 'Partner package';
  }

  const viewState = $derived<'loading' | 'error' | 'empty' | 'ready'>(
    busy ? 'loading' : error !== null ? 'error' : counters.length === 0 ? 'empty' : 'ready',
  );
  const title = $derived(
    busy
      ? 'Asking rival GMs…'
      : counters.length > 0
        ? `Counter-offers (${counters.length})`
        : 'Counter-offers',
  );

  function close(): void {
    onOpenChange(false);
  }
</script>

<FranchiseUniverseOfferDeckDialog
  {open}
  {onOpenChange}
  {scenarioId}
  closeLabel="Close counter-offers"
  kicker="Counter-offers"
  {title}
  description="Legal packages the rival GM would take instead. Load one into the builder to keep negotiating."
  showBadge={false}
  {viewState}
  items={counters}
  itemKey={(counter) => counter.counterId}
  partnerLabel={(counter) => counter.partnerTeamName}
  dotsLabel="Counter-offers"
  resetKey={open}
>
  {#snippet loading()}
    <div class="hs-offer-state">
      <p class="hs-offer-state-copy">
        Putting your package to the rival front offices — they are building legal counters…
      </p>
      <LoadingState variant="skeleton" lines={4} title="Building counter-offers…" />
    </div>
  {/snippet}

  {#snippet error()}
    <div class="hs-offer-state">
      <Alert tone="danger" title="Counter search failed">{error}</Alert>
      <div class="hs-offer-state-actions">
        <Button size="sm" tone="secondary" onclick={onRetry}>Try again</Button>
        <Button size="sm" tone="ghost" onclick={close}>Close</Button>
      </div>
    </div>
  {/snippet}

  {#snippet empty()}
    <div class="hs-offer-state">
      <EmptyState
        surface="none"
        title="No automatic counters"
        message="No legal counter-offers found for this package. Adjust the pieces in the builder, then ask again."
      />
      <div class="hs-offer-state-actions">
        <Button size="sm" tone="secondary" onclick={close}>Back to builder</Button>
      </div>
    </div>
  {/snippet}

  {#snippet card(counter)}
    {@const lines = tradeProposalLines(
      counter.proposal,
      run.userTeamId,
      playerById,
      assetById,
      abbrOf,
      scenarioId,
      { valueByPlayerId: playerValueById, valueByAssetId: assetValueById, statLineByPlayerId },
    )}
    <article class="trade-counter-card">
      <div class="trade-counter-head">
        <div class="trade-counter-title">
          <Badge tone={counter.kind === 'add-sweetener' ? 'accent' : 'neutral'}>
            {kindLabel(counter.kind)}
          </Badge>
          <span class="trade-counter-net" data-tone={counter.userNetGain >= 0 ? 'good' : 'bad'}>
            You {formatSignedValue(counter.userNetGain)}
          </span>
          <span class="trade-counter-net" data-tone={counter.partnerNetGain >= 0 ? 'good' : 'bad'}>
            Them {formatSignedValue(counter.partnerNetGain)}
          </span>
        </div>
      </div>
      <strong class="trade-counter-summary">{counter.summary}</strong>
      <FranchiseUniverseTradePackage
        sent={lines.sent}
        received={lines.received}
        compact
        sentTeam={teamById.get(run.userTeamId) ?? null}
        receivedTeam={lines.receivedFromTeamId !== null
          ? (teamById.get(lines.receivedFromTeamId as FranchiseId) ?? null)
          : null}
        seasonKey={run.seasonKey}
      />
      <FranchiseUniverseTradeCapLines lines={capLinesOf(counter.proposal)} {scenarioId} />
      <div class="trade-counter-actions">
        <Button size="sm" tone="primary" onclick={() => onLoad(counter)}>Load into builder</Button>
      </div>
    </article>
  {/snippet}
</FranchiseUniverseOfferDeckDialog>

<style>
  :global(.trade-counter-card) {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.9rem 0.95rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    border-left: 3px solid var(--trade-gold, #ffda46);
    border-radius: 0.4rem;
    background: linear-gradient(180deg, rgb(14 17 23 / 0.78), rgb(9 11 15 / 0.65));
  }

  :global(.trade-counter-head) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
    min-width: 0;
  }

  :global(.trade-counter-title) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  :global(.trade-counter-net) {
    padding: 0.16rem 0.45rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
    border-radius: 0.22rem;
    background: rgb(8 11 15 / 0.5);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
  }

  :global(.trade-counter-net[data-tone='good']) {
    border-color: color-mix(in oklab, var(--hs-good, #2ec971) 36%, transparent);
    color: #8ee6b2;
  }

  :global(.trade-counter-net[data-tone='bad']) {
    border-color: color-mix(in oklab, var(--hs-bad, #ef4d4d) 36%, transparent);
    color: #fca5a5;
  }

  :global(.trade-counter-summary) {
    display: block;
    font-size: 0.92rem;
    font-weight: 700;
    line-height: 1.35;
  }

  :global(.trade-counter-actions) {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  :global(.trade-counter-actions .ui-btn) {
    flex: 1 1 auto;
  }

  @media (min-width: 600px) {
    :global(.trade-counter-actions) {
      justify-content: flex-end;
    }

    :global(.trade-counter-actions .ui-btn) {
      flex: 0 0 auto;
    }
  }
</style>
