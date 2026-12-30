<script lang="ts">
  import type {
    FranchiseId,
    HotSeatOffseasonFreeAgentView,
    HotSeatOffseasonOfferResult,
    HotSeatRoleExpectation,
    HotSeatState,
    OffseasonContractOption,
    OffseasonContractType,
    PlayerId,
  } from '@hoop-rush/data-contracts';
  import {
    AlertTriangle,
    ArrowRight,
    CalendarDays,
    CheckCircle2,
    Handshake,
    Lock,
    Sparkles,
    UserCheck,
    XCircle,
  } from '@lucide/svelte';
  import {
    contractSalaryScheduleDollars,
    maxSalaryTierForServiceYears,
    OFFSEASON_HARD_CAP_LABELS,
    OFFSEASON_MAX_SALARY_TIER_LABELS,
  } from '@hoop-rush/engine';
  import CapBar from '#lib/components/CapBar.svelte';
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
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import HotSeatTradeRoom from './HotSeatTradeRoom.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    capPresentationForState,
    capTierLabel,
    capTierTone,
    contractTypeLabel,
    deadlineStatusOf,
    displayDollarYearLabel,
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
    userRosterOf,
    userTeamOf,
    waveLabel,
    type HotSeatFrontOfficeSection,
  } from './hot-seat-presentation.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId ?? 'okc-2012');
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
  const contractLedger = $derived.by(() => {
    const byId = new Map((cap?.contracts ?? []).map((entry) => [entry.playerId, entry]));
    const sorted = [...roster].sort(
      (left, right) => right.contract.salaryDollars - left.contract.salaryDollars,
    );
    return sorted.map((player) => {
      const summary = byId.get(player.playerId) ?? null;
      const scheduleDollars =
        summary?.salaryScheduleDollars ?? contractSalaryScheduleDollars(player.contract);
      return {
        player,
        salaryDollars: summary?.salaryDollars ?? player.contract.salaryDollars,
        yearsRemaining: summary?.yearsRemaining ?? player.contract.yearsRemaining,
        optionType: summary?.optionType ?? player.contract.optionType,
        rookieScale: summary?.rookieScale ?? player.contract.rookieScale,
        birdRights: summary?.birdRights ?? player.contract.birdRights,
        contractType: summary?.contractType ?? player.contract.contractType ?? null,
        raisePercent: summary?.annualRaisePercent ?? player.contract.annualRaisePercent ?? null,
        noTradeClause: summary?.noTradeClause ?? player.contract.noTradeClause === true,
        maxSalaryDollars: summary?.maxSalaryDollars ?? null,
        maxTierLabel:
          summary?.yearsOfService !== undefined
            ? OFFSEASON_MAX_SALARY_TIER_LABELS[maxSalaryTierForServiceYears(summary.yearsOfService)]
            : null,
        yearsOfService: summary?.yearsOfService ?? null,
        schedule: scheduleDollars.map((dollars, index) => ({
          label: String((capSeasonYear + index) % 100).padStart(2, '0'),
          dollars,
        })),
      };
    });
  });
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
  const offseasonLoading = $derived(controller.queryLoading['offseason'] === true);
  const offseasonError = $derived(controller.queryErrors['offseason'] ?? null);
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
        <HotSeatTradeRoom {controller} {run} />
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
                <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
                  {#if run.phase === 'lottery-and-draft'}
                    Reveal the lottery, work out prospects, and draft the next piece of your roster.
                  {:else if run.phase === 'options-extensions-fa'}
                    Decide options and extensions, then work three free-agency waves.
                  {:else if run.phase === 'progression-and-retirements'}
                    Run player growth, aging, and retirements before rolling the calendar.
                  {:else if run.phase === 'next-season-setup'}
                    Lock this season into the archive and trigger the next ownership review.
                  {:else}
                    The postseason, lottery, draft, free agency, and progression run through here
                    once the regular season ends.
                  {/if}
                </p>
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
            <HotSeatDraftRoom {controller} {run} />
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
                                      label={`$/yr (M · ${displayDollarYearLabel(scenarioId)})`}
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
                              {signing.displayName} → {abbrOf(signing.teamId)}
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
                                    <HotSeatPortrait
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
                                <HotSeatOverallRing overall={fa.overall} size="sm" />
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
                                    <HotSeatPortrait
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
                                      label={`$/yr (M · ${displayDollarYearLabel(scenarioId)})`}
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
                                          label={`New deal $/yr (M · ${displayDollarYearLabel(scenarioId)})`}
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
                                        )} — hard cap)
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
            <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid gap-3">
              <div>
                <p class="hs-kicker">League progression</p>
                <h2
                  class="m-0 font-display text-2xl leading-none font-extrabold uppercase sm:text-3xl"
                >
                  Run progression
                </h2>
                <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
                  Process player growth, aging curves, and league retirements before rolling the
                  calendar into the next season.
                </p>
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
            <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid gap-3">
              <div>
                <p class="hs-kicker">Roll the calendar</p>
                <h2
                  class="m-0 font-display text-2xl leading-none font-extrabold uppercase sm:text-3xl"
                >
                  Start next season
                </h2>
                <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
                  Lock this season into the franchise archive and trigger the annual ownership
                  review before opening the next campaign.
                </p>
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
                <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
                  Finish the {phaseLabel(run.phase).toLowerCase()} and the lottery, draft, free agency,
                  and progression steps run through this workspace.
                </p>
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
        <div class="grid min-w-0 gap-4">
          <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid min-w-0 gap-4">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p class="hs-kicker">
                  {team.abbreviation} cap sheet · {capSeasonYear} · {displayDollarYearLabel(
                    scenarioId,
                  )}
                </p>
                <h2 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
                  Cap &amp; assets
                </h2>
                <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
                  Season-aware cap lines, luxury tax, both aprons, and every contract on the books —
                  in {displayDollarYearLabel(scenarioId)}.
                </p>
              </div>
              <Badge tone={capTierTone(capPresentation.tier)}>
                {capTierLabel(capPresentation.tier)}
              </Badge>
            </div>

            <div class="flex flex-wrap items-baseline justify-between gap-3">
              <div>
                <span class="hs-label">Payroll · {capSeasonYear}</span>
                <p class="hs-num m-0 text-3xl font-extrabold">{moneyOf(payrollSim)}</p>
                <p class="hs-mono-num m-0 text-[0.6875rem] text-[var(--hs-muted)]">
                  Roster salaries {moneyOf(rosterSalariesSim)}{#if deadMoneySim > 0}
                    · incl. {moneyOf(deadMoneySim)} dead money{/if}
                </p>
              </div>
              <div class="text-right">
                <span class="hs-label">{overCapSim > 0 ? 'Over cap' : 'Cap room'}</span>
                <p
                  class="hs-mono-num m-0 text-lg font-bold"
                  style:color={overCapSim > 0 ? 'var(--hs-bad)' : undefined}
                >
                  {overCapSim > 0 ? moneyOf(overCapSim) : moneyOf(cap?.capSpaceDollars)}
                </p>
                <p class="hs-mono-num m-0 text-[0.6875rem] text-[var(--hs-muted)]">
                  Cap line {moneyOf(capPresentation.lines.capLineDollars)}
                </p>
              </div>
            </div>

            <div class="hs-cap-bar">
              <CapBar
                payrollDollars={payrollDisplay}
                hardLimitDollars={capPresentation.lines.secondApronDisplay}
                capLineDollars={capPresentation.lines.capLineDisplay}
                firstApronDollars={capPresentation.lines.firstApronDisplay}
                ariaLabel="Payroll relative to cap, tax line, and both aprons"
                valueText={`Payroll ${moneyOf(payrollSim)} against a ${moneyOf(capPresentation.lines.capLineDollars)} cap line and ${moneyOf(capPresentation.lines.secondApronDollars)} second apron.`}
                size="lg"
              />
            </div>
            <dl class="cap-lines">
              <div>
                <dt>Cap</dt>
                <dd>{moneyOf(capPresentation.lines.capLineDollars)}</dd>
              </div>
              <div>
                <dt>Tax</dt>
                <dd>{moneyOf(capPresentation.lines.taxLineDollars)}</dd>
              </div>
              <div>
                <dt>1st apron</dt>
                <dd>{moneyOf(capPresentation.lines.firstApronDollars)}</dd>
              </div>
              <div>
                <dt>2nd apron</dt>
                <dd>{moneyOf(capPresentation.lines.secondApronDollars)}</dd>
              </div>
              <div>
                <dt>Max · 35%</dt>
                <dd>{moneyOf(cap?.maxSalaryDollars)}</dd>
              </div>
            </dl>

            <StatGrid columns={4} mobile={2}>
              <StatTile
                label={overCapSim > 0 ? 'Over cap' : 'Cap room'}
                size="sm"
                surface="tile"
                tone={overCapSim > 0 ? 'negative' : 'primary'}
                value={overCapSim > 0 ? moneyOf(overCapSim) : moneyOf(cap?.capSpaceDollars)}
                note={`Cap ${moneyOf(capPresentation.lines.capLineDollars)}`}
              />
              <StatTile
                label="Luxury tax bill"
                size="sm"
                surface="tile"
                tone={(luxuryTaxSim ?? 0) > 0 ? 'negative' : 'default'}
                value={luxuryTaxSim === null
                  ? '—'
                  : luxuryTaxSim > 0
                    ? moneyOf(luxuryTaxSim)
                    : 'None'}
                note={`Tax line ${moneyOf(capPresentation.lines.taxLineDollars)}`}
              />
              <StatTile
                label="Dead money"
                size="sm"
                surface="tile"
                tone={deadMoneySim > 0 ? 'accent' : 'default'}
                value={deadMoneySim > 0 ? moneyOf(deadMoneySim) : '$0'}
                note={`Due in ${capSeasonYear}`}
              />
              <StatTile
                label="Room to 1st apron"
                size="sm"
                surface="tile"
                tone={firstApronRoomSim === 0 ? 'negative' : 'default'}
                value={firstApronRoomSim > 0 ? moneyOf(firstApronRoomSim) : 'Over'}
                note={`1st apron ${moneyOf(capPresentation.lines.firstApronDollars)}`}
              />
            </StatGrid>

            {#if (cap?.hardCappedAt !== undefined && cap.hardCappedAt !== 'none') || (cap?.apronPickPenaltyYear !== undefined && cap.apronPickPenaltyYear !== null)}
              <div class="cap-apron-note" data-hard-cap={cap?.hardCappedAt ?? 'none'} role="note">
                <AlertTriangle size={15} class="mt-0.5 shrink-0" aria-hidden="true" />
                <div class="min-w-0">
                  <strong>
                    {cap?.hardCappedAt !== undefined
                      ? OFFSEASON_HARD_CAP_LABELS[cap.hardCappedAt]
                      : 'Apron penalties apply'}
                  </strong>
                  {#if cap?.apronPenaltyNote !== undefined}
                    <span>{cap.apronPenaltyNote}</span>
                  {/if}
                  {#if cap?.apronPickPenaltyYear !== undefined && cap.apronPickPenaltyYear !== null}
                    <span>
                      {cap.apronPickPenaltyYear} first-rounder frozen to the end of round one.
                    </span>
                  {/if}
                </div>
              </div>
            {:else if cap?.apronPenaltyNote !== undefined}
              <p class="hs-mono-num m-0 text-[0.6875rem] text-[var(--hs-muted)]">
                {cap.apronPenaltyNote}
              </p>
            {/if}

            <div class="grid gap-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <p class="hs-kicker">Contract commitments</p>
                <span class="font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                  {roster.length} players · {expiringCount} expiring
                </span>
              </div>
              <ul class="cap-contract-list m-0 grid list-none gap-1.5 p-0">
                {#each contractLedger as row (row.player.playerId)}
                  <li class="cap-contract-row">
                    <div class="flex min-w-0 items-center gap-2">
                      <span
                        class="h-8 w-8 shrink-0 overflow-hidden rounded-full border border-[var(--hs-line)] bg-[var(--hs-surface-2)]"
                      >
                        <HotSeatPortrait
                          playerId={row.player.playerId}
                          displayName={row.player.displayName}
                          variant="circle"
                        />
                      </span>
                      <div class="min-w-0">
                        <strong class="block truncate text-xs font-bold">
                          {row.player.displayName}
                        </strong>
                        <span class="cap-contract-meta">
                          {formatPositions(row.player.positions.playable)} · Age {row.player
                            .age}{#if row.optionType !== 'none'}
                            · {optionTypeLabel(row.optionType)}{/if}{#if row.birdRights}
                            · Bird rights{/if}{#if row.rookieScale}
                            · Rookie scale{/if}{#if row.contractType !== null}
                            · {contractTypeLabel(row.contractType)}{/if}
                        </span>
                        <span
                          class="cap-schedule"
                          aria-label={`Salary schedule for ${row.player.displayName}`}
                        >
                          {#each row.schedule as year (year.label)}
                            <span
                              class="cap-schedule-chip"
                              data-current={year.label ===
                              String(capSeasonYear % 100).padStart(2, '0')
                                ? 'true'
                                : undefined}
                            >
                              <span class="cap-schedule-year">{year.label}</span>
                              {moneyOf(year.dollars)}
                            </span>
                          {/each}
                          {#if row.raisePercent !== null && row.raisePercent > 0}
                            <span class="cap-schedule-chip" data-raise="true">
                              +{row.raisePercent}%/yr raises
                            </span>
                          {/if}
                        </span>
                      </div>
                    </div>
                    <div class="flex shrink-0 flex-wrap items-center gap-1.5">
                      {#if row.noTradeClause}
                        <Badge tone="accent">No-trade clause</Badge>
                      {/if}
                      {#if row.maxTierLabel !== null}
                        <span
                          class="cap-max-tier"
                          title={row.maxSalaryDollars !== null
                            ? `Max ${moneyOf(row.maxSalaryDollars)} · ${row.maxTierLabel}${row.yearsOfService !== null ? ` · ${row.yearsOfService} yrs service` : ''}`
                            : row.maxTierLabel}
                        >
                          Max {row.maxSalaryDollars !== null ? moneyOf(row.maxSalaryDollars) : ''} · {row.maxTierLabel}
                        </span>
                      {/if}
                      <span class="hs-mono-num text-xs font-bold">
                        {moneyOf(row.salaryDollars)}
                      </span>
                      <Badge tone={row.yearsRemaining === 1 ? 'accent' : 'neutral'}>
                        {row.yearsRemaining}y
                      </Badge>
                    </div>
                  </li>
                {/each}
              </ul>
            </div>
          </Panel>

          <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid min-w-0 gap-3">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="grid gap-1">
                <p class="hs-kicker">{team.abbreviation} draft cupboard ({userAssets.length})</p>
                {#if userAssets.length > 0}
                  <p class="pick-summary m-0">
                    <strong>{firstRoundCount}</strong>
                    first-round · <strong>{userAssets.length - firstRoundCount}</strong>
                    second-round
                    {#if swapCount > 0}
                      · <strong>{swapCount}</strong> swap{swapCount === 1 ? '' : 's'}
                    {/if}
                    {#if protectedCount > 0}
                      · <strong>{protectedCount}</strong> protected
                    {/if}
                  </p>
                {/if}
              </div>
              <span class="font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                Cap {formatMillions(capPresentation.lines.capLineDisplay)}
              </span>
            </div>
            {#if tradeLockReason !== null}
              <p
                class="m-0 flex items-center gap-1.5 font-mono text-[0.6875rem] text-[var(--hs-muted)]"
              >
                <Lock size={12} class="shrink-0" aria-hidden="true" />
                <span>Shop disabled: {tradeLockReason}.</span>
              </p>
            {/if}
            {#if userAssets.length === 0}
              <EmptyState
                surface="none"
                title="No picks in the cupboard"
                message="No owned future draft assets right now. Open the Trade Room to acquire picks."
              >
                {#snippet actions()}
                  <Button
                    size="sm"
                    tone="secondary"
                    onclick={() => controller.setFrontOfficeSection('trade')}
                  >
                    Open Trade Room
                  </Button>
                {/snippet}
              </EmptyState>
            {:else}
              <ul class="pick-cupboard-grid m-0 list-none p-0">
                {#each userAssets as asset (asset.pickId)}
                  <li class="min-w-0">
                    <HotSeatDraftPickCard
                      {asset}
                      originTeam={originTeamOf(asset)}
                      seasonKey={run.seasonKey}
                      {abbrOf}
                      canShop={deadline.open}
                      frozen={frozenAssetIds.has(asset.pickId)}
                      shopLockReason={tradeLockReason}
                      busy={controller.busy}
                      onShop={() =>
                        controller.openShopTarget({ kind: 'draft-asset', assetId: asset.pickId })}
                    />
                  </li>
                {/each}
              </ul>
            {/if}
          </Panel>
        </div>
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

  .cap-lines > div {
    display: inline-flex;
    align-items: baseline;
    gap: 0.35rem;
    min-width: 0;
  }

  .cap-lines dt {
    color: var(--hs-dim);
    font-family: var(--hs-font-body);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .cap-lines dd {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.75rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .cap-apron-note {
    display: flex;
    gap: 0.5rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid rgb(240 168 58 / 0.45);
    border-left: 3px solid var(--hs-warn);
    border-radius: 0.3rem;
    background: rgb(240 168 58 / 0.1);
    color: var(--hs-warn);
    font-size: 0.74rem;
    line-height: 1.35;
  }

  .cap-apron-note[data-hard-cap='second-apron'] {
    border-color: rgb(239 77 77 / 0.5);
    border-left-color: var(--hs-bad);
    background: rgb(239 77 77 / 0.1);
    color: var(--hs-bad);
  }

  .cap-apron-note strong {
    display: block;
    color: var(--hs-ink);
    font-weight: 700;
  }

  .cap-apron-note span {
    display: block;
    color: var(--hs-muted);
  }

  .cap-contract-row {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.3rem;
    background: rgb(8 10 14 / 0.5);
    padding: 0.5rem 0.65rem;
  }

  .cap-contract-meta {
    display: block;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.625rem;
    line-height: 1.35;
    font-variant-numeric: tabular-nums;
  }

  .cap-schedule {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin-top: 0.3rem;
  }

  .cap-schedule-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.28rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.04);
    padding: 0.08rem 0.45rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.625rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .cap-schedule-chip[data-current='true'] {
    border-color: var(--hs-rim-border);
    background: var(--hs-rim-soft);
    color: var(--hs-ink);
  }

  .cap-schedule-chip[data-raise='true'] {
    border-style: dashed;
    color: var(--hs-rim-text);
  }

  .cap-schedule-year {
    color: var(--hs-dim);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .cap-max-tier {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.6875rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  @media (min-width: 1024px) {
    .cap-lines {
      gap: 0.427rem 1.22rem;
      padding: 0.61rem 0.793rem;
    }

    .cap-lines dd {
      font-size: 0.915rem;
    }

    .cap-contract-meta,
    .cap-schedule-chip {
      font-size: 0.762rem;
    }

    .cap-contract-row {
      padding: 0.61rem 0.793rem;
    }
  }

  .pick-summary {
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-mono, 'Roboto Mono', ui-monospace, monospace);
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.4;
  }

  .pick-summary strong {
    color: #ffec9e;
    font-weight: 700;
  }

  .pick-cupboard-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(19.5rem, 100%), 1fr));
    gap: 0.65rem;
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .pick-summary {
      font-size: 0.8731rem;
    }
    .pick-cupboard-grid {
      gap: 0.793rem;
    }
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

  @media (max-width: 440px) {
    .fa-pitch-row {
      grid-template-columns: 5.25rem minmax(0, 1fr) 1.4rem;
      gap: 0.35rem;
    }
  }
</style>
