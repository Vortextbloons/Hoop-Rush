<script lang="ts">
  import type {
    TradeOffer,
    TradeProposal,
    UniverseState,
    UniverseTradeBlock,
    UniverseTradeCounter,
    UniverseTradeEvaluationView,
    UniverseTradeShopTarget,
  } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import DialogShell from '#lib/components/ui/DialogShell.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import TeamBadge from '#lib/components/basketball/TeamBadge.svelte';
  import type { FranchiseController } from '#lib/franchise/app-controller.svelte.ts';
  import {
    assetLabel,
    buildTradeProposal,
    formatDollars,
    overallOf,
    ownedAssets,
    proposalHasPieces,
    selectionFromProposal,
    teamNameMapOf,
    tradeablePlayers,
    type TradeSelection,
  } from './view-models.ts';

  let { controller }: { controller: FranchiseController } = $props();

  const run = $derived(controller.state);
  const names = $derived(run === null ? new Map<string, string>() : teamNameMapOf(run));
  const partners = $derived(run === null ? [] : run.teams.filter((team) => team.teamId !== run.userTeamId));
  const pendingOffers = $derived((run?.incomingTradeOffers ?? []).filter((offer) => offer.status === 'pending'));

  let block = $state<UniverseTradeBlock | null>(null);
  let blockError = $state<string | null>(null);
  let blockLoading = $state(false);

  let partnerTeamId = $state('');
  let outPlayers = $state<string[]>([]);
  let outAssets = $state<string[]>([]);
  let inPlayers = $state<string[]>([]);
  let inAssets = $state<string[]>([]);
  let evaluation = $state<UniverseTradeEvaluationView | null>(null);
  let evaluationError = $state<string | null>(null);
  let evaluating = $state(false);
  let counters = $state<UniverseTradeCounter[]>([]);
  let countersLoading = $state(false);

  let shopTarget = $state('');
  let shopOffers = $state<TradeOffer[]>([]);
  let shopError = $state<string | null>(null);
  let shopLoading = $state(false);

  // Counter-offer editor for an incoming offer (edit-hot-seat-incoming-offer).
  let counterOfferId = $state<string | null>(null);
  let counterPartnerName = $state('');
  let counterOutPlayers = $state<string[]>([]);
  let counterOutAssets = $state<string[]>([]);
  let counterInPlayers = $state<string[]>([]);
  let counterInAssets = $state<string[]>([]);
  let counterError = $state<string | null>(null);
  let counterEvaluation = $state<UniverseTradeEvaluationView | null>(null);
  let counterEvaluating = $state(false);
  let counterDialogOpen = $state(false);
  const counterPartnerPlayers = $derived(
    run === null || counterOfferId === null ? [] : tradeablePlayers(run, counterPartnerTeamId(run, counterOfferId)),
  );
  const counterPartnerAssets = $derived(
    run === null || counterOfferId === null ? [] : ownedAssets(run, counterPartnerTeamId(run, counterOfferId)),
  );
  const counterProposal: TradeProposal | null = $derived(
    run === null || counterOfferId === null ? null : buildTradeProposal(run.userTeamId, counterSelection()),
  );
  function counterPartnerTeamId(current: UniverseState, offerId: string): string {
    return (current.incomingTradeOffers ?? []).find((offer) => offer.offerId === offerId)?.partnerTeamId ?? '';
  }
  function counterSelection(): TradeSelection {
    return {
      partnerTeamId: counterPartnerTeamId(run!, counterOfferId!),
      outgoingPlayerIds: counterOutPlayers,
      outgoingAssetIds: counterOutAssets,
      incomingPlayerIds: counterInPlayers,
      incomingAssetIds: counterInAssets,
    };
  }

  const partnerPlayers = $derived(run === null || partnerTeamId === '' ? [] : tradeablePlayers(run, partnerTeamId));
  const partnerAssetsList = $derived(run === null || partnerTeamId === '' ? [] : ownedAssets(run, partnerTeamId));
  const userPlayers = $derived(run === null ? [] : tradeablePlayers(run, run.userTeamId));
  const userAssets = $derived(run === null ? [] : ownedAssets(run, run.userTeamId));

  const selection: TradeSelection = $derived({
    partnerTeamId,
    outgoingPlayerIds: outPlayers,
    outgoingAssetIds: outAssets,
    incomingPlayerIds: inPlayers,
    incomingAssetIds: inAssets,
  });
  const proposal: TradeProposal | null = $derived(
    run === null || partnerTeamId === '' ? null : buildTradeProposal(run.userTeamId, selection),
  );
  const canExecute = $derived(proposal !== null && proposalHasPieces(selection) && !controller.isBusy);

  $effect(() => {
    const revision = controller.state?.revision;
    if (revision === undefined) return;
    void loadBlock(revision);
  });

  $effect(() => {
    if (partnerTeamId === '') {
      const first = partners[0];
      if (first !== undefined) partnerTeamId = first.teamId;
    }
  });

  $effect(() => {
    // A new partner invalidates the old package's incoming picks.
    partnerTeamId;
    inPlayers = [];
    inAssets = [];
    evaluation = null;
    counters = [];
  });

  async function loadBlock(revision: number): Promise<void> {
    blockLoading = true;
    blockError = null;
    try {
      const result = await controller.query('tradeBlock');
      if (controller.state?.revision !== revision) return;
      block = result;
    } catch (error) {
      if (controller.state?.revision === revision) {
        blockError = error instanceof Error ? error.message : 'Trade block could not be loaded.';
      }
    } finally {
      if (controller.state?.revision === revision) blockLoading = false;
    }
  }

  function toggle(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id];
  }

  function playerName(playerId: string): string {
    const player = run?.players.find((entry) => entry.playerId === playerId);
    return player?.displayName ?? playerId;
  }

  function pieceSummary(side: TradeProposal['sides'][number]): string {
    const players = side.playerIds.map(playerName).join(', ');
    const assets = side.assetIds
      .map((id) => {
        const asset = run?.draftAssets.find((entry) => entry.pickId === id);
        return asset === undefined ? id : assetLabel(asset, names);
      })
      .join(', ');
    return [players, assets].filter((part) => part !== '').join(' + ') || 'Nothing';
  }

  async function evaluate(): Promise<void> {
    if (proposal === null) return;
    evaluating = true;
    evaluationError = null;
    counters = [];
    try {
      evaluation = await controller.query('evaluateTrade', { proposal }, { force: true });
    } catch (error) {
      evaluationError = error instanceof Error ? error.message : 'Trade could not be evaluated.';
    } finally {
      evaluating = false;
    }
  }

  async function loadCounters(): Promise<void> {
    if (proposal === null) return;
    countersLoading = true;
    try {
      counters = (await controller.query('tradeCounters', { proposal, maxCounters: 5 }, { force: true })) ?? [];
    } catch (error) {
      evaluationError = error instanceof Error ? error.message : 'Counters could not be loaded.';
    } finally {
      countersLoading = false;
    }
  }

  function applyProposal(next: TradeProposal): void {
    const current = controller.state;
    if (current === null) return;
    const mine = next.sides.find((side) => side.teamId === current.userTeamId);
    const theirs = next.sides.find((side) => side.teamId !== current.userTeamId);
    if (mine === undefined || theirs === undefined) return;
    partnerTeamId = theirs.teamId;
    outPlayers = [...mine.playerIds];
    outAssets = [...mine.assetIds];
    inPlayers = [...theirs.playerIds];
    inAssets = [...theirs.assetIds];
    evaluation = null;
  }

  function openCounter(offer: { offerId: string; partnerTeamName: string; partnerTeamId: string; proposal: TradeProposal }): void {
    const current = controller.state;
    if (current === null) return;
    const selection = selectionFromProposal(offer.proposal, current.userTeamId);
    if (selection === null) return;
    counterOfferId = offer.offerId;
    counterPartnerName = offer.partnerTeamName;
    counterOutPlayers = [...selection.outgoingPlayerIds];
    counterOutAssets = [...selection.outgoingAssetIds];
    counterInPlayers = [...selection.incomingPlayerIds];
    counterInAssets = [...selection.incomingAssetIds];
    counterError = null;
    counterEvaluation = null;
    counterDialogOpen = true;
  }

  function closeCounter(): void {
    counterOfferId = null;
    counterDialogOpen = false;
  }

  async function evaluateCounter(): Promise<void> {
    if (counterProposal === null) return;
    counterEvaluating = true;
    counterError = null;
    try {
      counterEvaluation = await controller.query('evaluateTrade', { proposal: counterProposal }, { force: true });
    } catch (error) {
      counterError = error instanceof Error ? error.message : 'Counter-offer could not be evaluated.';
    } finally {
      counterEvaluating = false;
    }
  }

  async function sendCounter(): Promise<void> {
    if (counterOfferId === null || counterProposal === null) return;
    if (!proposalHasPieces(counterSelection())) {
      counterError = 'Pick at least one piece on each side before sending the counter.';
      return;
    }
    const outcome = await controller.dispatch(
      { type: 'edit-hot-seat-incoming-offer', offerId: counterOfferId, proposal: counterProposal },
      'Sending counter-offer',
    );
    if (outcome !== null && outcome.result.status !== 'rejected') closeCounter();
    else if (outcome !== null) counterError = outcome.result.rejection?.message ?? outcome.result.summary;
  }

  async function executeProposal(next: TradeProposal): Promise<void> {
    await controller.dispatch({ type: 'execute-hot-seat-trade', proposal: next }, 'Making the trade');
    evaluation = null;
    counters = [];
    shopOffers = [];
  }

  async function shop(): Promise<void> {
    const current = controller.state;
    if (current === null || shopTarget === '') return;
    shopLoading = true;
    shopError = null;
    shopOffers = [];
    const isAsset = current.draftAssets.some((asset) => asset.pickId === shopTarget);
    const target: UniverseTradeShopTarget = isAsset
      ? { kind: 'draft-asset', assetId: shopTarget }
      : { kind: 'player', playerId: shopTarget as never };
    try {
      shopOffers = (await controller.query('shopTrade', { shopRequest: { teamId: current.userTeamId, target, maxOffers: 3 } })) ?? [];
    } catch (error) {
      shopError = error instanceof Error ? error.message : 'Trade finder could not search.';
    } finally {
      shopLoading = false;
    }
  }
</script>

{#if run !== null}
  <div class="grid gap-4">
    <Panel as="section" padding="md" aria-label="Incoming offers">
      <h3 class="font-display text-xl font-bold tracking-tight uppercase">Incoming offers</h3>
      {#if pendingOffers.length === 0}
        <EmptyState
          title="No offers waiting"
          message="Rival front offices will approach you as the season moves. You can also shop your own players below."
          surface="none"
        />
      {:else}
        <ul class="offer-list">
          {#each pendingOffers as offer (offer.offerId)}
            <li>
              <div class="min-w-0 flex-1">
                <p class="flex flex-wrap items-center gap-2 font-semibold">
                  <TeamBadge franchiseId={offer.partnerTeamId} displayName={offer.partnerTeamName} size="sm" />
                  {offer.partnerTeamName}
                  {#if offer.expiresSlot !== null}<Badge tone="neutral">Expires slot {offer.expiresSlot}</Badge>{/if}
                </p>
                <p class="mt-1 text-sm text-muted-foreground">
                  They want: {offer.proposal.sides
                    .filter((side) => side.teamId === run.userTeamId)
                    .map(pieceSummary)
                    .join('; ')}
                </p>
                <p class="text-sm text-muted-foreground">
                  You get: {offer.proposal.sides
                    .filter((side) => side.teamId === offer.partnerTeamId)
                    .map(pieceSummary)
                    .join('; ')}
                </p>
              </div>
              <div class="flex gap-2">
                <Button
                  size="sm"
                  tone="primary"
                  disabled={controller.isBusy}
                  onclick={() =>
                    void controller.dispatch(
                      { type: 'respond-hot-seat-incoming-offer', offerId: offer.offerId, action: 'accept' },
                      'Accepting offer',
                    )}
                >
                  Accept
                </Button>
                <Button
                  size="sm"
                  variant="surface"
                  disabled={controller.isBusy}
                  onclick={() =>
                    void controller.dispatch(
                      { type: 'respond-hot-seat-incoming-offer', offerId: offer.offerId, action: 'decline' },
                      'Declining offer',
                    )}
                >
                  Decline
                </Button>
                <Button size="sm" variant="chip" disabled={controller.isBusy} onclick={() => openCounter(offer)}>Counter</Button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </Panel>

    <Panel as="section" padding="md" aria-label="Trade builder">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h3 class="font-display text-xl font-bold tracking-tight uppercase">Build a trade</h3>
        <label class="text-sm font-semibold">
          Partner
          <select class="sel-input" bind:value={partnerTeamId} disabled={controller.isBusy}>
            {#each partners as team (team.teamId)}
              <option value={team.teamId}>{team.displayName}</option>
            {/each}
          </select>
        </label>
      </div>

      <div class="builder-grid mt-3">
        <fieldset>
          <legend>You send</legend>
          <ul class="piece-list">
            {#each userPlayers as player (player.playerId)}
              <li>
                <label>
                  <input
                    type="checkbox"
                    checked={outPlayers.includes(player.playerId)}
                    onchange={() => (outPlayers = toggle(outPlayers, player.playerId))}
                  />
                  <span
                    >{player.displayName}
                    <span class="text-muted-foreground">({overallOf(player)}) · {formatDollars(player.contract.salaryDollars)}</span></span
                  >
                </label>
              </li>
            {/each}
            {#each userAssets as asset (asset.pickId)}
              <li>
                <label>
                  <input
                    type="checkbox"
                    checked={outAssets.includes(asset.pickId)}
                    onchange={() => (outAssets = toggle(outAssets, asset.pickId))}
                  />
                  <span>{assetLabel(asset, names)}</span>
                </label>
              </li>
            {/each}
          </ul>
        </fieldset>
        <fieldset>
          <legend>You receive</legend>
          <ul class="piece-list">
            {#each partnerPlayers as player (player.playerId)}
              <li>
                <label>
                  <input
                    type="checkbox"
                    checked={inPlayers.includes(player.playerId)}
                    onchange={() => (inPlayers = toggle(inPlayers, player.playerId))}
                  />
                  <span
                    >{player.displayName}
                    <span class="text-muted-foreground">({overallOf(player)}) · {formatDollars(player.contract.salaryDollars)}</span></span
                  >
                </label>
              </li>
            {/each}
            {#each partnerAssetsList as asset (asset.pickId)}
              <li>
                <label>
                  <input
                    type="checkbox"
                    checked={inAssets.includes(asset.pickId)}
                    onchange={() => (inAssets = toggle(inAssets, asset.pickId))}
                  />
                  <span>{assetLabel(asset, names)}</span>
                </label>
              </li>
            {/each}
          </ul>
        </fieldset>
      </div>

      <div class="mt-4 flex flex-wrap gap-2">
        <Button variant="surface" loading={evaluating} disabled={!canExecute || evaluating} onclick={() => void evaluate()}>
          Evaluate trade
        </Button>
        <Button tone="primary" disabled={!canExecute} onclick={() => proposal !== null && void executeProposal(proposal)}>
          Propose &amp; execute
        </Button>
        <Button variant="chip" loading={countersLoading} disabled={!canExecute || countersLoading} onclick={() => void loadCounters()}>
          Find counters
        </Button>
      </div>
      <p class="mt-2 text-sm text-muted-foreground">
        Pick at least one piece on each side. Evaluation runs the same legality and GM-acceptance checks as execution, in the worker.
      </p>

      {#if evaluationError !== null}
        <Alert tone="danger" title="Evaluation failed">{evaluationError}</Alert>
      {/if}
      {#if evaluation !== null}
        <div class="mt-3 grid gap-2" aria-label="Trade evaluation">
          <p class="flex flex-wrap items-center gap-2">
            {#if evaluation.legal}<Badge tone="positive">Legal</Badge>{:else}<Badge tone="negative">Illegal</Badge>{/if}
            {#if evaluation.partnerAccepted}<Badge tone="positive">Partner accepts</Badge>{:else}<Badge tone="accent">Partner says no</Badge
              >{/if}
            {#if evaluation.acceptedByAll}<Badge tone="positive">Accepted by all</Badge>{/if}
          </p>
          {#each evaluation.violations as violation (violation.code + violation.message)}
            <Alert tone="warning">{violation.message}</Alert>
          {/each}
          {#if evaluation.partner !== null}
            <p class="text-sm text-muted-foreground">
              Partner valuation: incoming {Math.round(evaluation.partner.incomingValue)} vs outgoing
              {Math.round(evaluation.partner.outgoingValue)} (needs net +{Math.round(evaluation.partner.requiredNetGain)}).
            </p>
            {#each evaluation.partner.vetoes as veto (veto)}
              <p class="text-sm">Partner veto: {veto}</p>
            {/each}
          {/if}
        </div>
      {/if}

      {#if counters.length > 0}
        <div class="mt-4">
          <h4 class="font-display text-lg font-bold tracking-tight uppercase">Counter packages</h4>
          <ul class="offer-list">
            {#each counters as counter (counter.counterId)}
              <li>
                <div class="min-w-0 flex-1">
                  <p class="font-semibold">{counter.partnerTeamName}</p>
                  <p class="mt-1 text-sm text-muted-foreground">{counter.summary}</p>
                </div>
                <Button size="sm" variant="chip" onclick={() => applyProposal(counter.proposal)}>Load package</Button>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </Panel>

    <Panel as="section" padding="md" aria-label="Trade finder">
      <h3 class="font-display text-xl font-bold tracking-tight uppercase">Shop a piece</h3>
      <p class="mt-1 text-sm text-muted-foreground">Let rival front offices come to one of your players or picks.</p>
      <div class="mt-3 flex flex-wrap items-end gap-2">
        <label class="text-sm font-semibold">
          Your piece
          <select class="sel-input" bind:value={shopTarget}>
            <option value="">Choose a player or pick…</option>
            <optgroup label="Players">
              {#each userPlayers as player (player.playerId)}
                <option value={player.playerId}>{player.displayName} ({overallOf(player)} OVR)</option>
              {/each}
            </optgroup>
            <optgroup label="Draft assets">
              {#each userAssets as asset (asset.pickId)}
                <option value={asset.pickId}>{assetLabel(asset, names)}</option>
              {/each}
            </optgroup>
          </select>
        </label>
        <Button variant="surface" loading={shopLoading} disabled={shopTarget === '' || shopLoading} onclick={() => void shop()}>
          Find offers
        </Button>
      </div>
      {#if shopError !== null}
        <Alert tone="danger" title="Trade finder failed">{shopError}</Alert>
      {:else if shopOffers.length > 0}
        <ul class="offer-list mt-3">
          {#each shopOffers as offer (offer.offerId)}
            <li>
              <div class="min-w-0 flex-1">
                <p class="flex flex-wrap items-center gap-2 font-semibold">
                  <TeamBadge
                    franchiseId={offer.partnerTeamId}
                    displayName={names.get(offer.partnerTeamId) ?? offer.partnerTeamId}
                    size="sm"
                  />
                  {names.get(offer.partnerTeamId) ?? offer.partnerTeamId}
                  <Badge tone="neutral">{offer.partnerPersonality.replaceAll('-', ' ')}</Badge>
                </p>
                <p class="mt-1 text-sm text-muted-foreground">
                  You get: {offer.proposal.sides
                    .filter((side) => side.teamId === offer.partnerTeamId)
                    .map(pieceSummary)
                    .join('; ')}
                </p>
              </div>
              <Button size="sm" tone="primary" disabled={controller.isBusy} onclick={() => void executeProposal(offer.proposal)}>
                Execute
              </Button>
            </li>
          {/each}
        </ul>
      {:else if shopTarget !== '' && !shopLoading}
        <p class="mt-3 text-sm text-muted-foreground">No offers yet for that piece. Try the builder above.</p>
      {/if}
    </Panel>

    <Panel as="section" padding="md" aria-label="Trade block">
      <h3 class="font-display text-xl font-bold tracking-tight uppercase">Trade block</h3>
      {#if blockLoading && block === null}
        <p class="mt-2 text-sm text-muted-foreground" role="status">Pricing the market…</p>
      {:else if blockError !== null}
        <Alert tone="warning" title="Trade block unavailable">{blockError}</Alert>
      {:else if block !== null}
        <p class="mt-1 text-sm text-muted-foreground">
          <strong class="text-foreground">{block.direction.label}</strong> — {block.direction.summary}
        </p>
        <div class="table-scroll mt-3">
          <table>
            <caption class="sr-only">Your trade block</caption>
            <thead>
              <tr><th scope="col">Player</th><th scope="col">OVR</th><th scope="col">Salary</th><th scope="col">Market tags</th></tr>
            </thead>
            <tbody>
              {#each block.players as player (player.playerId)}
                <tr>
                  <td
                    >{player.displayName}<span class="block text-sm text-muted-foreground"
                      >{player.age} yrs · {player.yearsRemaining}y left</span
                    ></td
                  >
                  <td>{player.overall}</td>
                  <td>{formatDollars(player.salaryDollars)}</td>
                  <td>
                    <span class="flex flex-wrap gap-1">
                      {#each player.tags as tag (tag)}<Badge tone="neutral">{tag.replaceAll('-', ' ')}</Badge>{/each}
                    </span>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if block.assets.length > 0}
          <p class="mt-3 text-sm font-semibold">Your picks on the block</p>
          <ul class="mt-1 flex flex-wrap gap-1.5">
            {#each block.assets as asset (asset.assetId)}
              <li><Badge tone="neutral">{asset.label}</Badge></li>
            {/each}
          </ul>
        {/if}
        {#each block.rumors as rumor (rumor.rumorId)}
          <p class="mt-2 text-sm text-muted-foreground">Rumor: {rumor.headline} — {rumor.detail}</p>
        {/each}
      {:else}
        <EmptyState title="Trade block not loaded" message="It loads automatically when you open this tab." surface="none" />
      {/if}
    </Panel>
  </div>

  <DialogShell
    bind:open={counterDialogOpen}
    size="lg"
    title={counterPartnerName === '' ? 'Counter-offer' : `Counter ${counterPartnerName}`}
    onOpenChange={(open) => {
      if (!open) closeCounter();
    }}
  >
    <p class="text-sm text-muted-foreground">
      Edit the package either way. Sending executes immediately if {counterPartnerName} accepts the edited deal; a rejection leaves the original
      offer on the table.
    </p>
    <div class="builder-grid mt-3">
      <fieldset>
        <legend>You send</legend>
        <ul class="piece-list">
          {#each userPlayers as player (player.playerId)}
            <li>
              <label>
                <input
                  type="checkbox"
                  checked={counterOutPlayers.includes(player.playerId)}
                  onchange={() => {
                    counterOutPlayers = toggle(counterOutPlayers, player.playerId);
                    counterEvaluation = null;
                  }}
                />
                <span
                  >{player.displayName}
                  <span class="text-muted-foreground">({overallOf(player)}) · {formatDollars(player.contract.salaryDollars)}</span></span
                >
              </label>
            </li>
          {/each}
          {#each userAssets as asset (asset.pickId)}
            <li>
              <label>
                <input
                  type="checkbox"
                  checked={counterOutAssets.includes(asset.pickId)}
                  onchange={() => {
                    counterOutAssets = toggle(counterOutAssets, asset.pickId);
                    counterEvaluation = null;
                  }}
                />
                <span>{assetLabel(asset, names)}</span>
              </label>
            </li>
          {/each}
        </ul>
      </fieldset>
      <fieldset>
        <legend>You receive</legend>
        <ul class="piece-list">
          {#each counterPartnerPlayers as player (player.playerId)}
            <li>
              <label>
                <input
                  type="checkbox"
                  checked={counterInPlayers.includes(player.playerId)}
                  onchange={() => {
                    counterInPlayers = toggle(counterInPlayers, player.playerId);
                    counterEvaluation = null;
                  }}
                />
                <span
                  >{player.displayName}
                  <span class="text-muted-foreground">({overallOf(player)}) · {formatDollars(player.contract.salaryDollars)}</span></span
                >
              </label>
            </li>
          {/each}
          {#each counterPartnerAssets as asset (asset.pickId)}
            <li>
              <label>
                <input
                  type="checkbox"
                  checked={counterInAssets.includes(asset.pickId)}
                  onchange={() => {
                    counterInAssets = toggle(counterInAssets, asset.pickId);
                    counterEvaluation = null;
                  }}
                />
                <span>{assetLabel(asset, names)}</span>
              </label>
            </li>
          {/each}
        </ul>
      </fieldset>
    </div>
    {#if counterError !== null}
      <div class="mt-3"><Alert tone="danger" title="Counter-offer failed">{counterError}</Alert></div>
    {/if}
    {#if counterEvaluation !== null}
      <p class="mt-3 flex flex-wrap items-center gap-2 text-sm">
        {#if counterEvaluation.legal}<Badge tone="positive">Legal</Badge>{:else}<Badge tone="negative">Illegal</Badge>{/if}
        {#if counterEvaluation.partnerAccepted}<Badge tone="positive">Partner accepts</Badge>{:else}<Badge tone="accent"
            >Partner says no</Badge
          >{/if}
      </p>
      {#each counterEvaluation.violations as violation (violation.code + violation.message)}
        <Alert tone="warning">{violation.message}</Alert>
      {/each}
    {/if}
    {#snippet footer()}
      <Button variant="surface" disabled={controller.isBusy || counterEvaluating} onclick={closeCounter}>Cancel</Button>
      <Button
        variant="chip"
        loading={counterEvaluating}
        disabled={controller.isBusy || counterEvaluating}
        onclick={() => void evaluateCounter()}
      >
        Evaluate
      </Button>
      <Button tone="primary" loading={controller.isBusy} disabled={controller.isBusy} onclick={() => void sendCounter()}>
        Send counter-offer
      </Button>
    {/snippet}
  </DialogShell>
{/if}

<style>
  .sel-input {
    max-width: 100%;
  }
  .builder-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
    gap: 0.75rem;
  }
  .builder-grid fieldset {
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius);
    margin: 0;
    padding: 0.75rem;
  }
  .builder-grid legend {
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    padding: 0 0.375rem;
  }
  .piece-list {
    display: grid;
    gap: 0.25rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .piece-list label {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    cursor: pointer;
    font-size: 0.9375rem;
  }
  .offer-list {
    display: grid;
    gap: 0.375rem;
    list-style: none;
    margin: 0.75rem 0 0;
    padding: 0;
  }
  .offer-list li {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-control-radius-sm);
    padding: 0.625rem 0.75rem;
  }
</style>
