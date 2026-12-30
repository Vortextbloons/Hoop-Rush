<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type {
    FranchiseId,
    HotSeatOffseasonFreeAgentView,
    HotSeatOffseasonOfferResult,
    HotSeatPlayer,
    HotSeatRoleExpectation,
    HotSeatState,
    HotSeatTeam,
    OffseasonContractOption,
    OffseasonContractType,
    PlayerId,
  } from '@hoop-rush/data-contracts';
  import {
    AlertTriangle,
    ArrowLeftRight,
    ArrowRight,
    CalendarDays,
    CheckCircle2,
    Handshake,
    Inbox,
    Lock,
    Sparkles,
    Tag,
    UserCheck,
    XCircle,
  } from '@lucide/svelte';
  import { OFFSEASON_HARD_CAP_LABELS, hotSeatContractLedger } from '@hoop-rush/engine';
  import CapBar from '#lib/components/CapBar.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import StepIndicator from '#lib/components/ui/StepIndicator.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import { formatMillions } from '#lib/format.js';
  import { formatPositions } from '#lib/player-positions.js';
  import HotSeatDraftPickCard from './HotSeatDraftPickCard.svelte';
  import HotSeatDraftRoom from './HotSeatDraftRoom.svelte';
  import HotSeatProgressionPanel from './HotSeatProgressionPanel.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import HotSeatPlayerProfileDialog from './HotSeatPlayerProfileDialog.svelte';
  import HotSeatTradeRoom from './HotSeatTradeRoom.svelte';
  import HotSeatFrontOfficeAssets from './HotSeatFrontOfficeAssets.svelte';
  import {
    liveHotSeatIncomingOffers,
    tradeMarketWindowOf,
    type HotSeatTradeRoomView,
  } from './hot-seat-trade.js';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    capPresentationForState,
    capTierLabel,
    capTierTone,
    contractTypeLabel,
    deadlineStatusOf,
    displayDollarYearLabelForRun,
    displayDollarsOf,
    formatMoneyForScenario,
    frozenAssetIdsOf,
    moodDotColor,
    optionTypeLabel,
    PITCH_DIMENSIONS,
    motivationLabel,
    negotiationStatusLabel,
    patienceBandLabel,
    patienceBandTone,
    phaseLabel,
    roleExpectationLabel,
    seasonTransitionSteps,
    simulationDollarsFromDisplay,
    teamColorsOf,
    teamIdentityOf,
    themeVarsForRun,
    userRosterOf,
    userTeamOf,
    waveLabel,
    type HotSeatFrontOfficeSection,
  } from './hot-seat-presentation.js';

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId);
  const teamById = $derived(new Map(run.teams.map((entry) => [entry.teamId, entry])));
  const section = $derived(controller.frontOfficeSection);
  const deadline = $derived(deadlineStatusOf(run));
  const tradeLockReason = $derived(
    deadline.open
      ? null
      : run.phase === 'regular-season'
        ? 'Trade deadline passed'
        : 'Trades locked during this phase',
  );

  const userAssets = $derived(
    run.draftAssets
      .filter((asset) => asset.ownerTeamId === run.userTeamId)
      .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );
  const firstRoundCount = $derived(userAssets.filter((asset) => asset.round === 1).length);
  const swapCount = $derived(userAssets.filter((asset) => asset.kind === 'swap').length);
  const protectedCount = $derived(
    userAssets.filter((asset) => asset.protection !== 'unprotected').length,
  );
  const roster = $derived(userRosterOf(run));
  const incomingOfferCount = $derived(liveHotSeatIncomingOffers(run).length);
  const marketWindow = $derived(
    tradeMarketWindowOf({
      phase: run.phase,
      completedRegularSlots: run.season.completedRegularSlots,
      tradeDeadlineSlot: run.header.tradeDeadlineSlot,
    }),
  );
  const topTradePieces = $derived(
    [...roster]
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)
      .slice(0, 5),
  );
  const rivalSpotlight = $derived.by(() => {
    const rivalTeam = [...run.teams]
      .filter((entry) => entry.teamId !== run.userTeamId)
      .sort((a, b) => a.displayName.localeCompare(b.displayName))[0];
    if (rivalTeam === undefined) return null;
    const rivalStar = [...run.players]
      .filter((player) => player.teamId === rivalTeam.teamId)
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
    return rivalStar === undefined ? null : { team: rivalTeam, player: rivalStar };
  });

  // The trade room is inline — one big screen under the hero band above.
  // Hero actions switch its view or preselect a piece; scouting a rival and
  // player profiles are pop-up modules over it, never a replacement for it.
  let tradeView = $state<HotSeatTradeRoomView>('builder');
  let focusPlayerRequest = $state<{ playerId: string; nonce: number } | null>(null);
  let tradeRoomEl = $state<HTMLDivElement | null>(null);
  let scoutingTeam = $state<HotSeatTeam | null>(null);
  let profilePlayer = $state<HotSeatPlayer | null>(null);

  function scrollTradeRoomIntoView(): void {
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    tradeRoomEl?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  function buildWithPlayer(playerId: string): void {
    focusPlayerRequest = { playerId, nonce: (focusPlayerRequest?.nonce ?? 0) + 1 };
    tradeView = 'builder';
    scrollTradeRoomIntoView();
  }

  function makeTradePartner(teamId: string): void {
    controller.openTradeWithTeam(teamId);
    scoutingTeam = null;
    tradeView = 'builder';
    scrollTradeRoomIntoView();
  }
  // Shared season-aware cap presentation: worker summary when cached for this
  // season, sync engine projection otherwise. Sim dollars throughout;
  // display conversion happens once at format time.
  const capPresentation = $derived(capPresentationForState(run, controller.capSummary));
  const frozenAssetIds = $derived(frozenAssetIdsOf(run));
  const cap = $derived(capPresentation.summary);
  const payrollSim = $derived(capPresentation.payrollDollars);
  const payrollDisplay = $derived(displayDollarsOf(payrollSim, scenarioId));
  const expiringCount = $derived(
    cap?.expiringPlayerIds.length ??
      roster.filter((player) => player.contract.yearsRemaining === 1).length,
  );
  const capSeasonYear = $derived(capPresentation.lines.seasonYear);
  const deadMoneySim = $derived(capPresentation.deadMoneyDollars);
  const rosterSalariesSim = $derived(Math.max(0, payrollSim - deadMoneySim));
  const overCapSim = $derived(Math.max(0, payrollSim - capPresentation.lines.capLineDollars));
  const firstApronRoomSim = $derived(
    Math.max(0, capPresentation.lines.firstApronDollars - payrollSim),
  );
  const luxuryTaxSim = $derived(cap?.luxuryTaxDollars ?? null);
  const contractLedger = $derived.by(() => hotSeatContractLedger(run, cap));
  const transitionSteps = $derived(seasonTransitionSteps(run.phase));

  function moneyOf(simulationDollars: number | null | undefined): string {
    return simulationDollars === null || simulationDollars === undefined
      ? '—'
      : formatMoneyForScenario(simulationDollars, scenarioId);
  }

  function originTeamOf(asset: (typeof userAssets)[number]) {
    const clubId = asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId;
    return teamById.get(clubId) ?? null;
  }

  // Offseason state
  const offseason = $derived(controller.offseasonBoard);
  const offseasonLoading = $derived(controller.queryLoading['offseasonBoard'] === true);
  const offseasonError = $derived(controller.queryErrors['offseasonBoard'] ?? null);
  let extSalaryDraft = $state<Record<string, string>>({});
  let extYearsDraft = $state<Record<string, string>>({});
  let faSearch = $state('');
  let faWaveFilter = $state<'current' | 'all'>('current');
  let activeFaId = $state<string | null>(null);
  let bidTool = $state<OffseasonContractType>('full-mle');
  let bidSalaryM = $state('6.0');
  let bidYears = $state('2');
  let bidOption = $state<OffseasonContractOption>('none');
  let promiseRole = $state<'none' | HotSeatRoleExpectation>('none');
  let promiseMinutes = $state('');
  let bidRaisePct = $state('');
  let bidNoTrade = $state(false);
  let sntSalaryM = $state('10.0');
  let sntYears = $state('3');
  let sntOutPlayerIds = $state<string[]>([]);
  let sntOutAssetIds = $state<string[]>([]);
  let offerPreview = $state.raw<HotSeatOffseasonOfferResult | null>(null);
  let previewError = $state<string | null>(null);
  let previewBusy = $state(false);

  const visibleFreeAgents = $derived.by(() => {
    const list = offseason?.freeAgents ?? [];
    const q = faSearch.trim().toLowerCase();
    return list
      .filter((fa) => !fa.signed)
      .filter((fa) => {
        if (faWaveFilter === 'current' && offseason?.currentWave) {
          return fa.wave === offseason.currentWave;
        }
        return true;
      })
      .filter((fa) => (q === '' ? true : fa.displayName.toLowerCase().includes(q)))
      .slice(0, 40);
  });

  const activeFa = $derived(
    activeFaId === null
      ? (visibleFreeAgents[0] ?? null)
      : (offseason?.freeAgents.find((fa) => fa.playerId === activeFaId) ?? null),
  );

  const availableTools = $derived(offseason?.capSheet.tools.filter((tool) => tool.available) ?? []);

  // Open the room on the top free agent so the meeting panel is populated;
  // the derived fallback above covers the first render before this runs.
  $effect(() => {
    if (activeFaId === null && visibleFreeAgents.length > 0) {
      const first = visibleFreeAgents[0];
      if (first !== undefined) selectFreeAgent(first);
    }
  });
  const selectedTool = $derived(
    offseason?.capSheet.tools.find((tool) => tool.tool === bidTool) ?? null,
  );
  const bidYearOptions = $derived.by(() => {
    // Reads the tool's own max length so a future Bird-rights extension
    // (cap agent) widens the form without another UI change.
    const maxYears = Math.min(selectedTool?.maxYears ?? 4, 5);
    return Array.from({ length: Math.max(1, maxYears) }, (_, index) => index + 1);
  });
  const incumbentColors = $derived(
    activeFa === null
      ? { primary: '#4c7ea8', secondary: '#737b8a' }
      : teamColorsOf(activeFa.incumbentTeamId),
  );
  const incumbentTeam = $derived(
    activeFa === null ? null : (teamById.get(activeFa.incumbentTeamId as FranchiseId) ?? null),
  );
  const sntOutgoingSalarySim = $derived(
    roster
      .filter((player) => sntOutPlayerIds.includes(player.playerId))
      .reduce((sum, player) => sum + player.contract.salaryDollars, 0),
  );
  // SNT preview starts from the same engine payroll (incl. dead money) the
  // cap sheet shows, so the preview and the headline never disagree.
  const userPayrollSimNow = $derived(capPresentation.payrollDollars);

  function toggleSntPlayer(playerId: string): void {
    sntOutPlayerIds = sntOutPlayerIds.includes(playerId)
      ? sntOutPlayerIds.filter((id) => id !== playerId)
      : [...sntOutPlayerIds, playerId];
  }

  function toggleSntAsset(assetId: string): void {
    sntOutAssetIds = sntOutAssetIds.includes(assetId)
      ? sntOutAssetIds.filter((id) => id !== assetId)
      : [...sntOutAssetIds, assetId];
  }

  function applyCounter(): void {
    const ask = activeFa?.negotiation?.counterAsk;
    if (ask === undefined) return;
    bidSalaryM = (displayDollarsOf(ask.salaryDollars, scenarioId) / 1_000_000).toFixed(1);
    bidYears = String(ask.years);
    bidOption = ask.option;
    if (ask.role !== undefined) promiseRole = ask.role;
    if (ask.minutes !== undefined) promiseMinutes = String(ask.minutes);
    offerPreview = null;
    previewError = null;
  }

  async function meetAgent(): Promise<void> {
    if (activeFa === null) return;
    await controller.dispatch(
      { type: 'meet-hot-seat-free-agent', playerId: activeFa.playerId },
      { busyLabel: `Meeting ${activeFa.displayName}'s agent…` },
    );
  }

  function sntProjectedPayrollSim(): number {
    const millions = Number(sntSalaryM);
    const sim =
      Number.isFinite(millions) && millions > 0
        ? simulationDollarsFromDisplay(Math.round(millions * 1_000_000), scenarioId)
        : 0;
    return Math.max(0, userPayrollSimNow - sntOutgoingSalarySim + sim);
  }

  async function submitSignAndTrade(): Promise<void> {
    if (activeFa === null) return;
    const millions = Number(sntSalaryM);
    const years = Math.max(1, Math.min(4, Math.round(Number(sntYears))));
    if (!Number.isFinite(millions) || millions <= 0) {
      previewError = 'Enter a positive sign-and-trade salary.';
      return;
    }
    const simDollars = simulationDollarsFromDisplay(Math.round(millions * 1_000_000), scenarioId);
    const minutesRaw = Number(promiseMinutes);
    await controller.dispatch(
      {
        type: 'execute-hot-seat-sign-and-trade',
        playerId: activeFa.playerId,
        firstYearSalaryDollars: simDollars,
        years,
        option: 'none',
        outgoingPlayerIds: sntOutPlayerIds as PlayerId[],
        outgoingAssetIds: sntOutAssetIds,
        ...(promiseRole === 'none'
          ? {}
          : {
              role: promiseRole,
              ...(Number.isFinite(minutesRaw) && promiseMinutes.trim() !== ''
                ? { minutes: Math.round(minutesRaw) }
                : {}),
            }),
      },
      { busyLabel: `Proposing sign-and-trade for ${activeFa.displayName}…` },
    );
  }

  function selectFreeAgent(fa: HotSeatOffseasonFreeAgentView): void {
    activeFaId = fa.playerId;
    offerPreview = null;
    previewError = null;
    const preferredTool =
      availableTools.find(
        (tool) =>
          tool.tool === 'bird-rights' && fa.birdRights && fa.incumbentTeamId === run.userTeamId,
      ) ??
      availableTools.find((tool) => tool.tool === 'cap-space') ??
      availableTools.find((tool) => tool.tool === 'full-mle') ??
      availableTools.find((tool) => tool.tool === 'taxpayer-mle') ??
      availableTools.find((tool) => tool.tool === 'room-exception') ??
      availableTools[0];
    if (preferredTool !== undefined) {
      bidTool = preferredTool.tool;
      const targetDisplayM = displayDollarsOf(fa.expectedSalaryDollars, scenarioId) / 1_000_000;
      const capDisplayM = displayDollarsOf(preferredTool.maxSalaryDollars, scenarioId) / 1_000_000;
      const clampedM = Math.max(0.5, Math.min(targetDisplayM, capDisplayM || targetDisplayM));
      bidSalaryM = clampedM.toFixed(1);
      bidYears = String(Math.min(preferredTool.maxYears, fa.age >= 32 ? 2 : 3));
    } else {
      bidTool = 'veteran-minimum';
      bidSalaryM = (displayDollarsOf(2_500_000, scenarioId) / 1_000_000).toFixed(1);
      bidYears = '1';
    }
    bidOption = 'none';
    bidRaisePct = fa.userOffer?.raisePercent !== undefined ? String(fa.userOffer.raisePercent) : '';
    bidNoTrade = fa.userOffer?.noTradeClause === true;
    promiseRole = fa.rolePromise?.role ?? fa.negotiation?.role ?? 'none';
    promiseMinutes =
      fa.rolePromise?.minutes !== undefined
        ? String(fa.rolePromise.minutes)
        : fa.negotiation?.minutes !== undefined
          ? String(fa.negotiation.minutes)
          : '';
    const targetDisplayM2 = displayDollarsOf(fa.expectedSalaryDollars, scenarioId) / 1_000_000;
    sntSalaryM = Math.max(0.5, targetDisplayM2).toFixed(1);
    sntYears = String(Math.min(4, fa.age >= 32 ? 2 : 3));
    sntOutPlayerIds = [];
    sntOutAssetIds = [];
  }

  function currentBidSimInput(): {
    readonly contractType: OffseasonContractType;
    readonly firstYearSalaryDollars: number;
    readonly years: number;
    readonly option: OffseasonContractOption;
    readonly role?: HotSeatRoleExpectation;
    readonly minutes?: number;
    readonly raisePercent?: number;
    readonly noTradeClause?: boolean;
  } | null {
    const millions = Number(bidSalaryM);
    const years = Math.max(1, Math.min(5, Math.round(Number(bidYears))));
    if (!Number.isFinite(millions) || millions <= 0) return null;
    const simDollars = simulationDollarsFromDisplay(Math.round(millions * 1_000_000), scenarioId);
    if (simDollars <= 0) return null;
    const option: OffseasonContractOption = years >= 2 ? bidOption : 'none';
    const minutesRaw = Number(promiseMinutes);
    const raiseRaw = Number(bidRaisePct);
    return {
      contractType: bidTool,
      firstYearSalaryDollars: simDollars,
      years,
      option,
      ...(Number.isFinite(raiseRaw) && bidRaisePct.trim() !== ''
        ? { raisePercent: Math.max(0, Math.min(8, raiseRaw)) }
        : {}),
      ...(bidNoTrade ? { noTradeClause: true } : {}),
      ...(promiseRole === 'none'
        ? {}
        : {
            role: promiseRole,
            ...(Number.isFinite(minutesRaw) && promiseMinutes.trim() !== ''
              ? { minutes: Math.max(0, Math.min(48, Math.round(minutesRaw))) }
              : {}),
          }),
    };
  }

  async function runOfferPreview(): Promise<void> {
    if (activeFa === null) return;
    const input = currentBidSimInput();
    if (input === null) {
      previewError = 'Enter a positive salary in millions.';
      return;
    }
    previewBusy = true;
    previewError = null;
    try {
      const result = await controller.previewOffseasonOffer(activeFa.playerId, input);
      offerPreview = result;
    } catch (cause) {
      previewError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      previewBusy = false;
    }
  }

  async function submitBid(): Promise<void> {
    if (activeFa === null) return;
    const input = currentBidSimInput();
    if (input === null) {
      previewError = 'Enter a positive salary in millions.';
      return;
    }
    const ok = await controller.dispatch(
      {
        type: 'submit-hot-seat-free-agent-bid',
        playerId: activeFa.playerId,
        ...input,
      },
      { busyLabel: `Submitting offer to ${activeFa.displayName}…` },
    );
    if (ok) offerPreview = null;
  }

  function extSalaryOf(playerId: string, expectedSim: number): string {
    if (extSalaryDraft[playerId] !== undefined) return extSalaryDraft[playerId];
    return (displayDollarsOf(expectedSim, scenarioId) / 1_000_000).toFixed(1);
  }

  function extYearsOf(playerId: string, defaultYears: number): string {
    return extYearsDraft[playerId] ?? String(defaultYears);
  }

  async function sendExtension(playerId: PlayerId, expectedSim: number, defaultYears: number) {
    const rawM = Number(extSalaryOf(playerId, expectedSim));
    const years = Math.max(1, Math.min(5, Math.round(Number(extYearsOf(playerId, defaultYears)))));
    if (!Number.isFinite(rawM) || rawM <= 0) return;
    const simDollars = simulationDollarsFromDisplay(Math.round(rawM * 1_000_000), scenarioId);
    await controller.dispatch(
      {
        type: 'offer-hot-seat-extension',
        playerId,
        salaryDollars: simDollars,
        yearsRemaining: years,
      },
      { busyLabel: 'Offering early extension…' },
    );
  }

  function abbrOf(id: string): string {
    return teamById.get(id as FranchiseId)?.abbreviation ?? id.toUpperCase();
  }

  function interestPct(label: string): number {
    if (label === 'frontrunner') return 94;
    if (label === 'strong') return 72;
    if (label === 'warm') return 48;
    return 20;
  }

  function interestTone(label: string): 'positive' | 'accent' | 'negative' | 'muted' {
    if (label === 'frontrunner' || label === 'strong') return 'positive';
    if (label === 'warm') return 'accent';
    return 'negative';
  }

  const sectionOptions: readonly {
    readonly value: HotSeatFrontOfficeSection;
    readonly label: string;
  }[] = [
    { value: 'trade', label: 'Trade' },
    { value: 'transition', label: 'Season Transition' },
    { value: 'assets', label: 'Cap & Assets' },
  ];
</script>

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
    <SegmentedControl
      label="Office section"
      value={section}
      onchange={(next) => controller.setFrontOfficeSection(next)}
      options={sectionOptions}
    />
  </div>

  {#key section}
    <div class="hs-enter min-w-0">
      {#if section === 'trade'}
        <section
          class="hs-trade-launch hs-glass hs-glass-rim grid min-w-0 gap-3"
          aria-label="Trade menu"
        >
          <div class="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <div class="min-w-0">
              <p class="hs-kicker">Front office · {team.abbreviation}</p>
              <h2
                class="m-0 font-display text-xl leading-none font-extrabold uppercase sm:text-2xl"
              >
                Trade war room
              </h2>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <Badge tone={deadline.open ? (deadline.urgent ? 'negative' : 'positive') : 'neutral'}>
                {#if !deadline.open}<Lock size={11} class="mr-1" aria-hidden="true" />{/if}
                {deadline.label}: {deadline.value}
              </Badge>
              <Badge tone={marketWindow.key === 'deadline-week' ? 'accent' : 'neutral'}>
                {marketWindow.label}
              </Badge>
              {#if incomingOfferCount > 0}
                <Badge tone="accent">{incomingOfferCount} offers</Badge>
              {/if}
            </div>
          </div>

          <div class="hs-trade-launch-showcase">
            <div class="hs-trade-launch-lineup" role="group" aria-label="Your top trade assets">
              {#each topTradePieces as player (player.playerId)}
                <button
                  type="button"
                  class="hs-trade-launch-chip"
                  title={`${player.displayName} · OVR ${player.summaryRatings.overallRating} · Add to trade builder`}
                  aria-label={`Add ${player.displayName} to the trade builder`}
                  onclick={() => buildWithPlayer(player.playerId)}
                >
                  <span class="hs-trade-launch-art">
                    <PlayerPortrait
                      playerId={player.playerId}
                      displayName={player.displayName}
                      descriptor={player.portrait}
                      variant="cutout"
                      frame="card"
                      eager
                    />
                  </span>
                  <span class="hs-trade-launch-ring">
                    <RatingRing overall={player.summaryRatings.overallRating} size="xs" />
                  </span>
                  <strong>{player.displayName.split(' ').at(-1)}</strong>
                </button>
              {/each}
            </div>

            {#if rivalSpotlight !== null}
              {@const rivalColors = teamColorsOf(rivalSpotlight.team.teamId)}
              {@const rivalTeam = rivalSpotlight.team}
              <div
                class="hs-trade-launch-rival"
                style={`--rival-primary:${rivalColors.primary};--rival-secondary:${rivalColors.secondary};`}
              >
                <div class="hs-trade-launch-rival-face">
                  <PlayerPortrait
                    playerId={rivalSpotlight.player.playerId}
                    displayName={rivalSpotlight.player.displayName}
                    descriptor={rivalSpotlight.player.portrait}
                    variant="cutout"
                    frame="thumb"
                    eager
                  />
                </div>
                <div class="min-w-0">
                  <span class="hs-label">
                    Across the table · {rivalSpotlight.team.abbreviation}
                  </span>
                  <strong class="hs-trade-launch-rival-name">
                    {rivalSpotlight.player.displayName}
                  </strong>
                  <span class="hs-trade-launch-rival-meta">
                    OVR {rivalSpotlight.player.summaryRatings.overallRating} ·
                    {rivalSpotlight.team.displayName}
                  </span>
                  <Button
                    size="sm"
                    tone="secondary"
                    class="mt-1.5"
                    onclick={() => (scoutingTeam = rivalTeam)}
                  >
                    Scout roster
                  </Button>
                </div>
              </div>
            {/if}
          </div>

          <p class="hs-trade-launch-cue m-0">{marketWindow.detail}</p>
        </section>

        <div class="trade-layout">
          <nav class="trade-rail hs-glass hs-glass-rim" aria-label="Trade room views">
            <p class="hs-kicker trade-rail-title">Trade room</p>
            <button
              type="button"
              class="trade-rail-btn"
              data-active={tradeView === 'builder' || undefined}
              aria-pressed={tradeView === 'builder'}
              onclick={() => (tradeView = 'builder')}
            >
              <ArrowLeftRight size={16} aria-hidden="true" />
              <span>Trade builder</span>
            </button>
            <button
              type="button"
              class="trade-rail-btn"
              data-active={tradeView === 'shop' || undefined}
              aria-pressed={tradeView === 'shop'}
              onclick={() => (tradeView = 'shop')}
            >
              <Tag size={16} aria-hidden="true" />
              <span>Shop a piece</span>
            </button>
            <button
              type="button"
              class="trade-rail-btn"
              data-active={tradeView === 'incoming' || undefined}
              aria-pressed={tradeView === 'incoming'}
              onclick={() => (tradeView = 'incoming')}
            >
              <Inbox size={16} aria-hidden="true" />
              <span>Offers</span>
              {#if incomingOfferCount > 0}
                <span class="trade-rail-count">{incomingOfferCount}</span>
              {/if}
            </button>
          </nav>

          <div bind:this={tradeRoomEl} class="trade-room-anchor min-w-0">
            <HotSeatTradeRoom
              {run}
              view={tradeView}
              onViewChange={(next) => (tradeView = next)}
              {focusPlayerRequest}
            />
          </div>
        </div>

        <HotSeatPlayerProfileDialog
          {run}
          player={profilePlayer}
          zLayer="top"
          onClose={() => (profilePlayer = null)}
        />

        <DialogShell
          open={scoutingTeam !== null}
          onOpenChange={(open) => {
            if (!open) scoutingTeam = null;
          }}
          size="lg"
          layout="center"
          zLayer="top"
          closeLabel="Close team scouting"
          contentClass="hs-root hs-theme hs-scout-dialog"
          overlayClass="hs-dialog-overlay"
        >
          {#snippet header()}
            {#if scoutingTeam !== null}
              <div
                class="flex min-w-0 items-center gap-3 pr-8"
                data-scenario={run.header.scenarioId}
                style={themeVarsForRun(run)}
              >
                <TeamLogo team={teamIdentityOf(scoutingTeam)} seasonKey={run.seasonKey} size="md" />
                <div class="min-w-0">
                  <Dialog.Title class="hs-heading m-0">{scoutingTeam.displayName}</Dialog.Title>
                  <Dialog.Description class="m-0 mt-0.5 text-xs text-[var(--hs-muted)]">
                    {scoutingTeam.abbreviation} · Tap a player for the full profile
                  </Dialog.Description>
                </div>
              </div>
            {:else}
              <Dialog.Title class="sr-only">Team scouting</Dialog.Title>
              <Dialog.Description class="sr-only">Team roster</Dialog.Description>
            {/if}
          {/snippet}

          {#if scoutingTeam !== null}
            {@const scoutId = scoutingTeam.teamId}
            {@const scoutColors = teamColorsOf(scoutId)}
            <div
              class="grid min-w-0 gap-2 sm:grid-cols-2"
              style={`${themeVarsForRun(run)}--team-primary:${scoutColors.primary};--team-secondary:${scoutColors.secondary};`}
            >
              {#each [...run.players]
                .filter((player) => player.teamId === scoutId)
                .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating) as player (player.playerId)}
                <button
                  type="button"
                  class="hs-scout-row"
                  aria-label={`View ${player.displayName} profile`}
                  onclick={() => (profilePlayer = player)}
                >
                  <span class="hs-scout-face">
                    <PlayerPortrait
                      playerId={player.playerId}
                      displayName={player.displayName}
                      descriptor={player.portrait}
                      variant="circle"
                      eager
                    />
                  </span>
                  <span class="min-w-0 flex-1 text-left">
                    <strong class="hs-scout-name">{player.displayName}</strong>
                    <span class="hs-scout-meta">
                      {formatPositions([player.positions.primary])} · {formatMoneyForScenario(
                        player.contract.salaryDollars,
                        scenarioId,
                      )}
                    </span>
                  </span>
                  <RatingRing overall={player.summaryRatings.overallRating} size="xs" />
                </button>
              {/each}
              <div class="flex flex-wrap items-center justify-end gap-2 pt-2 sm:col-span-2">
                <Button size="sm" tone="ghost" onclick={() => (scoutingTeam = null)}>Close</Button>
                <Button size="sm" tone="primary" onclick={() => makeTradePartner(scoutId)}>
                  Make trade partner
                </Button>
              </div>
            </div>
          {/if}
        </DialogShell>
      {:else if section === 'transition'}
        <div class="grid min-w-0 gap-4">
          <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid gap-3">
            <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="hs-kicker">Season transition</p>
                <h2
                  class="m-0 font-display text-2xl leading-none font-extrabold uppercase sm:text-3xl"
                >
                  {phaseLabel(run.phase)}
                </h2>
              </div>
              <div class="hidden min-w-0 shrink-0 md:block">
                <StepIndicator
                  steps={transitionSteps}
                  variant="chips"
                  ariaLabel="Season transition steps"
                />
              </div>
            </div>
            <div class="min-w-0 md:hidden">
              <StepIndicator
                steps={transitionSteps}
                variant="chips"
                ariaLabel="Season transition steps"
              />
            </div>
          </Panel>

          {#if run.phase === 'lottery-and-draft'}
            <HotSeatDraftRoom {run} />
          {:else if run.phase === 'options-extensions-fa'}
            <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid min-w-0 gap-4">
              <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
                <div>
                  <p class="hs-kicker">
                    Offseason pitch room · {offseason
                      ? waveLabel(offseason.currentWave)
                      : 'Not started'}
                  </p>
                  <h2 class="m-0 font-display text-3xl leading-none font-extrabold uppercase">
                    Options, extensions &amp; free agency
                  </h2>
                </div>

                <div class="flex flex-wrap gap-2">
                  {#if offseason !== null && !offseason.completed}
                    <Button
                      size="sm"
                      tone={offseason.delegated ? 'primary' : 'secondary'}
                      disabled={controller.busy}
                      onclick={() =>
                        void controller.dispatch(
                          {
                            type: 'set-hot-seat-offseason-delegation',
                            delegated: !offseason.delegated,
                          },
                          { busyLabel: 'Updating delegation…' },
                        )}
                    >
                      <UserCheck size={14} aria-hidden="true" />
                      {offseason.delegated ? 'Delegated ON' : 'Auto delegate'}
                    </Button>
                    <Button
                      size="sm"
                      tone="ghost"
                      disabled={controller.busy}
                      onclick={() =>
                        void controller.dispatch(
                          { type: 'advance-hot-seat-offseason' },
                          { busyLabel: 'Auto-completing offseason…' },
                        )}
                    >
                      Auto-complete
                    </Button>
                  {/if}
                </div>
              </div>

              {#if offseasonLoading && offseason === null}
                <LoadingState variant="skeleton" lines={5} title="Loading offseason desk" />
              {:else if offseasonError !== null}
                <Alert tone="danger" title="Offseason desk failed to load">
                  {offseasonError}
                  {#snippet actions()}
                    <Button
                      size="sm"
                      tone="secondary"
                      onclick={() => void controller.ensureOffseasonBoard(true)}
                    >
                      Retry
                    </Button>
                  {/snippet}
                </Alert>
              {:else if offseason === null}
                <div class="flex flex-wrap items-center justify-between gap-3">
                  <p class="m-0 text-sm text-[var(--hs-muted)]">
                    Open the offseason desk to decide team options, pitch early extensions, and bid
                    in free agency waves.
                  </p>
                  <Button
                    tone="primary"
                    disabled={controller.busy}
                    onclick={() =>
                      void controller.dispatch(
                        { type: 'start-hot-seat-offseason' },
                        { busyLabel: 'Opening offseason desk…' },
                      )}
                  >
                    Start offseason <ArrowRight size={15} aria-hidden="true" />
                  </Button>
                </div>
              {:else}
                <div
                  class="grid min-w-0 gap-3 rounded-[0.4rem] border border-[var(--hs-line)] bg-[rgb(10_12_16/0.55)] p-3.5"
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-2">
                      <strong class="hs-num text-2xl font-extrabold">
                        {formatMoneyForScenario(offseason.capSheet.payrollDollars, scenarioId)}
                      </strong>
                      <Badge tone={capTierTone(offseason.capSheet.tier)}>
                        {capTierLabel(offseason.capSheet.tier)}
                      </Badge>
                    </div>
                    <span class="hs-mono-num text-xs text-[var(--hs-muted)]">
                      Cap space: {formatMoneyForScenario(
                        offseason.capSheet.capSpaceDollars,
                        scenarioId,
                      )}
                    </span>
                  </div>
                  <CapBar
                    payrollDollars={displayDollarsOf(offseason.capSheet.payrollDollars, scenarioId)}
                    hardLimitDollars={capPresentation.lines.secondApronDisplay}
                    capLineDollars={capPresentation.lines.capLineDisplay}
                    firstApronDollars={capPresentation.lines.firstApronDisplay}
                    ariaLabel="Offseason payroll"
                    size="md"
                  />
                  <div class="flex flex-wrap gap-1.5">
                    {#each offseason.capSheet.tools as tool (tool.tool)}
                      <Badge tone={tool.available ? 'positive' : 'neutral'}>
                        {contractTypeLabel(tool.tool)}
                        {#if tool.available}
                          · {formatMoneyForScenario(tool.maxSalaryDollars, scenarioId)}
                        {/if}
                      </Badge>
                    {/each}
                  </div>
                </div>

                {#key offseason.stage}
                  <div class="hs-enter-fast grid min-w-0 gap-4">
                    {#if offseason.stage === 'options-and-extensions'}
                      <section class="grid gap-2.5" aria-label="Team options">
                        <p class="hs-kicker">
                          Team options ({offseason.pendingOptions.length} pending)
                        </p>
                        {#if offseason.pendingOptions.length === 0}
                          <p class="m-0 text-xs text-[var(--hs-muted)]">
                            All team options resolved.
                          </p>
                        {:else}
                          <div class="grid gap-2 sm:grid-cols-2">
                            {#each offseason.pendingOptions as opt (opt.playerId)}
                              <div
                                class="rounded-[0.35rem] border border-[var(--hs-line)] bg-[rgb(10_12_16/0.55)] p-3"
                              >
                                <strong class="font-display text-xl font-extrabold uppercase">
                                  {opt.displayName}
                                </strong>
                                <p class="hs-mono-num m-0 text-xs text-[var(--hs-muted)]">
                                  {formatMoneyForScenario(opt.salaryDollars, scenarioId)} team option
                                </p>
                                <p class="mt-2 mb-3 text-xs text-[var(--hs-muted)]">
                                  {opt.recommendation}
                                </p>
                                <div class="flex gap-2">
                                  <Button
                                    size="sm"
                                    tone="primary"
                                    disabled={controller.busy}
                                    onclick={() =>
                                      void controller.dispatch(
                                        {
                                          type: 'decide-hot-seat-option',
                                          playerId: opt.playerId,
                                          exercise: true,
                                        },
                                        { busyLabel: `Exercising ${opt.displayName}…` },
                                      )}
                                  >
                                    <CheckCircle2 size={14} aria-hidden="true" /> Exercise
                                  </Button>
                                  <Button
                                    size="sm"
                                    tone="secondary"
                                    disabled={controller.busy}
                                    onclick={() =>
                                      void controller.dispatch(
                                        {
                                          type: 'decide-hot-seat-option',
                                          playerId: opt.playerId,
                                          exercise: false,
                                        },
                                        { busyLabel: `Declining ${opt.displayName}…` },
                                      )}
                                  >
                                    <XCircle size={14} aria-hidden="true" /> Decline
                                  </Button>
                                </div>
                              </div>
                            {/each}
                          </div>
                        {/if}
                      </section>

                      <section class="grid gap-2.5" aria-label="Early extensions">
                        <p class="hs-kicker">
                          Early extensions ({offseason.extensionCandidates.length})
                        </p>
                        {#if offseason.extensionCandidates.length === 0}
                          <p class="m-0 text-xs text-[var(--hs-muted)]">
                            No eligible extensions right now.
                          </p>
                        {:else}
                          <div class="grid gap-2 sm:grid-cols-2">
                            {#each offseason.extensionCandidates as cand (cand.playerId)}
                              <div
                                class="grid gap-2 rounded-[0.35rem] border border-[var(--hs-line)] bg-[rgb(10_12_16/0.55)] p-3"
                              >
                                <div class="flex items-start justify-between gap-2">
                                  <div>
                                    <strong class="font-display text-xl font-extrabold uppercase">
                                      {cand.displayName}
                                    </strong>
                                    <p
                                      class="hs-mono-num m-0 text-[0.6875rem] text-[var(--hs-muted)]"
                                    >
                                      {cand.overall} OVR · Age {cand.age} · Ask {formatMoneyForScenario(
                                        cand.expectedSalaryDollars,
                                        scenarioId,
                                      )} / {cand.offeredYearsRemaining}y
                                    </p>
                                  </div>
                                  <Badge tone={patienceBandTone(cand.band)}>
                                    <span
                                      class="hs-mood-dot mr-1"
                                      style:background={moodDotColor(cand.patience)}
                                      aria-hidden="true"
                                    ></span>
                                    {patienceBandLabel(cand.band)} · {cand.patience}
                                  </Badge>
                                </div>

                                {#if cand.offered}
                                  <p class="m-0 text-xs text-[var(--hs-muted)]">
                                    <strong
                                      class={cand.accepted
                                        ? 'text-[var(--hs-good)]'
                                        : 'text-[var(--hs-bad)]'}
                                    >
                                      {cand.accepted ? 'Accepted' : 'Declined'}:
                                    </strong>
                                    {cand.reason}
                                  </p>
                                {:else}
                                  <div class="grid grid-cols-[1fr_5rem_auto] items-end gap-2">
                                    <TextField
                                      label={`$/yr (M · ${displayDollarYearLabelForRun(run)})`}
                                      size="sm"
                                      type="number"
                                      step="0.5"
                                      min="1"
                                      value={extSalaryOf(cand.playerId, cand.expectedSalaryDollars)}
                                      oninput={(event) => {
                                        extSalaryDraft = {
                                          ...extSalaryDraft,
                                          [cand.playerId]: (event.currentTarget as HTMLInputElement)
                                            .value,
                                        };
                                      }}
                                    />
                                    <TextField
                                      label="Yrs"
                                      size="sm"
                                      type="number"
                                      min="1"
                                      max="5"
                                      value={extYearsOf(cand.playerId, cand.offeredYearsRemaining)}
                                      oninput={(event) => {
                                        extYearsDraft = {
                                          ...extYearsDraft,
                                          [cand.playerId]: (event.currentTarget as HTMLInputElement)
                                            .value,
                                        };
                                      }}
                                    />
                                    <Button
                                      size="sm"
                                      tone="secondary"
                                      disabled={controller.busy}
                                      onclick={() =>
                                        void sendExtension(
                                          cand.playerId,
                                          cand.expectedSalaryDollars,
                                          cand.offeredYearsRemaining,
                                        )}
                                    >
                                      Offer
                                    </Button>
                                  </div>
                                {/if}
                              </div>
                            {/each}
                          </div>
                        {/if}
                      </section>

                      <div
                        class="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--hs-line-soft)] pt-3"
                      >
                        <Button
                          tone="primary"
                          disabled={controller.busy || offseason.pendingOptions.length > 0}
                          onclick={() =>
                            void controller.dispatch(
                              { type: 'advance-hot-seat-offseason-step' },
                              { busyLabel: 'Opening Free Agency…' },
                            )}
                        >
                          Open Free Agency <ArrowRight size={15} aria-hidden="true" />
                        </Button>
                      </div>
                    {:else if offseason.stage === 'free-agency'}
                      <div
                        class="fa-day-strip flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[0.4rem] border border-[var(--hs-line)] bg-[rgb(10_12_16/0.55)] px-3 py-2"
                        aria-label="Free agency market day"
                      >
                        <span class="flex items-center gap-1.5 text-xs font-bold">
                          <CalendarDays size={14} aria-hidden="true" />
                          Market day {offseason.freeAgencyDay ?? 0}
                        </span>
                        <span class="hs-mono-num text-[0.6875rem] text-[var(--hs-muted)]">
                          {waveLabel(offseason.currentWave)} · {offseason.waveProcessedCount ??
                            0}/{offseason.waveCandidateCount ?? 0}
                          processed
                        </span>
                        <span class="flex min-w-0 flex-wrap items-center gap-1.5">
                          {#each offseason.recentSignings ?? [] as signing (signing.playerId)}
                            <span
                              class="fa-signing-chip"
                              style:--fa-chip={teamColorsOf(signing.teamId).primary}
                              title={signing.reason}
                            >
                              <i aria-hidden="true"></i>
                              {signing.displayName} ? {abbrOf(signing.teamId)}
                              {formatMoneyForScenario(signing.salaryDollars, scenarioId)}
                              {#if signing.kind === 'sign-and-trade'}
                                · S&amp;T
                              {:else if signing.kind === 'rfa-match'}
                                · matched
                              {/if}
                            </span>
                          {:else}
                            <span class="hs-mono-num text-[0.6875rem] text-[var(--hs-muted)]">
                              No signings yet — advance a day to open the floodgates.
                            </span>
                          {/each}
                        </span>
                      </div>
                      <div
                        class="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(19rem,0.85fr)]"
                      >
                        <div class="grid min-w-0 content-start gap-2.5">
                          <FilterBar
                            bind:search={faSearch}
                            searchLabel="Search free agents"
                            searchPlaceholder="Search free agent…"
                            options={[
                              { value: 'current', label: 'Current wave' },
                              { value: 'all', label: 'All waves' },
                            ]}
                            value={faWaveFilter}
                            onchange={(next) => (faWaveFilter = next)}
                            countLabel={`${visibleFreeAgents.length} shown`}
                          />
                          <div class="grid max-h-[26rem] gap-1.5 overflow-y-auto pr-1">
                            {#each visibleFreeAgents as fa (fa.playerId)}
                              <button
                                type="button"
                                onclick={() => selectFreeAgent(fa)}
                                class={[
                                  'flex cursor-pointer items-center justify-between gap-3 rounded-[0.35rem] border px-3 py-2 text-left transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--hs-rim)]',
                                  activeFaId === fa.playerId
                                    ? 'border-[#f4f5f8] bg-[rgb(244_245_248/0.1)]'
                                    : 'border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.5)] hover:border-[var(--hs-line-strong)]',
                                ]}
                              >
                                <div class="flex min-w-0 flex-1 items-center gap-2.5">
                                  <span
                                    class="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-[var(--hs-line)] bg-[#141922]"
                                    aria-hidden="true"
                                  >
                                    <PlayerPortrait
                                      playerId={fa.playerId}
                                      displayName={fa.displayName}
                                      variant="circle"
                                    />
                                  </span>
                                  <div class="min-w-0">
                                    <div class="flex flex-wrap items-center gap-1.5">
                                      <strong class="truncate text-sm font-semibold">
                                        {fa.displayName}
                                      </strong>
                                      <Badge tone="neutral">{fa.positions[0]}</Badge>
                                      {#if fa.userOffer !== null}
                                        <Badge tone="positive">Bid live</Badge>
                                      {/if}
                                      {#if fa.restricted}
                                        <Badge tone="accent">Restricted</Badge>
                                      {/if}
                                      {#if fa.negotiation?.counterAsk !== undefined}
                                        <Badge tone="accent">Counter</Badge>
                                      {/if}
                                    </div>
                                    <p
                                      class="hs-mono-num m-0 text-[0.6875rem] text-[var(--hs-muted)]"
                                    >
                                      Age {fa.age} · {motivationLabel(fa.motivation)} · Ask {formatMoneyForScenario(
                                        fa.expectedSalaryDollars,
                                        scenarioId,
                                      )}
                                    </p>
                                  </div>
                                </div>
                                <RatingRing overall={fa.overall} size="sm" />
                              </button>
                            {/each}
                          </div>
                        </div>

                        <aside class="grid min-w-0 content-start gap-3">
                          {#if activeFa !== null}
                            {#key activeFa.playerId}
                              <Panel
                                as="section"
                                padding="md"
                                class="hs-glass hs-enter-fast grid gap-3"
                              >
                                <div
                                  class="fa-dossier flex min-w-0 items-start gap-3"
                                  style:--fa-primary={incumbentColors.primary}
                                  style:--fa-secondary={incumbentColors.secondary}
                                >
                                  <span
                                    class="fa-portrait-ring h-16 w-16 shrink-0 overflow-hidden rounded-full bg-[#141922]"
                                    aria-hidden="true"
                                  >
                                    <PlayerPortrait
                                      playerId={activeFa.playerId}
                                      displayName={activeFa.displayName}
                                      variant="circle"
                                    />
                                  </span>
                                  <div class="min-w-0">
                                    <p class="hs-kicker">
                                      {waveLabel(activeFa.wave)} · {motivationLabel(
                                        activeFa.motivation,
                                      )}
                                      {#if activeFa.negotiation !== null && activeFa.negotiation !== undefined}
                                        · {negotiationStatusLabel(activeFa.negotiation.status)}
                                      {/if}
                                    </p>
                                    <h3 class="m-0 font-display text-2xl font-extrabold uppercase">
                                      {activeFa.displayName}
                                    </h3>
                                    <p class="hs-mono-num m-0 text-xs text-[var(--hs-muted)]">
                                      {activeFa.overall} OVR · Ask {formatMoneyForScenario(
                                        activeFa.expectedSalaryDollars,
                                        scenarioId,
                                      )}
                                    </p>
                                    <p class="m-0 mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                                      {#if incumbentTeam !== null}
                                        <TeamLogo
                                          team={teamIdentityOf(incumbentTeam)}
                                          seasonKey={run.seasonKey}
                                          size="xs"
                                        />
                                      {/if}
                                      <span class="font-semibold">
                                        {activeFa.incumbentTeamName}
                                      </span>
                                      {#if activeFa.birdRights}
                                        <Badge tone="neutral">Bird rights</Badge>
                                      {/if}
                                      {#if activeFa.restricted}
                                        <Badge tone="accent">Restricted FA</Badge>
                                      {/if}
                                    </p>
                                  </div>
                                </div>

                                {#if activeFa.pitch !== undefined}
                                  <section
                                    class="fa-pitch grid gap-2"
                                    aria-label="Agent meeting pitch"
                                  >
                                    <div class="flex flex-wrap items-center justify-between gap-2">
                                      <p class="hs-kicker">Agent meeting · your pitch</p>
                                      <Button
                                        size="sm"
                                        tone="ghost"
                                        disabled={controller.busy}
                                        onclick={() => void meetAgent()}
                                      >
                                        <Handshake size={14} aria-hidden="true" />
                                        Meet agent{activeFa.negotiation
                                          ? ` (${activeFa.negotiation.meetings})`
                                          : ''}
                                      </Button>
                                    </div>
                                    <p class="m-0 text-xs font-semibold text-[var(--hs-rim-text)]">
                                      {activeFa.pitch.headline}
                                    </p>
                                    {#if activeFa.negotiation?.agentNote}
                                      <p class="m-0 text-xs text-[var(--hs-muted)]">
                                        “{activeFa.negotiation.agentNote}”
                                      </p>
                                    {/if}
                                    <div class="grid gap-1.5">
                                      {#each PITCH_DIMENSIONS as dim (dim.key)}
                                        <div class="fa-pitch-row">
                                          <span class="fa-pitch-label">{dim.label}</span>
                                          <Meter
                                            value={activeFa.pitch[dim.key]}
                                            min={0}
                                            max={100}
                                            size="sm"
                                            tone={activeFa.pitch[dim.key] >= 65
                                              ? 'positive'
                                              : activeFa.pitch[dim.key] >= 40
                                                ? 'accent'
                                                : 'negative'}
                                            ariaLabel={`${dim.label} pitch ${String(activeFa.pitch[dim.key])} of 100`}
                                          />
                                          <span class="hs-mono-num fa-pitch-value">
                                            {activeFa.pitch[dim.key]}
                                          </span>
                                        </div>
                                      {/each}
                                    </div>
                                  </section>
                                {/if}

                                <section class="grid gap-2" aria-label="Contract terms">
                                  <p class="hs-kicker">Contract terms</p>
                                  <Select
                                    label="Cap tool"
                                    size="sm"
                                    value={bidTool}
                                    onchange={(event) => {
                                      bidTool = (event.currentTarget as HTMLSelectElement)
                                        .value as OffseasonContractType;
                                      offerPreview = null;
                                    }}
                                  >
                                    {#each offseason.capSheet.tools as tool (tool.tool)}
                                      <option value={tool.tool} disabled={!tool.available}>
                                        {contractTypeLabel(tool.tool)} ({tool.available
                                          ? `max ${formatMoneyForScenario(tool.maxSalaryDollars, scenarioId)}`
                                          : 'unavailable'})
                                      </option>
                                    {/each}
                                  </Select>
                                  {#if selectedTool !== null}
                                    <p class="m-0 text-[0.6875rem] text-[var(--hs-muted)]">
                                      {selectedTool.reason} Length up to {selectedTool.maxYears}
                                      year{selectedTool.maxYears === 1 ? '' : 's'} on this tool.
                                    </p>
                                  {/if}

                                  <div class="grid grid-cols-3 gap-2">
                                    <TextField
                                      label={`$/yr (M · ${displayDollarYearLabelForRun(run)})`}
                                      size="sm"
                                      type="number"
                                      step="0.5"
                                      min="0.5"
                                      bind:value={bidSalaryM}
                                    />
                                    <Select label="Years" size="sm" bind:value={bidYears}>
                                      {#each bidYearOptions as yearOption (yearOption)}
                                        <option value={String(yearOption)}>
                                          {yearOption} yr{yearOption === 1 ? '' : 's'}
                                        </option>
                                      {/each}
                                    </Select>
                                    <Select label="Option" size="sm" bind:value={bidOption}>
                                      <option value="none">None</option>
                                      <option value="team">Team</option>
                                      <option value="player">Player</option>
                                      <option value="early-termination">Early term.</option>
                                    </Select>
                                  </div>
                                  <div class="flex flex-wrap items-end gap-x-3 gap-y-1">
                                    <TextField
                                      label="Annual raise %"
                                      size="sm"
                                      type="number"
                                      step="1"
                                      min="0"
                                      max="8"
                                      placeholder="Flat"
                                      bind:value={bidRaisePct}
                                    />
                                    <label class="fa-snt-row pb-1">
                                      <input type="checkbox" bind:checked={bidNoTrade} />
                                      <span>No-trade clause</span>
                                    </label>
                                  </div>

                                  <div class="grid grid-cols-[1fr_6rem] gap-2">
                                    <Select
                                      label="Role promise"
                                      size="sm"
                                      value={promiseRole}
                                      onchange={(event) => {
                                        promiseRole = (event.currentTarget as HTMLSelectElement)
                                          .value as 'none' | HotSeatRoleExpectation;
                                        offerPreview = null;
                                      }}
                                    >
                                      <option value="none">No promise</option>
                                      <option value="star">Star</option>
                                      <option value="starter">Starter</option>
                                      <option value="sixth-man">Sixth man</option>
                                      <option value="rotation">Rotation</option>
                                      <option value="development">Development</option>
                                    </Select>
                                    <TextField
                                      label="Minutes"
                                      size="sm"
                                      type="number"
                                      min="0"
                                      max="48"
                                      placeholder="Promised"
                                      bind:value={promiseMinutes}
                                    />
                                  </div>
                                  <p class="m-0 text-[0.6875rem] text-[var(--hs-muted)]">
                                    A promise made with a winning bid is kept on file and judged
                                    against real minutes all season.
                                  </p>
                                </section>

                                {#if activeFa.negotiation?.counterAsk !== undefined}
                                  <section
                                    class="fa-counter grid gap-1.5 rounded-[0.3rem] border border-[var(--hs-rim-border)] bg-[rgb(10_12_16/0.6)] p-2.5 text-xs"
                                    aria-label="Camp counter offer"
                                  >
                                    <div class="flex flex-wrap items-center justify-between gap-2">
                                      <strong class="uppercase">Camp counter</strong>
                                      <Badge tone="accent">
                                        {formatMoneyForScenario(
                                          activeFa.negotiation.counterAsk.salaryDollars,
                                          scenarioId,
                                        )}
                                        /yr · {activeFa.negotiation.counterAsk.years}yr
                                      </Badge>
                                    </div>
                                    <p class="hs-mono-num m-0 text-[var(--hs-muted)]">
                                      {activeFa.negotiation.counterAsk.option === 'none'
                                        ? 'Fully guaranteed'
                                        : `${activeFa.negotiation.counterAsk.option} option`}
                                      {#if activeFa.negotiation.counterAsk.role}
                                        · {roleExpectationLabel(
                                          activeFa.negotiation.counterAsk.role,
                                        )}
                                      {/if}
                                      {#if activeFa.negotiation.counterAsk.minutes !== undefined}
                                        · {activeFa.negotiation.counterAsk.minutes} min
                                      {/if}
                                    </p>
                                    <p class="m-0 text-[var(--hs-muted)]">
                                      {activeFa.negotiation.counterAsk.note}
                                    </p>
                                    <div>
                                      <Button size="sm" tone="secondary" onclick={applyCounter}>
                                        Match counter
                                      </Button>
                                    </div>
                                  </section>
                                {/if}

                                {#if activeFa.restricted && activeFa.incumbentTeamId !== run.userTeamId}
                                  <p class="fa-rfa-note m-0 text-xs">
                                    <strong>Restricted offer sheet.</strong>
                                    {activeFa.incumbentTeamName} can match before this wave closes; a
                                    poison-pill sheet above their limit walks free.
                                  </p>
                                {/if}

                                {#if previewError !== null}
                                  <p
                                    class="hs-enter-fast m-0 text-xs font-semibold text-[var(--hs-bad)]"
                                  >
                                    {previewError}
                                  </p>
                                {/if}

                                {#if offerPreview !== null}
                                  <div
                                    class="hs-enter-fast grid gap-1.5 rounded-[0.3rem] border border-[var(--hs-line)] bg-[rgb(10_12_16/0.6)] p-2.5 text-xs"
                                  >
                                    <div class="flex items-center justify-between gap-2">
                                      <strong class="uppercase">
                                        Interest: {offerPreview.interest.interestLabel}
                                      </strong>
                                      <Badge
                                        tone={offerPreview.interest.legal ? 'positive' : 'negative'}
                                      >
                                        {offerPreview.interest.legal ? 'Legal' : 'Illegal'}
                                      </Badge>
                                    </div>
                                    <Meter
                                      value={interestPct(offerPreview.interest.interestLabel)}
                                      min={0}
                                      max={100}
                                      size="sm"
                                      tone={interestTone(offerPreview.interest.interestLabel)}
                                      ariaLabel="Player interest"
                                    />
                                    <p class="m-0 text-[var(--hs-muted)]">
                                      {offerPreview.interest.summary}
                                    </p>
                                    {#if offerPreview.interest.rivalTeamName}
                                      <p
                                        class="m-0 font-mono text-[0.6875rem] text-[var(--hs-muted)]"
                                      >
                                        Top rival: {offerPreview.interest.rivalTeamName}
                                      </p>
                                    {/if}
                                    {#each offerPreview.interest.violations as v (v.code)}
                                      <p class="m-0 font-semibold text-[var(--hs-bad)]">
                                        {v.message}
                                      </p>
                                    {/each}
                                  </div>
                                {/if}

                                <div class="flex flex-wrap gap-2">
                                  <Button
                                    size="sm"
                                    tone="secondary"
                                    loading={previewBusy}
                                    disabled={controller.busy}
                                    onclick={() => void runOfferPreview()}
                                  >
                                    <Sparkles size={14} aria-hidden="true" /> Preview
                                  </Button>
                                  <Button
                                    size="sm"
                                    tone="primary"
                                    disabled={controller.busy}
                                    onclick={() => void submitBid()}
                                  >
                                    {activeFa.userOffer !== null ? 'Revise bid' : 'Submit bid'}
                                  </Button>
                                  {#if activeFa.userOffer !== null}
                                    <Button
                                      size="sm"
                                      tone="ghost"
                                      disabled={controller.busy}
                                      onclick={() =>
                                        void controller.dispatch(
                                          {
                                            type: 'withdraw-hot-seat-free-agent-bid',
                                            playerId: activeFa.playerId,
                                          },
                                          { busyLabel: 'Withdrawing bid…' },
                                        )}
                                    >
                                      Withdraw
                                    </Button>
                                  {/if}
                                </div>

                                {#if activeFa.incumbentTeamId !== run.userTeamId}
                                  <details class="fa-snt">
                                    <summary>
                                      Sign-and-trade with {activeFa.incumbentTeamName}
                                    </summary>
                                    <div class="grid gap-2 pt-2">
                                      <p class="m-0 text-xs text-[var(--hs-muted)]">
                                        {activeFa.incumbentTeamName} signs {activeFa.displayName}
                                        first ({activeFa.birdRights
                                          ? 'Bird rights'
                                          : 'cap space if they are under the cap'}), fully
                                        guaranteed for 1-4 years, then trades him to you. You are
                                        hard-capped at the first apron, the package must clear
                                        league trade review, and the player must want the move.
                                      </p>
                                      <div class="grid grid-cols-2 gap-2">
                                        <TextField
                                          label={`New deal $/yr (M · ${displayDollarYearLabelForRun(run)})`}
                                          size="sm"
                                          type="number"
                                          step="0.5"
                                          min="0.5"
                                          bind:value={sntSalaryM}
                                        />
                                        <Select
                                          label="New deal years"
                                          size="sm"
                                          bind:value={sntYears}
                                        >
                                          <option value="1">1 yr</option>
                                          <option value="2">2 yrs</option>
                                          <option value="3">3 yrs</option>
                                          <option value="4">4 yrs</option>
                                        </Select>
                                      </div>
                                      <p class="hs-kicker">Send to {activeFa.incumbentTeamName}</p>
                                      <div class="grid gap-1">
                                        {#each roster as player (player.playerId)}
                                          <label class="fa-snt-row">
                                            <input
                                              type="checkbox"
                                              checked={sntOutPlayerIds.includes(player.playerId)}
                                              onchange={() => toggleSntPlayer(player.playerId)}
                                            />
                                            <span class="min-w-0 flex-1 truncate">
                                              {player.displayName}
                                              <span class="hs-mono-num text-[var(--hs-muted)]">
                                                · {formatPositions(player.positions.playable)} · {formatMoneyForScenario(
                                                  player.contract.salaryDollars,
                                                  scenarioId,
                                                )}
                                              </span>
                                            </span>
                                          </label>
                                        {/each}
                                        {#each userAssets as asset (asset.pickId)}
                                          <label class="fa-snt-row">
                                            <input
                                              type="checkbox"
                                              checked={sntOutAssetIds.includes(asset.pickId)}
                                              onchange={() => toggleSntAsset(asset.pickId)}
                                            />
                                            <span class="min-w-0 flex-1 truncate">
                                              {asset.draftYear}
                                              {asset.round === 1 ? '1st' : '2nd'}
                                              <span class="hs-mono-num text-[var(--hs-muted)]">
                                                · {originTeamOf(asset)?.abbreviation ?? ''}
                                                {asset.kind}
                                              </span>
                                            </span>
                                          </label>
                                        {/each}
                                      </div>
                                      <p
                                        class="hs-mono-num m-0 text-[0.6875rem] text-[var(--hs-muted)]"
                                      >
                                        Sending {formatMoneyForScenario(
                                          sntOutgoingSalarySim,
                                          scenarioId,
                                        )} · your payroll after: {formatMoneyForScenario(
                                          sntProjectedPayrollSim(),
                                          scenarioId,
                                        )}
                                        (1st apron line {moneyOf(
                                          capPresentation.lines.firstApronDollars,
                                        )} · hard cap)
                                      </p>
                                      <div>
                                        <Button
                                          size="sm"
                                          tone="primary"
                                          disabled={controller.busy ||
                                            (sntOutPlayerIds.length === 0 &&
                                              sntOutAssetIds.length === 0)}
                                          onclick={() => void submitSignAndTrade()}
                                        >
                                          Propose sign-and-trade
                                        </Button>
                                      </div>
                                    </div>
                                  </details>
                                {/if}
                              </Panel>
                            {/key}
                          {:else}
                            <Panel as="section" padding="md" class="hs-glass">
                              <p class="m-0 text-xs text-[var(--hs-muted)]">
                                Select any free agent to choose a cap tool, preview interest, and
                                submit a real offer.
                              </p>
                            </Panel>
                          {/if}

                          <div class="flex flex-wrap gap-2">
                            <Button
                              tone="primary"
                              disabled={controller.busy}
                              onclick={() =>
                                void controller.dispatch(
                                  { type: 'advance-hot-seat-free-agency-day' },
                                  { busyLabel: 'Advancing market day…' },
                                )}
                            >
                              <CalendarDays size={15} aria-hidden="true" />
                              Advance day {Number(offseason.freeAgencyDay ?? 0) + 1}
                            </Button>
                            <Button
                              tone="secondary"
                              disabled={controller.busy}
                              onclick={() =>
                                void controller.dispatch(
                                  { type: 'advance-hot-seat-offseason-step' },
                                  { busyLabel: 'Resolving free agency wave…' },
                                )}
                            >
                              Resolve {waveLabel(offseason.currentWave)}
                              <ArrowRight size={15} aria-hidden="true" />
                            </Button>
                          </div>
                        </aside>
                      </div>
                    {:else}
                      <p class="m-0 text-sm text-[var(--hs-muted)]">
                        Free agency complete. Advance to Progression to process growth and
                        retirements.
                      </p>
                    {/if}
                  </div>
                {/key}
              {/if}
            </Panel>
          {:else if run.phase === 'progression-and-retirements'}
            <HotSeatProgressionPanel {run} />
            <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid gap-3">
              <div>
                <p class="hs-kicker">League progression</p>
                <h2
                  class="m-0 font-display text-2xl leading-none font-extrabold uppercase sm:text-3xl"
                >
                  Run progression
                </h2>
              </div>
              <div>
                <Button
                  tone="primary"
                  class="hs-phase-cta"
                  disabled={controller.busy}
                  loading={controller.busy}
                  onclick={() =>
                    void controller.dispatch(
                      { type: 'advance-hot-seat-progression' },
                      { busyLabel: 'Running progression…' },
                    )}
                >
                  Run progression <ArrowRight size={16} aria-hidden="true" />
                </Button>
              </div>
            </Panel>
          {:else if run.phase === 'next-season-setup'}
            <HotSeatProgressionPanel {run} />
            <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid gap-3">
              <div>
                <p class="hs-kicker">Roll the calendar</p>
                <h2
                  class="m-0 font-display text-2xl leading-none font-extrabold uppercase sm:text-3xl"
                >
                  Start next season
                </h2>
              </div>
              <div>
                <Button
                  tone="primary"
                  class="hs-phase-cta"
                  disabled={controller.busy}
                  loading={controller.busy}
                  onclick={() =>
                    void controller.dispatch(
                      { type: 'advance-hot-seat-next-season' },
                      { busyLabel: 'Rolling to next season…' },
                    )}
                >
                  Start next season <ArrowRight size={16} aria-hidden="true" />
                </Button>
              </div>
            </Panel>
          {:else}
            <Panel as="section" padding="md" class="hs-glass grid gap-3">
              <div>
                <p class="hs-kicker">Postseason runway</p>
                <h2 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
                  Season transition opens after the regular season
                </h2>
              </div>
              <div class="grid gap-2 sm:grid-cols-2">
                {#each transitionSteps as step, index (step.id)}
                  <div
                    class="flex items-center gap-2 rounded-[0.3rem] border border-[var(--hs-line-soft)] bg-[rgb(8_10_14/0.5)] px-3 py-2"
                  >
                    <span class="hs-mono-num text-xs font-bold text-[var(--hs-rim-text)]">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span class="text-xs font-semibold">{step.label}</span>
                  </div>
                {/each}
              </div>
            </Panel>
          {/if}
        </div>
      {:else}
        <HotSeatFrontOfficeAssets {run} />
      {/if}
    </div>
  {/key}
</div>

<style>
  /* Season-aware cap ledger: broadcast line strip, apron callout, and
     per-contract salary schedules. All amounts arrive pre-computed from
     capPresentationForState; these styles only lay them out. */
  .cap-lines {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 1rem;
    margin: 0;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.3rem;
    background: rgb(8 10 14 / 0.5);
  }

  /* Free-agency negotiation room: day ticker, team-tinted dossier, pitch meters. */
  .fa-signing-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    max-width: 100%;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.04);
    padding: 0.14rem 0.55rem;
    font-family: var(--hs-font-body);
    font-size: 0.6875rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .fa-signing-chip i {
    width: 0.45rem;
    height: 0.45rem;
    flex: none;
    border-radius: 999px;
    background: var(--fa-chip, var(--hs-rim));
  }

  .fa-portrait-ring {
    border: 2px solid color-mix(in oklab, var(--fa-primary, var(--hs-rim)) 70%, transparent);
    box-shadow:
      0 0 0 3px color-mix(in oklab, var(--fa-secondary, var(--hs-rim-2)) 22%, transparent),
      inset 0 1px 0 rgb(255 255 255 / 0.18);
  }

  .fa-pitch {
    border-top: 1px solid var(--hs-line-soft);
    padding-top: 0.65rem;
  }

  .fa-pitch-row {
    display: grid;
    grid-template-columns: 6.5rem minmax(0, 1fr) 1.6rem;
    align-items: center;
    gap: 0.5rem;
  }

  .fa-pitch-label {
    font-size: 0.6875rem;
    font-weight: 700;
    color: var(--hs-muted);
  }

  .fa-pitch-value {
    font-size: 0.75rem;
    font-weight: 700;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .fa-rfa-note {
    border-left: 3px solid var(--hs-gold);
    background: rgb(230 179 75 / 0.08);
    padding: 0.45rem 0.6rem;
    color: var(--hs-ink);
  }

  .fa-snt {
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.3rem;
    background: rgb(10 12 16 / 0.5);
    padding: 0.55rem 0.65rem;
  }

  .fa-snt > summary {
    cursor: pointer;
    font-family: var(--hs-font-display);
    font-size: 0.95rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    outline: none;
  }

  .fa-snt > summary:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
    border-radius: 0.2rem;
  }

  .fa-snt-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.25rem;
    padding: 0.3rem 0.4rem;
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
  }

  .fa-snt-row:hover {
    background: rgb(243 241 235 / 0.05);
  }

  .fa-snt-row input {
    width: 1.05rem;
    height: 1.05rem;
    flex: none;
    accent-color: var(--hs-rim);
  }

  .hs-trade-launch {
    padding: 0.8rem 1rem 0.9rem;
  }

  .hs-trade-launch-showcase {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: end;
    gap: 0.6rem;
    min-width: 0;
  }

  .hs-trade-launch-lineup {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(3.6rem, 1fr));
    align-items: end;
    gap: 0.4rem;
    min-width: 0;
  }

  .hs-trade-launch-chip {
    position: relative;
    display: grid;
    justify-items: center;
    gap: 0.2rem;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--hs-ink);
    cursor: pointer;
  }

  .hs-trade-launch-chip:nth-child(odd) {
    transform: translateY(-0.25rem);
  }

  .hs-trade-launch-art {
    display: block;
    width: 100%;
    max-width: 5rem;
    height: 3.6rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hs-rim) 46%, transparent);
    border-radius: 0.4rem 0.4rem 0 0;
    background: radial-gradient(
      80% 75% at 50% 95%,
      color-mix(in oklab, var(--hs-rim) 32%, transparent),
      transparent 72%
    );
    transition: transform 160ms var(--hs-ease-out, ease-out);
  }

  .hs-trade-launch-chip:hover .hs-trade-launch-art,
  .hs-trade-launch-chip:focus-visible .hs-trade-launch-art {
    transform: translateY(-0.25rem);
  }

  .hs-trade-launch-chip:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 3px;
    border-radius: 0.3rem;
  }

  .hs-trade-launch-ring {
    position: absolute;
    top: 0.2rem;
    right: 10%;
  }

  .hs-trade-launch-chip strong {
    max-width: 100%;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 0.74rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-trade-launch-rival {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    padding: 0.6rem 0.85rem;
    border: 1px solid color-mix(in oklab, var(--rival-primary, var(--hs-rim)) 52%, transparent);
    border-radius: 0.4rem;
    background:
      radial-gradient(
        70% 120% at 0% 0%,
        color-mix(in oklab, var(--rival-primary, var(--hs-rim)) 22%, transparent),
        transparent 72%
      ),
      rgb(8 10 14 / 0.55);
  }

  .hs-trade-launch-rival .hs-label {
    display: block;
    color: color-mix(in oklab, var(--rival-primary, var(--hs-rim)) 75%, #f3f1eb);
    font-size: 0.64rem;
  }

  .hs-trade-launch-rival-face {
    flex: none;
    width: 2.8rem;
    height: 2.8rem;
    overflow: hidden;
    border-radius: 999px;
    border: 1px solid color-mix(in oklab, var(--rival-primary, var(--hs-rim)) 65%, transparent);
  }

  .hs-trade-launch-rival-name {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 0.92rem;
    font-weight: 800;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-trade-launch-rival-meta {
    display: block;
    color: var(--hs-muted);
    font-size: 0.7rem;
  }

  .hs-trade-launch-cue {
    color: var(--hs-dim);
    font-size: 0.75rem;
    font-weight: 600;
  }

  @media (min-width: 900px) {
    .hs-trade-launch-showcase {
      grid-template-columns: minmax(0, 1fr) minmax(14rem, 17rem);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-trade-launch-art,
    .hs-trade-launch-chip:nth-child(odd) {
      transition: none;
      transform: none;
    }
  }

  @media (max-width: 440px) {
    .fa-pitch-row {
      grid-template-columns: 5.25rem minmax(0, 1fr) 1.4rem;
      gap: 0.35rem;
    }
  }

  /* Vertical trade-room rail (Roster-style selectable list) + inline anchor */
  .trade-layout {
    display: grid;
    align-items: start;
    gap: 0.75rem;
  }

  .trade-rail {
    display: grid;
    gap: 0.4rem;
    padding: 0.65rem;
  }

  .trade-rail-title {
    margin: 0 0 0.15rem 0.15rem;
  }

  .trade-rail-btn {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    width: 100%;
    padding: 0.65rem 0.7rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.4rem;
    background: rgb(243 241 235 / 0.04);
    color: var(--hs-ink);
    font: inherit;
    font-size: 0.82rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-align: left;
    cursor: pointer;
  }

  .trade-rail-btn:hover {
    border-color: var(--hs-line-strong);
  }

  .trade-rail-btn:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .trade-rail-btn[data-active='true'] {
    border-color: var(--hs-select);
    background: linear-gradient(180deg, #ffe36e, var(--hs-select));
    color: #171204;
  }

  .trade-rail-count {
    min-width: 1.4rem;
    margin-left: auto;
    padding: 0.05rem 0.35rem;
    border-radius: 999px;
    background: #171204;
    color: var(--hs-select);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  @media (min-width: 1024px) {
    .trade-layout {
      grid-template-columns: 13rem minmax(0, 1fr);
    }

    .trade-rail {
      position: sticky;
      top: 5.5rem;
    }
  }

  @media (max-width: 1023px) {
    .trade-rail {
      display: flex;
      flex-wrap: wrap;
    }

    .trade-rail-title {
      flex: 1 1 100%;
    }

    .trade-rail-btn {
      flex: 1 1 8.5rem;
      width: auto;
    }

    .trade-rail-count {
      margin-left: auto;
    }
  }

  /* Inline trade room anchor + rival scouting pop-up */
  .trade-room-anchor {
    scroll-margin-top: calc(var(--ui-header-height, 3.5rem) + 0.75rem);
  }

  @media (min-width: 1080px) {
    .trade-room-anchor {
      scroll-margin-top: calc(var(--ui-header-height-desktop, 4rem) + 7.25rem);
    }
  }

  :global(.ui-dialog-center.hs-scout-dialog) {
    width: min(46rem, calc(100vw - 1.5rem)) !important;
    max-height: 88dvh;
    overflow-y: auto;
    border-color: color-mix(
      in oklab,
      var(--team-primary, var(--hs-rim)) 45%,
      var(--hs-line)
    ) !important;
  }

  .hs-scout-row {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.35rem;
    background: rgb(243 241 235 / 0.03);
    color: var(--hs-ink);
    cursor: pointer;
  }

  .hs-scout-row:hover {
    border-color: var(--hs-line-strong);
    background: rgb(243 241 235 / 0.06);
  }

  .hs-scout-row:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-scout-face {
    flex: none;
    width: 2.6rem;
    height: 2.6rem;
    border-radius: 999px;
    overflow: hidden;
  }

  .hs-scout-name {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 0.95rem;
    font-weight: 800;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-scout-meta {
    display: block;
    color: var(--hs-muted);
    font-size: 0.7rem;
    line-height: 1.4;
  }
</style>
