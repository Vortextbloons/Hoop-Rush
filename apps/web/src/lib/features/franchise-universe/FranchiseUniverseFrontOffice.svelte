<script lang="ts">
  import type {
    FranchiseId,
    UniverseOffseasonFreeAgentView,
    UniverseOffseasonOfferResult,
    UniverseOffseasonOptionPrompt,
    UniverseRoleExpectation,
    UniverseState,
    OffseasonContractOption,
    OffseasonContractType,
    PlayerId,
  } from '@hoop-rush/data-contracts';
  import {
    AlertTriangle,
    ArrowRight,
    CalendarDays,
    CheckCircle2,
    FastForward,
    Gavel,
    Handshake,
    SlidersHorizontal,
    Sparkles,
    TrendingUp,
    XCircle,
  } from '@lucide/svelte';
  import { OFFSEASON_HARD_CAP_LABELS, universeAutomationSettingsOf } from '@hoop-rush/engine';
  import CapBar from '#lib/components/CapBar.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { salaryFromMillions } from './universe-presentation-money.js';
  import Button from '#lib/components/ui/Button.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import CardGrid from '#lib/components/ui/CardGrid.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import StepIndicator from '#lib/components/ui/StepIndicator.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import { formatFixed } from '#lib/format.js';
  import { formatPositions } from '#lib/player-positions.js';
  import FranchiseUniverseDraftPickCard from './FranchiseUniverseDraftPickCard.svelte';
  import FranchiseUniverseDraftRoom from './FranchiseUniverseDraftRoom.svelte';
  import FranchiseUniverseProgressionPanel from './FranchiseUniverseProgressionPanel.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import FranchiseUniverseTradeRoom from './FranchiseUniverseTradeRoom.svelte';
  import FranchiseUniverseFrontOfficeAssets from './FranchiseUniverseFrontOfficeAssets.svelte';
  import { useUniverseController } from './universe-context.js';
  import {
    capPresentationForState,
    capTierLabel,
    capTierTone,
    contractTypeLabel,
    displayDollarYearLabelForRun,
    displayDollarsOf,
    displayMillionsInputOf,
    formatMoneyForScenario,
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
    showsOwnerPressure,
    teamColorsOf,
    teamIdentityOf,
    userRosterOf,
    userTeamOf,
    variantOfRun,
    waveLabel,
    type UniverseFrontOfficeSection,
  } from './universe-presentation.js';
  import { ownerAbbrOf } from './universe-presentation-teams.ts';

  let {
    run,
  }: {
    run: UniverseState;
  } = $props();

  const controller = useUniverseController();

  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId);
  const variant = $derived(variantOfRun(run));
  const ownerPressure = $derived(showsOwnerPressure(variant));
  const teamById = $derived(new Map(run.teams.map((entry) => [entry.teamId, entry])));
  const section = $derived(controller.frontOfficeSection);

  const userAssets = $derived(
    run.draftAssets
      .filter((asset) => asset.ownerTeamId === run.userTeamId)
      .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );
  const roster = $derived(userRosterOf(run));
  // Shared season-aware cap presentation: worker summary when cached for this
  // season, sync engine projection otherwise. Sim dollars throughout;
  // display conversion happens once at format time.
  const capPresentation = $derived(capPresentationForState(run, controller.capSummary));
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
  const staffDuties = $derived.by(() => {
    const settings = universeAutomationSettingsOf(run);
    const items: string[] = [];
    if (settings.offseasonOptions) items.push('team options');
    if (settings.offseasonExtensions) items.push('extensions');
    if (settings.offseasonFreeAgency) items.push('free agency');
    if (settings.autoCompleteOffseason) items.push('advance offseason');
    if (settings.autoProgression) items.push('progression');
    if (settings.autoNextSeason) items.push('next season');
    if (settings.autoDraft) items.push('rookie draft');
    if (settings.autoRotation) items.push('rotation & game plan');
    if (settings.autoHealth) items.push('health & rest');
    return items;
  });
  const offseasonLoading = $derived(controller.queryLoading['offseasonBoard'] === true);
  const offseasonError = $derived(controller.queryErrors['offseasonBoard'] ?? null);
  let extSalaryDraft = $state<Record<string, string>>({});
  let extYearsDraft = $state<Record<string, string>>({});
  // Decided team options stay on the desk as stamped cards (like extension
  // results already do) instead of vanishing from the grid — removing a
  // card on every click resized the survivors and shoved everything below
  // it down the page. Keyed by run + season so next year's desk starts clean.
  // The board view's prompt type omits teamId; the card only needs these.
  type OptionPromptLike = Pick<
    UniverseOffseasonOptionPrompt,
    'playerId' | 'displayName' | 'optionType' | 'salaryDollars' | 'recommendation'
  >;
  interface DecidedOption {
    readonly opt: OptionPromptLike;
    readonly exercise: boolean;
    readonly deskKey: string;
  }
  let decidedOptions = $state<Record<string, DecidedOption>>({});
  const deskKey = $derived(`${run.runId}:${String(run.seasonYear)}`);
  const visibleOptions = $derived.by(() => {
    const pending = offseason?.pendingOptions ?? [];
    const pendingIds = new Set(pending.map((opt) => opt.playerId));
    const decided = Object.values(decidedOptions)
      .filter((entry) => entry.deskKey === deskKey && !pendingIds.has(entry.opt.playerId))
      .map((entry) => ({ opt: entry.opt, exercise: entry.exercise as boolean | null }));
    return [...pending.map((opt) => ({ opt, exercise: null as boolean | null })), ...decided];
  });

  async function decideOption(opt: OptionPromptLike, exercise: boolean) {
    const key = deskKey;
    const ok = await controller.dispatch(
      { type: 'decide-hot-seat-option', playerId: opt.playerId, exercise },
      { busyLabel: `${exercise ? 'Exercising' : 'Declining'} ${opt.displayName}…` },
    );
    if (ok) {
      decidedOptions = { ...decidedOptions, [opt.playerId]: { opt, exercise, deskKey: key } };
    }
  }
  let faSearch = $state('');
  let faWaveFilter = $state<'current' | 'all'>('current');
  let activeFaId = $state<string | null>(null);
  let bidTool = $state<OffseasonContractType>('full-mle');
  let bidSalaryM = $state('6.0');
  let bidYears = $state('2');
  let bidOption = $state<OffseasonContractOption>('none');
  let promiseRole = $state<'none' | UniverseRoleExpectation>('none');
  let promiseMinutes = $state('');
  let bidRaisePct = $state('');
  let bidNoTrade = $state(false);
  let sntSalaryM = $state('10.0');
  let sntYears = $state('3');
  let sntOutPlayerIds = $state<string[]>([]);
  let sntOutAssetIds = $state<string[]>([]);
  let offerPreview = $state.raw<UniverseOffseasonOfferResult | null>(null);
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
      : (visibleFreeAgents.find((fa) => fa.playerId === activeFaId) ?? null),
  );

  const waveOpen = $derived(activeFa !== null && activeFa.wave === offseason?.currentWave);
  const previewKey = $derived(
    JSON.stringify([
      run.revision,
      activeFa?.playerId,
      bidSalaryM,
      bidYears,
      bidTool,
      bidOption,
      bidRaisePct,
      bidNoTrade,
      promiseRole,
      promiseMinutes,
      sntSalaryM,
    ]),
  );
  $effect(() => {
    void previewKey;
    offerPreview = null;
    previewError = null;
  });
  const availableTools = $derived(offseason?.capSheet.tools.filter((tool) => tool.available) ?? []);

  // Open the room on the top free agent so the meeting panel is populated;
  // the derived fallback above covers the first render before this runs.
  $effect(() => {
    if (offseason?.stage === 'free-agency' && activeFaId === null && visibleFreeAgents.length > 0) {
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
    bidSalaryM = displayMillionsInputOf(ask.salaryDollars, scenarioId);
    bidYears = String(ask.years);
    bidOption = ask.option;
    if (ask.role !== undefined) promiseRole = ask.role;
    if (ask.minutes !== undefined) promiseMinutes = String(ask.minutes);
    offerPreview = null;
    previewError = null;
  }

  async function meetAgent(): Promise<void> {
    if (!waveOpen || activeFa === null) return;
    await controller.dispatch(
      { type: 'meet-hot-seat-free-agent', playerId: activeFa.playerId },
      { busyLabel: `Meeting ${activeFa.displayName}'s agent…` },
    );
  }

  function sntProjectedPayrollSim(): number {
    const sim = salaryFromMillions(sntSalaryM, scenarioId) ?? 0;
    return Math.max(0, userPayrollSimNow - sntOutgoingSalarySim + sim);
  }

  async function submitSignAndTrade(): Promise<void> {
    if (activeFa === null) return;
    const years = Math.max(1, Math.min(4, Math.round(Number(sntYears))));
    const simDollars = salaryFromMillions(sntSalaryM, scenarioId);
    if (simDollars === null) {
      previewError = 'Enter a sign-and-trade salary of at least $0.1M.';
      return;
    }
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
              ...(Number.isFinite(minutesRaw) && promiseMinutes !== ''
                ? { minutes: Math.round(minutesRaw) }
                : {}),
            }),
      },
      { busyLabel: `Proposing sign-and-trade for ${activeFa.displayName}…` },
    );
  }

  function selectFreeAgent(fa: UniverseOffseasonFreeAgentView): void {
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
      // Guard before the era conversion (the engine rejects non-finite
      // amounts); non-finite inputs fall through to the $0.5M floor below.
      const targetDisplayM = Number.isFinite(fa.expectedSalaryDollars)
        ? displayDollarsOf(fa.expectedSalaryDollars, scenarioId) / 1_000_000
        : Number.NaN;
      const capDisplayM = Number.isFinite(preferredTool.maxSalaryDollars)
        ? displayDollarsOf(preferredTool.maxSalaryDollars, scenarioId) / 1_000_000
        : Number.NaN;
      const clampedM = Math.max(0.5, Math.min(targetDisplayM, capDisplayM || targetDisplayM));
      bidSalaryM = formatFixed(Number.isFinite(clampedM) ? clampedM : 0.5, 1);
      bidYears = String(Math.min(preferredTool.maxYears, fa.age >= 32 ? 2 : 3));
    } else {
      bidTool = 'veteran-minimum';
      bidSalaryM = displayMillionsInputOf(2_500_000, scenarioId);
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
    sntSalaryM = displayMillionsInputOf(fa.expectedSalaryDollars, scenarioId, {
      minimumM: 0.5,
    });
    sntYears = String(Math.min(4, fa.age >= 32 ? 2 : 3));
    sntOutPlayerIds = [];
    sntOutAssetIds = [];
  }

  function currentBidSimInput(): {
    readonly contractType: OffseasonContractType;
    readonly firstYearSalaryDollars: number;
    readonly years: number;
    readonly option: OffseasonContractOption;
    readonly role?: UniverseRoleExpectation;
    readonly minutes?: number;
    readonly raisePercent?: number;
    readonly noTradeClause?: boolean;
  } | null {
    const years = Math.max(1, Math.min(5, Math.round(Number(bidYears))));
    const simDollars = salaryFromMillions(bidSalaryM, scenarioId);
    if (simDollars === null) return null;
    const option: OffseasonContractOption = years >= 2 ? bidOption : 'none';
    const minutesRaw = Number(promiseMinutes);
    const raiseRaw = Number(bidRaisePct);
    return {
      contractType: bidTool,
      firstYearSalaryDollars: simDollars,
      years,
      option,
      ...(Number.isFinite(raiseRaw) && bidRaisePct !== ''
        ? { raisePercent: Math.max(0, Math.min(8, raiseRaw)) }
        : {}),
      ...(bidNoTrade ? { noTradeClause: true } : {}),
      ...(promiseRole === 'none'
        ? {}
        : {
            role: promiseRole,
            ...(Number.isFinite(minutesRaw) && promiseMinutes !== ''
              ? { minutes: Math.max(0, Math.min(48, Math.round(minutesRaw))) }
              : {}),
          }),
    };
  }

  async function runOfferPreview(): Promise<void> {
    if (!waveOpen || activeFa === null) return;
    const input = currentBidSimInput();
    if (input === null) {
      previewError = 'Enter a salary of at least $0.1M.';
      return;
    }
    const requestKey = previewKey;
    previewBusy = true;
    previewError = null;
    try {
      const result = await controller.previewOffseasonOffer(activeFa.playerId, input);
      if (requestKey === previewKey) offerPreview = result;
    } catch {
      if (requestKey === previewKey) previewError = 'Could not preview this offer. Try again.';
    } finally {
      previewBusy = false;
    }
  }

  async function submitBid(): Promise<void> {
    if (!waveOpen || activeFa === null) return;
    const input = currentBidSimInput();
    if (input === null) {
      previewError = 'Enter a salary of at least $0.1M.';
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
    return displayMillionsInputOf(expectedSim, scenarioId);
  }

  function extYearsOf(playerId: string, defaultYears: number): string {
    return extYearsDraft[playerId] ?? String(defaultYears);
  }

  async function sendExtension(playerId: PlayerId, simDollars: number | null, years: number) {
    if (simDollars === null || !Number.isInteger(years) || years < 1 || years > 5) return;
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
    readonly value: UniverseFrontOfficeSection;
    readonly label: string;
  }[] = [
    { value: 'trade', label: 'Trade' },
    { value: 'transition', label: 'Season Transition' },
    { value: 'assets', label: 'Cap & Assets' },
  ];
</script>

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <div class="hs-fo-sections flex min-w-0 flex-wrap items-center justify-between gap-2">
    <SegmentedControl
      label="Office section"
      value={section}
      onchange={(next) => {
        controller.setFrontOfficeSection(next);
      }}
      options={sectionOptions}
    />
  </div>

  {#key section}
    <div class="hs-enter min-w-0">
      {#if section === 'trade'}
        <FranchiseUniverseTradeRoom {run} />
      {:else if section === 'transition'}
        <div class="grid min-w-0 gap-4">
          <Panel as="section" padding="roomy" class="hs-glass hs-glass-rim grid gap-3">
            <SectionHeading
              level={2}
              size="lg"
              eyebrow="Season transition"
              title={phaseLabel(run.phase)}
            >
              <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
                {#if run.phase === 'lottery-and-draft'}
                  Reveal the lottery, work out prospects, and draft the next piece of your roster.
                {:else if run.phase === 'options-extensions-fa'}
                  Decide options and extensions, then work three free-agency waves.
                {:else if run.phase === 'progression-and-retirements'}
                  Run player growth, aging, and retirements before rolling the calendar.
                {:else if run.phase === 'next-season-setup'}
                  {#if ownerPressure}
                    Lock this season into the archive and trigger the next ownership review.
                  {:else}
                    Lock this season into the archive and roll the calendar into the next year.
                  {/if}
                {:else}
                  The postseason, lottery, draft, free agency, and progression run through here once
                  the regular season ends.
                {/if}
              </p>
              {#snippet actions()}
                <div class="hidden min-w-0 shrink-0 md:block">
                  <StepIndicator
                    steps={transitionSteps}
                    variant="chips"
                    ariaLabel="Season transition steps"
                  />
                </div>
              {/snippet}
            </SectionHeading>
            <div class="min-w-0 md:hidden">
              <StepIndicator
                steps={transitionSteps}
                variant="chips"
                ariaLabel="Season transition steps"
              />
            </div>
          </Panel>

          {#if run.phase === 'lottery-and-draft'}
            <FranchiseUniverseDraftRoom {run} />
          {:else if run.phase === 'options-extensions-fa'}
            <section
              class="hs-offseason-desk grid min-w-0 gap-4"
              aria-label="Options, extensions and free agency"
            >
              <SectionHeading
                level={2}
                size="lg"
                eyebrow={offseason?.completed
                  ? 'Complete'
                  : offseason?.stage === 'options-and-extensions'
                    ? 'Contract decisions'
                    : offseason?.currentWave
                      ? waveLabel(offseason.currentWave)
                      : 'Not started'}
                title="Options, extensions & free agency"
              >
                {#if staffDuties.length > 0}
                  <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
                    Staff handles {staffDuties.join(' · ')}. Auto-advance pauses for manual
                    decisions.
                  </p>
                {/if}
                {#snippet actions()}
                  <div class="flex flex-wrap gap-2">
                    {#if offseason !== null && !offseason.completed}
                      <Button
                        size="sm"
                        tone={staffDuties.length > 0 ? 'primary' : 'secondary'}
                        disabled={controller.busy}
                        onclick={() => controller.setSettingsOpen(true)}
                      >
                        <SlidersHorizontal size={14} aria-hidden="true" />
                        Game settings
                      </Button>
                      <Button
                        size="sm"
                        tone="ghost"
                        title="Hand the rest of the offseason to staff"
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
                {/snippet}
              </SectionHeading>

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
                <div class="hs-offseason-summary grid min-w-0 gap-3">
                  <StatGrid columns={2} mobile={2} gap="sm">
                    <StatTile
                      label="Payroll"
                      value={formatMoneyForScenario(offseason.capSheet.payrollDollars, scenarioId)}
                      size="roomy"
                    />
                    <StatTile
                      label="Cap space"
                      value={formatMoneyForScenario(offseason.capSheet.capSpaceDollars, scenarioId)}
                      size="roomy"
                    />
                  </StatGrid>
                  <CapBar
                    payrollDollars={displayDollarsOf(offseason.capSheet.payrollDollars, scenarioId)}
                    hardLimitDollars={capPresentation.lines.secondApronDisplay}
                    capLineDollars={capPresentation.lines.capLineDisplay}
                    firstApronDollars={capPresentation.lines.firstApronDisplay}
                    ariaLabel="Offseason payroll"
                    size="md"
                  />
                  <div class="flex flex-wrap items-center gap-1.5">
                    <Badge tone={capTierTone(offseason.capSheet.tier)}>
                      {capTierLabel(offseason.capSheet.tier)}
                    </Badge>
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
                  <div class="hs-enter-fast flex min-w-0 flex-col gap-4">
                    {#if offseason.stage === 'options-and-extensions'}
                      <section class="grid min-w-0 gap-3" aria-label="Team options">
                        <div class="flex flex-wrap items-end justify-between gap-2">
                          <div>
                            <p class="hs-kicker">Offseason desk</p>
                            <h3 class="hs-heading m-0 mt-0.5">Team options</h3>
                          </div>
                          <Badge tone="neutral">
                            {offseason.pendingOptions.length} pending
                          </Badge>
                        </div>
                        {#if visibleOptions.length === 0}
                          <p class="m-0 text-sm text-[var(--hs-muted)]">
                            All team options resolved.
                          </p>
                        {:else}
                          <CardGrid columns={2} mobile={1} gap="md" class="hs-oc-grid">
                            {#each visibleOptions as entry (entry.opt.playerId)}
                              {@const opt = entry.opt}
                              {@const exercise = entry.exercise}
                              <Card
                                as="article"
                                padding="none"
                                class="hs-oc-card"
                                data-decided={exercise !== null ? 'true' : undefined}
                              >
                                <div class="hs-oc-top">
                                  <span
                                    class="hs-oc-kicker font-mono hs-type-micro font-extrabold uppercase"
                                  >
                                    {optionTypeLabel(opt.optionType)}
                                  </span>
                                  <span
                                    class="hs-oc-amount font-display font-extrabold tabular-nums"
                                  >
                                    {formatMoneyForScenario(opt.salaryDollars, scenarioId)}
                                  </span>
                                </div>
                                <div class="hs-oc-body">
                                  <span class="hs-oc-portrait" aria-hidden="true">
                                    <PlayerPortrait
                                      playerId={opt.playerId}
                                      displayName={opt.displayName}
                                      variant="cutout"
                                      frame="card"
                                    />
                                  </span>
                                  <span class="hs-oc-id">
                                    <strong>{opt.displayName}</strong>
                                    <span
                                      class="hs-oc-meta m-0 hs-type-label font-bold uppercase truncate"
                                    >
                                      {formatMoneyForScenario(opt.salaryDollars, scenarioId)} team option
                                    </span>
                                    <span class="hs-oc-sub text-[var(--hs-muted)] hs-type-ui"
                                      >{opt.recommendation}</span
                                    >
                                  </span>
                                </div>
                                {#snippet footer()}
                                  <div class="hs-oc-foot">
                                    {#if exercise === null}
                                      <div class="hs-oc-actions">
                                        <Button
                                          tone="primary"
                                          class="hs-oc-action-btn"
                                          disabled={controller.busy}
                                          onclick={() => void decideOption(opt, true)}
                                        >
                                          <CheckCircle2 size={16} aria-hidden="true" /> Exercise
                                        </Button>
                                        <Button
                                          tone="secondary"
                                          class="hs-oc-action-btn"
                                          disabled={controller.busy}
                                          onclick={() => void decideOption(opt, false)}
                                        >
                                          <XCircle size={16} aria-hidden="true" /> Decline
                                        </Button>
                                      </div>
                                    {:else}
                                      <span
                                        class="hs-oc-decided inline-flex items-center text-[var(--hs-muted)] font-bold uppercase"
                                        data-exercise={String(exercise)}
                                      >
                                        {#if exercise}
                                          <CheckCircle2 size={16} aria-hidden="true" /> Exercised
                                        {:else}
                                          <XCircle size={16} aria-hidden="true" /> Declined
                                        {/if}
                                      </span>
                                    {/if}
                                  </div>
                                {/snippet}
                              </Card>
                            {/each}
                          </CardGrid>
                        {/if}
                      </section>

                      <section class="grid min-w-0 gap-3" aria-label="Early extensions">
                        <div class="flex flex-wrap items-end justify-between gap-2">
                          <div>
                            <p class="hs-kicker">Early extensions</p>
                            <h3 class="hs-heading m-0 mt-0.5">Sign-or-lose candidates</h3>
                          </div>
                          <Badge tone="neutral">
                            {offseason.extensionCandidates.length} eligible
                          </Badge>
                        </div>
                        {#if offseason.extensionCandidates.length === 0}
                          <p class="m-0 text-sm text-[var(--hs-muted)]">
                            No eligible extensions right now.
                          </p>
                        {:else}
                          <CardGrid columns={2} mobile={1} gap="md" class="hs-oc-grid">
                            {#each offseason.extensionCandidates as cand (cand.playerId)}
                              {@const salary = extSalaryOf(
                                cand.playerId,
                                cand.expectedSalaryDollars,
                              )}
                              {@const offer = salaryFromMillions(salary, scenarioId)}
                              {@const years = Number(
                                extYearsOf(cand.playerId, cand.offeredYearsRemaining),
                              )}
                              {@const validYears =
                                Number.isInteger(years) && years >= 1 && years <= 5}

                              <Card as="article" padding="none" class="hs-oc-card">
                                <div class="hs-oc-top">
                                  <span
                                    class="hs-oc-kicker font-mono hs-type-micro font-extrabold uppercase"
                                    >Early extension</span
                                  >
                                  <span class="hs-oc-top-right">
                                    <Badge tone={patienceBandTone(cand.band)}>
                                      <span
                                        class="hs-mood-dot mr-1"
                                        style:background={moodDotColor(cand.patience)}
                                        aria-hidden="true"
                                      ></span>
                                      {patienceBandLabel(cand.band)} · {cand.patience}
                                    </Badge>
                                    <RatingRing overall={cand.overall} size="md" />
                                  </span>
                                </div>
                                <div class="hs-oc-body">
                                  <span class="hs-oc-portrait" aria-hidden="true">
                                    <PlayerPortrait
                                      playerId={cand.playerId}
                                      displayName={cand.displayName}
                                      variant="cutout"
                                      frame="card"
                                    />
                                  </span>
                                  <span class="hs-oc-id">
                                    <strong>{cand.displayName}</strong>
                                    <span
                                      class="hs-oc-meta m-0 hs-type-label font-bold uppercase truncate"
                                    >
                                      Age {cand.age} · Ask {formatMoneyForScenario(
                                        cand.expectedSalaryDollars,
                                        scenarioId,
                                      )} / {cand.offeredYearsRemaining}y
                                    </span>
                                    <span class="hs-oc-sub text-[var(--hs-muted)] hs-type-ui">
                                      Earns {formatMoneyForScenario(
                                        cand.salaryDollars,
                                        scenarioId,
                                      )}/yr · {cand.yearsRemaining} year{cand.yearsRemaining === 1
                                        ? ''
                                        : 's'} left on his deal
                                    </span>
                                  </span>
                                </div>
                                {#snippet footer()}
                                  <div class="hs-oc-foot">
                                    {#if cand.offered}
                                      <p class="hs-ext-result">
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
                                      <div class="hs-ext-fields">
                                        <TextField
                                          label={`$/yr (M · ${displayDollarYearLabelForRun(run)})`}
                                          type="number"
                                          step="0.1"
                                          min="0.1"
                                          value={extSalaryOf(
                                            cand.playerId,
                                            cand.expectedSalaryDollars,
                                          )}
                                          oninput={(event) => {
                                            extSalaryDraft = {
                                              ...extSalaryDraft,
                                              [cand.playerId]: (
                                                event.currentTarget as HTMLInputElement
                                              ).value,
                                            };
                                          }}
                                        />
                                        <TextField
                                          label="Yrs"
                                          type="number"
                                          min="1"
                                          max="5"
                                          value={extYearsOf(
                                            cand.playerId,
                                            cand.offeredYearsRemaining,
                                          )}
                                          oninput={(event) => {
                                            extYearsDraft = {
                                              ...extYearsDraft,
                                              [cand.playerId]: (
                                                event.currentTarget as HTMLInputElement
                                              ).value,
                                            };
                                          }}
                                        />
                                      </div>
                                      {#if offer === null}
                                        <p role="alert">Enter a salary of at least $0.1M.</p>
                                      {:else if !validYears}
                                        <p role="alert">Choose 1 to 5 full years.</p>
                                      {/if}
                                      <Button
                                        tone="primary"
                                        class="hs-oc-offer-btn"
                                        disabled={controller.busy || offer === null || !validYears}
                                        onclick={() =>
                                          void sendExtension(cand.playerId, offer, years)}
                                      >
                                        {#if offer !== null && validYears}Offer ${salary}M · {years}
                                          {years === 1 ? 'yr' : 'yrs'}{:else}Offer extension{/if}
                                      </Button>
                                    {/if}
                                  </div>
                                {/snippet}
                              </Card>
                            {/each}
                          </CardGrid>
                        {/if}
                      </section>

                      <div class="hs-oc-progress">
                        {#if offseason.pendingOptions.length > 0}
                          <p class="m-0 text-sm text-[var(--hs-muted)]">
                            Decide {offseason.pendingOptions.length} team option{offseason
                              .pendingOptions.length === 1
                              ? ''
                              : 's'} to open free agency.
                          </p>
                        {:else}
                          <span></span>
                        {/if}
                        <Button
                          tone="primary"
                          class="hs-oc-progress-btn"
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
                        class="fa-day-strip flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-1 py-2"
                        aria-label="Free agency market day"
                      >
                        <span class="flex items-center gap-1.5 text-sm font-bold">
                          <CalendarDays size={15} aria-hidden="true" />
                          Market day {offseason.freeAgencyDay ?? 0}
                        </span>
                        {#if (offseason.waveCandidateCount ?? 0) > 0}
                          <span class="hs-mono-num text-xs text-[var(--hs-muted)]">
                            {offseason.waveProcessedCount ?? 0}/{offseason.waveCandidateCount} processed
                          </span>
                        {/if}
                        <span class="flex min-w-0 flex-wrap items-center gap-1.5">
                          {#each offseason.recentSignings ?? [] as signing (signing.playerId)}
                            <span
                              class="fa-signing-chip inline-flex items-center rounded-full hs-type-label font-semibold whitespace-nowrap"
                              style:--fa-chip={teamColorsOf(signing.teamId).primary}
                              title={signing.reason}
                            >
                              <i aria-hidden="true"></i>
                              {signing.displayName} → {ownerAbbrOf(
                                signing.teamId,
                                teamById.get(signing.teamId as FranchiseId),
                              )}
                              {formatMoneyForScenario(signing.salaryDollars, scenarioId)}
                              {#if signing.kind === 'sign-and-trade'}
                                · S&amp;T
                              {:else if signing.kind === 'rfa-match'}
                                · matched
                              {/if}
                            </span>
                          {:else}
                            <span class="hs-mono-num hs-type-label text-[var(--hs-muted)]">
                              No signings yet — advance a day to open the floodgates.
                            </span>
                          {/each}
                        </span>
                        <span class="fa-day-actions">
                          <Button
                            tone="ghost"
                            class="fa-day-auto"
                            title="Hand the remaining free-agency waves to staff"
                            disabled={controller.busy}
                            onclick={() =>
                              void controller.dispatch(
                                { type: 'advance-hot-seat-offseason' },
                                { busyLabel: 'Auto-resolving remaining offseason…' },
                              )}
                          >
                            <FastForward size={15} aria-hidden="true" />
                            Auto-resolve remaining
                          </Button>
                          <Button
                            tone="secondary"
                            class="fa-day-resolve"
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
                          <Button
                            tone="primary"
                            class="fa-day-advance"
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
                        </span>
                      </div>
                      <div
                        class="grid min-w-0 items-stretch gap-5 lg:grid-cols-[minmax(19rem,24rem)_minmax(0,1fr)]"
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
                            countLabel={visibleFreeAgents.length
                              ? String(visibleFreeAgents.length) + ' shown'
                              : null}
                          />
                          <div class="grid gap-2">
                            {#each visibleFreeAgents as fa (fa.playerId)}
                              <Button
                                variant="surface"
                                onclick={() => selectFreeAgent(fa)}
                                aria-pressed={activeFaId === fa.playerId}
                                data-active={activeFaId === fa.playerId ? 'true' : undefined}
                                class="fa-row flex cursor-pointer items-center justify-between gap-3 rounded-[0.45rem] border px-3.5 py-3 text-left transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--hs-rim)]"
                              >
                                <div class="flex min-w-0 flex-1 items-center gap-3">
                                  <span
                                    class="h-12 w-12 shrink-0 overflow-hidden rounded-full border border-[var(--hs-line)] bg-[#141922]"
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
                                      <strong class="truncate text-base font-bold">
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
                                    <p class="hs-mono-num m-0 text-xs text-[var(--hs-muted)]">
                                      Age {fa.age} · {motivationLabel(fa.motivation)} · Ask {formatMoneyForScenario(
                                        fa.expectedSalaryDollars,
                                        scenarioId,
                                      )}
                                    </p>
                                  </div>
                                </div>
                                <RatingRing overall={fa.overall} size="sm" />
                              </Button>
                            {/each}
                          </div>
                        </div>

                        <aside class="grid min-w-0 content-start gap-3">
                          {#if activeFa !== null}
                            {#key activeFa.playerId}
                              <Panel
                                as="section"
                                padding="dossier"
                                variant="dossier"
                                class="hs-oc-card fa-dossier-panel hs-enter-fast h-full"
                              >
                                <div
                                  class="fa-dossier flex min-w-0 items-start gap-3.5"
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
                                  <div class="min-w-0 flex-1">
                                    <SectionHeading
                                      level={3}
                                      size="dossier"
                                      eyebrow={`${waveLabel(activeFa.wave)} · ${motivationLabel(activeFa.motivation)}${activeFa.negotiation !== null && activeFa.negotiation !== undefined ? ` · ${negotiationStatusLabel(activeFa.negotiation.status)}` : ''}`}
                                      title={activeFa.displayName}
                                    />
                                    <p
                                      class="hs-mono-num m-0 mt-1.5 text-base text-[var(--hs-muted)]"
                                    >
                                      Age {activeFa.age} · Ask {formatMoneyForScenario(
                                        activeFa.expectedSalaryDollars,
                                        scenarioId,
                                      )}
                                    </p>
                                    <p
                                      class="m-0 mt-2 flex flex-wrap items-center gap-1.5 text-base"
                                    >
                                      {#if incumbentTeam !== null}
                                        <TeamLogo
                                          team={teamIdentityOf(incumbentTeam)}
                                          seasonKey={run.seasonKey}
                                          size="sm"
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
                                  <span class="ml-auto shrink-0 pt-1">
                                    <RatingRing overall={activeFa.overall} size="lg" />
                                  </span>
                                </div>

                                {#if !waveOpen}
                                  <p
                                    id="fa-wave-reason"
                                    role="status"
                                    class="m-0 font-semibold text-[var(--hs-gold-bright)]"
                                  >
                                    Meetings and bids are available during {waveLabel(
                                      activeFa.wave,
                                    )}. The current market is {waveLabel(offseason.currentWave)}.
                                  </p>
                                {/if}
                                <div class="fa-dossier-cols">
                                  {#if activeFa.pitch !== undefined}
                                    <section
                                      class="fa-pitch grid gap-2"
                                      aria-label="Agent meeting pitch"
                                    >
                                      <div
                                        class="flex flex-wrap items-center justify-between gap-2"
                                      >
                                        <p class="ui-label">Agent meeting · your pitch</p>
                                        <Button
                                          tone="secondary"
                                          class="fa-meet-btn"
                                          disabled={controller.busy || !waveOpen}
                                          aria-describedby={!waveOpen
                                            ? 'fa-wave-reason'
                                            : undefined}
                                          onclick={() => void meetAgent()}
                                        >
                                          <Handshake size={15} aria-hidden="true" />
                                          Meet agent{activeFa.negotiation
                                            ? ` (${activeFa.negotiation.meetings})`
                                            : ''}
                                        </Button>
                                      </div>
                                      <p class="m-0 text-base font-bold text-[var(--hs-rim-text)]">
                                        {activeFa.pitch.headline}
                                      </p>
                                      {#if activeFa.negotiation?.agentNote}
                                        <p class="fa-agent-note m-0 text-base">
                                          “{activeFa.negotiation.agentNote}”
                                        </p>
                                      {/if}
                                      <div class="fa-pitch-rows grid gap-2.5">
                                        {#each PITCH_DIMENSIONS as dim (dim.key)}
                                          <div class="fa-pitch-row">
                                            <span
                                              class="hs-type-body font-bold text-[var(--hs-muted)]"
                                              >{dim.label}</span
                                            >
                                            <Meter
                                              value={activeFa.pitch[dim.key]}
                                              min={0}
                                              max={100}
                                              size="lg"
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
                                  <div class="fa-dossier-main">
                                    <section class="grid gap-3" aria-label="Contract terms">
                                      <p class="ui-label">Contract terms</p>
                                      <Select
                                        label="Cap tool"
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
                                        <p class="m-0 text-xs text-[var(--hs-muted)]">
                                          {selectedTool.reason} Length up to {selectedTool.maxYears}
                                          year{selectedTool.maxYears === 1 ? '' : 's'} on this tool.
                                        </p>
                                      {/if}

                                      <div class="grid grid-cols-3 gap-2.5">
                                        <TextField
                                          label={`$/yr (M · ${displayDollarYearLabelForRun(run)})`}
                                          type="number"
                                          step="0.1"
                                          min="0.1"
                                          bind:value={bidSalaryM}
                                        />
                                        <Select label="Years" bind:value={bidYears}>
                                          {#each bidYearOptions as yearOption (yearOption)}
                                            <option value={String(yearOption)}>
                                              {yearOption} yr{yearOption === 1 ? '' : 's'}
                                            </option>
                                          {/each}
                                        </Select>
                                        <Select label="Option" bind:value={bidOption}>
                                          <option value="none">None</option>
                                          <option value="team">Team</option>
                                          <option value="player">Player</option>
                                          <option value="early-termination">Early term.</option>
                                        </Select>
                                      </div>
                                      <div class="flex flex-wrap items-end gap-3">
                                        <TextField
                                          label="Annual raise %"
                                          class="w-36"
                                          type="number"
                                          step="1"
                                          min="0"
                                          max="8"
                                          placeholder="Flat"
                                          bind:value={bidRaisePct}
                                        />
                                        <label class="fa-snt-row fa-no-trade">
                                          <input type="checkbox" bind:checked={bidNoTrade} />
                                          <span>No-trade clause</span>
                                        </label>
                                      </div>

                                      <div class="grid grid-cols-[1fr_6.5rem] gap-2.5">
                                        <Select
                                          label="Role promise"
                                          value={promiseRole}
                                          onchange={(event) => {
                                            promiseRole = (event.currentTarget as HTMLSelectElement)
                                              .value as 'none' | UniverseRoleExpectation;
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
                                          type="number"
                                          min="0"
                                          max="48"
                                          placeholder="Promised"
                                          bind:value={promiseMinutes}
                                        />
                                      </div>
                                      <p class="m-0 text-xs text-[var(--hs-muted)]">
                                        A promise made with a winning bid is kept on file and judged
                                        against real minutes all season.
                                      </p>
                                    </section>

                                    {#if activeFa.negotiation?.counterAsk !== undefined}
                                      <section
                                        class="fa-counter grid gap-2 text-sm"
                                        aria-label="Camp counter offer"
                                      >
                                        <div
                                          class="flex flex-wrap items-center justify-between gap-2"
                                        >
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
                                          <Button tone="secondary" onclick={applyCounter}>
                                            Match counter <ArrowRight
                                              size={15}
                                              aria-hidden="true"
                                            />
                                          </Button>
                                        </div>
                                      </section>
                                    {/if}

                                    {#if activeFa.restricted && activeFa.incumbentTeamId !== run.userTeamId}
                                      <p class="fa-rfa-note m-0 text-base">
                                        <strong>Restricted offer sheet.</strong>
                                        {activeFa.incumbentTeamName} can match before this wave closes;
                                        a poison-pill sheet above their limit walks free.
                                      </p>
                                    {/if}

                                    {#if previewError !== null}
                                      <p
                                        role="alert"
                                        class="hs-enter-fast m-0 text-sm font-semibold text-[var(--hs-bad)]"
                                      >
                                        {previewError}
                                      </p>
                                    {/if}

                                    {#if offerPreview !== null}
                                      <div class="fa-preview hs-enter-fast grid gap-2 text-sm">
                                        <div class="flex items-center justify-between gap-2">
                                          <strong class="uppercase">
                                            Interest: {offerPreview.interest.interestLabel}
                                          </strong>
                                          <Badge
                                            tone={offerPreview.interest.legal
                                              ? 'positive'
                                              : 'negative'}
                                          >
                                            {offerPreview.interest.legal ? 'Legal' : 'Illegal'}
                                          </Badge>
                                        </div>
                                        <Meter
                                          value={interestPct(offerPreview.interest.interestLabel)}
                                          min={0}
                                          max={100}
                                          size="md"
                                          tone={interestTone(offerPreview.interest.interestLabel)}
                                          ariaLabel="Player interest"
                                        />
                                        <p class="m-0 text-[var(--hs-muted)]">
                                          {offerPreview.interest.summary}
                                        </p>
                                        {#if offerPreview.interest.rivalTeamName}
                                          <p
                                            class="m-0 font-mono hs-type-label text-[var(--hs-muted)]"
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

                                    <div class="fa-bid-actions">
                                      <Button
                                        tone="secondary"
                                        class="fa-preview-btn"
                                        loading={previewBusy}
                                        disabled={controller.busy || !waveOpen}
                                        aria-describedby={!waveOpen ? 'fa-wave-reason' : undefined}
                                        onclick={() => void runOfferPreview()}
                                      >
                                        <Sparkles size={15} aria-hidden="true" /> Preview
                                      </Button>
                                      <Button
                                        tone="primary"
                                        class="fa-submit-btn"
                                        disabled={controller.busy || !waveOpen}
                                        aria-describedby={!waveOpen ? 'fa-wave-reason' : undefined}
                                        onclick={() => void submitBid()}
                                      >
                                        <Gavel size={17} aria-hidden="true" />
                                        {activeFa.userOffer !== null ? 'Revise bid' : 'Submit bid'}
                                      </Button>
                                      {#if activeFa.userOffer !== null}
                                        <Button
                                          tone="ghost"
                                          class="fa-withdraw-btn"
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
                                            guaranteed for 1-4 years, then trades him to you. You
                                            are hard-capped at the first apron, the package must
                                            clear league trade review, and the player must want the
                                            move.
                                          </p>
                                          <div class="grid grid-cols-2 gap-2.5">
                                            <TextField
                                              label={`New deal $/yr (M · ${displayDollarYearLabelForRun(run)})`}
                                              type="number"
                                              step="0.1"
                                              min="0.1"
                                              bind:value={sntSalaryM}
                                            />
                                            <Select label="New deal years" bind:value={sntYears}>
                                              <option value="1">1 yr</option>
                                              <option value="2">2 yrs</option>
                                              <option value="3">3 yrs</option>
                                              <option value="4">4 yrs</option>
                                            </Select>
                                          </div>
                                          <p class="hs-kicker">
                                            Send to {activeFa.incumbentTeamName}
                                          </p>
                                          <div class="grid gap-1">
                                            {#each roster as player (player.playerId)}
                                              <label class="fa-snt-row">
                                                <input
                                                  type="checkbox"
                                                  checked={sntOutPlayerIds.includes(
                                                    player.playerId,
                                                  )}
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
                                            class="hs-mono-num m-0 hs-type-label text-[var(--hs-muted)]"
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
                                            {#if sntOutPlayerIds.length === 0 && sntOutAssetIds.length === 0}
                                              <p class="hs-type-ui">
                                                Choose a player or pick to send in return.
                                              </p>
                                            {/if}
                                            <Button
                                              tone="primary"
                                              class="fa-snt-submit"
                                              disabled={controller.busy ||
                                                (sntOutPlayerIds.length === 0 &&
                                                  sntOutAssetIds.length === 0)}
                                              onclick={() => void submitSignAndTrade()}
                                            >
                                              Propose sign-and-trade
                                              <ArrowRight size={15} aria-hidden="true" />
                                            </Button>
                                          </div>
                                        </div>
                                      </details>
                                    {/if}
                                  </div>

                                  <section class="fa-cap-room" aria-label="Your cap room">
                                    <p class="hs-kicker">Cap room</p>
                                    <dl class="fa-cap-rows grid gap-2 m-0">
                                      <div>
                                        <dt>Payroll</dt>
                                        <dd>
                                          {formatMoneyForScenario(
                                            offseason.capSheet.payrollDollars,
                                            scenarioId,
                                          )}
                                        </dd>
                                      </div>
                                      <div>
                                        <dt>Cap space</dt>
                                        <dd>
                                          {formatMoneyForScenario(
                                            offseason.capSheet.capSpaceDollars,
                                            scenarioId,
                                          )}
                                        </dd>
                                      </div>
                                      <div>
                                        <dt>1st apron line</dt>
                                        <dd>{moneyOf(capPresentation.lines.firstApronDollars)}</dd>
                                      </div>
                                      <div>
                                        <dt>{contractTypeLabel(bidTool)} max</dt>
                                        <dd>
                                          {selectedTool !== null
                                            ? formatMoneyForScenario(
                                                selectedTool.maxSalaryDollars,
                                                scenarioId,
                                              )
                                            : '—'}
                                        </dd>
                                      </div>
                                      <div>
                                        <dt>Your bid</dt>
                                        <dd>
                                          {activeFa.userOffer !== null
                                            ? `${formatMoneyForScenario(activeFa.userOffer.firstYearSalaryDollars, scenarioId)}/yr · ${String(activeFa.userOffer.years)}yr`
                                            : 'No bid yet'}
                                        </dd>
                                      </div>
                                    </dl>
                                    <p class="m-0 text-xs text-[var(--hs-muted)]">
                                      {capTierLabel(offseason.capSheet.tier)} · all figures in
                                      {displayDollarYearLabelForRun(run)} dollars.
                                    </p>
                                  </section>
                                </div>
                              </Panel>
                            {/key}
                          {:else}
                            {#if visibleFreeAgents.length}
                              <EmptyState
                                surface="none"
                                title="Select a free agent"
                                message="Choose a player to preview interest and submit a bid."
                              />
                            {:else if faSearch.trim() || faWaveFilter === 'current'}
                              <EmptyState
                                surface="none"
                                title={faSearch.trim()
                                  ? 'No matching free agents'
                                  : 'No unsigned players in this wave'}
                                retryLabel="Show all free agents"
                                retry={() => {
                                  faSearch = '';
                                  faWaveFilter = 'all';
                                  activeFaId = null;
                                }}
                              />
                            {:else}
                              <EmptyState
                                surface="none"
                                title="All players signed"
                                message="Resolve the remaining waves to continue."
                              />
                            {/if}
                          {/if}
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
            </section>
          {:else if run.phase === 'progression-and-retirements'}
            <Card as="section" padding="none" class="hs-oc-card hs-phase-bar">
              <SectionHeading
                level={2}
                size="lg"
                eyebrow="League progression"
                title="Run progression"
              />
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
                <TrendingUp size={17} aria-hidden="true" /> Run progression
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
            </Card>
            <FranchiseUniverseProgressionPanel {run} />
          {:else if run.phase === 'next-season-setup'}
            <Card as="section" padding="none" class="hs-oc-card hs-phase-bar">
              <SectionHeading
                level={2}
                size="lg"
                eyebrow="Roll the calendar"
                title="Start next season"
              />
              <Button
                tone="primary"
                class="hs-phase-cta"
                disabled={controller.busy}
                loading={controller.busy}
                onclick={() =>
                  void controller.dispatch(
                    { type: 'advance-hot-seat-next-season' },
                    {
                      busyLabel: 'Rolling to next season…',
                    },
                  )}
              >
                <CalendarDays size={16} aria-hidden="true" />
                Start next season
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
            </Card>
            <FranchiseUniverseProgressionPanel {run} />
          {:else}
            <Panel as="section" padding="roomy" class="hs-glass grid gap-3">
              <SectionHeading
                level={2}
                size="md"
                eyebrow="Postseason runway"
                title="Season transition opens after the regular season"
              >
                <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
                  Finish the {phaseLabel(run.phase).toLowerCase()} and the lottery, draft, free agency,
                  and progression steps run through this workspace.
                </p>
              </SectionHeading>
              <ol class="grid list-none gap-0 p-0 sm:grid-cols-2">
                {#each transitionSteps as step, index (step.id)}
                  <li
                    class="flex items-center gap-2 border-t border-[var(--hs-line-soft)] py-2 first:border-t-0 sm:[&:nth-child(2)]:border-t-0"
                  >
                    <span class="hs-mono-num text-xs font-bold text-[var(--hs-rim-text)]">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span class="text-xs font-semibold">{step.label}</span>
                  </li>
                {/each}
              </ol>
            </Panel>
          {/if}
        </div>
      {:else}
        <FranchiseUniverseFrontOfficeAssets {run} />
      {/if}
    </div>
  {/key}
</div>

<style>
  /* Free-agency negotiation room: day ticker, team-tinted dossier, pitch meters. */
  .fa-day-strip {
    /* Reserve two chip rows so signings appearing in the ticker don't grow
       the strip and shove the market list below it. */
    min-height: 4.25rem;
    align-content: center;
    border-top: 1px solid var(--hs-line-soft);
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .fa-signing-chip {
    gap: 0.35rem;
    max-width: 100%;
    border: 1px solid var(--hs-line-soft);
    background: rgb(243 241 235 / 0.04);
    padding: 0.14rem 0.55rem;
    font-family: var(--hs-font-body);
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

  /* Dossier body: pitch meters beside contract terms on wide cards instead
     of full-width strips (meter bars and form fields stretched across the
     whole card). Stacks back to one column when narrow or without a pitch. */
  .fa-dossier-cols {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }
  .fa-dossier-main {
    display: grid;
    align-content: start;
    gap: 1.3rem;
    min-width: 0;
  }
  /* Dossier type scale lives on Panel variant="dossier" (--ui-label-font-size,
     --ui-type-scale); notes carry their size in markup. */
  :global(.fa-dossier-panel .fa-meet-btn) {
    min-height: 2.6rem;
    font-size: 0.95rem;
  }
  .fa-cap-room {
    display: grid;
    align-content: start;
    gap: 0.55rem;
    min-width: 0;
    padding-top: 0.8rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .fa-cap-rows > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
    padding-bottom: 0.5rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .fa-cap-rows dt {
    color: var(--hs-muted);
    font-size: 0.82rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .fa-cap-rows dd {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 1.05rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  @media (min-width: 900px) {
    .fa-dossier-cols:has(> .fa-pitch) {
      grid-template-columns: minmax(16rem, 21rem) minmax(20rem, 32rem);
      gap: 1.25rem;
    }
    .fa-dossier-cols .fa-cap-room {
      grid-column: 1 / -1;
      padding-top: 0.9rem;
      border-top: 1px solid var(--hs-line-soft);
    }
    .fa-dossier-cols .fa-cap-rows {
      grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
      gap: 0.3rem 1.5rem;
    }
    .fa-dossier-cols .fa-pitch {
      align-self: start;
      padding-top: 0;
      padding-right: 1.25rem;
      border-top: 0;
      border-right: 1px solid var(--hs-line-soft);
    }
    .fa-dossier-cols .fa-pitch-row {
      grid-template-columns: 8rem minmax(0, 1fr) 2.2rem;
    }
  }
  @media (min-width: 1200px) {
    .fa-dossier-cols:has(> .fa-pitch) {
      grid-template-columns: minmax(15rem, 19rem) minmax(20rem, 30rem) minmax(13rem, 16rem);
    }
    .fa-dossier-cols .fa-cap-room {
      grid-column: auto;
      padding-top: 0;
      border-top: 0;
      padding-left: 1.25rem;
      border-left: 1px solid var(--hs-line-soft);
    }
    .fa-dossier-cols .fa-cap-rows {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  /* Fill the card: the dossier stretches to the free-agent list's height and
     each column distributes its content (pitch meters spread out, contract
     actions anchor low, cap rows spread) instead of clustering at the top
     with void underneath. */
  @media (min-width: 900px) {
    .fa-dossier-cols {
      flex: 1;
      min-height: 0;
      grid-template-rows: minmax(0, 1fr) auto;
    }
    .fa-dossier-cols .fa-pitch {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    .fa-dossier-cols .fa-pitch-rows {
      flex: 1;
      align-content: space-between;
    }
    .fa-dossier-main {
      height: 100%;
      align-content: space-between;
    }
    .fa-dossier-cols .fa-cap-room {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    .fa-dossier-cols .fa-cap-rows {
      flex: 1;
      align-content: space-between;
    }
  }
  @media (min-width: 1200px) {
    .fa-dossier-cols {
      grid-template-rows: minmax(0, 1fr);
    }
  }

  /* Professional control finish inside the dossier: defined borders with
     inset highlights, a custom select chevron, gold focus ring, and
     small-caps labels — instead of flat black boxes. */
  :global(.fa-dossier-panel .ui-label),
  :global(.hs-oc-card .ui-label) {
    color: color-mix(in oklab, var(--hs-ink) 78%, transparent);
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }
  :global(.fa-dossier-panel .ui-input-wrap),
  :global(.fa-dossier-panel .ui-select),
  :global(.hs-oc-card .ui-input-wrap) {
    border-color: var(--hs-line-strong);
    border-radius: 0.45rem;
    background:
      linear-gradient(180deg, rgb(243 241 235 / 0.05), rgb(243 241 235 / 0.01)),
      rgb(10 13 19 / 0.85);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.07),
      inset 0 -1px 0 rgb(0 0 0 / 0.35),
      0 2px 6px -2px rgb(0 0 0 / 0.5);
  }
  :global(.fa-dossier-panel .ui-select) {
    appearance: none;
    padding-right: 2rem;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23a8b0be' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 0.7rem center;
    background-size: 0.8rem;
    font-weight: 600;
  }
  :global(.fa-dossier-panel .ui-input-wrap:focus-within),
  :global(.fa-dossier-panel .ui-select:focus-visible),
  :global(.hs-oc-card .ui-input-wrap:focus-within) {
    border-color: var(--hs-gold);
    outline: 2px solid color-mix(in oklab, var(--hs-gold) 55%, transparent);
    outline-offset: 1px;
  }
  :global(.fa-dossier-panel .ui-input) {
    font-size: 1.05rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  :global(.fa-dossier-panel .ui-select) {
    font-size: 1rem;
  }
  :global(.fa-dossier-panel input[type='number']::-webkit-outer-spin-button),
  :global(.fa-dossier-panel input[type='number']::-webkit-inner-spin-button) {
    -webkit-appearance: none;
    margin: 0;
  }
  :global(.fa-dossier-panel input[type='number']) {
    -moz-appearance: textfield;
    appearance: textfield;
  }
  .fa-pitch-row {
    display: grid;
    grid-template-columns: 8rem minmax(0, 1fr) 2.2rem;
    align-items: center;
    gap: 0.9rem;
  }

  .fa-pitch-value {
    font-size: 1.1rem;
    font-weight: 800;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  /* Market rows + dossier surface: same rim-lit card language as the
     draft-class showcase and team-option cards. */
  :global(.fa-row) {
    border: 1px solid var(--hs-line-soft);
    background: rgb(10 12 16 / 0.5);
  }
  :global(.fa-row:hover) {
    border-color: var(--hs-line-strong);
  }
  :global(.fa-row[data-active='true']) {
    border-color: var(--hs-gold);
    background: color-mix(in oklab, var(--hs-gold) 9%, rgb(10 12 16 / 0.6));
    box-shadow: inset 3px 0 0 var(--hs-gold);
  }
  .fa-counter {
    border-top: 1px solid var(--hs-rim-border);
    padding-top: 0.75rem;
  }
  .fa-preview {
    border-top: 1px solid var(--hs-line-soft);
    padding-top: 0.75rem;
  }
  :global(.fa-meet-btn) {
    min-height: 2.4rem;
    padding-inline: 0.95rem;
    font-weight: 700;
  }
  .fa-agent-note {
    border-left: 3px solid var(--hs-rim);
    padding-left: 0.65rem;
    color: var(--hs-muted);
    font-style: italic;
    line-height: 1.5;
  }
  .fa-no-trade {
    min-height: 3rem;
    padding: 0.55rem 0.85rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.4rem;
    background: rgb(10 12 16 / 0.5);
    font-size: 0.95rem;
  }
  .fa-bid-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: 0.6rem;
  }
  :global(.fa-preview-btn) {
    min-height: 3.25rem;
    padding-inline: 1.3rem;
    font-size: 0.95rem;
    font-weight: 700;
  }
  :global(.fa-submit-btn) {
    flex: 1 1 12rem;
    min-height: 3.25rem;
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.28),
      0 12px 26px -12px color-mix(in oklab, var(--hs-rim) 75%, transparent);
  }
  :global(.fa-dossier-panel .fa-withdraw-btn) {
    min-height: 3rem;
    padding-inline: 1rem;
    color: var(--hs-bad);
    font-weight: 700;
  }
  :global(.fa-dossier-panel .fa-withdraw-btn:hover:not(:disabled)) {
    background: color-mix(in oklab, var(--hs-bad) 12%, transparent);
  }
  :global(.fa-snt-submit) {
    width: 100%;
    min-height: 2.9rem;
    font-weight: 800;
  }
  .fa-day-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.55rem;
    margin-left: auto;
  }
  :global(.fa-day-advance) {
    min-height: 2.75rem;
    padding-inline: 1.15rem;
    font-weight: 800;
  }
  :global(.fa-day-resolve) {
    min-height: 2.75rem;
    padding-inline: 1rem;
    font-weight: 700;
  }
  :global(.fa-day-auto) {
    min-height: 2.75rem;
    padding-inline: 0.85rem;
    font-weight: 600;
  }

  .fa-rfa-note {
    border-left: 3px solid var(--hs-gold);
    background: rgb(230 179 75 / 0.08);
    padding: 0.6rem 0.8rem;
    color: var(--hs-ink);
    line-height: 1.5;
  }

  .fa-snt {
    border-top: 1px solid var(--hs-line-soft);
    padding-top: 0.55rem;
  }

  .fa-snt > summary {
    display: flex;
    align-items: center;
    min-height: 2.75rem;
    cursor: pointer;
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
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
    width: 1.2rem;
    height: 1.2rem;
    flex: none;
    accent-color: var(--hs-gold);
  }

  @media (max-width: 440px) {
    .fa-pitch-row {
      grid-template-columns: 6.75rem minmax(0, 1fr) 1.8rem;
      gap: 0.35rem;
    }
  }
  /* Option/extension cards — wide auto-fit card grid so a full offseason
     desk reads in a row or two instead of a long scroll of hairline rows.
     Anatomy mirrors the draft-class showcase cards: kicker + hero number
     (or patience badge + OVR ring) top row, portrait well beside an
     oversized name stack, hairline foot with the actions. */
  :global(.hs-oc-grid) {
    width: 100%;
    max-width: 70rem;
    margin-inline: auto;
  }
  /* Card surface follows the draft-class showcase cards: rim-lit dark
     gradient, inset top highlight, gold hover border. */
  :global(.hs-oc-card) {
    --ui-card-line: var(--hs-line);
    --ui-card-radius: 0.56rem;
    --ui-card-bg:
      radial-gradient(
        72% 72% at 100% 0%,
        color-mix(in oklab, var(--hs-rim) 14%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    --ui-card-shadow: inset 0 1px 0 rgb(255 255 255 / 0.055), 0 18px 38px -30px rgb(0 0 0 / 0.94);
    /* The dossier renders as a Panel on the same surface tokens. */
    --ui-panel-bg: var(--ui-card-bg);
    --ui-panel-line: var(--ui-card-line);
    --ui-panel-radius: var(--ui-card-radius);
    --ui-panel-shadow: var(--ui-card-shadow);
    --ui-card-body-gap: 0.65rem;
    --ui-card-footer-line: var(--hs-line-soft);
    --ui-card-footer-pad-top: 0.65rem;
    --ui-card-footer-gap: 0;
    position: relative;
    overflow: hidden;
    transition:
      border-color 160ms ease,
      transform 160ms ease;
  }
  :global(.hs-oc-card:hover) {
    border-color: color-mix(in oklab, var(--hs-gold) 42%, var(--hs-line));
  }
  /* Card padding lives here; the dossier Panel takes tokenized padding. */
  :global(.hs-oc-card:not([data-variant='dossier'])) {
    padding: 0.8rem 0.85rem 0.85rem;
  }
  .hs-oc-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    min-width: 0;
  }
  .hs-oc-top-right {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }
  .hs-oc-kicker {
    color: var(--hs-gold-bright);
    letter-spacing: 0.14em;
  }
  .hs-oc-amount {
    color: var(--hs-gold-bright);
    font-size: 1.5rem;
    line-height: 0.9;
  }
  .hs-oc-body {
    display: grid;
    grid-template-columns: 7rem minmax(0, 1fr);
    align-items: stretch;
    gap: 0.75rem;
    flex: 1 1 auto;
    min-height: 0;
  }
  .hs-oc-portrait {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    min-height: 8.2rem;
    overflow: hidden;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.34rem;
    background:
      radial-gradient(
        84% 74% at 50% 100%,
        color-mix(in oklab, var(--hs-rim) 30%, #131923) 0%,
        transparent 78%
      ),
      #0c1017;
  }
  .hs-oc-portrait :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }
  .hs-oc-id {
    display: grid;
    align-content: start;
    gap: 0.16rem;
    min-width: 0;
  }
  .hs-oc-id strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.5rem, 2.1vw, 1.95rem);
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 0.9;
    text-transform: uppercase;
    text-wrap: balance;
  }
  .hs-oc-meta {
    color: var(--hs-gold-bright);
    letter-spacing: 0.035em;
    line-height: 1.3;
  }
  .hs-oc-sub {
    margin: 0.1rem 0 0;
    line-height: 1.45;
  }
  .hs-oc-foot {
    display: grid;
    gap: 0.55rem;
    width: 100%;
  }
  .hs-oc-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.6rem;
  }
  :global(.hs-oc-action-btn) {
    min-height: 2.9rem;
    font-weight: 800;
  }
  /* Decided-option stamp occupies the same foot height as the buttons it
     replaced, so deciding a card doesn't change any layout. */
  .hs-oc-decided {
    justify-content: center;
    gap: 0.45rem;
    min-height: 2.9rem;
    padding: 0.4rem 0.7rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.4rem;
    background: rgb(243 241 235 / 0.04);
    letter-spacing: 0.04em;
  }
  .hs-oc-decided[data-exercise='true'] {
    border-color: color-mix(in oklab, var(--hs-good) 55%, transparent);
    background: color-mix(in oklab, var(--hs-good) 10%, transparent);
    color: var(--hs-good);
  }
  .hs-oc-decided[data-exercise='false'] {
    border-color: color-mix(in oklab, var(--hs-bad) 45%, transparent);
    background: color-mix(in oklab, var(--hs-bad) 8%, transparent);
    color: var(--hs-bad);
  }
  :global(.hs-oc-card[data-decided='true']) .hs-oc-portrait {
    filter: saturate(0.55);
  }
  .hs-ext-fields {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 6.5rem;
    align-items: end;
    gap: 0.6rem;
  }
  :global(.hs-oc-offer-btn) {
    width: 100%;
    min-height: 2.9rem;
    font-weight: 800;
  }
  .hs-ext-result {
    /* Keep just the offer button's height reserved; the rest of the form's
       height was visible blank space under the result text. Anything below
       the card is the sticky progress bar, so the shrink shifts nothing. */
    min-height: 2.9rem;
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.9rem;
    line-height: 1.55;
  }
  /* Sticky progress bar: the Open Free Agency action stays pinned to the
     bottom of the scroll area so advancing never requires scrolling past
     the whole desk first. */
  .hs-oc-progress {
    position: sticky;
    bottom: 0.75rem;
    z-index: 6;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    margin-inline: 0.5rem;
    padding: 0.8rem 0.9rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.5rem;
    background: color-mix(in oklab, #0b0e14 88%, transparent);
    box-shadow: 0 -14px 36px -18px rgb(0 0 0 / 0.85);
    backdrop-filter: blur(10px);
  }
  :global(.hs-oc-progress-btn) {
    min-height: 3rem;
    padding-inline: 1.5rem;
    font-size: 1rem;
    font-weight: 800;
  }
  @media (max-width: 640px) {
    :global(.hs-oc-card:not([data-variant='dossier'])) {
      padding: 0.75rem;
    }
    .hs-oc-body {
      grid-template-columns: 5.5rem minmax(0, 1fr);
    }
    .hs-oc-portrait {
      min-height: 7rem;
    }
    .hs-oc-id strong {
      font-size: 1.35rem;
    }
    .hs-oc-amount {
      font-size: 1.2rem;
    }
    .hs-oc-progress {
      margin-inline: 0;
    }
    :global(.hs-oc-progress-btn) {
      flex: 1 1 auto;
    }
  }
  /* Phase action bar: heading left, the big commit button right — slimmer
     than the old full panel that held one small button. */
  :global(.hs-phase-bar) {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1rem;
    padding: 1rem 1.1rem;
  }
  :global(.hs-phase-cta) {
    min-height: 3rem;
    padding-inline: 1.4rem;
    font-size: 1rem;
    font-weight: 800;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.28),
      0 12px 26px -12px color-mix(in oklab, var(--hs-rim) 75%, transparent);
  }
  /* Phones: the three office sections as equal thirds, full width, instead
     of a shrink-wrapped segmented pill floating at the left. */
  @media (max-width: 639px) {
    .hs-fo-sections :global(.ui-segmented) {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      width: 100%;
    }
    .hs-fo-sections :global(.ui-segmented button) {
      min-height: 3rem;
      padding-inline: 0.4rem;
      font-size: 0.82rem;
      line-height: 1.15;
    }
  }
</style>
