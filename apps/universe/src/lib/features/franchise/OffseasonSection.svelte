<script lang="ts">
  import { UNIVERSE_ROLE_EXPECTATIONS } from '@hoop-rush/data-contracts';
  import type {
    UniverseDraftBoardView,
    UniverseDraftTradePreviewView,
    UniverseLotteryRevealView,
    UniverseOffseasonBoard,
    UniverseOffseasonOfferResult,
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
    normalizeExtensionOffer,
    normalizeFaBidTerms,
    normalizeSignAndTradeInput,
    overallOf,
    ownedAssets,
    phaseLabel,
    proposalHasPieces,
    teamNameMapOf,
    teamNameOf,
    tradeablePlayers,
    type TradeSelection,
  } from './view-models.ts';

  let { controller }: { controller: FranchiseController } = $props();

  const run = $derived(controller.state);
  const draft = $derived(run?.draft ?? null);
  const inDraftWindow = $derived(run !== null && (run.phase === 'lottery-and-draft' || draft !== null));

  let board = $state<UniverseDraftBoardView | null>(null);
  let lottery = $state<UniverseLotteryRevealView | null>(null);
  let offseason = $state<UniverseOffseasonBoard | null>(null);
  let loadError = $state<string | null>(null);

  interface BidDraft {
    contractType: string;
    salary: number;
    years: number;
    option: string;
    role: string;
    minutes: string;
    raisePercent: string;
    noTradeClause: boolean;
  }
  let bidDrafts = $state<Record<string, BidDraft>>({});
  let previews = $state<Record<string, UniverseOffseasonOfferResult>>({});
  let bidErrors = $state<Record<string, string>>({});
  let extDrafts = $state<Record<string, { salaryDollars: string; yearsRemaining: string }>>({});
  let extErrors = $state<Record<string, string>>({});

  const offseasonDelegated = $derived(offseason?.delegated ?? false);
  const names = $derived(run === null ? new Map<string, string>() : teamNameMapOf(run));
  const userPlayers = $derived(run === null ? [] : tradeablePlayers(run, run.userTeamId));
  const userAssets = $derived(run === null ? [] : ownedAssets(run, run.userTeamId));

  // Draft-night trade dialog state.
  let dtOpen = $state(false);
  let dtPartner = $state('');
  let dtOutPlayers = $state<string[]>([]);
  let dtOutAssets = $state<string[]>([]);
  let dtInPlayers = $state<string[]>([]);
  let dtInAssets = $state<string[]>([]);
  let dtPreview = $state<UniverseDraftTradePreviewView | null>(null);
  let dtError = $state<string | null>(null);
  let dtPreviewLoading = $state(false);
  const dtPartners = $derived(run === null ? [] : run.teams.filter((team) => team.teamId !== run.userTeamId));
  const dtPartnerPlayers = $derived(run === null || dtPartner === '' ? [] : tradeablePlayers(run, dtPartner));
  const dtPartnerAssets = $derived(run === null || dtPartner === '' ? [] : ownedAssets(run, dtPartner));
  const dtProposal = $derived(
    run === null || dtPartner === ''
      ? null
      : buildTradeProposal(run.userTeamId, {
          partnerTeamId: dtPartner,
          outgoingPlayerIds: dtOutPlayers,
          outgoingAssetIds: dtOutAssets,
          incomingPlayerIds: dtInPlayers,
          incomingAssetIds: dtInAssets,
        }),
  );

  // Sign-and-trade dialog state.
  let sntOpen = $state(false);
  let sntPlayerId = $state<string | null>(null);
  let sntSalary = $state(0);
  let sntYears = $state(3);
  let sntRole = $state('');
  let sntMinutes = $state('');
  let sntOutPlayers = $state<string[]>([]);
  let sntOutAssets = $state<string[]>([]);
  let sntError = $state<string | null>(null);
  const sntFa = $derived(
    offseason === null || sntPlayerId === null ? null : (offseason.freeAgents.find((fa) => fa.playerId === sntPlayerId) ?? null),
  );

  function togglePiece(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id];
  }

  $effect(() => {
    const revision = controller.state?.revision;
    if (revision === undefined) return;
    void loadBoards(revision);
  });

  async function loadBoards(revision: number): Promise<void> {
    loadError = null;
    try {
      const [nextBoard, nextLottery, nextOffseason] = await Promise.all([
        inDraftWindow ? controller.query('draftBoard') : Promise.resolve(null),
        inDraftWindow ? controller.query('lotteryView') : Promise.resolve(null),
        controller.state?.offseason != null ? controller.query('offseasonBoard') : Promise.resolve(null),
      ]);
      if (controller.state?.revision !== revision) return;
      board = nextBoard;
      lottery = nextLottery;
      offseason = nextOffseason;
      // Seed bid forms from each free agent's expected salary once.
      if (nextOffseason !== null) {
        const seeded: Record<string, BidDraft> = { ...bidDrafts };
        for (const fa of nextOffseason.freeAgents) {
          if (seeded[fa.playerId] === undefined) {
            seeded[fa.playerId] = {
              contractType: fa.birdRights ? 'bird-rights' : 'cap-space',
              salary: fa.expectedSalaryDollars,
              years: 3,
              option: 'none',
              role: '',
              minutes: '',
              raisePercent: '',
              noTradeClause: false,
            };
          }
        }
        bidDrafts = seeded;
      }
    } catch (error) {
      if (controller.state?.revision === revision) {
        loadError = error instanceof Error ? error.message : 'Draft and offseason boards could not be loaded.';
      }
    }
  }

  const lotteryRemaining = $derived(lottery === null ? 0 : Math.max(0, lottery.totalEntries - lottery.revealCount));

  async function previewBid(playerId: string): Promise<void> {
    const draftForm = bidDrafts[playerId];
    if (draftForm === undefined) return;
    const normalized = normalizeFaBidTerms(draftForm);
    if (!normalized.ok) {
      bidErrors = { ...bidErrors, [playerId]: normalized.error };
      return;
    }
    bidErrors = { ...bidErrors, [playerId]: '' };
    try {
      const result = await controller.query(
        'offseasonOfferPreview',
        {
          playerId: playerId as never,
          offer: {
            contractType: normalized.value.contractType as never,
            firstYearSalaryDollars: normalized.value.firstYearSalaryDollars,
            years: normalized.value.years,
            option: normalized.value.option as never,
            ...(normalized.value.role === undefined ? {} : { role: normalized.value.role }),
            ...(normalized.value.minutes === undefined ? {} : { minutes: normalized.value.minutes }),
            ...(normalized.value.raisePercent === undefined ? {} : { raisePercent: normalized.value.raisePercent }),
            ...(normalized.value.noTradeClause === undefined ? {} : { noTradeClause: normalized.value.noTradeClause }),
          },
        },
        { force: true },
      );
      if (result !== null) previews = { ...previews, [playerId]: result };
    } catch (error) {
      loadError = error instanceof Error ? error.message : 'Offer preview failed.';
    }
  }

  async function submitBid(playerId: string): Promise<void> {
    const draftForm = bidDrafts[playerId];
    if (draftForm === undefined) return;
    const normalized = normalizeFaBidTerms(draftForm);
    if (!normalized.ok) {
      bidErrors = { ...bidErrors, [playerId]: normalized.error };
      return;
    }
    bidErrors = { ...bidErrors, [playerId]: '' };
    await controller.dispatch(
      {
        type: 'submit-hot-seat-free-agent-bid',
        playerId: playerId as never,
        contractType: normalized.value.contractType as never,
        firstYearSalaryDollars: normalized.value.firstYearSalaryDollars,
        years: normalized.value.years,
        option: normalized.value.option as never,
        ...(normalized.value.role === undefined ? {} : { role: normalized.value.role }),
        ...(normalized.value.minutes === undefined ? {} : { minutes: normalized.value.minutes }),
        ...(normalized.value.raisePercent === undefined ? {} : { raisePercent: normalized.value.raisePercent }),
        ...(normalized.value.noTradeClause === undefined ? {} : { noTradeClause: normalized.value.noTradeClause }),
      },
      'Submitting offer',
    );
  }

  async function submitExtension(playerId: string): Promise<void> {
    const draftForm = extDrafts[playerId] ?? { salaryDollars: '', yearsRemaining: '' };
    const normalized = normalizeExtensionOffer(draftForm);
    if (!normalized.ok) {
      extErrors = { ...extErrors, [playerId]: normalized.error };
      return;
    }
    extErrors = { ...extErrors, [playerId]: '' };
    await controller.dispatch(
      {
        type: 'offer-hot-seat-extension',
        playerId: playerId as never,
        ...(normalized.value.salaryDollars === undefined ? {} : { salaryDollars: normalized.value.salaryDollars }),
        ...(normalized.value.yearsRemaining === undefined ? {} : { yearsRemaining: normalized.value.yearsRemaining }),
      },
      'Offering extension',
    );
  }

  function openSignAndTrade(playerId: string, expectedSalaryDollars: number): void {
    sntPlayerId = playerId;
    sntSalary = expectedSalaryDollars;
    sntYears = 3;
    sntRole = '';
    sntMinutes = '';
    sntOutPlayers = [];
    sntOutAssets = [];
    sntError = null;
    sntOpen = true;
  }

  async function submitSignAndTrade(): Promise<void> {
    if (sntPlayerId === null) return;
    const normalized = normalizeSignAndTradeInput({
      playerId: sntPlayerId,
      salary: sntSalary,
      years: sntYears,
      role: sntRole,
      minutes: sntMinutes,
      outgoingPlayerIds: sntOutPlayers,
      outgoingAssetIds: sntOutAssets,
    });
    if (!normalized.ok) {
      sntError = normalized.error;
      return;
    }
    const outcome = await controller.dispatch(
      {
        type: 'execute-hot-seat-sign-and-trade',
        playerId: normalized.value.playerId as never,
        firstYearSalaryDollars: normalized.value.firstYearSalaryDollars,
        years: normalized.value.years,
        option: normalized.value.option,
        outgoingPlayerIds: normalized.value.outgoingPlayerIds as never,
        outgoingAssetIds: normalized.value.outgoingAssetIds,
        ...(normalized.value.role === undefined ? {} : { role: normalized.value.role }),
        ...(normalized.value.minutes === undefined ? {} : { minutes: normalized.value.minutes }),
      },
      'Completing sign-and-trade',
    );
    if (outcome !== null && outcome.result.status !== 'rejected') {
      sntOpen = false;
      sntPlayerId = null;
    } else if (outcome !== null) {
      sntError = outcome.result.rejection?.message ?? outcome.result.summary;
    }
  }

  function openDraftTrade(): void {
    dtPartner = dtPartners[0]?.teamId ?? '';
    dtOutPlayers = [];
    dtOutAssets = [];
    dtInPlayers = [];
    dtInAssets = [];
    dtPreview = null;
    dtError = null;
    dtOpen = true;
  }

  async function previewDraftTrade(): Promise<void> {
    if (dtProposal === null) return;
    dtPreviewLoading = true;
    dtError = null;
    try {
      dtPreview = await controller.query('draftTradePreview', { proposal: dtProposal }, { force: true });
    } catch (error) {
      dtError = error instanceof Error ? error.message : 'Draft-night trade could not be priced.';
    } finally {
      dtPreviewLoading = false;
    }
  }

  async function executeDraftTrade(): Promise<void> {
    if (dtProposal === null) return;
    const selection: TradeSelection = {
      partnerTeamId: dtPartner,
      outgoingPlayerIds: dtOutPlayers,
      outgoingAssetIds: dtOutAssets,
      incomingPlayerIds: dtInPlayers,
      incomingAssetIds: dtInAssets,
    };
    if (!proposalHasPieces(selection)) {
      dtError = 'Pick at least one piece on each side.';
      return;
    }
    const outcome = await controller.dispatch(
      { type: 'execute-hot-seat-draft-trade', proposal: dtProposal },
      'Making the draft-night trade',
    );
    if (outcome !== null && outcome.result.status !== 'rejected') dtOpen = false;
    else if (outcome !== null) dtError = outcome.result.rejection?.message ?? outcome.result.summary;
  }

  function setBid(playerId: string, patch: Partial<BidDraft>): void {
    const current = bidDrafts[playerId];
    if (current === undefined) return;
    bidDrafts = { ...bidDrafts, [playerId]: { ...current, ...patch } };
  }
</script>

{#if run !== null}
  <div class="grid gap-4">
    {#if loadError !== null}
      <Alert tone="warning" title="Boards unavailable">{loadError}</Alert>
    {/if}

    <Panel as="section" padding="md" aria-label="Season phase">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 class="font-display text-xl font-bold tracking-tight uppercase">{phaseLabel(run.phase)}</h3>
          <p class="mt-1 text-sm text-muted-foreground">
            {run.seasonKey} · Season {run.history.length + 1}
          </p>
        </div>
        <span class="flex flex-wrap gap-2">
          {#if run.offseason === null && draft !== null && draft.completed}
            <Button
              tone="primary"
              disabled={controller.isBusy}
              onclick={() => void controller.dispatch({ type: 'start-hot-seat-offseason' }, 'Opening the offseason desk')}
            >
              Start the offseason desk
            </Button>
          {/if}
          {#if run.phase === 'progression-and-retirements'}
            <Button
              tone="primary"
              disabled={controller.isBusy}
              onclick={() => void controller.dispatch({ type: 'advance-hot-seat-progression' }, 'Running progression')}
            >
              Run progression
            </Button>
          {/if}
          {#if run.phase === 'next-season-setup'}
            <Button
              tone="primary"
              disabled={controller.isBusy}
              onclick={() => void controller.dispatch({ type: 'advance-hot-seat-next-season' }, 'Starting the new season')}
            >
              Start the new season
            </Button>
          {/if}
        </span>
      </div>
    </Panel>

    {#if inDraftWindow}
      <Panel as="section" padding="md" aria-label="Lottery and draft">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h3 class="font-display text-xl font-bold tracking-tight uppercase">Lottery &amp; draft room</h3>
          <span class="flex flex-wrap gap-2">
            {#if lottery !== null && lotteryRemaining > 0}
              <Button
                size="sm"
                variant="surface"
                disabled={controller.isBusy}
                onclick={() => void controller.dispatch({ type: 'reveal-hot-seat-lottery', entries: 1 }, 'Revealing lottery')}
              >
                Reveal next pick
              </Button>
              <Button
                size="sm"
                variant="surface"
                disabled={controller.isBusy}
                onclick={() =>
                  void controller.dispatch({ type: 'reveal-hot-seat-lottery', entries: lotteryRemaining }, 'Revealing lottery')}
              >
                Reveal all {lotteryRemaining}
              </Button>
            {/if}
            {#if board !== null && !board.completed && !board.onClock}
              <Button
                size="sm"
                variant="surface"
                disabled={controller.isBusy}
                onclick={() => void controller.dispatch({ type: 'run-hot-seat-draft' }, 'Running the draft')}
              >
                Sim to my pick
              </Button>
            {/if}
            {#if board !== null && !board.completed}
              <Button
                size="sm"
                variant="chip"
                disabled={controller.isBusy}
                onclick={() => void controller.dispatch({ type: 'simulate-hot-seat-draft-picks' }, 'Simulating picks')}
              >
                Sim picks
              </Button>
              <Button size="sm" variant="surface" disabled={controller.isBusy} onclick={() => openDraftTrade()}>Draft-night trade</Button>
            {/if}
          </span>
        </div>

        {#if lottery !== null && lottery.picks.length > 0}
          <ol class="lottery-list mt-3">
            {#each [...lottery.picks].sort((a, b) => a.finalPick - b.finalPick) as pick (pick.finalPick)}
              <li>
                <Badge tone={pick.teamId === run.userTeamId ? 'primary' : 'neutral'}>#{pick.finalPick}</Badge>
                <span class="font-semibold">{pick.displayName}</span>
                <span class="text-sm text-muted-foreground">
                  from #{pick.preLotterySlot} ({pick.oddsPct.toFixed(1)}%) {pick.movement === 0
                    ? ''
                    : pick.movement > 0
                      ? `moved up ${pick.movement}`
                      : `fell ${-pick.movement}`}
                  {#if pick.ownerTeamId !== pick.teamId}· conveyed to {teamNameOf(run, pick.ownerTeamId)}{/if}
                </span>
              </li>
            {/each}
          </ol>
        {:else}
          <p class="mt-2 text-sm text-muted-foreground">The lottery reveal has not started yet.</p>
        {/if}

        {#if board !== null}
          <p class="mt-4 flex flex-wrap items-center gap-2 text-sm">
            {#if board.completed}
              <Badge tone="positive">Draft complete</Badge>
            {:else if board.onClock}
              <Badge tone="accent">You are on the clock · pick #{board.currentPickNumber}</Badge>
            {:else}
              <Badge tone="neutral"
                >Pick #{board.currentPickNumber} · {board.currentPickTeamId === null ? '' : teamNameOf(run, board.currentPickTeamId)}</Badge
              >
            {/if}
            <span class="text-muted-foreground"
              >Your next pick: #{board.nextUserPickNumber ?? '—'} · Workouts left: {board.workoutsRemaining}</span
            >
          </p>

          <div class="table-scroll mt-3">
            <table>
              <caption class="sr-only">Draft board prospects</caption>
              <thead>
                <tr>
                  <th scope="col">Prospect</th>
                  <th scope="col">Pos</th>
                  <th scope="col">Age</th>
                  <th scope="col">Scouted</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {#each board.entries.slice(0, 60) as entry (entry.scouted.prospectId)}
                  <tr>
                    <td>
                      <span class="font-semibold">{entry.scouted.displayName}</span>
                      {#if entry.nickname}<span class="block text-sm text-muted-foreground">“{entry.nickname}”</span>{/if}
                    </td>
                    <td
                      >{entry.scouted.primaryPosition}<span class="block text-sm text-muted-foreground"
                        >{entry.scouted.playablePositions.join('·')}</span
                      ></td
                    >
                    <td>{entry.scouted.age}</td>
                    <td
                      >{entry.scouted.floorOverall}–{entry.scouted.ceilingOverall}
                      <span class="text-muted-foreground">({entry.scouted.scoutedOverall})</span></td
                    >
                    <td>
                      {#if entry.drafted}
                        <span class="block text-sm text-muted-foreground">Drafted #{entry.draftedPickNumber}</span>
                      {:else if entry.undrafted}
                        <Badge tone="neutral">Undrafted</Badge>
                      {:else}
                        <span class="text-sm text-muted-foreground">Available</span>
                      {/if}
                      {#if entry.summerLeagueInvited}<span class="block text-sm">Summer league ✓</span>{/if}
                    </td>
                    <td>
                      <span class="flex flex-wrap gap-1.5">
                        {#if board.onClock && !entry.drafted && !board.completed}
                          <Button
                            size="sm"
                            tone="primary"
                            disabled={controller.isBusy}
                            onclick={() =>
                              void controller.dispatch(
                                { type: 'make-hot-seat-draft-pick', prospectId: entry.scouted.prospectId },
                                'Making your pick',
                              )}
                          >
                            Draft
                          </Button>
                        {/if}
                        {#if !entry.drafted}
                          <Button
                            size="sm"
                            variant="chip"
                            disabled={controller.isBusy}
                            onclick={() =>
                              void controller.dispatch(
                                { type: 'scout-hot-seat-prospect', prospectId: entry.scouted.prospectId },
                                'Scouting prospect',
                              )}
                          >
                            Scout
                          </Button>
                        {/if}
                        {#if entry.undrafted && !entry.udfaSigned}
                          <Button
                            size="sm"
                            variant="chip"
                            disabled={controller.isBusy}
                            onclick={() =>
                              void controller.dispatch(
                                { type: 'sign-hot-seat-udfa', prospectId: entry.scouted.prospectId },
                                'Signing UDFA',
                              )}
                          >
                            Sign UDFA
                          </Button>
                        {/if}
                        {#if !entry.summerLeagueInvited}
                          <Button
                            size="sm"
                            variant="chip"
                            disabled={controller.isBusy}
                            onclick={() =>
                              void controller.dispatch(
                                { type: 'invite-hot-seat-summer-league', prospectId: entry.scouted.prospectId },
                                'Inviting to summer league',
                              )}
                          >
                            Summer league
                          </Button>
                        {/if}
                      </span>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>

          {#if (board.summerLeagueLines?.length ?? 0) > 0}
            <h4 class="font-display mt-4 text-lg font-bold tracking-tight uppercase">Summer league</h4>
            <ul class="mt-2 grid gap-1.5">
              {#each board.summerLeagueLines ?? [] as line (line.prospectId)}
                <li class="text-sm">
                  <strong>{line.displayName}</strong>
                  {line.primaryPosition} — {line.pointsPerGame.toFixed(1)} pts,
                  {line.reboundsPerGame.toFixed(1)} reb, {line.assistsPerGame.toFixed(1)} ast
                  {#if line.standout}<Badge tone="positive">Standout</Badge>{/if}
                  <span class="block text-muted-foreground">{line.note}</span>
                </li>
              {/each}
            </ul>
          {/if}
        {:else}
          <EmptyState title="Draft board not loaded" message="The board appears once the lottery phase opens." surface="none" />
        {/if}
      </Panel>
    {/if}

    {#if run.offseason !== null && offseason !== null}
      <Panel as="section" padding="md" aria-label="Offseason desk">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h3 class="font-display text-xl font-bold tracking-tight uppercase">Offseason desk</h3>
          <span class="flex flex-wrap items-center gap-2">
            <Badge tone="accent">{offseason.stage.replaceAll('-', ' ')}</Badge>
            {#if offseason.currentWave !== null}<Badge tone="neutral">{offseason.currentWave.replaceAll('-', ' ')}</Badge>{/if}
            {#if offseason.delegated}<Badge tone="neutral">Delegated to staff</Badge>{/if}
            <Button
              size="sm"
              variant="chip"
              disabled={controller.isBusy}
              onclick={() =>
                void controller.dispatch(
                  { type: 'set-hot-seat-offseason-delegation', delegated: !offseasonDelegated },
                  offseasonDelegated ? 'Taking back control' : 'Delegating to staff',
                )}
            >
              {offseasonDelegated ? 'Take back control' : 'Delegate to staff'}
            </Button>
            <Button
              size="sm"
              variant="surface"
              disabled={controller.isBusy}
              onclick={() => void controller.dispatch({ type: 'advance-hot-seat-offseason-step' }, 'Advancing the offseason')}
            >
              Advance step
            </Button>
            {#if offseason.stage === 'free-agency'}
              <Button
                size="sm"
                variant="surface"
                disabled={controller.isBusy}
                onclick={() => void controller.dispatch({ type: 'advance-hot-seat-free-agency-day' }, 'Advancing free agency')}
              >
                Advance day
              </Button>
            {/if}
          </span>
        </div>
        <p class="mt-2 text-sm text-muted-foreground">
          Payroll {formatDollars(offseason.capSheet.payrollDollars)} · Cap space {formatDollars(offseason.capSheet.capSpaceDollars)} ·
          {offseason.capSheet.tier.replaceAll('-', ' ')}
          {#if offseason.freeAgencyDay !== undefined}· Day {offseason.freeAgencyDay}{/if}
        </p>

        {#if offseason.pendingOptions.length > 0}
          <h4 class="font-display mt-4 text-lg font-bold tracking-tight uppercase">Contract options</h4>
          <ul class="row-list">
            {#each offseason.pendingOptions as option (option.playerId)}
              <li>
                <span class="min-w-0 flex-1">
                  <span class="font-semibold">{option.displayName}</span>
                  <span class="block text-sm text-muted-foreground">
                    {option.optionType} option · {formatDollars(option.salaryDollars)} — {option.recommendation}
                  </span>
                </span>
                <span class="flex gap-1.5">
                  <Button
                    size="sm"
                    tone="primary"
                    disabled={controller.isBusy}
                    onclick={() =>
                      void controller.dispatch(
                        { type: 'decide-hot-seat-option', playerId: option.playerId, exercise: true },
                        'Exercising option',
                      )}
                  >
                    Exercise
                  </Button>
                  <Button
                    size="sm"
                    variant="surface"
                    disabled={controller.isBusy}
                    onclick={() =>
                      void controller.dispatch(
                        { type: 'decide-hot-seat-option', playerId: option.playerId, exercise: false },
                        'Declining option',
                      )}
                  >
                    Decline
                  </Button>
                </span>
              </li>
            {/each}
          </ul>
        {/if}

        {#if offseason.extensionCandidates.length > 0}
          <h4 class="font-display mt-4 text-lg font-bold tracking-tight uppercase">Extensions</h4>
          <ul class="row-list">
            {#each offseason.extensionCandidates as candidate (candidate.playerId)}
              <li>
                <span class="min-w-0 flex-1">
                  <span class="font-semibold">{candidate.displayName}</span> ({candidate.overall} OVR)
                  <span class="block text-sm text-muted-foreground">
                    Now {formatDollars(candidate.salaryDollars)} × {candidate.yearsRemaining}y · market {formatDollars(
                      candidate.expectedSalaryDollars,
                    )} · patience {candidate.band.replaceAll('-', ' ')}
                  </span>
                  <span class="block text-sm text-muted-foreground">{candidate.reason}</span>
                </span>
                {#if candidate.accepted === true}
                  <Badge tone="positive">Extended</Badge>
                {:else if candidate.offered}
                  <Badge tone="accent">Offer out</Badge>
                {:else}
                  {@const extForm = extDrafts[candidate.playerId] ?? { salaryDollars: '', yearsRemaining: '' }}
                  <span class="flex flex-wrap items-end gap-2">
                    <label class="text-sm font-semibold">
                      Salary $ <span class="font-normal text-muted-foreground">(blank = market)</span>
                      <input
                        class="num-input"
                        type="number"
                        min="1"
                        step="100000"
                        placeholder={String(candidate.expectedSalaryDollars)}
                        value={extForm.salaryDollars}
                        oninput={(e) =>
                          (extDrafts = {
                            ...extDrafts,
                            [candidate.playerId]: { ...extForm, salaryDollars: (e.currentTarget as HTMLInputElement).value },
                          })}
                      />
                    </label>
                    <label class="text-sm font-semibold">
                      Years <span class="font-normal text-muted-foreground">(blank = market)</span>
                      <select
                        class="sel-input"
                        value={extForm.yearsRemaining}
                        onchange={(e) =>
                          (extDrafts = {
                            ...extDrafts,
                            [candidate.playerId]: { ...extForm, yearsRemaining: (e.currentTarget as HTMLSelectElement).value },
                          })}
                      >
                        <option value="">Market</option>
                        {#each [1, 2, 3, 4, 5] as years (years)}<option value={years}>{years}y</option>{/each}
                      </select>
                    </label>
                    <Button size="sm" tone="primary" disabled={controller.isBusy} onclick={() => void submitExtension(candidate.playerId)}>
                      Offer extension
                    </Button>
                    {#if extErrors[candidate.playerId]}
                      <span class="text-sm font-semibold" role="alert">{extErrors[candidate.playerId]}</span>
                    {/if}
                  </span>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}

        {#if offseason.freeAgents.length > 0}
          <h4 class="font-display mt-4 text-lg font-bold tracking-tight uppercase">Free agents</h4>
          <div class="grid gap-3">
            {#each offseason.freeAgents as fa (fa.playerId)}
              {@const form = bidDrafts[fa.playerId]}
              {@const preview = previews[fa.playerId]}
              <article class="fa-card">
                <div class="flex flex-wrap items-center gap-2">
                  <TeamBadge franchiseId={fa.incumbentTeamId} displayName={fa.incumbentTeamName} size="sm" />
                  <span class="font-semibold">{fa.displayName}</span>
                  <span class="text-sm text-muted-foreground"
                    >{fa.positions.join('·')} · expects {formatDollars(fa.expectedSalaryDollars)}</span
                  >
                  {#if fa.restricted}<Badge tone="accent">Restricted</Badge>{/if}
                  {#if fa.signed}<Badge tone="positive">Signed</Badge>{/if}
                  <Badge tone="neutral">{fa.motivation.replaceAll('-', ' ')}</Badge>
                </div>
                {#if fa.pitch !== undefined}
                  <p class="mt-1 text-sm text-muted-foreground">{fa.pitch.headline}</p>
                {/if}
                {#if fa.negotiation !== null && fa.negotiation !== undefined}
                  <p class="mt-1 text-sm">
                    Negotiation: {fa.negotiation.status.replaceAll('-', ' ')} · {fa.negotiation.agentNote}
                    {#if fa.negotiation.counterAsk !== undefined}
                      <span class="text-muted-foreground"
                        >(counter: {formatDollars(fa.negotiation.counterAsk.salaryDollars)} × {fa.negotiation.counterAsk.years}y — {fa
                          .negotiation.counterAsk.note})</span
                      >
                    {/if}
                  </p>
                {/if}
                {#if !fa.signed && form !== undefined}
                  <div class="mt-2 flex flex-wrap items-end gap-2">
                    <label class="text-sm font-semibold">
                      Deal type
                      <select
                        class="sel-input"
                        value={form.contractType}
                        onchange={(e) => setBid(fa.playerId, { contractType: (e.currentTarget as HTMLSelectElement).value })}
                      >
                        {#each ['cap-space', 'bird-rights', 'room-exception', 'full-mle', 'taxpayer-mle', 'veteran-minimum'] as kind (kind)}
                          <option value={kind}>{kind.replaceAll('-', ' ')}</option>
                        {/each}
                      </select>
                    </label>
                    <label class="text-sm font-semibold">
                      First-year $
                      <input
                        class="num-input"
                        type="number"
                        min="0"
                        step="100000"
                        value={form.salary}
                        oninput={(e) => setBid(fa.playerId, { salary: Number((e.currentTarget as HTMLInputElement).value) })}
                      />
                    </label>
                    <label class="text-sm font-semibold">
                      Years
                      <select
                        class="sel-input"
                        value={form.years}
                        onchange={(e) => setBid(fa.playerId, { years: Number((e.currentTarget as HTMLSelectElement).value) })}
                      >
                        {#each [1, 2, 3, 4, 5] as years (years)}<option value={years}>{years}</option>{/each}
                      </select>
                    </label>
                    <label class="text-sm font-semibold">
                      Option
                      <select
                        class="sel-input"
                        value={form.option}
                        onchange={(e) => setBid(fa.playerId, { option: (e.currentTarget as HTMLSelectElement).value })}
                      >
                        {#each ['none', 'team', 'player', 'early-termination'] as opt (opt)}
                          <option value={opt}>{opt.replaceAll('-', ' ')}</option>
                        {/each}
                      </select>
                    </label>
                    <label class="text-sm font-semibold">
                      Role promise <span class="font-normal text-muted-foreground">(optional)</span>
                      <select
                        class="sel-input"
                        value={form.role}
                        onchange={(e) => setBid(fa.playerId, { role: (e.currentTarget as HTMLSelectElement).value })}
                      >
                        <option value="">No promise</option>
                        {#each UNIVERSE_ROLE_EXPECTATIONS as role (role)}
                          <option value={role}>{role.replaceAll('-', ' ')}</option>
                        {/each}
                      </select>
                    </label>
                    <label class="text-sm font-semibold">
                      Minutes promise <span class="font-normal text-muted-foreground">(optional)</span>
                      <input
                        class="num-input"
                        type="number"
                        min="0"
                        max="48"
                        step="1"
                        placeholder="—"
                        value={form.minutes}
                        oninput={(e) => setBid(fa.playerId, { minutes: (e.currentTarget as HTMLInputElement).value })}
                      />
                    </label>
                    <label class="text-sm font-semibold">
                      Annual raise % <span class="font-normal text-muted-foreground">(optional, 0–8)</span>
                      <input
                        class="num-input"
                        type="number"
                        min="0"
                        max="8"
                        step="0.5"
                        placeholder="Default"
                        value={form.raisePercent}
                        oninput={(e) => setBid(fa.playerId, { raisePercent: (e.currentTarget as HTMLInputElement).value })}
                      />
                    </label>
                    <label class="inline-flex items-center gap-1.5 pb-2 text-sm font-semibold">
                      <input
                        type="checkbox"
                        checked={form.noTradeClause}
                        onchange={(e) => setBid(fa.playerId, { noTradeClause: (e.currentTarget as HTMLInputElement).checked })}
                      />
                      No-trade clause
                    </label>
                    <Button size="sm" variant="chip" disabled={controller.isBusy} onclick={() => void previewBid(fa.playerId)}>
                      Preview interest
                    </Button>
                    <Button size="sm" tone="primary" disabled={controller.isBusy} onclick={() => void submitBid(fa.playerId)}>
                      Submit offer
                    </Button>
                    {#if fa.incumbentTeamId !== run.userTeamId}
                      <Button
                        size="sm"
                        variant="chip"
                        disabled={controller.isBusy}
                        onclick={() => openSignAndTrade(fa.playerId, fa.expectedSalaryDollars)}
                      >
                        Sign-and-trade
                      </Button>
                    {/if}
                    {#if bidErrors[fa.playerId]}
                      <span class="text-sm font-semibold" role="alert">{bidErrors[fa.playerId]}</span>
                    {/if}
                    {#if fa.userOffer !== null}
                      <Button
                        size="sm"
                        variant="chip"
                        disabled={controller.isBusy}
                        onclick={() =>
                          void controller.dispatch({ type: 'meet-hot-seat-free-agent', playerId: fa.playerId }, 'Meeting free agent')}
                      >
                        Meet
                      </Button>
                      <Button
                        size="sm"
                        variant="chip"
                        disabled={controller.isBusy}
                        onclick={() =>
                          void controller.dispatch(
                            { type: 'withdraw-hot-seat-free-agent-bid', playerId: fa.playerId },
                            'Withdrawing offer',
                          )}
                      >
                        Withdraw
                      </Button>
                    {/if}
                  </div>
                {/if}
                {#if preview !== undefined}
                  <p class="mt-2 text-sm">
                    <Badge tone={preview.interest.legal ? 'positive' : 'negative'}>
                      {preview.interest.legal ? 'Legal' : 'Illegal'} · {preview.interest.interestLabel}
                    </Badge>
                    <span class="text-muted-foreground">{preview.interest.summary}</span>
                  </p>
                {/if}
              </article>
            {/each}
          </div>
        {/if}

        {#if (offseason.recentSignings?.length ?? 0) > 0}
          <h4 class="font-display mt-4 text-lg font-bold tracking-tight uppercase">Recent signings</h4>
          <ul class="mt-2 grid gap-1">
            {#each offseason.recentSignings ?? [] as signing (signing.playerId + signing.kind)}
              <li class="text-sm">
                <strong>{signing.displayName}</strong> → {signing.teamName} · {formatDollars(signing.salaryDollars)} × {signing.years}y
                <span class="text-muted-foreground">— {signing.reason}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </Panel>
    {:else if run.offseason !== null}
      <Panel as="section" padding="md" aria-label="Offseason desk">
        <EmptyState title="Offseason desk loading" message="The desk is being prepared for this revision." surface="none" />
      </Panel>
    {/if}

    {#if run.phase === 'progression-and-retirements' && run.progression !== null && run.progression.retirements.length > 0}
      <Panel as="section" padding="md" aria-label="Retirements">
        <h3 class="font-display text-xl font-bold tracking-tight uppercase">Retirements</h3>
        <ul class="mt-2 grid gap-1">
          {#each run.progression.retirements as retirement (retirement.playerId)}
            <li class="text-sm">
              <strong>{retirement.displayName}</strong> ({retirement.overall} OVR, age {retirement.age})
              {#if retirement.reason !== undefined}<span class="text-muted-foreground"> — {retirement.reason}</span>{/if}
            </li>
          {/each}
        </ul>
      </Panel>
    {/if}
  </div>

  <DialogShell
    bind:open={dtOpen}
    size="lg"
    title="Draft-night trade"
    onOpenChange={(open) => {
      if (!open) dtPreview = null;
    }}
  >
    <p class="text-sm text-muted-foreground">
      Trade picks (and players) live on draft night. Preview prices the package with the same gates as execution.
    </p>
    <label class="mt-3 grid max-w-xs gap-1 text-sm font-semibold">
      Partner
      <select
        class="sel-input"
        bind:value={dtPartner}
        onchange={() => {
          dtInPlayers = [];
          dtInAssets = [];
          dtPreview = null;
        }}
      >
        {#each dtPartners as team (team.teamId)}
          <option value={team.teamId}>{team.displayName}</option>
        {/each}
      </select>
    </label>
    <div class="dt-grid mt-3">
      <fieldset>
        <legend>You send</legend>
        <ul class="piece-list">
          {#each userPlayers as player (player.playerId)}
            <li>
              <label>
                <input
                  type="checkbox"
                  checked={dtOutPlayers.includes(player.playerId)}
                  onchange={() => (dtOutPlayers = togglePiece(dtOutPlayers, player.playerId))}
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
                  checked={dtOutAssets.includes(asset.pickId)}
                  onchange={() => (dtOutAssets = togglePiece(dtOutAssets, asset.pickId))}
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
          {#each dtPartnerPlayers as player (player.playerId)}
            <li>
              <label>
                <input
                  type="checkbox"
                  checked={dtInPlayers.includes(player.playerId)}
                  onchange={() => (dtInPlayers = togglePiece(dtInPlayers, player.playerId))}
                />
                <span
                  >{player.displayName}
                  <span class="text-muted-foreground">({overallOf(player)}) · {formatDollars(player.contract.salaryDollars)}</span></span
                >
              </label>
            </li>
          {/each}
          {#each dtPartnerAssets as asset (asset.pickId)}
            <li>
              <label>
                <input
                  type="checkbox"
                  checked={dtInAssets.includes(asset.pickId)}
                  onchange={() => (dtInAssets = togglePiece(dtInAssets, asset.pickId))}
                />
                <span>{assetLabel(asset, names)}</span>
              </label>
            </li>
          {/each}
        </ul>
      </fieldset>
    </div>
    {#if dtError !== null}
      <div class="mt-3"><Alert tone="danger" title="Draft-night trade failed">{dtError}</Alert></div>
    {/if}
    {#if dtPreview !== null}
      <p class="mt-3 flex flex-wrap items-center gap-2 text-sm">
        {#if dtPreview.legal}<Badge tone="positive">Legal</Badge>{:else}<Badge tone="negative">Illegal</Badge>{/if}
        {#if dtPreview.executable}<Badge tone="positive">Executable</Badge>{:else}<Badge tone="accent">Not executable</Badge>{/if}
        {#if dtPreview.partnerAccepted === true}<Badge tone="positive">Partner accepts</Badge
          >{:else if dtPreview.partnerAccepted === false}<Badge tone="accent">Partner says no</Badge>{/if}
      </p>
      {#each dtPreview.reasons as reason (reason)}<p class="mt-1 text-sm text-muted-foreground">{reason}</p>{/each}
      {#each dtPreview.violations as violation (violation.code + violation.message)}
        <Alert tone="warning">{violation.message}</Alert>
      {/each}
    {/if}
    {#snippet footer()}
      <Button variant="surface" disabled={controller.isBusy || dtPreviewLoading} onclick={() => (dtOpen = false)}>Cancel</Button>
      <Button
        variant="chip"
        loading={dtPreviewLoading}
        disabled={controller.isBusy || dtPreviewLoading || dtProposal === null}
        onclick={() => void previewDraftTrade()}
      >
        Preview
      </Button>
      <Button
        tone="primary"
        loading={controller.isBusy}
        disabled={controller.isBusy || dtProposal === null}
        onclick={() => void executeDraftTrade()}
      >
        Execute trade
      </Button>
    {/snippet}
  </DialogShell>

  <DialogShell
    bind:open={sntOpen}
    size="lg"
    title={sntFa === null ? 'Sign-and-trade' : `Sign-and-trade ${sntFa.displayName}`}
    onOpenChange={(open) => {
      if (!open) sntPlayerId = null;
    }}
  >
    {#if sntFa !== null}
      <p class="text-sm text-muted-foreground">
        {sntFa.incumbentTeamName} signs {sntFa.displayName} first, then he joins you for the players/picks you send back. The deal must be fully
        guaranteed (no option), 1–4 years, and hard-caps you at the first apron.
      </p>
      <div class="mt-3 flex flex-wrap items-end gap-2">
        <label class="text-sm font-semibold">
          First-year $
          <input class="num-input" type="number" min="1" step="100000" bind:value={sntSalary} />
        </label>
        <label class="text-sm font-semibold">
          Years
          <select class="sel-input" bind:value={sntYears}>
            {#each [1, 2, 3, 4] as years (years)}<option value={years}>{years}</option>{/each}
          </select>
        </label>
        <label class="text-sm font-semibold">
          Role promise (optional)
          <select class="sel-input" bind:value={sntRole}>
            <option value="">No promise</option>
            {#each UNIVERSE_ROLE_EXPECTATIONS as role (role)}<option value={role}>{role.replaceAll('-', ' ')}</option>{/each}
          </select>
        </label>
        <label class="text-sm font-semibold">
          Minutes promise (optional)
          <input class="num-input" type="number" min="0" max="48" step="1" placeholder="—" bind:value={sntMinutes} />
        </label>
      </div>
      <h4 class="font-display mt-4 text-lg font-bold tracking-tight uppercase">Sent to {sntFa.incumbentTeamName}</h4>
      <ul class="piece-list mt-2">
        {#each userPlayers as player (player.playerId)}
          <li>
            <label>
              <input
                type="checkbox"
                checked={sntOutPlayers.includes(player.playerId)}
                onchange={() => (sntOutPlayers = togglePiece(sntOutPlayers, player.playerId))}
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
                checked={sntOutAssets.includes(asset.pickId)}
                onchange={() => (sntOutAssets = togglePiece(sntOutAssets, asset.pickId))}
              />
              <span>{assetLabel(asset, names)}</span>
            </label>
          </li>
        {/each}
      </ul>
      {#if sntError !== null}
        <div class="mt-3"><Alert tone="danger" title="Sign-and-trade failed">{sntError}</Alert></div>
      {/if}
    {/if}
    {#snippet footer()}
      <Button variant="surface" disabled={controller.isBusy} onclick={() => (sntOpen = false)}>Cancel</Button>
      <Button
        tone="primary"
        loading={controller.isBusy}
        disabled={controller.isBusy || sntFa === null}
        onclick={() => void submitSignAndTrade()}
      >
        Complete sign-and-trade
      </Button>
    {/snippet}
  </DialogShell>
{/if}

<style>
  .sel-input,
  .num-input {
    max-width: 100%;
  }
  .num-input {
    width: 9rem;
  }
  .lottery-list,
  .row-list {
    display: grid;
    gap: 0.375rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .lottery-list li,
  .row-list li,
  .fa-card {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-control-radius-sm);
    padding: 0.5rem 0.75rem;
  }
  .fa-card {
    display: block;
  }
  .dt-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
    gap: 0.75rem;
  }
  .dt-grid fieldset {
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius);
    margin: 0;
    padding: 0.75rem;
  }
  .dt-grid legend {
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
</style>
