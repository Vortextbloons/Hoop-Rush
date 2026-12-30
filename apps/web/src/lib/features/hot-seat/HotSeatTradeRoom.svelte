<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import { Dialog } from 'bits-ui';
  import type {
    FranchiseId,
    HotSeatIncomingTradeOffer,
    HotSeatPlayer,
    HotSeatState,
    HotSeatTradeCounter,
    HotSeatTradeEvaluationView,
    HotSeatTradeShopTarget,
    PlayerId,
    TradeOffer,
    TradeProposal,
  } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, ChevronDown, Lock, RefreshCw, Sparkles, Users } from '@lucide/svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import HotSeatTradeAssetPicker from './HotSeatTradeAssetPicker.svelte';
  import HotSeatTradeBoard from './HotSeatTradeBoard.svelte';
  import HotSeatTradeOfferCard from './HotSeatTradeOfferCard.svelte';
  import HotSeatTradePackage from './HotSeatTradePackage.svelte';
  import HotSeatTradePartnerPicker from './HotSeatTradePartnerPicker.svelte';
  import HotSeatTradeReview from './HotSeatTradeReview.svelte';
  import HotSeatPlayerProfileDialog from './HotSeatPlayerProfileDialog.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    assetShortLabel,
    capPresentationForState,
    deadlineStatusOf,
    formatMoneyForScenario,
    frozenAssetIdsOf,
    teamColorsOf,
    teamIdentityOf,
    teamPayrollDollarsOf,
    userRosterOf,
    userTeamOf,
  } from './hot-seat-presentation.js';
  import { formatPositions } from '#lib/player-positions.js';
  import { flavorMapOf } from './hot-seat-flavor.js';
  import {
    formatSignedValue,
    incomingOfferExpiryLabel,
    liveHotSeatIncomingOffers,
    offerValueDelta,
    sortOffersByValue,
    sumTradeSalaries,
    toggleTradePieceId,
    tradeMarketWindowOf,
    tradeProposalLines,
    tradeSalaryImpact,
    tradeVerdictOf,
    type HotSeatTradeRoomView,
  } from './hot-seat-trade.js';

  let {
    run,
    view: viewProp = null,
    onViewChange = null,
    onPartnerChange = null,
    focusPlayerRequest = null,
  }: {
    run: HotSeatState;
    view?: HotSeatTradeRoomView | null;
    onViewChange?: ((view: HotSeatTradeRoomView) => void) | null;
    onPartnerChange?: ((teamId: string) => void) | null;
    /** Front Office hero deep link: preselect one of your players in the builder. */
    focusPlayerRequest?: { readonly playerId: string; readonly nonce: number } | null;
  } = $props();

  const controller = useHotSeatController();

  // External live-offer alerts route straight here via
  // `controller.openTradeOffers()`. Consume each request once — at mount
  // (covers SSR and a request made before this room mounts) and whenever
  // `tradeViewRequest` increments while mounted — so returning to the
  // room later keeps the user's chosen view.
  function takeTradeViewRequest(): boolean {
    if (typeof controller.consumeTradeViewRequest === 'function') {
      return controller.consumeTradeViewRequest();
    }
    const request = controller.tradeViewRequest ?? 0;
    if (request > consumedTradeViewRequest) {
      consumedTradeViewRequest = request;
      return true;
    }
    return false;
  }
  let consumedTradeViewRequest = 0;
  let internalView = $state<HotSeatTradeRoomView>(
    takeTradeViewRequest() ? 'incoming' : (viewProp ?? 'builder'),
  );
  const view = $derived(viewProp ?? internalView);

  function setView(next: HotSeatTradeRoomView): void {
    internalView = next;
    onViewChange?.(next);
  }

  $effect(() => {
    void controller.tradeViewRequest;
    if (takeTradeViewRequest()) setView('incoming');
  });

  // Team-sheet deep link: preselect the partner and land on the builder.
  $effect(() => {
    void controller.tradePartnerRequest;
    if (typeof controller.consumeTradePartnerRequest !== 'function') return;
    const teamId = controller.consumeTradePartnerRequest();
    if (teamId !== null && teamId !== run.userTeamId) {
      partnerId = teamId;
      onPartnerChange?.(teamId);
      setView('builder');
    }
  });

  // Front Office hero deep link: a top-piece chip preselects that player on
  // the sending side. Applied once per nonce (never toggles back off), so
  // re-clicking a chip after clearing the builder re-adds the piece.
  let appliedFocusNonce = 0;
  $effect(() => {
    const request = focusPlayerRequest;
    if (request === null || request.nonce === appliedFocusNonce) return;
    appliedFocusNonce = request.nonce;
    if (!userRoster.some((player) => player.playerId === request.playerId)) return;
    if (!sendPlayerIds.includes(request.playerId)) {
      toggleBuilderPlayer('user', request.playerId);
    }
    setView('builder');
  });

  const scenarioId = $derived(run.header.scenarioId);
  const flavorByPlayerId = $derived(flavorMapOf(run));
  const deadline = $derived(deadlineStatusOf(run));
  const capPresentation = $derived(capPresentationForState(run, controller.capSummary));
  const frozenAssetIds = $derived(frozenAssetIdsOf(run));
  const thresholds = $derived({
    capLineDisplay: capPresentation.lines.capLineDisplay,
    firstApronDisplay: capPresentation.lines.firstApronDisplay,
    secondApronDisplay: capPresentation.lines.secondApronDisplay,
  });
  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const playerById = $derived(new Map(run.players.map((p) => [p.playerId, p])));
  const assetById = $derived(new Map(run.draftAssets.map((a) => [a.pickId, a])));
  const userTeam = $derived(userTeamOf(run));
  const userTeamColors = $derived(teamColorsOf(userTeam.teamId));
  const userRoster = $derived(userRosterOf(run));
  const userAssets = $derived(
    run.draftAssets
      .filter((asset) => asset.ownerTeamId === run.userTeamId)
      .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );
  const partnerTeams = $derived(
    [...run.teams]
      .filter((team) => team.teamId !== run.userTeamId)
      .sort((a, b) => a.displayName.localeCompare(b.displayName)),
  );
  const tradeBlock = $derived(controller.tradeBlock);
  const blockLoading = $derived(controller.queryLoading['tradeBlock'] === true);
  const blockError = $derived(controller.queryErrors['tradeBlock'] ?? null);
  const marketWindow = $derived(
    tradeMarketWindowOf({
      phase: run.phase,
      completedRegularSlots: run.season.completedRegularSlots,
      tradeDeadlineSlot: run.header.tradeDeadlineSlot,
    }),
  );
  const direction = $derived(tradeBlock?.direction ?? null);
  // Real inbox offers, straight from the run state through the engine's
  // expiry/ownership rules — available immediately on (re)load, before
  // the trade-block query resolves. Derived market pitches below carry
  // no clock and are never counted here.
  const pendingOffers = $derived<readonly HotSeatIncomingTradeOffer[]>(
    liveHotSeatIncomingOffers(run),
  );
  const incomingOfferCount = $derived(pendingOffers.length);
  const openRumors = $derived(
    [...(run.tradeRumors ?? [])]
      .filter((rumor) => rumor.status === 'open' && rumor.seasonKey === run.seasonKey)
      .slice(-6)
      .reverse(),
  );
  const userPlayerTagsById = $derived(
    new Map((tradeBlock?.players ?? []).map((player) => [player.playerId as string, player.tags])),
  );
  const userAssetTagsById = $derived(
    new Map((tradeBlock?.assets ?? []).map((asset) => [asset.assetId, asset.tags])),
  );
  const lockReason = $derived(
    deadline.open
      ? null
      : run.phase === 'regular-season'
        ? 'Trade deadline passed'
        : 'Trades locked during this phase',
  );

  // Shop state
  let shopKind = $state<'player' | 'draft-asset'>('player');
  let shopTargetId = $state('');
  let shopOffers = $state.raw<readonly TradeOffer[] | null>(null);
  let shopOffersRevision = $state(-1);
  let shopBusy = $state(false);
  let shopError = $state<string | null>(null);
  let shoppedLabel = $state('');
  let shopResultsEl = $state<HTMLDivElement | null>(null);

  // Builder state
  let partnerId = $state<string>('');
  let sendPlayerIds = $state<string[]>([]);
  let sendAssetIds = $state<string[]>([]);
  let recvPlayerIds = $state<string[]>([]);
  let recvAssetIds = $state<string[]>([]);
  let thirdId = $state<string>('');
  let thirdEnabled = $state(false);
  let thirdPlayerIds = $state<string[]>([]);
  let thirdAssetIds = $state<string[]>([]);
  let editingOfferId = $state<string | null>(null);
  let evaluation = $state.raw<HotSeatTradeEvaluationView | null>(null);
  let evalKey = $state('');
  let evalBusy = $state(false);
  let evalError = $state<string | null>(null);
  let counters = $state.raw<readonly HotSeatTradeCounter[] | null>(null);
  let countersBusy = $state(false);
  let countersError = $state<string | null>(null);

  // Confirm execution
  let pendingProposal = $state<{
    readonly proposal: TradeProposal;
    readonly partnerName: string;
    readonly summary: string;
    readonly confirmLabel?: string;
    readonly offerId?: string;
    readonly action?: 'accept' | 'decline' | 'edit';
  } | null>(null);

  const effectivePartnerId = $derived(
    partnerId !== '' && partnerId !== run.userTeamId ? partnerId : (partnerTeams[0]?.teamId ?? ''),
  );
  const partnerTeam = $derived(teamById.get(effectivePartnerId as FranchiseId) ?? null);
  const partnerRoster = $derived(
    [...run.players]
      .filter((p) => p.teamId === effectivePartnerId)
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating),
  );

  // Player profile pop-up, opened from builder headline portraits.
  let profilePlayer = $state<HotSeatPlayer | null>(null);
  const partnerAssets = $derived(
    run.draftAssets
      .filter((a) => a.ownerTeamId === effectivePartnerId)
      .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );
  const effectiveThirdId = $derived(
    thirdEnabled && thirdId !== '' && thirdId !== run.userTeamId && thirdId !== effectivePartnerId
      ? thirdId
      : '',
  );
  const thirdTeam = $derived(
    effectiveThirdId === '' ? null : (teamById.get(effectiveThirdId as FranchiseId) ?? null),
  );
  const thirdRoster = $derived(
    effectiveThirdId === ''
      ? []
      : [...run.players]
          .filter((p) => p.teamId === effectiveThirdId)
          .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating),
  );
  const thirdAssets = $derived(
    effectiveThirdId === ''
      ? []
      : run.draftAssets
          .filter((a) => a.ownerTeamId === effectiveThirdId)
          .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );
  const thirdTeamOptions = $derived(
    partnerTeams.filter((team) => team.teamId !== effectivePartnerId),
  );

  const effectiveShopTargetId = $derived.by(() => {
    if (shopKind === 'player') {
      if (shopTargetId !== '' && userRoster.some((p) => p.playerId === shopTargetId)) {
        return shopTargetId;
      }
      return userRoster[0]?.playerId ?? '';
    }
    if (shopTargetId !== '' && userAssets.some((a) => a.pickId === shopTargetId)) {
      return shopTargetId;
    }
    return userAssets[0]?.pickId ?? '';
  });
  // Payroll bases match the engine's trade math: roster salaries plus dead
  // money due this season (cap summary for the user team, shared helper for
  // partner/third). Package salary sums below stay player-only by design.
  const currentPayrollSim = $derived(capPresentation.payrollDollars);
  const partnerPayrollSim = $derived(teamPayrollDollarsOf(run, effectivePartnerId));
  const salaryOfPlayer = (id: string): number | undefined =>
    playerById.get(id as PlayerId)?.contract.salaryDollars;
  const outgoingSalarySim = $derived(sumTradeSalaries(sendPlayerIds, salaryOfPlayer));
  const incomingSalarySim = $derived(sumTradeSalaries(recvPlayerIds, salaryOfPlayer));
  const thirdPayrollSim = $derived(teamPayrollDollarsOf(run, effectiveThirdId));
  const thirdOutgoingSalarySim = $derived(sumTradeSalaries(thirdPlayerIds, salaryOfPlayer));
  // Cycle routing [you -> partner -> third -> you]: each club's incoming
  // salary is its predecessor's outgoing package.
  const userIncomingSalarySim = $derived(
    effectiveThirdId !== '' ? thirdOutgoingSalarySim : incomingSalarySim,
  );
  const userSalaryImpact = $derived(
    tradeSalaryImpact(currentPayrollSim, outgoingSalarySim, userIncomingSalarySim),
  );
  const partnerSalaryImpact = $derived(
    tradeSalaryImpact(partnerPayrollSim, incomingSalarySim, outgoingSalarySim),
  );
  const thirdSalaryImpact = $derived(
    tradeSalaryImpact(thirdPayrollSim, thirdOutgoingSalarySim, incomingSalarySim),
  );

  let evalTimer: ReturnType<typeof setTimeout> | null = null;
  let evalRequestToken = 0;
  let shopRequestToken = 0;
  let countersRequestToken = 0;
  let lastAutoEvalKey = '';

  onDestroy(() => {
    if (evalTimer !== null) {
      clearTimeout(evalTimer);
      evalTimer = null;
    }
  });

  const hasUserSide = $derived(sendPlayerIds.length + sendAssetIds.length > 0);
  const hasPartnerSide = $derived.by(() => {
    const partnerHasPieces = recvPlayerIds.length + recvAssetIds.length > 0;
    if (!partnerHasPieces) return false;
    if (effectiveThirdId === '') return true;
    return thirdPlayerIds.length + thirdAssetIds.length > 0;
  });
  const hasCompleteSides = $derived(hasUserSide && hasPartnerSide);

  const activeProposal = $derived.by((): TradeProposal | null => {
    if (effectivePartnerId === '') return null;
    if (
      sendPlayerIds.length === 0 &&
      sendAssetIds.length === 0 &&
      recvPlayerIds.length === 0 &&
      recvAssetIds.length === 0 &&
      thirdPlayerIds.length === 0 &&
      thirdAssetIds.length === 0
    ) {
      return null;
    }
    const sides: TradeProposal['sides'] = [
      {
        teamId: run.userTeamId,
        playerIds: sendPlayerIds as PlayerId[],
        assetIds: sendAssetIds,
      },
      {
        teamId: effectivePartnerId as FranchiseId,
        playerIds: recvPlayerIds as PlayerId[],
        assetIds: recvAssetIds,
      },
    ];
    if (effectiveThirdId !== '') {
      sides.push({
        teamId: effectiveThirdId as FranchiseId,
        playerIds: thirdPlayerIds as PlayerId[],
        assetIds: thirdAssetIds,
      });
    }
    return { sides };
  });

  const proposalFingerprint = $derived(
    activeProposal === null ? '' : `${run.revision}:${JSON.stringify(activeProposal)}`,
  );
  const currentEval = $derived(
    evaluation !== null && evalKey === proposalFingerprint ? evaluation : null,
  );
  const currentShopOffers = $derived(
    shopOffers !== null && shopOffersRevision === run.revision ? shopOffers : null,
  );
  const sortedShopOffers = $derived(
    currentShopOffers === null ? null : sortOffersByValue(currentShopOffers),
  );
  const sortedIncomingOffers = $derived(sortOffersByValue(tradeBlock?.incomingOffers ?? []));
  const shopDisabledReason = $derived(
    lockReason ??
      (controller.busy
        ? 'Save in progress'
        : effectiveShopTargetId === ''
          ? 'Pick a piece to shop'
          : null),
  );
  const verdict = $derived(
    tradeVerdictOf({
      hasUserSide,
      hasPartnerSide,
      deadlineOpen: deadline.open,
      evalBusy,
      evalError,
      evaluation: currentEval,
      busy: controller.busy,
    }),
  );

  const sendLabels = $derived([
    ...sendPlayerIds.map(nameOfPlayer),
    ...sendAssetIds.map(labelOfAsset),
  ]);
  const recvLabels = $derived([
    ...recvPlayerIds.map(nameOfPlayer),
    ...recvAssetIds.map(labelOfAsset),
  ]);
  const verdictBadgeTone = $derived<'positive' | 'negative' | 'accent' | 'neutral'>(
    verdict.tone === 'approved'
      ? 'positive'
      : verdict.tone === 'illegal' || verdict.tone === 'declined' || verdict.tone === 'error'
        ? 'negative'
        : verdict.tone === 'pending' || verdict.tone === 'incomplete'
          ? 'accent'
          : 'neutral',
  );
  let partnerDialogMode = $state<'partner' | 'third' | null>(null);

  function abbrOf(id: string): string {
    return teamById.get(id as FranchiseId)?.abbreviation ?? id.toUpperCase();
  }

  function nameOfPlayer(id: string): string {
    return playerById.get(id as PlayerId)?.displayName ?? id;
  }

  function labelOfAsset(id: string): string {
    const asset = assetById.get(id);
    if (asset === undefined) return id;
    return assetShortLabel(asset, abbrOf);
  }

  function changeShopKind(next: 'player' | 'draft-asset'): void {
    shopKind = next;
    shopTargetId = '';
    resetShopResults();
  }

  function selectShopTarget(nextId: string): void {
    shopTargetId = nextId;
    resetShopResults();
  }

  function cancelAutoEvaluate(): void {
    if (evalTimer !== null) {
      clearTimeout(evalTimer);
      evalTimer = null;
    }
  }

  function scheduleAutoEvaluate(delayMs = 250): void {
    cancelAutoEvaluate();
    if (!hasCompleteSides) {
      lastAutoEvalKey = '';
      evalRequestToken += 1;
      evalBusy = false;
      return;
    }
    evalTimer = setTimeout(() => {
      evalTimer = null;
      if (!hasCompleteSides || activeProposal === null) return;
      if (proposalFingerprint === lastAutoEvalKey) return;
      void runEvaluate(false);
    }, delayMs);
  }

  function resetReviewState(): void {
    cancelAutoEvaluate();
    lastAutoEvalKey = '';
    evalRequestToken += 1;
    evaluation = null;
    evalKey = '';
    evalError = null;
    evalBusy = false;
    countersRequestToken += 1;
    counters = null;
    countersError = null;
    countersBusy = false;
  }

  function clearBuilder(): void {
    resetReviewState();
    sendPlayerIds = [];
    sendAssetIds = [];
    recvPlayerIds = [];
    recvAssetIds = [];
    thirdPlayerIds = [];
    thirdAssetIds = [];
    editingOfferId = null;
  }

  function toggleBuilderPlayer(side: 'user' | 'partner' | 'third', playerId: string): void {
    if (side === 'user') {
      sendPlayerIds = toggleTradePieceId(sendPlayerIds, playerId);
    } else if (side === 'third') {
      thirdPlayerIds = toggleTradePieceId(thirdPlayerIds, playerId);
    } else {
      recvPlayerIds = toggleTradePieceId(recvPlayerIds, playerId);
    }
    resetReviewState();
    scheduleAutoEvaluate();
  }

  function toggleBuilderAsset(side: 'user' | 'partner' | 'third', assetId: string): void {
    if (side === 'user') {
      sendAssetIds = toggleTradePieceId(sendAssetIds, assetId);
    } else if (side === 'third') {
      thirdAssetIds = toggleTradePieceId(thirdAssetIds, assetId);
    } else {
      recvAssetIds = toggleTradePieceId(recvAssetIds, assetId);
    }
    resetReviewState();
    scheduleAutoEvaluate();
  }

  function changePartner(nextPartnerId: string): void {
    partnerId = nextPartnerId;
    onPartnerChange?.(nextPartnerId);
    recvPlayerIds = [];
    recvAssetIds = [];
    if (thirdId === nextPartnerId) {
      thirdId = '';
      thirdPlayerIds = [];
      thirdAssetIds = [];
    }
    resetReviewState();
  }

  function toggleThirdTeam(): void {
    if (thirdEnabled) {
      thirdEnabled = false;
      thirdPlayerIds = [];
      thirdAssetIds = [];
    } else {
      thirdEnabled = true;
      if (thirdId === '' || thirdId === effectivePartnerId || thirdId === run.userTeamId) {
        thirdId = thirdTeamOptions[0]?.teamId ?? '';
      }
    }
    resetReviewState();
    scheduleAutoEvaluate();
  }

  function changeThirdPartner(nextThirdId: string): void {
    thirdId = nextThirdId;
    thirdPlayerIds = [];
    thirdAssetIds = [];
    resetReviewState();
  }

  function loadProposalIntoBuilder(
    proposal: TradeProposal,
    sourceOfferId: string | null = null,
  ): void {
    const userSide = proposal.sides.find((side) => side.teamId === run.userTeamId);
    const otherSides = proposal.sides.filter((side) => side.teamId !== run.userTeamId);
    const otherSide = otherSides[0];
    const thirdSide = otherSides[1];
    if (userSide === undefined || otherSide === undefined) return;
    resetReviewState();
    partnerId = otherSide.teamId;
    sendPlayerIds = [...userSide.playerIds];
    sendAssetIds = [...userSide.assetIds];
    recvPlayerIds = [...otherSide.playerIds];
    recvAssetIds = [...otherSide.assetIds];
    if (thirdSide !== undefined) {
      thirdEnabled = true;
      thirdId = thirdSide.teamId;
      thirdPlayerIds = [...thirdSide.playerIds];
      thirdAssetIds = [...thirdSide.assetIds];
    } else {
      thirdEnabled = false;
      thirdPlayerIds = [];
      thirdAssetIds = [];
    }
    editingOfferId = sourceOfferId;
    setView('builder');
    scheduleAutoEvaluate(120);
  }

  function resetShopResults(): void {
    shopRequestToken += 1;
    shopBusy = false;
    shopOffers = null;
    shopError = null;
  }

  async function runShopForTarget(target: HotSeatTradeShopTarget): Promise<void> {
    if (!deadline.open) return;
    const token = ++shopRequestToken;
    shopBusy = true;
    shopError = null;
    shoppedLabel =
      target.kind === 'player' ? nameOfPlayer(target.playerId) : labelOfAsset(target.assetId);
    try {
      const offers = await controller.shopTrade(target, 5);
      if (token !== shopRequestToken) return;
      if (offers !== null) {
        shopOffers = offers;
        shopOffersRevision = run.revision;
      }
    } catch (cause) {
      if (token !== shopRequestToken) return;
      shopError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (token === shopRequestToken) {
        shopBusy = false;
      }
    }
  }

  function revealShopResults(): void {
    const el = shopResultsEl;
    if (el === null || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    if (rect.top <= window.innerHeight * 0.72) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  async function runShop(): Promise<void> {
    if (!deadline.open || effectiveShopTargetId === '') return;
    const target: HotSeatTradeShopTarget =
      shopKind === 'player'
        ? { kind: 'player', playerId: effectiveShopTargetId as PlayerId }
        : { kind: 'draft-asset', assetId: effectiveShopTargetId };
    revealShopResults();
    await runShopForTarget(target);
  }

  onMount(() => {
    const target = controller.consumePendingShopTarget();
    if (target === null) return;
    setView('shop');
    shopKind = target.kind;
    shopTargetId = target.kind === 'player' ? target.playerId : target.assetId;
    shopOffers = null;
    shopError = null;
    shoppedLabel =
      target.kind === 'player' ? nameOfPlayer(target.playerId) : labelOfAsset(target.assetId);
    if (deadline.open) {
      void (async () => {
        await tick();
        revealShopResults();
        await runShopForTarget(target);
      })();
    }
  });

  async function runEvaluate(force = false): Promise<void> {
    if (!hasCompleteSides || activeProposal === null) return;
    const fp = proposalFingerprint;
    if (!force && fp === lastAutoEvalKey && (evalBusy || currentEval !== null)) return;
    lastAutoEvalKey = fp;
    const token = ++evalRequestToken;
    evalBusy = true;
    evalError = null;
    countersRequestToken += 1;
    countersBusy = false;
    counters = null;
    countersError = null;
    try {
      const result = await controller.evaluateTrade(activeProposal);
      if (token !== evalRequestToken) return;
      if (result !== null) {
        evaluation = result;
        evalKey = fp;
      }
    } catch (cause) {
      if (token !== evalRequestToken) return;
      evalError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (token === evalRequestToken) {
        evalBusy = false;
      }
    }
  }

  async function runCounters(): Promise<void> {
    if (!hasCompleteSides || activeProposal === null || !deadline.open) return;
    const fp = proposalFingerprint;
    const token = ++countersRequestToken;
    countersBusy = true;
    countersError = null;
    try {
      const result = await controller.tradeCounters(activeProposal, 5);
      if (token !== countersRequestToken || fp !== proposalFingerprint) return;
      if (result !== null) counters = result;
    } catch (cause) {
      if (token !== countersRequestToken) return;
      countersError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (token === countersRequestToken) {
        countersBusy = false;
      }
    }
  }

  function requestExecuteOffer(offer: TradeOffer): void {
    const partner = teamById.get(offer.partnerTeamId);
    const userSide = offer.proposal.sides.find((s) => s.teamId === run.userTeamId);
    const otherSide = offer.proposal.sides.find((s) => s.teamId !== run.userTeamId);
    const sendList = [
      ...(userSide?.playerIds.map(nameOfPlayer) ?? []),
      ...(userSide?.assetIds.map(labelOfAsset) ?? []),
    ].join(', ');
    const recvList = [
      ...(otherSide?.playerIds.map(nameOfPlayer) ?? []),
      ...(otherSide?.assetIds.map(labelOfAsset) ?? []),
    ].join(', ');
    pendingProposal = {
      proposal: offer.proposal,
      partnerName: partner?.displayName ?? offer.partnerTeamId,
      summary: `You send: ${sendList || 'nothing'} · You receive: ${recvList || 'nothing'}`,
    };
  }

  function requestExecuteBuilder(): void {
    if (activeProposal === null || partnerTeam === null || !verdict.canExecute) return;
    const sendList = [...sendPlayerIds.map(nameOfPlayer), ...sendAssetIds.map(labelOfAsset)].join(
      ', ',
    );
    const lines = tradeProposalLines(
      activeProposal,
      run.userTeamId,
      playerById,
      assetById,
      abbrOf,
      scenarioId,
    );
    const recvList = lines.received.map((line) => line.label).join(', ');
    const editing = editingOfferId !== null;
    pendingProposal = {
      proposal: activeProposal,
      partnerName: partnerTeam.displayName,
      summary: `You send: ${sendList || 'nothing'} · You receive: ${recvList || 'nothing'}`,
      ...(editing
        ? {
            confirmLabel: 'Send counter',
            offerId: editingOfferId ?? undefined,
            action: 'edit' as const,
          }
        : {}),
    };
  }

  function requestRespondOffer(
    offer: HotSeatIncomingTradeOffer,
    action: 'accept' | 'decline',
  ): void {
    const lines = tradeProposalLines(
      offer.proposal,
      run.userTeamId,
      playerById,
      assetById,
      abbrOf,
      scenarioId,
    );
    const sendList = lines.sent.map((line) => line.label).join(', ');
    const recvList = lines.received.map((line) => line.label).join(', ');
    pendingProposal = {
      proposal: offer.proposal,
      partnerName: offer.partnerTeamName,
      summary:
        action === 'accept'
          ? `You send: ${sendList || 'nothing'} · You receive: ${recvList || 'nothing'}`
          : `Decline the package from ${offer.partnerTeamName}? They may call again when the market moves.`,
      confirmLabel: action === 'accept' ? 'Accept offer' : 'Decline offer',
      offerId: offer.offerId,
      action,
    };
  }

  async function confirmExecute(): Promise<void> {
    const pending = pendingProposal;
    pendingProposal = null;
    if (pending === null) return;
    let ok: boolean;
    if (pending.action === 'decline' && pending.offerId !== undefined) {
      ok = await controller.dispatch(
        { type: 'respond-hot-seat-incoming-offer', offerId: pending.offerId, action: 'decline' },
        { busyLabel: `Declining ${pending.partnerName}'s offer…` },
      );
    } else if (pending.action === 'accept' && pending.offerId !== undefined) {
      ok = await controller.dispatch(
        { type: 'respond-hot-seat-incoming-offer', offerId: pending.offerId, action: 'accept' },
        { busyLabel: `Accepting ${pending.partnerName}'s offer…` },
      );
    } else if (pending.action === 'edit' && pending.offerId !== undefined) {
      ok = await controller.dispatch(
        {
          type: 'edit-hot-seat-incoming-offer',
          offerId: pending.offerId,
          proposal: pending.proposal,
        },
        { busyLabel: `Sending counter to ${pending.partnerName}…` },
      );
    } else {
      ok = await controller.dispatch(
        { type: 'execute-hot-seat-trade', proposal: pending.proposal },
        { busyLabel: `Completing trade with ${pending.partnerName}…` },
      );
    }
    if (ok) {
      clearBuilder();
      shopOffers = null;
    }
  }

  const deadlinePct = $derived(
    run.phase === 'regular-season'
      ? Math.min(100, (run.season.completedRegularSlots / run.header.tradeDeadlineSlot) * 100)
      : 100,
  );
</script>

<div class="hs-trade-room hs-grid-safe grid w-full min-w-0 gap-4">
  {#if run.phase === 'regular-season' || !deadline.open}
    <Panel as="section" padding="sm" class="hs-glass trade-status grid min-w-0 gap-2">
      {#if run.phase === 'regular-season'}
        <div class="flex min-w-0 flex-wrap items-center gap-2">
          <div class="min-w-[10rem] flex-1">
            <Meter
              value={deadlinePct}
              min={0}
              max={100}
              size="sm"
              tone={deadline.urgent ? 'negative' : deadline.open ? 'primary' : 'muted'}
              ariaLabel="Trade deadline progress"
            />
          </div>
          {#if direction !== null}
            <Badge tone="neutral" title={direction.summary}>{direction.label} direction</Badge>
          {/if}
        </div>
      {/if}
      {#if !deadline.open}
        <Alert tone="warning" title="Trade window locked">
          {#if run.phase === 'regular-season'}
            The trade deadline passed at slot {run.header.tradeDeadlineSlot}. Trades reopen during
            the offseason.
          {:else}
            Trades are locked during this phase. You can still browse values and plan deals for when
            the window opens.
          {/if}
        </Alert>
      {/if}
    </Panel>
  {/if}

  {#key view}
    <div class="hs-enter min-w-0">
      {#if view === 'shop'}
        <div class="hs-grid-safe grid min-w-0 gap-4">
          <Panel
            as="section"
            padding="md"
            class="hs-glass hs-glass-rim trade-shop-panel grid min-w-0 gap-4"
          >
            <div class="trade-shop-head">
              <div class="min-w-0">
                <p class="hs-kicker">Shop the market</p>
                <h3 class="trade-section-title">Put a piece on the block</h3>
                <p class="trade-section-copy">
                  Pick one player or draft asset and let rival front offices build their best legal
                  offers.
                </p>
              </div>
              <div class="trade-shop-summary" aria-label="Shop pool summary">
                <span><strong>{userRoster.length}</strong> players</span>
                <span><strong>{userAssets.length}</strong> picks</span>
                <span>
                  <strong>{formatMoneyForScenario(currentPayrollSim, scenarioId)}</strong> payroll
                </span>
              </div>
            </div>

            <HotSeatTradeAssetPicker
              kind={shopKind}
              {flavorByPlayerId}
              players={userRoster}
              assets={userAssets}
              selectedPlayerId={shopKind === 'player' ? effectiveShopTargetId : ''}
              selectedAssetId={shopKind === 'draft-asset' ? effectiveShopTargetId : ''}
              {scenarioId}
              team={userTeam}
              teamColors={userTeamColors}
              {abbrOf}
              busy={shopBusy}
              disabled={!deadline.open || controller.busy || effectiveShopTargetId === ''}
              disabledReason={shopDisabledReason}
              onChangeKind={changeShopKind}
              onSelectPlayer={selectShopTarget}
              onSelectAsset={selectShopTarget}
              onShop={() => void runShop()}
            />
          </Panel>

          <div bind:this={shopResultsEl} class="trade-results-anchor min-w-0">
            <Panel
              as="section"
              padding="md"
              class="hs-glass trade-results-panel grid min-w-0 gap-3"
              aria-label="Shop offers"
            >
              <div class="flex min-w-0 flex-wrap items-end justify-between gap-2">
                <div class="min-w-0">
                  <p class="hs-kicker">Market response</p>
                  <h3 class="trade-section-title trade-section-title-sm">
                    {#if shopError !== null}
                      Shop search failed
                    {:else if shopBusy}
                      Calling rival front offices…
                    {:else if sortedShopOffers === null}
                      Offers land here
                    {:else if sortedShopOffers.length === 0}
                      No takers for {shoppedLabel}
                    {:else}
                      {sortedShopOffers.length} offer{sortedShopOffers.length === 1 ? '' : 's'} for
                      {shoppedLabel}
                    {/if}
                  </h3>
                </div>
                {#if sortedShopOffers !== null && sortedShopOffers.length > 0}
                  <span class="trade-results-note">
                    {#if sortedShopOffers.length > 1}Best value first ·{/if}
                    Open in Builder to tweak any package
                  </span>
                {/if}
              </div>

              {#if shopError !== null}
                <Alert tone="danger" title="Shop search failed">{shopError}</Alert>
              {:else if shopBusy}
                <LoadingState variant="skeleton" lines={4} title="Calling rival front offices…" />
              {:else if sortedShopOffers === null}
                <EmptyState
                  surface="none"
                  title="Pick a piece, then shop the market"
                  message="Rival GMs answer with legal offers shaped by their timeline, personality, and cap sheet."
                />
              {:else if sortedShopOffers.length === 0}
                <EmptyState
                  surface="none"
                  title={`No takers for ${shoppedLabel}`}
                  message="Rivals wouldn't meet legality and value rules for this solo piece. Try pairing it with a pick or player in the Builder."
                />
              {:else}
                {#key sortedShopOffers[0]?.offerId ?? 'shop-offers'}
                  <div class="trade-offer-grid hs-enter-fast">
                    {#each sortedShopOffers as offer, index (offer.offerId)}
                      {@const lines = tradeProposalLines(
                        offer.proposal,
                        run.userTeamId,
                        playerById,
                        assetById,
                        abbrOf,
                        scenarioId,
                      )}
                      <HotSeatTradeOfferCard
                        partner={teamById.get(offer.partnerTeamId) ?? null}
                        seasonKey={run.seasonKey}
                        sent={lines.sent}
                        received={lines.received}
                        reason={offer.reason}
                        partnerPersonality={offer.partnerPersonality}
                        valueDelta={offerValueDelta(offer)}
                        variant="shop"
                        best={index === 0 && sortedShopOffers.length > 1}
                        acceptDisabled={!deadline.open || controller.busy}
                        acceptTitle={lockReason}
                        onEdit={() => loadProposalIntoBuilder(offer.proposal)}
                        onAccept={() => requestExecuteOffer(offer)}
                      />
                    {/each}
                  </div>
                {/key}
              {/if}
            </Panel>
          </div>
        </div>
      {:else if view === 'builder'}
        <div class="hs-grid-safe grid min-w-0 gap-4">
          <Panel as="section" padding="md" class="hs-glass trade-builder-bar grid min-w-0 gap-3">
            <div class="flex min-w-0 flex-wrap gap-2">
              <Button size="sm" tone="ghost" onclick={clearBuilder}>
                <ArrowLeftRight size={13} aria-hidden="true" /> Clear
              </Button>
              <Button
                size="sm"
                tone="ghost"
                loading={evalBusy}
                disabled={!hasCompleteSides || controller.busy}
                onclick={() => void runEvaluate(true)}
              >
                <RefreshCw size={13} aria-hidden="true" /> Re-check
              </Button>
              <Button
                size="sm"
                tone="secondary"
                loading={countersBusy}
                disabled={!hasCompleteSides || !deadline.open || controller.busy}
                onclick={() => void runCounters()}
              >
                <Sparkles size={14} aria-hidden="true" /> Ask counters
              </Button>
            </div>

            <div class="trade-builder-controls grid min-w-0 gap-3">
              <div class="flex flex-wrap items-center gap-2">
                <Button size="sm" tone="secondary" onclick={() => (partnerDialogMode = 'partner')}>
                  {#if partnerTeam !== null}
                    <TeamLogo
                      team={teamIdentityOf(partnerTeam)}
                      seasonKey={run.seasonKey}
                      size="xs"
                    />
                  {/if}
                  Across the table: {partnerTeam?.displayName ?? 'No partner'}
                  <ChevronDown size={13} aria-hidden="true" />
                </Button>
                <Button
                  size="sm"
                  tone={thirdEnabled ? 'primary' : 'secondary'}
                  onclick={toggleThirdTeam}
                >
                  <Users size={13} aria-hidden="true" />
                  {thirdEnabled ? 'Remove third team' : 'Add third team'}
                </Button>
                {#if thirdEnabled}
                  <Button size="sm" tone="secondary" onclick={() => (partnerDialogMode = 'third')}>
                    {#if thirdTeam !== null}
                      <TeamLogo
                        team={teamIdentityOf(thirdTeam)}
                        seasonKey={run.seasonKey}
                        size="xs"
                      />
                    {/if}
                    Broker: {thirdTeam?.displayName ?? 'Pick a broker'}
                    <ChevronDown size={13} aria-hidden="true" />
                  </Button>
                {/if}
                <span class="trade-builder-hint">
                  <span class="trade-builder-hint-dot" aria-hidden="true"></span>
                  <span>
                    {#if thirdEnabled}
                      Cycle routing: you → partner → third team → you. Every front office must
                      approve.
                    {:else}
                      Gold slots are in the deal · both sides must clear review
                    {/if}
                  </span>
                </span>
              </div>
              {#if editingOfferId !== null}
                <Alert tone="warning" title="Counter in progress">
                  Editing a live rival offer — executing sends your counter instead of a fresh
                  proposal.
                  {#snippet actions()}
                    <Button size="sm" tone="secondary" onclick={() => (editingOfferId = null)}>
                      Cancel edit
                    </Button>
                  {/snippet}
                </Alert>
              {/if}
            </div>
          </Panel>

          <Panel as="section" padding="sm" class="hs-glass trade-dealbar" aria-label="Deal summary">
            <div class="trade-dealbar-side">
              <span class="hs-kicker">
                You send · {formatMoneyForScenario(outgoingSalarySim, scenarioId)}
              </span>
              <span class="trade-dealbar-pieces" title={sendLabels.join(', ')}>
                {sendLabels.length > 0 ? sendLabels.join(' · ') : 'Nothing yet'}
              </span>
            </div>
            <ArrowLeftRight size={16} class="trade-dealbar-swap" aria-hidden="true" />
            <div class="trade-dealbar-side">
              <span class="hs-kicker">
                {partnerTeam?.abbreviation ?? 'Partner'} sends · {formatMoneyForScenario(
                  incomingSalarySim,
                  scenarioId,
                )}
              </span>
              <span class="trade-dealbar-pieces" title={recvLabels.join(', ')}>
                {recvLabels.length > 0 ? recvLabels.join(' · ') : 'Nothing yet'}
              </span>
            </div>
            <Badge tone={verdictBadgeTone} title={verdict.detail}>{verdict.label}</Badge>
            <Button
              size="sm"
              tone="primary"
              disabled={!verdict.canExecute || controller.busy}
              onclick={requestExecuteBuilder}
            >
              {editingOfferId !== null ? 'Send counter' : 'Execute trade'}
            </Button>
          </Panel>

          <HotSeatTradeBoard
            {run}
            {userTeam}
            {partnerTeam}
            seasonKey={run.seasonKey}
            {scenarioId}
            {userRoster}
            {partnerRoster}
            {userAssets}
            {partnerAssets}
            userPlayerIds={sendPlayerIds}
            userAssetIds={sendAssetIds}
            partnerPlayerIds={recvPlayerIds}
            partnerAssetIds={recvAssetIds}
            userPayrollSim={currentPayrollSim}
            {partnerPayrollSim}
            userProjectedPayrollSim={userSalaryImpact.projectedSim}
            partnerProjectedPayrollSim={partnerSalaryImpact.projectedSim}
            userDeltaSim={userSalaryImpact.deltaSim}
            partnerDeltaSim={partnerSalaryImpact.deltaSim}
            {abbrOf}
            {thirdTeam}
            {thirdRoster}
            {thirdAssets}
            {thirdPlayerIds}
            {thirdAssetIds}
            {thirdPayrollSim}
            thirdProjectedPayrollSim={thirdSalaryImpact.projectedSim}
            thirdDeltaSim={thirdSalaryImpact.deltaSim}
            {userPlayerTagsById}
            {flavorByPlayerId}
            {userAssetTagsById}
            {frozenAssetIds}
            onTogglePlayer={toggleBuilderPlayer}
            onToggleAsset={toggleBuilderAsset}
            onViewPlayer={(player) => (profilePlayer = player)}
          />

          <HotSeatTradeReview
            evaluation={currentEval}
            {verdict}
            {evalBusy}
            {evalError}
            busy={controller.busy}
            {scenarioId}
            payrollSim={currentPayrollSim}
            projectedPayrollSim={userSalaryImpact.projectedSim}
            payrollDeltaSim={userSalaryImpact.deltaSim}
            {thresholds}
            onRetry={() => void runEvaluate(true)}
            onExecute={requestExecuteBuilder}
          />

          {#if countersError !== null}
            <Alert tone="danger" title="Counter search failed">
              {countersError}
              {#snippet actions()}
                <Button
                  size="sm"
                  tone="secondary"
                  loading={countersBusy}
                  disabled={!hasCompleteSides || !deadline.open || controller.busy}
                  onclick={() => void runCounters()}
                >
                  Retry
                </Button>
              {/snippet}
            </Alert>
          {/if}

          {#if counters !== null}
            <Panel
              as="section"
              padding="md"
              class="hs-glass hs-enter-fast trade-counters grid min-w-0 gap-2.5"
            >
              <div class="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p class="hs-kicker">Counter-offers ({counters.length})</p>
                  <h3 class="trade-section-title trade-section-title-sm">
                    Rival GMs counter the package
                  </h3>
                </div>
                {#if counters.length > 0}
                  <Badge tone="accent">Load one to keep negotiating</Badge>
                {/if}
              </div>
              {#if counters.length === 0}
                <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
                  No automatic legal counter-offers found for this package. Adjust the pieces or ask
                  again after changing the return.
                </p>
              {:else}
                {#each counters as c (c.counterId)}
                  {@const counterLines = tradeProposalLines(
                    c.proposal,
                    run.userTeamId,
                    playerById,
                    assetById,
                    abbrOf,
                    scenarioId,
                  )}
                  <article class="trade-counter">
                    <div class="trade-counter-head">
                      <div class="trade-counter-title">
                        <Badge tone={c.kind === 'add-sweetener' ? 'accent' : 'neutral'}>
                          {c.kind === 'add-sweetener' ? 'Add sweetener' : 'Partner package'}
                        </Badge>
                        <span
                          class="trade-counter-net"
                          data-tone={c.userNetGain >= 0 ? 'good' : 'bad'}
                        >
                          You {formatSignedValue(c.userNetGain)}
                        </span>
                        <span
                          class="trade-counter-net"
                          data-tone={c.partnerNetGain >= 0 ? 'good' : 'bad'}
                        >
                          Them {formatSignedValue(c.partnerNetGain)}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        tone="secondary"
                        onclick={() => loadProposalIntoBuilder(c.proposal)}
                      >
                        Load into builder
                      </Button>
                    </div>
                    <strong class="trade-counter-summary">{c.summary}</strong>
                    <p class="trade-counter-reason">“{c.reason}”</p>
                    <HotSeatTradePackage
                      sent={counterLines.sent}
                      received={counterLines.received}
                      compact
                    />
                  </article>
                {/each}
              {/if}
            </Panel>
          {/if}
        </div>
        {#if openRumors.length > 0}
          <Panel
            as="section"
            padding="md"
            class="hs-glass trade-rumors grid min-w-0 gap-3"
            aria-label="Trade rumors"
          >
            <div class="flex min-w-0 flex-wrap items-end justify-between gap-2">
              <div class="min-w-0">
                <p class="hs-kicker">On the wire · pre-deal buzz</p>
                <h3 class="trade-section-title trade-section-title-sm">
                  Rumors with real frameworks
                </h3>
              </div>
              <span class="trade-results-note">{marketWindow.detail}</span>
            </div>
            <div class="trade-rumor-row">
              {#each openRumors as rumor (rumor.rumorId)}
                {@const rumorColors = teamColorsOf(rumor.teamId)}
                {@const rumorProposal = rumor.proposal}
                {@const involvesUser =
                  rumorProposal?.sides.some((side) => side.teamId === run.userTeamId) ?? false}
                <article
                  class="trade-rumor-card"
                  style={`--rumor-primary:${rumorColors.primary};--rumor-secondary:${rumorColors.secondary};`}
                >
                  <div class="trade-rumor-head">
                    <span class="trade-rumor-abbr" aria-hidden="true">{abbrOf(rumor.teamId)}</span>
                    <Badge tone={rumor.kind === 'three-team' ? 'accent' : 'neutral'}>
                      {rumor.kind.replaceAll('-', ' ')}
                    </Badge>
                    <span class="trade-rumor-heat">{rumor.confidence}% heat</span>
                  </div>
                  <strong class="trade-rumor-title">{rumor.headline}</strong>
                  <p class="trade-rumor-detail">{rumor.detail}</p>
                  <div class="trade-rumor-foot">
                    <span class="trade-rumor-teams">
                      {abbrOf(rumor.teamId)}{#if rumor.partnerTeamId !== null}
                        → {abbrOf(rumor.partnerTeamId)}{/if}{#if rumor.thirdTeamId !== null}
                        → {abbrOf(rumor.thirdTeamId)}{/if}
                    </span>
                    <span class="trade-rumor-when">
                      {rumor.resolveSlot === null
                        ? 'Offseason wire'
                        : `Closes around G${String(rumor.resolveSlot)}`}
                    </span>
                  </div>
                  <Meter
                    value={rumor.confidence}
                    min={0}
                    max={100}
                    size="sm"
                    tone={rumor.confidence >= 70
                      ? 'negative'
                      : rumor.confidence >= 50
                        ? 'primary'
                        : 'muted'}
                    ariaLabel={`Rumor heat ${String(rumor.confidence)} percent`}
                  />
                  {#if involvesUser && rumorProposal !== null}
                    <Button
                      size="sm"
                      tone="secondary"
                      onclick={() => loadProposalIntoBuilder(rumorProposal)}
                    >
                      Open in builder
                    </Button>
                  {/if}
                </article>
              {/each}
            </div>
          </Panel>
        {/if}
      {:else}
        <Panel as="section" padding="md" class="hs-glass trade-inbox grid min-w-0 gap-4">
          <div class="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p class="hs-kicker">Incoming rival offers</p>
              <h3 class="trade-section-title">The other line</h3>
              <p class="trade-section-copy">
                Rival front offices pitch packages for your top players. Open one in the builder or
                accept it as-is.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              {#if sortedIncomingOffers.length > 1}
                <span class="trade-results-note">Best value first</span>
              {/if}
              <Button
                size="sm"
                tone="ghost"
                loading={blockLoading}
                onclick={() => void controller.ensureTradeBlock(true)}
              >
                <RefreshCw size={13} aria-hidden="true" /> Refresh
              </Button>
            </div>
          </div>

          {#if blockLoading && tradeBlock === null}
            <LoadingState variant="skeleton" lines={4} title="Checking inbox…" />
          {:else if blockError !== null}
            <Alert tone="danger" title="Trade block failed">
              {blockError}
              {#snippet actions()}
                <Button
                  size="sm"
                  tone="secondary"
                  loading={blockLoading}
                  onclick={() => void controller.ensureTradeBlock(true)}
                >
                  Retry
                </Button>
              {/snippet}
            </Alert>
          {:else if pendingOffers.length === 0 && (tradeBlock === null || sortedIncomingOffers.length === 0)}
            <EmptyState
              surface="none"
              title="Quiet inbox"
              message="No rival GMs are pitching right now. Simming games heats the market — offers land here with a clock on them. Use Shop or Builder to initiate talks."
            />
          {:else}
            {#if pendingOffers.length > 0}
              <div class="grid min-w-0 gap-3">
                <div class="flex flex-wrap items-center gap-2">
                  <Badge tone="accent">Live offers ({pendingOffers.length})</Badge>
                  <span class="trade-results-note">
                    Accept, decline, or edit into a counter before the clock runs out.
                  </span>
                </div>
                <div class="trade-offer-grid hs-enter-fast">
                  {#each pendingOffers as offer (offer.offerId)}
                    {@const lines = tradeProposalLines(
                      offer.proposal,
                      run.userTeamId,
                      playerById,
                      assetById,
                      abbrOf,
                      scenarioId,
                    )}
                    {@const partnerTeamRow = teamById.get(offer.partnerTeamId) ?? null}
                    <HotSeatTradeOfferCard
                      partner={partnerTeamRow}
                      seasonKey={run.seasonKey}
                      sent={lines.sent}
                      received={lines.received}
                      reason={offer.reason}
                      partnerPersonality={partnerTeamRow?.gmPersonality ?? 'balanced'}
                      valueDelta={offer.userNetGain}
                      variant="incoming"
                      acceptDisabled={!deadline.open || controller.busy}
                      acceptTitle={lockReason}
                      expiryLabel={incomingOfferExpiryLabel(offer)}
                      onEdit={() => loadProposalIntoBuilder(offer.proposal, offer.offerId)}
                      onAccept={() => requestRespondOffer(offer, 'accept')}
                      onDecline={() => requestRespondOffer(offer, 'decline')}
                    />
                  {/each}
                </div>
              </div>
            {/if}
            {#if sortedIncomingOffers.length > 0}
              <div class="flex flex-wrap items-center gap-2">
                <p class="hs-kicker">Fresh market pitches</p>
                <span class="trade-results-note">
                  Derived from your trade block — no clock on these. Open one in the builder to
                  pursue it; only live offers above can be accepted as pitched.
                </span>
              </div>
              {#key `${sortedIncomingOffers[0]?.offerId ?? 'incoming'}:${sortedIncomingOffers.length}`}
                <div class="trade-offer-grid hs-enter-fast">
                  {#each sortedIncomingOffers as offer, index (offer.offerId)}
                    {@const lines = tradeProposalLines(
                      offer.proposal,
                      run.userTeamId,
                      playerById,
                      assetById,
                      abbrOf,
                      scenarioId,
                    )}
                    <HotSeatTradeOfferCard
                      partner={teamById.get(offer.partnerTeamId) ?? null}
                      seasonKey={run.seasonKey}
                      sent={lines.sent}
                      received={lines.received}
                      reason={offer.reason}
                      partnerPersonality={offer.partnerPersonality}
                      valueDelta={offerValueDelta(offer)}
                      variant="incoming"
                      best={index === 0 && sortedIncomingOffers.length > 1}
                      acceptDisabled={!deadline.open || controller.busy}
                      acceptTitle={lockReason}
                      onEdit={() => loadProposalIntoBuilder(offer.proposal)}
                      onAccept={() => requestExecuteOffer(offer)}
                    />
                  {/each}
                </div>
              {/key}
            {/if}
          {/if}
        </Panel>
      {/if}
    </div>
  {/key}
</div>

<HotSeatPlayerProfileDialog
  {run}
  player={profilePlayer}
  zLayer="top"
  onClose={() => (profilePlayer = null)}
/>

<DialogShell
  open={partnerDialogMode !== null}
  onOpenChange={(open) => {
    if (!open) partnerDialogMode = null;
  }}
  size="xl"
  layout="center"
  zLayer="top"
  closeLabel="Close trade partner picker"
  contentClass="hs-root hs-theme"
  overlayClass="hs-dialog-overlay"
>
  {#snippet header()}
    <div class="pr-8">
      <Dialog.Title class="hs-heading m-0">
        {partnerDialogMode === 'third' ? 'Third team — the broker' : 'Trade partner'}
      </Dialog.Title>
      <Dialog.Description class="m-0 mt-0.5 text-xs text-[var(--hs-muted)]">
        {partnerDialogMode === 'third'
          ? 'Pieces cycle you → partner → broker → you. Switching clears the broker package.'
          : 'Pick the front office across the table. Switching clears the incoming package.'}
      </Dialog.Description>
    </div>
  {/snippet}

  <HotSeatTradePartnerPicker
    teams={partnerDialogMode === 'third' ? thirdTeamOptions : partnerTeams}
    selectedTeamId={partnerDialogMode === 'third' ? effectiveThirdId : effectivePartnerId}
    seasonKey={run.seasonKey}
    onSelect={(teamId) => {
      if (partnerDialogMode === 'third') changeThirdPartner(teamId);
      else changePartner(teamId);
      partnerDialogMode = null;
    }}
  />
</DialogShell>

<ConfirmDialog
  open={pendingProposal !== null}
  onOpenChange={(open) => {
    if (!open) pendingProposal = null;
  }}
  title={pendingProposal ? `Confirm trade with ${pendingProposal.partnerName}` : 'Confirm trade'}
  description={pendingProposal?.summary ?? ''}
  confirmLabel={pendingProposal?.confirmLabel ?? 'Execute trade'}
  cancelLabel="Cancel"
  tone="primary"
  zLayer="top"
  busy={controller.busy}
  onConfirm={() => void confirmExecute()}
/>

<style>
  .hs-trade-room {
    --trade-gold: var(--hs-select, #ffda46);
    --trade-gold-ink: var(--hs-select-ink, #090b0f);
  }

  :global(.hs-root .hs-trade-room .ui-segmented button[aria-pressed='true']) {
    border-color: var(--trade-gold);
    background: var(--trade-gold);
    color: var(--trade-gold-ink);
    box-shadow: 0 4px 14px -8px rgb(255 218 70 / 0.7);
  }

  :global(.hs-root .hs-trade-room .ui-segmented button:focus-visible) {
    outline-color: var(--trade-gold);
  }

  .trade-section-title {
    margin: 0.1rem 0 0;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.5rem, 2.4vw, 1.95rem);
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.95;
    text-transform: uppercase;
  }

  .trade-section-title-sm {
    font-size: clamp(1.25rem, 2vw, 1.55rem);
  }

  .trade-section-copy {
    max-width: 62ch;
    margin: 0.35rem 0 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.78rem;
    line-height: 1.45;
  }

  .trade-results-anchor {
    scroll-margin-top: calc(var(--ui-header-height, 3.5rem) + 0.75rem);
  }

  @media (min-width: 1080px) {
    .trade-results-anchor {
      scroll-margin-top: calc(var(--ui-header-height-desktop, 4rem) + 7.25rem);
    }
  }

  .trade-shop-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem 1rem;
    min-width: 0;
  }

  .trade-shop-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .trade-shop-summary span {
    display: inline-flex;
    align-items: baseline;
    gap: 0.32rem;
    padding: 0.34rem 0.6rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.32rem;
    background: rgb(10 13 18 / 0.5);
    color: var(--hs-muted, #a8b0be);
    font-size: 0.66rem;
    font-weight: 600;
    line-height: 1.2;
  }

  .trade-shop-summary strong {
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1rem;
    font-variant-numeric: tabular-nums;
    font-weight: 800;
    letter-spacing: 0.01em;
  }

  .trade-results-note {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.68rem;
    line-height: 1.35;
  }

  .trade-offer-grid {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    align-items: start;
  }

  @media (min-width: 1280px) {
    .trade-offer-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1760px) {
    .trade-offer-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .trade-builder-hint {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.7rem;
    line-height: 1.35;
  }

  .trade-builder-hint-dot {
    display: inline-block;
    flex: none;
    width: 0.6rem;
    height: 0.6rem;
    border-radius: 0.12rem;
    background: var(--trade-gold);
    box-shadow: 0 0 12px rgb(255 218 70 / 0.4);
  }

  .trade-counter {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    padding: 0.8rem 0.85rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-left: 2px solid var(--trade-gold);
    border-radius: 0.4rem;
    background: linear-gradient(180deg, rgb(14 17 23 / 0.72), rgb(9 11 15 / 0.55));
  }

  .trade-counter-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
    min-width: 0;
  }

  .trade-counter-title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .trade-counter-net {
    padding: 0.16rem 0.42rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 0.22rem;
    background: rgb(8 11 15 / 0.5);
    font-size: 0.64rem;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    line-height: 1.2;
  }

  .trade-counter-net[data-tone='good'] {
    border-color: color-mix(in oklab, var(--hs-good) 36%, transparent);
    color: #8ee6b2;
  }

  .trade-counter-net[data-tone='bad'] {
    border-color: color-mix(in oklab, var(--hs-bad) 36%, transparent);
    color: #fca5a5;
  }

  .trade-counter-summary {
    display: block;
    font-size: 0.84rem;
    font-weight: 700;
    line-height: 1.35;
  }

  .trade-counter-reason {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.73rem;
    font-style: italic;
    line-height: 1.4;
  }

  .trade-rumor-row {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
  }

  @media (min-width: 900px) {
    .trade-rumor-row {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1400px) {
    .trade-rumor-row {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .trade-rumor-card {
    --rumor-primary: var(--trade-gold, #ffda46);
    --rumor-secondary: var(--hs-rim-2, #ef3b24);
    display: grid;
    align-content: start;
    gap: 0.45rem;
    min-width: 0;
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-left: 3px solid var(--rumor-primary);
    border-radius: 0.4rem;
    background:
      radial-gradient(
        110% 90% at 0% 0%,
        color-mix(in oklab, var(--rumor-primary) 20%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(180deg, rgb(16 20 27 / 0.92), rgb(9 12 16 / 0.88));
  }

  .trade-rumor-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .trade-rumor-abbr {
    display: grid;
    place-items: center;
    min-width: 2.1rem;
    padding: 0.18rem 0.4rem;
    border-radius: 0.25rem;
    background: var(--rumor-primary);
    color: #090b0f;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.05em;
  }

  .trade-rumor-heat {
    margin-left: auto;
    color: #ffec9e;
    font-size: 0.68rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .trade-rumor-title {
    font-size: 0.9rem;
    font-weight: 800;
    line-height: 1.25;
  }

  .trade-rumor-detail {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.73rem;
    line-height: 1.45;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .trade-rumor-foot {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.35rem 0.6rem;
    font-size: 0.68rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .trade-rumor-teams {
    color: var(--hs-ink, #f3f1eb);
    letter-spacing: 0.03em;
  }

  .trade-rumor-when {
    color: var(--hs-muted, #a8b0be);
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .trade-section-copy {
      font-size: 0.9516rem;
    }
    .trade-shop-head {
      gap: 0.915rem 1.22rem;
    }
    .trade-shop-summary {
      gap: 0.488rem;
    }
    .trade-shop-summary span {
      gap: 0.3904rem;
      padding: 0.4148rem 0.732rem;
      font-size: 0.8382rem;
    }
    .trade-shop-summary strong {
      font-size: 1.18rem;
    }
    .trade-results-note {
      font-size: 0.8636rem;
    }
    .trade-offer-grid {
      gap: 0.915rem;
    }
    .trade-builder-hint {
      gap: 0.549rem;
      font-size: 0.889rem;
    }
    .trade-counter {
      gap: 0.671rem;
      padding: 0.976rem 1.037rem;
    }
    .trade-counter-head {
      gap: 0.61rem 0.915rem;
    }
    .trade-counter-title {
      gap: 0.427rem;
    }
    .trade-counter-net {
      padding: 0.1952rem 0.5124rem;
      font-size: 0.8128rem;
    }
    .trade-counter-summary {
      font-size: 1.0248rem;
    }
    .trade-counter-reason {
      font-size: 0.9271rem;
    }
  }

  .trade-dealbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.9rem;
    border-color: color-mix(in oklab, var(--trade-gold) 35%, var(--hs-line));
  }

  .trade-dealbar-side {
    display: grid;
    flex: 1 1 12rem;
    min-width: 0;
    gap: 0.1rem;
  }

  .trade-dealbar-pieces {
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.78rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .trade-dealbar-swap {
    flex: none;
    color: var(--trade-gold);
  }
</style>
