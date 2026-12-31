<script lang="ts">
  import type {
    FranchiseId,
    OffseasonContractOption,
    OffseasonContractType,
    PlayerId,
    UniverseOffseasonFreeAgentView,
    UniverseOffseasonOfferResult,
    UniverseOffseasonOptionPrompt,
    UniverseRoleExpectation,
    UniverseState,
  } from '@hoop-rush/data-contracts';
  import {
    ArrowLeftRight,
    ArrowRight,
    CalendarDays,
    CheckCircle2,
    FastForward,
    Gavel,
    Handshake,
    Lock,
    SlidersHorizontal,
    Sparkles,
    XCircle,
  } from '@lucide/svelte';
  import { Dialog } from 'bits-ui';
  import { developmentStaffScoreForTeam, universeAutomationSettingsOf } from '@hoop-rush/engine';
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
  import Select from '#lib/components/ui/Select.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { formatMillions } from '#lib/format.js';
  import { formatPositions } from '#lib/player-positions.js';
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
    motivationLabel,
    negotiationStatusLabel,
    optionTypeLabel,
    PITCH_DIMENSIONS,
    patienceBandLabel,
    roleExpectationLabel,
    teamColorsOf,
    teamIdentityOf,
    userRosterOf,
    userTeamOf,
    waveLabel,
  } from './universe-presentation.js';
  import { ownerAbbrOf } from './universe-presentation-teams.ts';
  import { salaryFromMillions } from './universe-presentation-money.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId);
  const teamById = $derived(new Map(run.teams.map((entry) => [entry.teamId, entry])));
  const roster = $derived(userRosterOf(run));
  const rosterById = $derived(new Map(roster.map((player) => [player.playerId as string, player])));
  const userAssets = $derived(
    run.draftAssets.filter((asset) => asset.ownerTeamId === run.userTeamId).sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );
  const capPresentation = $derived(capPresentationForState(run, controller.capSummary));

  function moneyOf(simulationDollars: number | null | undefined): string {
    return simulationDollars === null || simulationDollars === undefined ? '—' : formatMoneyForScenario(simulationDollars, scenarioId);
  }

  function money(simulationDollars: number): string {
    return formatMoneyForScenario(simulationDollars, scenarioId);
  }

  function originTeamOf(asset: (typeof userAssets)[number]) {
    const clubId = asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId;
    return teamById.get(clubId) ?? null;
  }

  function rosterPlayerOf(playerId: string) {
    return rosterById.get(playerId);
  }

  function optionAgeOf(playerId: string): number | null {
    return rosterPlayerOf(playerId)?.age ?? null;
  }

  function optionPositionsOf(playerId: string): string {
    const player = rosterPlayerOf(playerId);
    return player === undefined ? '' : formatPositions(player.positions.playable);
  }

  function optionOverallOf(playerId: string): number | null {
    const player = rosterPlayerOf(playerId);
    if (player === undefined) return null;
    return Math.round(player.summaryRatings.overallRating);
  }

  function extensionPositionsOf(playerId: string): string {
    const player = rosterPlayerOf(playerId);
    return player === undefined ? '' : formatPositions(player.positions.playable);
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
    return items;
  });
  const offseasonLoading = $derived(controller.queryLoading['offseasonBoard'] === true);
  const offseasonError = $derived(controller.queryErrors['offseasonBoard'] ?? null);

  let extSalaryDraft = $state<Record<string, string>>({});
  let extYearsDraft = $state<Record<string, string>>({});

  // Decided team options stay on the desk as a compact settled row until the
  // board drops them, so the screen never jumps under the cursor. Keyed by run
  // + season so next year's desk starts clean.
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
    const pendingIds = new Set<string>(pending.map((opt) => opt.playerId));
    const decided = Object.values(decidedOptions)
      .filter((entry) => entry.deskKey === deskKey && !pendingIds.has(entry.opt.playerId))
      .map((entry) => ({ opt: entry.opt, exercise: entry.exercise as boolean | null }));
    return [...pending.map((opt) => ({ opt: opt as OptionPromptLike, exercise: null as boolean | null })), ...decided];
  });
  const activeOptions = $derived(visibleOptions.filter((entry) => entry.exercise === null));
  const settledOptions = $derived.by(() =>
    visibleOptions.filter((entry) => entry.exercise !== null).map((entry) => ({ opt: entry.opt, exercise: entry.exercise === true })),
  );
  const activeExtensions = $derived((offseason?.extensionCandidates ?? []).filter((cand) => !cand.offered));
  const settledExtensions = $derived((offseason?.extensionCandidates ?? []).filter((cand) => cand.offered));
  const activeDecisionCount = $derived(activeOptions.length + activeExtensions.length);
  const totalDecisions = $derived(visibleOptions.length + (offseason?.extensionCandidates.length ?? 0));
  const settledCount = $derived(settledOptions.length + settledExtensions.length);
  const decisionPct = $derived(totalDecisions > 0 ? Math.round((settledCount / totalDecisions) * 100) : 100);
  const noDecisionsAtAll = $derived(totalDecisions === 0);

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
  let sntOpen = $state(false);
  let sntSalaryM = $state('10.0');
  let sntYears = $state('3');
  let sntOutPlayerIds = $state<string[]>([]);
  let sntOutAssetIds = $state<string[]>([]);
  let offerPreview = $state.raw<UniverseOffseasonOfferResult | null>(null);
  let previewError = $state<string | null>(null);
  let previewBusy = $state(false);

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
    activeFaId === null ? (visibleFreeAgents[0] ?? null) : (visibleFreeAgents.find((fa) => fa.playerId === activeFaId) ?? null),
  );

  const waveOpen = $derived(activeFa !== null && activeFa.wave === offseason?.currentWave);

  // The development staff is part of the pitch the engine already prices;
  // name it in the room when it is a real selling point (or a real worry).
  const userDevelopmentStaff = $derived(
    run.franchiseSystems?.staff?.teams.find((entry) => entry.teamId === run.userTeamId)?.staff['development-coach'] ?? null,
  );
  const userDevelopmentStaffScore = $derived(developmentStaffScoreForTeam(run, run.userTeamId));
  const developmentStaffNote = $derived.by(() => {
    if (userDevelopmentStaff === null || userDevelopmentStaffScore >= 62) {
      return userDevelopmentStaff === null
        ? null
        : `His camp likes your development staff (${userDevelopmentStaff.displayName}) — it is already in the development score.`;
    }
    if (userDevelopmentStaffScore <= 38) {
      return `His camp has questions about your development staff (${userDevelopmentStaff.displayName}) — it drags the development score.`;
    }
    return null;
  });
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
  const selectedTool = $derived(offseason?.capSheet.tools.find((tool) => tool.tool === bidTool) ?? null);
  const bidYearOptions = $derived.by(() => {
    // Reads the tool's own max length so a future Bird-rights extension
    // (cap agent) widens the form without another UI change.
    const maxYears = Math.min(selectedTool?.maxYears ?? 4, 5);
    return Array.from({ length: Math.max(1, maxYears) }, (_, index) => index + 1);
  });
  const incumbentColors = $derived(
    activeFa === null ? { primary: '#4c7ea8', secondary: '#737b8a' } : teamColorsOf(activeFa.incumbentTeamId),
  );
  const incumbentTeam = $derived(activeFa === null ? null : (teamById.get(activeFa.incumbentTeamId as FranchiseId) ?? null));
  const sntOutgoingSalarySim = $derived(
    roster.filter((player) => sntOutPlayerIds.includes(player.playerId)).reduce((sum, player) => sum + player.contract.salaryDollars, 0),
  );
  // SNT preview starts from the same engine payroll (incl. dead money) the cap
  // sheet shows, so the preview and the headline never disagree.
  const userPayrollSimNow = $derived(capPresentation.payrollDollars);

  function toggleSntPlayer(playerId: string): void {
    sntOutPlayerIds = sntOutPlayerIds.includes(playerId) ? sntOutPlayerIds.filter((id) => id !== playerId) : [...sntOutPlayerIds, playerId];
  }

  function toggleSntAsset(assetId: string): void {
    sntOutAssetIds = sntOutAssetIds.includes(assetId) ? sntOutAssetIds.filter((id) => id !== assetId) : [...sntOutAssetIds, assetId];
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
    const ok = await controller.dispatch(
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
                ? { minutes: Math.max(0, Math.min(48, Math.round(minutesRaw))) }
                : {}),
            }),
      },
      { busyLabel: `Proposing sign-and-trade for ${activeFa.displayName}…` },
    );
    if (ok) sntOpen = false;
  }

  function selectFreeAgent(fa: UniverseOffseasonFreeAgentView): void {
    activeFaId = fa.playerId;
    sntOpen = false;
    offerPreview = null;
    previewError = null;
    const preferredTool =
      availableTools.find((tool) => tool.tool === 'bird-rights' && fa.birdRights && fa.incumbentTeamId === run.userTeamId) ??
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
      bidSalaryM = displayMillionsInputOf(Number.isFinite(clampedM) ? clampedM : 0.5, scenarioId);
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
    sntSalaryM = displayMillionsInputOf(fa.expectedSalaryDollars, scenarioId, { minimumM: 0.5 });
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
      ...(Number.isFinite(raiseRaw) && bidRaisePct !== '' ? { raisePercent: Math.max(0, Math.min(8, raiseRaw)) } : {}),
      ...(bidNoTrade ? { noTradeClause: true } : {}),
      ...(promiseRole === 'none'
        ? {}
        : {
            role: promiseRole,
            ...(Number.isFinite(minutesRaw) && promiseMinutes !== '' ? { minutes: Math.max(0, Math.min(48, Math.round(minutesRaw))) } : {}),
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
      { type: 'submit-hot-seat-free-agent-bid', playerId: activeFa.playerId, ...input },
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
      { type: 'offer-hot-seat-extension', playerId, salaryDollars: simDollars, yearsRemaining: years },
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

  type PitchKey = 'money' | 'role' | 'contender' | 'loyalty' | 'development' | 'city';
  const FOCUS_BY_MOTIVATION: Record<UniverseOffseasonFreeAgentView['motivation'], { readonly key: PitchKey; readonly label: string }> = {
    'bag-chaser': { key: 'money', label: 'Money' },
    'spotlight-seeker': { key: 'role', label: 'Role' },
    'ring-chaser': { key: 'contender', label: 'Contender' },
    loyalist: { key: 'loyalty', label: 'Loyalty' },
  };

  function focusFor(fa: UniverseOffseasonFreeAgentView): { readonly key: PitchKey; readonly label: string; readonly score: number } {
    const focus = FOCUS_BY_MOTIVATION[fa.motivation] ?? { key: 'money' as const, label: 'Money' };
    const pitch = fa.pitch;
    return { key: focus.key, label: focus.label, score: pitch === undefined ? 0 : pitch[focus.key] };
  }

  function toneForScore(score: number): 'good' | 'mid' | 'low' {
    if (score >= 65) return 'good';
    if (score >= 40) return 'mid';
    return 'low';
  }

  const deskTitle = $derived.by(() => {
    if (offseason === null) return 'Offseason desk';
    if (offseason.completed || offseason.stage === 'completed') return 'Offseason complete';
    if (offseason.stage === 'options-and-extensions') return 'Contract decisions';
    return 'Free agency';
  });

  const deskSubtitle = $derived.by(() => {
    if (offseason === null) return 'Open the desk to make your contract calls and work the free-agent market.';
    if (offseason.completed || offseason.stage === 'completed')
      return 'Free agency is wrapped. Head to Progression to run growth and retirements.';
    if (offseason.stage === 'options-and-extensions') {
      return 'Settle every team option to open free agency. Early extensions are optional — and the market below is open for scouting.';
    }
    const wave = waveLabel(offseason.currentWave);
    const day = offseason.freeAgencyDay ?? 0;
    return `${wave} · Market day ${day}. Pitch your plan, build the offer, and let the agent react before the wave settles.`;
  });

  const pendingOptionReason = $derived.by(() => {
    if (offseason === null || offseason.stage !== 'options-and-extensions') return null;
    const count = offseason.pendingOptions.length;
    if (count === 0) return null;
    return `${count} team option${count === 1 ? '' : 's'} left to decide`;
  });
</script>

<div class="hs-od-wrap">
  <section class="hs-od hs-glass hs-glass-rim" aria-label="Options, extensions and free agency">
    <header class="hs-od-head">
      <div class="hs-od-head-copy">
        <p class="hs-od-eyebrow">
          <span class="hs-od-eyebrow-dot" aria-hidden="true"></span>
          {run.seasonKey} · {team.abbreviation} · Offseason
        </p>
        <h2 class="hs-od-title">{deskTitle}</h2>
        <p class="hs-od-sub">{deskSubtitle}</p>
        {#if staffDuties.length > 0 && offseason !== null && !offseason.completed}
          <p class="hs-od-staff">Staff handles {staffDuties.join(' · ')}. Auto-advance pauses for manual decisions.</p>
        {/if}
      </div>

      <div class="hs-od-head-side">
        {#if offseason !== null && !offseason.completed && offseason.stage !== 'completed'}
          <div class="hs-od-actions">
            <Button tone="secondary" disabled={controller.busy} onclick={() => controller.setSettingsOpen(true)}>
              <SlidersHorizontal size={15} aria-hidden="true" />
              Game settings
            </Button>
            {#if offseason.stage !== 'free-agency'}
              <Button
                tone="ghost"
                title="Hand the rest of the offseason to staff"
                disabled={controller.busy}
                onclick={() =>
                  void controller.dispatch({ type: 'advance-hot-seat-offseason' }, { busyLabel: 'Auto-completing offseason…' })}
              >
                <FastForward size={15} aria-hidden="true" />
                Auto-complete
              </Button>
              <Button
                tone="primary"
                class="hs-od-primary"
                disabled={controller.busy || offseason.pendingOptions.length > 0}
                aria-describedby={offseason.pendingOptions.length > 0 ? 'hs-od-gate' : undefined}
                title={offseason.pendingOptions.length > 0
                  ? `Decide ${offseason.pendingOptions.length} team option${offseason.pendingOptions.length === 1 ? '' : 's'} first`
                  : 'Open free agency'}
                onclick={() => void controller.dispatch({ type: 'advance-hot-seat-offseason-step' }, { busyLabel: 'Opening Free Agency…' })}
              >
                Open free agency <ArrowRight size={16} aria-hidden="true" />
              </Button>
            {:else}
              <Button
                tone="ghost"
                title="Hand the remaining free-agency waves to staff"
                disabled={controller.busy}
                onclick={() =>
                  void controller.dispatch({ type: 'advance-hot-seat-offseason' }, { busyLabel: 'Auto-resolving remaining offseason…' })}
              >
                <FastForward size={15} aria-hidden="true" />
                Auto-resolve
              </Button>
              <Button
                tone="secondary"
                disabled={controller.busy}
                onclick={() =>
                  void controller.dispatch({ type: 'advance-hot-seat-offseason-step' }, { busyLabel: 'Resolving free agency wave…' })}
              >
                Resolve {waveLabel(offseason.currentWave)}
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
              <Button
                tone="primary"
                class="hs-od-primary"
                disabled={controller.busy}
                onclick={() =>
                  void controller.dispatch({ type: 'advance-hot-seat-free-agency-day' }, { busyLabel: 'Advancing market day…' })}
              >
                <CalendarDays size={16} aria-hidden="true" />
                Advance to day {Number(offseason.freeAgencyDay ?? 0) + 1}
              </Button>
            {/if}
          </div>
          {#if pendingOptionReason !== null}
            <p id="hs-od-gate" class="hs-od-head-note" data-tone="blocked">
              {pendingOptionReason} before free agency opens
            </p>
          {/if}
        {/if}
      </div>
    </header>

    {#if offseasonLoading && offseason === null}
      <div class="hs-od-state">
        <LoadingState variant="skeleton" lines={5} title="Loading offseason desk" />
      </div>
    {:else if offseasonError !== null}
      <Alert tone="danger" title="Offseason desk failed to load">
        {offseasonError}
        {#snippet actions()}
          <Button size="sm" tone="secondary" onclick={() => void controller.ensureOffseasonBoard(true)}>Retry</Button>
        {/snippet}
      </Alert>
    {:else if offseason === null}
      <div class="hs-od-start">
        <p class="hs-od-start-copy">
          Open the offseason desk to decide team options, pitch early extensions, and work the free-agent market across three waves.
        </p>
        <Button
          tone="primary"
          class="hs-od-primary"
          disabled={controller.busy}
          onclick={() => void controller.dispatch({ type: 'start-hot-seat-offseason' }, { busyLabel: 'Opening offseason desk…' })}
        >
          Start offseason <ArrowRight size={16} aria-hidden="true" />
        </Button>
      </div>
    {:else}
      <div class="hs-od-cap">
        <div class="hs-od-stat">
          <span>Payroll</span>
          <strong>{money(offseason.capSheet.payrollDollars)}</strong>
        </div>
        <div class="hs-od-stat" data-tone={capTierTone(offseason.capSheet.tier)}>
          <span>Cap space</span>
          <strong>{money(offseason.capSheet.capSpaceDollars)}</strong>
        </div>
        <div class="hs-od-capbar">
          <CapBar
            payrollDollars={displayDollarsOf(offseason.capSheet.payrollDollars, scenarioId)}
            hardLimitDollars={capPresentation.lines.secondApronDisplay}
            capLineDollars={capPresentation.lines.capLineDisplay}
            firstApronDollars={capPresentation.lines.firstApronDisplay}
            ariaLabel="Offseason payroll"
            size="md"
          />
          <div class="hs-od-caplabels" aria-hidden="true">
            <span>$0</span>
            <span>Cap {formatMillions(capPresentation.lines.capLineDisplay)}</span>
            <span class="hs-od-caplabel-mid">1st {formatMillions(capPresentation.lines.firstApronDisplay)}</span>
            <span class="hs-od-caplabel-mid">2nd {formatMillions(capPresentation.lines.secondApronDisplay)}</span>
          </div>
        </div>
        <div class="hs-od-cap-side">
          <Badge tone={capTierTone(offseason.capSheet.tier)}>
            {capTierLabel(offseason.capSheet.tier)}
          </Badge>
          <span class="hs-od-cap-year">{displayDollarYearLabelForRun(run)} dollars</span>
        </div>
      </div>

      <div class="hs-od-tools" aria-label="Contract tools">
        {#each offseason.capSheet.tools as tool (tool.tool)}
          <span class="hs-od-tool-item" data-available={tool.available ? 'true' : 'false'} title={tool.reason}>
            {contractTypeLabel(tool.tool)}
            {#if tool.available}
              <strong>{money(tool.maxSalaryDollars)}</strong>
            {:else}
              <span>· unavailable</span>
            {/if}
          </span>
        {/each}
      </div>

      {#if offseason.stage === 'completed' || offseason.completed}
        <div class="hs-od-complete">
          <CheckCircle2 size={20} aria-hidden="true" />
          <div>
            <p class="hs-od-complete-title">Free agency is complete</p>
            <p class="hs-od-complete-copy">Head to Progression to process growth, aging, and retirements.</p>
          </div>
        </div>
      {:else}
        {#if offseason.stage === 'options-and-extensions'}
          <section class="hs-od-decisions" aria-labelledby="hs-od-decisions-title">
            <div class="hs-od-sec-head">
              <div class="hs-od-sec-copy">
                <p class="hs-od-sec-kicker">This summer's calls</p>
                <h3 class="hs-od-sec-title" id="hs-od-decisions-title">Contract decisions</h3>
              </div>
              <div class="hs-od-progress-wrap">
                <span class="hs-od-progress-label">{settledCount} of {totalDecisions} settled</span>
                <div
                  class="hs-od-progress"
                  role="progressbar"
                  aria-label="Contract decisions settled"
                  aria-valuemin="0"
                  aria-valuemax={totalDecisions}
                  aria-valuenow={settledCount}
                >
                  <i style:width={`${decisionPct}%`}></i>
                </div>
              </div>
            </div>

            {#if activeDecisionCount > 0}
              <div class="hs-od-cards">
                {#each activeOptions as entry (entry.opt.playerId)}
                  {@const opt = entry.opt}
                  {@const age = optionAgeOf(opt.playerId)}
                  {@const positions = optionPositionsOf(opt.playerId)}
                  {@const overall = optionOverallOf(opt.playerId)}
                  <article
                    class="hs-od-card"
                    data-kind="option"
                    data-solo={activeDecisionCount === 1 ? 'true' : undefined}
                    data-player={opt.playerId}
                  >
                    <div class="hs-od-card-top">
                      <span class="hs-od-card-kicker">{optionTypeLabel(opt.optionType)}</span>
                    </div>
                    <div class="hs-od-card-main">
                      <span class="hs-od-well" aria-hidden="true">
                        <PlayerPortrait playerId={opt.playerId} displayName={opt.displayName} variant="cutout" frame="card" />
                      </span>
                      <div class="hs-od-card-info">
                        <div class="hs-od-id-row">
                          <div class="hs-od-id">
                            <h4 class="hs-od-name">{opt.displayName}</h4>
                            {#if age !== null || positions !== ''}
                              <p class="hs-od-meta">
                                {#if age !== null}Age {age}{/if}{#if age !== null && positions !== ''}
                                  ·
                                {/if}{positions}
                              </p>
                            {/if}
                          </div>
                          {#if overall !== null}
                            <RatingRing {overall} size="md" />
                          {/if}
                        </div>
                        <p class="hs-od-money">
                          <strong>{money(opt.salaryDollars)}</strong>
                          <span>{optionTypeLabel(opt.optionType)} salary</span>
                        </p>
                        <p class="hs-od-read">{opt.recommendation}</p>
                      </div>
                    </div>
                    <footer class="hs-od-card-foot">
                      <Button tone="primary" disabled={controller.busy} onclick={() => void decideOption(opt, true)}>
                        <CheckCircle2 size={17} aria-hidden="true" /> Exercise option
                      </Button>
                      <Button tone="secondary" disabled={controller.busy} onclick={() => void decideOption(opt, false)}>
                        <XCircle size={17} aria-hidden="true" /> Decline
                      </Button>
                    </footer>
                  </article>
                {/each}

                {#each activeExtensions as cand (cand.playerId)}
                  {@const salary = extSalaryOf(cand.playerId, cand.expectedSalaryDollars)}
                  {@const offer = salaryFromMillions(salary, scenarioId)}
                  {@const years = Number(extYearsOf(cand.playerId, cand.offeredYearsRemaining))}
                  {@const validYears = Number.isInteger(years) && years >= 1 && years <= 5}
                  {@const positions = extensionPositionsOf(cand.playerId)}
                  <article
                    class="hs-od-card"
                    data-kind="extension"
                    data-solo={activeDecisionCount === 1 ? 'true' : undefined}
                    data-player={cand.playerId}
                  >
                    <div class="hs-od-card-top">
                      <span class="hs-od-card-kicker">Early extension</span>
                      <span class="hs-od-card-topmeta">
                        <span class="hs-od-mood">
                          <i style:background={moodDotColor(cand.patience)} aria-hidden="true"></i>
                          {patienceBandLabel(cand.band)} · {cand.patience}
                        </span>
                        <RatingRing overall={cand.overall} size="md" />
                      </span>
                    </div>
                    <div class="hs-od-card-main">
                      <span class="hs-od-well" aria-hidden="true">
                        <PlayerPortrait playerId={cand.playerId} displayName={cand.displayName} variant="cutout" frame="card" />
                      </span>
                      <div class="hs-od-card-info">
                        <div class="hs-od-id">
                          <h4 class="hs-od-name">{cand.displayName}</h4>
                          <p class="hs-od-meta">
                            Age {cand.age}{#if positions !== ''}
                              · {positions}{/if} · Earns {money(cand.salaryDollars)}/yr · {cand.yearsRemaining}
                            yr{cand.yearsRemaining === 1 ? '' : 's'} left
                          </p>
                        </div>
                        <p class="hs-od-ask">
                          Ask <strong>{money(cand.expectedSalaryDollars)}</strong> / {cand.offeredYearsRemaining} yrs
                        </p>
                        <div class="hs-od-ext-row">
                          <label class="hs-od-ext-salary">
                            <span class="hs-od-micro">Salary · $M/yr ({displayDollarYearLabelForRun(run)})</span>
                            <span class="hs-od-num-wrap">
                              <span class="hs-od-affix" aria-hidden="true">$</span>
                              <input
                                class="hs-od-num"
                                type="number"
                                inputmode="decimal"
                                min="0.1"
                                step="0.1"
                                value={salary}
                                aria-label={`Extension salary for ${cand.displayName} in millions per year`}
                                oninput={(event) => {
                                  extSalaryDraft = { ...extSalaryDraft, [cand.playerId]: (event.currentTarget as HTMLInputElement).value };
                                }}
                              />
                              <span class="hs-od-affix" aria-hidden="true">M</span>
                            </span>
                          </label>
                          <div class="hs-od-ext-years">
                            <span class="hs-od-micro">Years</span>
                            <div class="hs-od-pills" role="group" aria-label={`Extension length for ${cand.displayName}`}>
                              {#each [1, 2, 3, 4, 5] as yearOption (yearOption)}
                                <button
                                  type="button"
                                  class="hs-od-pill"
                                  aria-pressed={years === yearOption}
                                  onclick={() => {
                                    extYearsDraft = { ...extYearsDraft, [cand.playerId]: String(yearOption) };
                                  }}
                                >
                                  {yearOption}
                                </button>
                              {/each}
                            </div>
                          </div>
                        </div>
                        {#if offer === null}
                          <p class="hs-od-error" role="alert">Enter a salary of at least $0.1M.</p>
                        {:else if !validYears}
                          <p class="hs-od-error" role="alert">Choose 1 to 5 full years.</p>
                        {/if}
                      </div>
                    </div>
                    <footer class="hs-od-card-foot">
                      <Button
                        tone="primary"
                        disabled={controller.busy || offer === null || !validYears}
                        onclick={() => void sendExtension(cand.playerId, offer, years)}
                      >
                        {#if offer !== null && validYears}
                          Offer ${salary}M × {years} yr{years === 1 ? '' : 's'}
                        {:else}
                          Offer extension
                        {/if}
                      </Button>
                    </footer>
                  </article>
                {/each}
              </div>
            {:else}
              <p class="hs-od-allclear">
                <CheckCircle2 size={17} aria-hidden="true" />
                {#if noDecisionsAtAll}
                  No contract decisions this summer — the market is open for scouting.
                {:else}
                  Every decision is settled. Open free agency when you're ready.
                {/if}
              </p>
            {/if}

            {#if settledOptions.length > 0 || settledExtensions.length > 0}
              <div class="hs-od-ledger" aria-label="Settled decisions">
                {#each settledOptions as entry (entry.opt.playerId)}
                  <div class="hs-od-done" data-tone={entry.exercise ? 'good' : 'bad'}>
                    <div class="hs-od-done-copy">
                      <p class="hs-od-done-kicker">Team option · {money(entry.opt.salaryDollars)}</p>
                      <p class="hs-od-done-name">{entry.opt.displayName}</p>
                      <p class="hs-od-done-text">{entry.opt.recommendation}</p>
                    </div>
                    <span class="hs-od-stamp" data-tone={entry.exercise ? 'good' : 'bad'}>
                      {#if entry.exercise}
                        <CheckCircle2 size={15} aria-hidden="true" /> Exercised
                      {:else}
                        <XCircle size={15} aria-hidden="true" /> Declined
                      {/if}
                    </span>
                  </div>
                {/each}
                {#each settledExtensions as cand (cand.playerId)}
                  <div class="hs-od-done" data-tone={cand.accepted ? 'good' : 'bad'}>
                    <div class="hs-od-done-copy">
                      <p class="hs-od-done-kicker">Early extension · Ask {money(cand.expectedSalaryDollars)}</p>
                      <p class="hs-od-done-name">{cand.displayName}</p>
                      <p class="hs-od-done-text">{cand.reason}</p>
                    </div>
                    <span class="hs-od-stamp" data-tone={cand.accepted ? 'good' : 'bad'}>
                      {#if cand.accepted}
                        <CheckCircle2 size={15} aria-hidden="true" /> Accepted
                      {:else}
                        <XCircle size={15} aria-hidden="true" /> Refused
                      {/if}
                    </span>
                  </div>
                {/each}
              </div>
            {/if}
          </section>
        {/if}

        {#if offseason.stage === 'free-agency'}
          <div class="hs-od-pulse" aria-label="Free agency pulse">
            <span class="hs-od-pulse-day">
              <CalendarDays size={15} aria-hidden="true" />
              Market day {offseason.freeAgencyDay ?? 0}
            </span>
            {#if (offseason.waveCandidateCount ?? 0) > 0}
              <span class="hs-od-pulse-count">
                {offseason.waveProcessedCount ?? 0}/{offseason.waveCandidateCount} processed
              </span>
            {/if}
            <div class="hs-od-pulse-feed">
              {#each offseason.recentSignings ?? [] as signing (signing.playerId)}
                <span class="hs-od-signing" style:--signing-color={teamColorsOf(signing.teamId).primary} title={signing.reason}>
                  <i aria-hidden="true"></i>
                  <strong>{signing.displayName}</strong>
                  <span>
                    → {ownerAbbrOf(signing.teamId, teamById.get(signing.teamId as FranchiseId))} · {money(signing.salaryDollars)} · {signing.years}yr{#if signing.kind === 'sign-and-trade'}
                      · S&amp;T
                    {:else if signing.kind === 'rfa-match'}
                      · matched
                    {/if}
                  </span>
                </span>
              {:else}
                <span class="hs-od-pulse-empty">No signings yet — advance a day to open the floodgates.</span>
              {/each}
            </div>
          </div>
        {/if}

        <section class="hs-od-market" aria-labelledby="hs-od-market-title">
          <div class="hs-od-sec-head">
            <div class="hs-od-sec-copy">
              <p class="hs-od-sec-kicker">
                {#if offseason.stage === 'free-agency'}
                  Live market · {waveLabel(offseason.currentWave)}
                {:else}
                  Scout now · bidding opens with free agency
                {/if}
              </p>
              <h3 class="hs-od-sec-title" id="hs-od-market-title">Free-agent market</h3>
            </div>
            {#if offseason.stage === 'free-agency'}
              <span class="hs-od-market-count">{visibleFreeAgents.length} available</span>
            {/if}
          </div>

          {#if offseason.stage !== 'free-agency'}
            <p id="hs-od-wave-reason" class="hs-od-lockband">
              <Lock size={14} aria-hidden="true" />
              Bidding opens when free agency starts. Decide your team options above to open the market — or scout the class now.
            </p>
          {/if}

          <div class="hs-od-market-grid">
            <div class="hs-od-market-side">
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
                countLabel={visibleFreeAgents.length ? String(visibleFreeAgents.length) + ' shown' : null}
              />
              <div class="hs-od-fa-list" aria-label="Free agents">
                {#each visibleFreeAgents as fa (fa.playerId)}
                  {@const focus = focusFor(fa)}
                  {@const focusTone = toneForScore(focus.score)}
                  <button
                    type="button"
                    class="hs-od-fa"
                    aria-pressed={activeFaId === fa.playerId || (activeFaId === null && activeFa?.playerId === fa.playerId)}
                    data-active={activeFa?.playerId === fa.playerId ? 'true' : undefined}
                    onclick={() => selectFreeAgent(fa)}
                  >
                    <span class="hs-od-fa-face" aria-hidden="true">
                      <PlayerPortrait playerId={fa.playerId} displayName={fa.displayName} variant="circle" />
                    </span>
                    <span class="hs-od-fa-copy">
                      <span class="hs-od-fa-top">
                        <strong class="hs-od-fa-name">{fa.displayName}</strong>
                        <span class="hs-od-fa-pos">{formatPositions(fa.positions)}</span>
                        {#if fa.restricted}
                          <Badge tone="accent">RFA</Badge>
                        {/if}
                        {#if fa.userOffer !== null}
                          <Badge tone="positive">Bid live</Badge>
                        {/if}
                        {#if fa.negotiation?.counterAsk !== undefined}
                          <Badge tone="accent">Counter</Badge>
                        {/if}
                      </span>
                      <span class="hs-od-fa-meta">
                        Age {fa.age} · {motivationLabel(fa.motivation)} · Ask <strong>{money(fa.expectedSalaryDollars)}</strong>
                      </span>
                      <span class="hs-od-fa-fit" data-tone={focusTone}>
                        <span class="hs-od-fa-fit-label">{focus.label}</span>
                        <span class="hs-od-fa-fit-track" aria-hidden="true"><i style:width={`${focus.score}%`}></i></span>
                        <span class="hs-od-fa-fit-value">{focus.score}</span>
                      </span>
                    </span>
                    <RatingRing overall={fa.overall} size="sm" />
                  </button>
                {:else}
                  <EmptyState
                    surface="none"
                    title={faSearch.trim()
                      ? 'No matching free agents'
                      : offseason.stage === 'free-agency'
                        ? 'No unsigned players in this wave'
                        : 'No free agents loaded'}
                    message={faSearch.trim() ? 'Try another name or widen to all waves.' : null}
                    retry={faSearch.trim() ? () => (faSearch = '') : faWaveFilter === 'current' ? () => (faWaveFilter = 'all') : undefined}
                    retryLabel="Show all waves"
                  />
                {/each}
              </div>
            </div>

            <div class="hs-od-market-main">
              {#if activeFa !== null}
                {@const focus = focusFor(activeFa)}
                {#key activeFa.playerId}
                  <article
                    class="hs-od-dossier hs-enter-fast"
                    style:--fa-primary={incumbentColors.primary}
                    style:--fa-secondary={incumbentColors.secondary}
                    aria-label={`${activeFa.displayName} scouting report`}
                  >
                    <header class="hs-od-dos-head">
                      <span class="hs-od-dos-well" aria-hidden="true">
                        <PlayerPortrait playerId={activeFa.playerId} displayName={activeFa.displayName} variant="cutout" frame="card" />
                      </span>
                      <div class="hs-od-dos-id">
                        <p class="hs-od-dos-kicker">
                          {waveLabel(activeFa.wave)} · {motivationLabel(activeFa.motivation)} · {focus.label} decides{activeFa.negotiation
                            ? ` · ${negotiationStatusLabel(activeFa.negotiation.status)}`
                            : ''}
                        </p>
                        <h4 class="hs-od-dos-name">{activeFa.displayName}</h4>
                        <p class="hs-od-dos-meta">
                          Age {activeFa.age} · {formatPositions(activeFa.positions)} · Ask
                          <strong>{money(activeFa.expectedSalaryDollars)}</strong>/yr
                        </p>
                        <p class="hs-od-dos-team">
                          {#if incumbentTeam !== null}
                            <TeamLogo team={teamIdentityOf(incumbentTeam)} seasonKey={run.seasonKey} size="sm" />
                          {/if}
                          <span>{activeFa.incumbentTeamName}</span>
                          {#if activeFa.birdRights}
                            <Badge tone="neutral">Bird rights</Badge>
                          {/if}
                          {#if activeFa.restricted}
                            <Badge tone="accent">Restricted FA</Badge>
                          {/if}
                        </p>
                      </div>
                      <RatingRing overall={activeFa.overall} size="lg" />
                    </header>

                    {#if offseason.stage === 'free-agency' && !waveOpen}
                      <p id="hs-od-wave-reason" role="status" class="hs-od-lock">
                        <Lock size={14} aria-hidden="true" />
                        <span>
                          {#if offseason.currentWave !== null}
                            Meetings and bids are open for {waveLabel(offseason.currentWave)}. {activeFa.displayName} hits the market in {waveLabel(
                              activeFa.wave,
                            )}.
                          {:else}
                            This wave's market window has closed.
                          {/if}
                        </span>
                      </p>
                    {/if}

                    <div class="hs-od-dos-body">
                      {#if activeFa.pitch !== undefined}
                        {@const pitch = activeFa.pitch}
                        <section class="hs-od-pitch" aria-label="Agent meeting pitch">
                          <div class="hs-od-mini-head">
                            <p class="hs-od-label">Your pitch</p>
                            <Button
                              tone="secondary"
                              class="hs-od-meet"
                              disabled={controller.busy || !waveOpen}
                              aria-describedby={!waveOpen ? 'hs-od-wave-reason' : undefined}
                              onclick={() => void meetAgent()}
                            >
                              <Handshake size={16} aria-hidden="true" />
                              Meet agent{activeFa.negotiation ? ` · ${activeFa.negotiation.meetings}` : ''}
                            </Button>
                          </div>
                          <p class="hs-od-pitch-line">{pitch.headline}</p>
                          {#if activeFa.negotiation?.agentNote}
                            <blockquote class="hs-od-quote">“{activeFa.negotiation.agentNote}”</blockquote>
                          {/if}
                          <ul class="hs-od-pitch-grid">
                            {#each PITCH_DIMENSIONS as dim (dim.key)}
                              {@const score = pitch[dim.key]}
                              <li
                                class="hs-od-pitch-cell"
                                data-leading={dim.key === focus.key ? 'true' : undefined}
                                data-tone={toneForScore(score)}
                              >
                                <span class="hs-od-pitch-val">{score}</span>
                                <span class="hs-od-pitch-name">{dim.label}</span>
                                <span class="hs-od-pitch-bar" aria-hidden="true"><i style:width={`${score}%`}></i></span>
                              </li>
                            {/each}
                          </ul>
                          <p class="hs-od-pitch-note">{focus.label} is what decides this camp — highlighted in the grid.</p>
                          {#if developmentStaffNote !== null}
                            <p class="hs-od-pitch-note">{developmentStaffNote}</p>
                          {/if}
                        </section>
                      {/if}

                      <section class="hs-od-offer" aria-label="Contract terms">
                        <div class="hs-od-mini-head">
                          <p class="hs-od-label">Your offer</p>
                          <p class="hs-od-offer-ask">
                            Ask <strong>{money(activeFa.expectedSalaryDollars)}</strong>/yr
                          </p>
                        </div>
                        <p class="hs-od-offer-big" aria-live="polite">
                          <strong>${bidSalaryM !== '' ? bidSalaryM : '—'}M</strong><span>/yr</span>
                          <em>{bidYears} yr{Number(bidYears) === 1 ? '' : 's'}</em>
                        </p>

                        <div class="hs-od-tool-row" role="group" aria-label="Cap tool">
                          {#each offseason.capSheet.tools as tool (tool.tool)}
                            <button
                              type="button"
                              class="hs-od-tool"
                              aria-pressed={bidTool === tool.tool}
                              disabled={!tool.available || !waveOpen || controller.busy}
                              title={tool.reason}
                              onclick={() => {
                                bidTool = tool.tool;
                                offerPreview = null;
                              }}
                            >
                              <strong>{contractTypeLabel(tool.tool)}</strong>
                              <span>{tool.available ? `Max ${money(tool.maxSalaryDollars)}` : 'Unavailable'}</span>
                            </button>
                          {/each}
                        </div>
                        {#if selectedTool !== null}
                          <p class="hs-od-tool-note">
                            {selectedTool.reason} Up to {selectedTool.maxYears} year{selectedTool.maxYears === 1 ? '' : 's'} on this tool.
                          </p>
                        {/if}

                        <div class="hs-od-terms">
                          <label class="hs-od-field hs-od-field-salary">
                            <span class="hs-od-micro">Salary · $M/yr ({displayDollarYearLabelForRun(run)})</span>
                            <span class="hs-od-num-wrap">
                              <span class="hs-od-affix" aria-hidden="true">$</span>
                              <input
                                class="hs-od-num"
                                type="number"
                                inputmode="decimal"
                                min="0.1"
                                step="0.1"
                                value={bidSalaryM}
                                aria-label="Offer salary in millions per year"
                                disabled={!waveOpen}
                                oninput={(event) => {
                                  bidSalaryM = (event.currentTarget as HTMLInputElement).value;
                                }}
                              />
                              <span class="hs-od-affix" aria-hidden="true">M</span>
                            </span>
                          </label>
                          <div class="hs-od-field hs-od-field-years">
                            <span class="hs-od-micro">Years</span>
                            <div class="hs-od-pills" role="group" aria-label="Offer length in years">
                              {#each bidYearOptions as yearOption (yearOption)}
                                <button
                                  type="button"
                                  class="hs-od-pill"
                                  aria-pressed={Number(bidYears) === yearOption}
                                  disabled={!waveOpen}
                                  onclick={() => {
                                    bidYears = String(yearOption);
                                    if (yearOption < 2) bidOption = 'none';
                                    offerPreview = null;
                                  }}
                                >
                                  {yearOption}
                                </button>
                              {/each}
                            </div>
                          </div>
                        </div>

                        <details class="hs-od-fine">
                          <summary>
                            Fine print
                            <span>Option · Raise · No-trade · Role promise</span>
                          </summary>
                          <div class="hs-od-fine-grid">
                            <Select label="Option" bind:value={bidOption} disabled={!waveOpen || Number(bidYears) < 2}>
                              <option value="none">None</option>
                              <option value="team">Team</option>
                              <option value="player">Player</option>
                              <option value="early-termination">Early term.</option>
                            </Select>
                            <TextField
                              label="Annual raise %"
                              type="number"
                              step="1"
                              min="0"
                              max="8"
                              placeholder="Flat"
                              bind:value={bidRaisePct}
                              disabled={!waveOpen}
                            />
                            <Select
                              label="Role promise"
                              value={promiseRole}
                              disabled={!waveOpen}
                              onchange={(event) => {
                                promiseRole = (event.currentTarget as HTMLSelectElement).value as 'none' | UniverseRoleExpectation;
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
                              disabled={!waveOpen}
                            />
                            <label class="hs-od-check">
                              <input type="checkbox" bind:checked={bidNoTrade} disabled={!waveOpen} />
                              <span>No-trade clause</span>
                            </label>
                          </div>
                          <p class="hs-od-fine-note">
                            A promise made with a winning bid is kept on file and judged against real minutes all season.
                          </p>
                        </details>

                        {#if activeFa.negotiation?.counterAsk !== undefined}
                          {@const counter = activeFa.negotiation.counterAsk}
                          <section class="hs-od-counter" aria-label="Camp counter offer">
                            <div class="hs-od-counter-top">
                              <strong>Camp counter</strong>
                              <span>{money(counter.salaryDollars)}/yr · {counter.years}yr</span>
                            </div>
                            <p class="hs-od-counter-detail">
                              {optionTypeLabel(counter.option)}
                              {#if counter.role}
                                · {roleExpectationLabel(counter.role)}
                              {/if}
                              {#if counter.minutes !== undefined}
                                · {counter.minutes} min
                              {/if}
                            </p>
                            <p class="hs-od-counter-note">{counter.note}</p>
                            <Button tone="primary" class="hs-od-match" onclick={applyCounter}>
                              Match counter <ArrowRight size={15} aria-hidden="true" />
                            </Button>
                          </section>
                        {/if}

                        {#if activeFa.restricted && activeFa.incumbentTeamId !== run.userTeamId}
                          <p class="hs-od-rfa">
                            <strong>Restricted offer sheet.</strong>
                            {activeFa.incumbentTeamName} can match before this wave closes; a poison-pill sheet above their limit walks free.
                          </p>
                        {/if}

                        {#if previewError !== null}
                          <p role="alert" class="hs-od-error">{previewError}</p>
                        {/if}

                        {#if offerPreview !== null}
                          <div class="hs-od-preview" role="status">
                            <div class="hs-od-preview-top">
                              <p>
                                <span class="hs-od-micro">Interest</span>
                                <strong>{offerPreview.interest.interestLabel}</strong>
                              </p>
                              <Badge tone={offerPreview.interest.legal ? 'positive' : 'negative'}>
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
                            <p class="hs-od-preview-text">{offerPreview.interest.summary}</p>
                            {#if offerPreview.interest.rivalTeamName}
                              <p class="hs-od-preview-rival">Top rival · {offerPreview.interest.rivalTeamName}</p>
                            {/if}
                            {#each offerPreview.interest.violations as violation (violation.code)}
                              <p class="hs-od-preview-violation">{violation.message}</p>
                            {/each}
                          </div>
                        {/if}

                        <div class="hs-od-offer-actions">
                          <Button
                            tone="secondary"
                            class="hs-od-preview-btn"
                            loading={previewBusy}
                            disabled={controller.busy || !waveOpen}
                            aria-describedby={!waveOpen ? 'hs-od-wave-reason' : undefined}
                            onclick={() => void runOfferPreview()}
                          >
                            <Sparkles size={15} aria-hidden="true" /> Preview
                          </Button>
                          <Button
                            tone="primary"
                            class="hs-od-submit"
                            disabled={controller.busy || !waveOpen}
                            aria-describedby={!waveOpen ? 'hs-od-wave-reason' : undefined}
                            onclick={() => void submitBid()}
                          >
                            <Gavel size={17} aria-hidden="true" />
                            {activeFa.userOffer !== null ? 'Revise bid' : 'Submit bid'}
                          </Button>
                          {#if activeFa.userOffer !== null}
                            <Button
                              tone="ghost"
                              class="hs-od-withdraw"
                              disabled={controller.busy}
                              onclick={() =>
                                void controller.dispatch(
                                  { type: 'withdraw-hot-seat-free-agent-bid', playerId: activeFa.playerId },
                                  { busyLabel: 'Withdrawing bid…' },
                                )}
                            >
                              Withdraw
                            </Button>
                          {/if}
                        </div>

                        {#if activeFa.incumbentTeamId !== run.userTeamId}
                          <div class="hs-od-snt-row">
                            <p class="hs-od-snt-copy">
                              Can't clear the space? Build a sign-and-trade with {activeFa.incumbentTeamName}.
                            </p>
                            <Button
                              tone="secondary"
                              disabled={controller.busy || !waveOpen}
                              aria-describedby={!waveOpen ? 'hs-od-wave-reason' : undefined}
                              onclick={() => (sntOpen = true)}
                            >
                              <ArrowLeftRight size={15} aria-hidden="true" /> Sign-and-trade
                            </Button>
                          </div>
                        {/if}
                      </section>
                    </div>

                    <dl class="hs-od-facts" aria-label="Cap context">
                      <div>
                        <dt>Payroll</dt>
                        <dd>{money(offseason.capSheet.payrollDollars)}</dd>
                      </div>
                      <div>
                        <dt>Cap space</dt>
                        <dd>{money(offseason.capSheet.capSpaceDollars)}</dd>
                      </div>
                      <div>
                        <dt>{contractTypeLabel(bidTool)} max</dt>
                        <dd>{selectedTool !== null ? money(selectedTool.maxSalaryDollars) : '—'}</dd>
                      </div>
                      <div>
                        <dt>Your bid</dt>
                        <dd>
                          {activeFa.userOffer !== null
                            ? `${money(activeFa.userOffer.firstYearSalaryDollars)}/yr · ${String(activeFa.userOffer.years)}yr`
                            : 'None yet'}
                        </dd>
                      </div>
                      <div>
                        <dt>First apron</dt>
                        <dd>{moneyOf(capPresentation.lines.firstApronDollars)}</dd>
                      </div>
                    </dl>
                  </article>
                {/key}
              {:else if visibleFreeAgents.length > 0}
                <EmptyState
                  surface="none"
                  title="Select a free agent"
                  message="Pick a player to see his pitch profile, contract tools, and cap fit."
                />
              {:else}
                <EmptyState
                  surface="none"
                  title={faSearch.trim() ? 'No matching free agents' : 'No free agents on the board'}
                  message={faSearch.trim()
                    ? 'Try another name, or widen the filter to all waves.'
                    : offseason.stage === 'free-agency'
                      ? 'There are no unsigned players in this wave.'
                      : 'The market populates once free agency opens.'}
                  retry={faSearch.trim()
                    ? () => {
                        faSearch = '';
                        faWaveFilter = 'all';
                      }
                    : undefined}
                  retryLabel="Show all free agents"
                />
              {/if}
            </div>
          </div>
        </section>
      {/if}
    {/if}
  </section>

  {#if activeFa !== null}
    <DialogShell
      open={sntOpen}
      onOpenChange={(open) => (sntOpen = open)}
      size="lg"
      layout="sheet"
      zLayer="top"
      grabHandle
      closeLabel="Close sign-and-trade builder"
      contentClass="hs-theme hs-od-snt-dialog"
      overlayClass="hs-dialog-overlay"
    >
      {#snippet header()}
        <div class="hs-od-snt-head">
          <p class="hs-kicker">Sign-and-trade · {activeFa.incumbentTeamName} → {team.abbreviation}</p>
          <Dialog.Title class="hs-od-snt-title m-0">{activeFa.displayName}</Dialog.Title>
          <Dialog.Description class="hs-od-snt-desc">
            {activeFa.incumbentTeamName} signs {activeFa.displayName} first ({activeFa.birdRights
              ? 'Bird rights'
              : 'cap space if they are under the cap'}), fully guaranteed for 1–4 years, then trades him to you. You are hard-capped at the
            first apron, the package must clear league trade review, and the player must want the move.
          </Dialog.Description>
        </div>
      {/snippet}

      <div class="hs-od-snt-body">
        {#if previewError !== null}
          <p role="alert" class="hs-od-error">{previewError}</p>
        {/if}
        <div class="hs-od-snt-fields">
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

        <div class="hs-od-snt-group">
          <p class="hs-od-snt-group-title">Players to {ownerAbbrOf(activeFa.incumbentTeamId, incumbentTeam ?? undefined)}</p>
          <div class="hs-od-snt-list">
            {#each roster as player (player.playerId)}
              <label class="hs-od-snt-row">
                <input
                  type="checkbox"
                  checked={sntOutPlayerIds.includes(player.playerId)}
                  onchange={() => toggleSntPlayer(player.playerId)}
                />
                <span class="hs-od-snt-row-copy">
                  <strong>{player.displayName}</strong>
                  <span>
                    {formatPositions(player.positions.playable)} · {money(player.contract.salaryDollars)}
                  </span>
                </span>
              </label>
            {/each}
          </div>
        </div>

        <div class="hs-od-snt-group">
          <p class="hs-od-snt-group-title">Draft picks to send</p>
          <div class="hs-od-snt-list">
            {#each userAssets as asset (asset.pickId)}
              <label class="hs-od-snt-row">
                <input type="checkbox" checked={sntOutAssetIds.includes(asset.pickId)} onchange={() => toggleSntAsset(asset.pickId)} />
                <span class="hs-od-snt-row-copy">
                  <strong>
                    {asset.draftYear}
                    {asset.round === 1 ? '1st' : '2nd'} round
                  </strong>
                  <span>
                    {originTeamOf(asset)?.abbreviation ?? ''} · {asset.kind}
                  </span>
                </span>
              </label>
            {:else}
              <p class="hs-od-snt-empty">No draft picks on the books to send.</p>
            {/each}
          </div>
        </div>

        <p class="hs-od-snt-projection">
          Sending <strong>{money(sntOutgoingSalarySim)}</strong> · payroll after <strong>{money(sntProjectedPayrollSim())}</strong> · first
          apron
          <strong>{moneyOf(capPresentation.lines.firstApronDollars)}</strong>
        </p>
        {#if sntOutPlayerIds.length === 0 && sntOutAssetIds.length === 0}
          <p class="hs-od-snt-hint">Choose at least one player or pick to send back.</p>
        {/if}
      </div>

      {#snippet footer()}
        <Button tone="secondary" onclick={() => (sntOpen = false)}>Cancel</Button>
        <Button
          tone="primary"
          loading={controller.busy}
          disabled={controller.busy || (sntOutPlayerIds.length === 0 && sntOutAssetIds.length === 0)}
          onclick={() => void submitSignAndTrade()}
        >
          Propose sign-and-trade <ArrowRight size={15} aria-hidden="true" />
        </Button>
      {/snippet}
    </DialogShell>
  {/if}
</div>

<style>
  .hs-od-wrap {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }

  .hs-od {
    position: relative;
    display: grid;
    gap: 0.95rem;
    min-width: 0;
    padding: 1rem 1.05rem 1.1rem;
    border-radius: 0.5rem;
    background:
      radial-gradient(58% 120% at 0% 0%, color-mix(in oklab, var(--hs-rim) 20%, transparent) 0%, transparent 64%),
      radial-gradient(44% 95% at 100% 0%, color-mix(in oklab, var(--hs-rim-2) 11%, transparent) 0%, transparent 66%),
      linear-gradient(160deg, #171c25 0%, #10141b 58%, #0b0e13 100%);
  }

  :global([data-lite]) .hs-od {
    background: var(--hs-surface-1);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    box-shadow: none;
  }

  /* Header: title block left, action cluster right — mirrors the PhaseDesk hero. */
  .hs-od-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.7rem 1.6rem;
    min-width: 0;
  }

  .hs-od-head-copy {
    display: grid;
    gap: 0.3rem;
    flex: 1 1 26rem;
    min-width: 0;
  }

  .hs-od-eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    margin: 0;
    color: var(--hs-rim-text);
    font-family: var(--hs-font-body);
    font-size: var(--hs-text-label);
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hs-od-eyebrow-dot {
    width: 0.45rem;
    height: 0.45rem;
    flex: none;
    border-radius: 999px;
    background: var(--hs-select);
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--hs-select) 25%, transparent);
  }

  .hs-od-title {
    margin: 0;
    color: #ffffff;
    font-family: var(--hs-font-display);
    font-size: clamp(2rem, 3.4vw, 2.85rem);
    font-weight: 800;
    line-height: 0.92;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    text-wrap: balance;
    text-shadow: 0 2px 0 rgb(0 0 0 / 0.28);
  }

  .hs-od-sub {
    margin: 0;
    max-width: 72ch;
    color: var(--hs-muted);
    font-size: var(--hs-text-ui);
    line-height: 1.5;
  }

  .hs-od-staff {
    margin: 0;
    color: var(--hs-gold-bright);
    font-size: var(--hs-text-label);
    font-weight: 600;
    line-height: 1.4;
  }

  .hs-od-head-side {
    display: grid;
    gap: 0.45rem;
    justify-items: end;
    margin-left: auto;
    min-width: 0;
  }

  .hs-od-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .hs-od-actions :global(.ui-btn) {
    min-height: 2.75rem;
  }

  :global(.hs-od-primary) {
    min-height: 2.75rem;
    font-weight: 800;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.28),
      0 12px 26px -12px color-mix(in oklab, var(--hs-rim) 75%, transparent);
  }

  .hs-od-head-note {
    margin: 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
    text-align: right;
  }

  .hs-od-head-note[data-tone='blocked'] {
    color: var(--hs-gold-bright);
  }

  .hs-od-state {
    padding: 1rem 0;
  }

  .hs-od-start {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1.25rem;
    padding: 0.95rem 0 0.2rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-od-start-copy {
    margin: 0;
    max-width: 62ch;
    color: var(--hs-muted);
    font-size: var(--hs-text-ui);
    line-height: 1.5;
  }

  /* Cap strip: flat big-number stat cells beside a stretching scale bar. */
  .hs-od-cap {
    display: grid;
    grid-template-columns: auto auto minmax(10rem, 1fr) auto;
    align-items: center;
    gap: 0.55rem 1.5rem;
    min-width: 0;
    padding-top: 0.15rem;
  }

  .hs-od-stat {
    display: grid;
    gap: 0.15rem;
    min-width: 6.5rem;
  }

  .hs-od-stat span {
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
    line-height: 1.2;
  }

  .hs-od-stat strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.55rem, 2vw, 2rem);
    font-weight: 800;
    line-height: 0.95;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .hs-od-stat[data-tone='positive'] strong {
    color: var(--hs-good);
  }

  .hs-od-stat[data-tone='accent'] strong {
    color: var(--hs-gold-bright);
  }

  .hs-od-stat[data-tone='negative'] strong {
    color: var(--hs-bad);
  }

  .hs-od-stat + .hs-od-stat {
    padding-left: 1.5rem;
    border-left: 1px solid var(--hs-line-soft);
  }

  .hs-od-capbar {
    min-width: 0;
  }

  .hs-od-caplabels {
    display: flex;
    justify-content: space-between;
    gap: 0.35rem;
    margin-top: 0.2rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-body);
    font-size: 0.68rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .hs-od-cap-side {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.55rem;
  }

  .hs-od-cap-year {
    color: var(--hs-dim);
    font-size: var(--hs-text-label);
    font-weight: 600;
    white-space: nowrap;
  }

  .hs-od-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 1.05rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-od-tool-item {
    display: inline-flex;
    align-items: baseline;
    gap: 0.3rem;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
    white-space: nowrap;
  }

  .hs-od-tool-item strong {
    color: var(--hs-ink);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .hs-od-tool-item[data-available='false'] {
    color: var(--hs-dim);
    opacity: 0.6;
  }

  .hs-od-complete {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
    padding: 0.85rem 0.95rem;
    border-left: 3px solid var(--hs-good);
    background: color-mix(in oklab, var(--hs-good) 9%, transparent);
    color: var(--hs-good);
  }

  .hs-od-complete-title {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    text-transform: uppercase;
    line-height: 1.05;
  }

  .hs-od-complete-copy {
    margin: 0.15rem 0 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-ui);
  }

  /* Section heads */
  .hs-od-decisions,
  .hs-od-market {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
  }

  .hs-od-sec-head {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    justify-content: space-between;
    gap: 0.45rem 1rem;
    min-width: 0;
  }

  .hs-od-sec-copy {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
  }

  .hs-od-sec-kicker {
    margin: 0;
    color: var(--hs-rim-text);
    font-size: var(--hs-text-label);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-od-sec-title {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: clamp(1.4rem, 2vw, 1.75rem);
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }

  .hs-od-progress-wrap {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    flex: 0 1 auto;
    min-width: min(100%, 15rem);
  }

  .hs-od-progress-label {
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 700;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .hs-od-progress {
    flex: 1 1 8rem;
    min-width: 6rem;
    height: 0.32rem;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in oklab, var(--hs-surface-well) 85%, black);
  }

  .hs-od-progress i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hs-gold), var(--hs-gold-bright));
    transition: width 300ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  /* Decision cards */
  .hs-od-cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 23rem), 1fr));
    gap: 0.85rem;
    align-items: stretch;
    min-width: 0;
  }

  .hs-od-card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-width: 0;
    padding: 0.9rem 0.95rem 0.95rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 0.55rem;
    background:
      radial-gradient(72% 72% at 100% 0%, color-mix(in oklab, var(--hs-rim) 13%, transparent) 0%, transparent 62%),
      linear-gradient(168deg, #161b24 0%, #0c1016 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.055),
      0 18px 38px -30px rgb(0 0 0 / 0.94);
    transition:
      border-color 160ms ease,
      transform 160ms ease;
  }

  .hs-od-card:hover {
    border-color: color-mix(in oklab, var(--hs-gold) 42%, var(--hs-line));
    transform: translateY(-2px);
  }

  .hs-od-card[data-solo='true'] {
    padding: 1.1rem 1.15rem 1.15rem;
  }

  .hs-od-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    min-width: 0;
  }

  .hs-od-card-kicker {
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-body);
    font-size: var(--hs-text-label);
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .hs-od-card-topmeta {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
  }

  .hs-od-mood {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--hs-ink);
    font-size: var(--hs-text-label);
    font-weight: 700;
    white-space: nowrap;
  }

  .hs-od-mood i {
    width: 0.5rem;
    height: 0.5rem;
    flex: none;
    border-radius: 999px;
  }

  .hs-od-card-main {
    display: grid;
    grid-template-columns: clamp(6.75rem, 26%, 10.75rem) minmax(0, 1fr);
    gap: 0.85rem;
    align-items: stretch;
    min-width: 0;
    flex: 1 1 auto;
  }

  .hs-od-card[data-solo='true'] .hs-od-card-main {
    grid-template-columns: clamp(8.5rem, 17%, 12rem) minmax(0, 1fr);
    gap: 1.1rem;
  }

  .hs-od-well {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    min-height: 10.5rem;
    overflow: hidden;
    border-radius: 0.4rem;
    background: radial-gradient(88% 76% at 50% 100%, color-mix(in oklab, var(--hs-rim) 34%, #131923) 0%, transparent 78%), #0c1017;
  }

  .hs-od-card[data-solo='true'] .hs-od-well {
    min-height: 13rem;
  }

  .hs-od-well :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }

  .hs-od-card-info {
    display: grid;
    align-content: start;
    gap: 0.4rem;
    min-width: 0;
  }

  .hs-od-id-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
    min-width: 0;
  }

  .hs-od-id {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
  }

  .hs-od-name {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.65rem, 2.2vw, 2.15rem);
    font-weight: 800;
    line-height: 0.9;
    letter-spacing: -0.01em;
    text-transform: uppercase;
    text-wrap: balance;
    overflow-wrap: anywhere;
  }

  .hs-od-card[data-solo='true'] .hs-od-name {
    font-size: clamp(2rem, 2.6vw, 2.6rem);
  }

  .hs-od-meta {
    margin: 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-ui);
    font-weight: 600;
    line-height: 1.35;
  }

  .hs-od-money {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 0.45rem;
    margin: 0.1rem 0 0;
  }

  .hs-od-money strong {
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-display);
    font-size: clamp(1.6rem, 2.1vw, 2rem);
    font-weight: 800;
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }

  .hs-od-money span {
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-od-read {
    margin: 0;
    max-width: 56ch;
    padding-left: 0.6rem;
    border-left: 2px solid var(--hs-rim);
    color: color-mix(in oklab, var(--hs-ink) 84%, transparent);
    font-size: var(--hs-text-ui);
    font-weight: 600;
    line-height: 1.45;
  }

  .hs-od-ask {
    margin: 0.1rem 0 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-ui);
    font-weight: 600;
  }

  .hs-od-ask strong {
    color: var(--hs-gold-bright);
    font-weight: 800;
  }

  .hs-od-ext-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.55rem 0.85rem;
    margin-top: 0.15rem;
  }

  .hs-od-ext-salary,
  .hs-od-ext-years,
  .hs-od-field {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }

  .hs-od-micro {
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
    line-height: 1.2;
  }

  .hs-od-num-wrap {
    display: flex;
    align-items: center;
    gap: 0.2rem;
    min-height: 2.65rem;
    padding: 0 0.6rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 0.4rem;
    background: rgb(8 10 14 / 0.6);
  }

  .hs-od-num-wrap:focus-within {
    border-color: var(--hs-gold);
    outline: 2px solid color-mix(in oklab, var(--hs-gold) 55%, transparent);
    outline-offset: 1px;
  }

  .hs-od-num-wrap:has(.hs-od-num:disabled) {
    opacity: 0.55;
  }

  .hs-od-affix {
    color: var(--hs-muted);
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
  }

  .hs-od-num {
    width: 4.4rem;
    min-width: 0;
    padding: 0.15rem 0;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.55rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    outline: none;
    appearance: textfield;
    -moz-appearance: textfield;
  }

  .hs-od-num::-webkit-outer-spin-button,
  .hs-od-num::-webkit-inner-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }

  .hs-od-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .hs-od-pill {
    display: inline-grid;
    place-items: center;
    min-width: 2.3rem;
    height: 2.65rem;
    padding: 0 0.55rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 0.35rem;
    background: rgb(243 241 235 / 0.04);
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: var(--hs-text-ui);
    font-weight: 800;
    cursor: pointer;
    transition:
      background 140ms ease,
      color 140ms ease,
      border-color 140ms ease;
  }

  .hs-od-pill:hover:not(:disabled) {
    color: var(--hs-ink);
    border-color: color-mix(in oklab, var(--hs-ink) 40%, transparent);
  }

  .hs-od-pill[aria-pressed='true'] {
    background: var(--hs-select);
    border-color: var(--hs-select);
    color: var(--hs-select-ink);
  }

  .hs-od-pill:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-od-pill:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .hs-od-error {
    margin: 0;
    color: var(--hs-bad);
    font-size: var(--hs-text-label);
    font-weight: 700;
    line-height: 1.4;
  }

  .hs-od-card-foot {
    display: flex;
    flex-wrap: wrap;
    gap: 0.55rem;
    margin-top: auto;
  }

  .hs-od-card-foot :global(.ui-btn) {
    flex: 1 1 9rem;
    min-height: 2.95rem;
    font-weight: 800;
  }

  .hs-od-card[data-solo='true'] .hs-od-card-foot :global(.ui-btn) {
    flex: 0 1 17rem;
  }

  .hs-od-allclear {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
    color: var(--hs-good);
    font-size: var(--hs-text-ui);
    font-weight: 700;
  }

  /* Settled ledger */
  .hs-od-ledger {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
    gap: 0.5rem;
    padding-top: 0.7rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-od-done {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    min-width: 0;
    padding: 0.65rem 0.85rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.45rem;
    background: rgb(10 12 16 / 0.45);
  }

  .hs-od-done-copy {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
  }

  .hs-od-done-kicker {
    margin: 0;
    color: var(--hs-dim);
    font-size: var(--hs-text-label);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-od-done-name {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-od-done-text {
    margin: 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    line-height: 1.4;
  }

  .hs-od-stamp {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.35rem;
    padding: 0.32rem 0.65rem;
    border: 1px solid;
    border-radius: 0.35rem;
    font-size: var(--hs-text-label);
    font-weight: 800;
    letter-spacing: 0.03em;
    white-space: nowrap;
  }

  .hs-od-stamp[data-tone='good'] {
    color: var(--hs-good);
    border-color: color-mix(in oklab, var(--hs-good) 55%, transparent);
    background: color-mix(in oklab, var(--hs-good) 10%, transparent);
  }

  .hs-od-stamp[data-tone='bad'] {
    color: var(--hs-bad);
    border-color: color-mix(in oklab, var(--hs-bad) 45%, transparent);
    background: color-mix(in oklab, var(--hs-bad) 8%, transparent);
  }

  /* Free-agency pulse */
  .hs-od-pulse {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.95rem;
    min-height: 2.6rem;
    padding: 0.45rem 0;
    border-top: 1px solid var(--hs-line-soft);
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-od-pulse-day {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-ink);
    font-size: var(--hs-text-ui);
    font-weight: 700;
    white-space: nowrap;
  }

  .hs-od-pulse-count {
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .hs-od-pulse-feed {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.95rem;
    flex: 1 1 18rem;
    min-width: 0;
  }

  .hs-od-signing {
    display: inline-flex;
    align-items: baseline;
    gap: 0.3rem;
    min-width: 0;
    max-width: 100%;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    white-space: nowrap;
  }

  .hs-od-signing i {
    width: 0.5rem;
    height: 0.5rem;
    flex: none;
    align-self: center;
    border-radius: 999px;
    background: var(--signing-color, var(--hs-rim));
  }

  .hs-od-signing strong {
    color: var(--hs-ink);
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 14rem;
  }

  .hs-od-pulse-empty {
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
  }

  /* Market */
  .hs-od-market {
    padding-top: 0.85rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-od-market-count {
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 700;
    white-space: nowrap;
  }

  .hs-od-lockband {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    margin: 0;
    padding: 0.5rem 0.75rem;
    border-left: 3px solid var(--hs-gold);
    background: rgb(230 179 75 / 0.08);
    color: var(--hs-ink);
    font-size: var(--hs-text-ui);
    font-weight: 600;
    line-height: 1.45;
  }

  .hs-od-lockband :global(svg),
  .hs-od-lock :global(svg) {
    flex: none;
    margin-top: 0.2rem;
  }

  .hs-od-market-grid {
    display: grid;
    gap: 1rem;
    align-items: start;
    min-width: 0;
  }

  .hs-od-market-side {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }

  .hs-od-fa-list {
    display: grid;
    gap: 0.4rem;
    align-content: start;
    min-width: 0;
  }

  .hs-od-fa {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    min-width: 0;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.45rem;
    background: rgb(10 12 16 / 0.5);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 140ms ease,
      background 140ms ease;
  }

  .hs-od-fa:hover {
    border-color: var(--hs-line-strong);
    background: rgb(243 241 235 / 0.03);
  }

  .hs-od-fa[data-active='true'] {
    border-color: var(--hs-gold);
    background: color-mix(in oklab, var(--hs-gold) 9%, rgb(10 12 16 / 0.6));
    box-shadow: inset 3px 0 0 var(--hs-gold);
  }

  .hs-od-fa:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-od-fa-face {
    display: grid;
    width: 2.75rem;
    height: 2.75rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: #141922;
  }

  .hs-od-fa-face :global(img),
  .hs-od-fa-face :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }

  .hs-od-fa-copy {
    display: grid;
    gap: 0.16rem;
    min-width: 0;
  }

  .hs-od-fa-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.4rem;
    min-width: 0;
  }

  .hs-od-fa-name {
    max-width: 100%;
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.95rem;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .hs-od-fa-pos {
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 700;
  }

  .hs-od-fa-meta {
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    line-height: 1.3;
  }

  .hs-od-fa-meta strong {
    color: var(--hs-ink);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .hs-od-fa-fit {
    --fit-color: var(--hs-rim);
    display: grid;
    grid-template-columns: auto minmax(2.5rem, 1fr) auto;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .hs-od-fa-fit[data-tone='good'] {
    --fit-color: var(--hs-good);
  }

  .hs-od-fa-fit[data-tone='mid'] {
    --fit-color: var(--hs-warn);
  }

  .hs-od-fa-fit[data-tone='low'] {
    --fit-color: var(--hs-bad);
  }

  .hs-od-fa-fit-label {
    color: var(--hs-dim);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-od-fa-fit-track {
    height: 0.22rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.1);
  }

  .hs-od-fa-fit-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--fit-color);
  }

  .hs-od-fa-fit-value {
    color: var(--fit-color);
    font-size: var(--hs-text-label);
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-od-market-main {
    min-width: 0;
  }

  /* Dossier */
  .hs-od-dossier {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
  }

  .hs-od-dos-head {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.85rem;
    min-width: 0;
  }

  .hs-od-dos-well {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    width: 5.75rem;
    height: 6.5rem;
    overflow: hidden;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.45rem;
    background:
      radial-gradient(92% 80% at 50% 100%, color-mix(in oklab, var(--fa-primary, var(--hs-rim)) 44%, #131923) 0%, transparent 78%), #0c1017;
  }

  .hs-od-dos-well :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }

  .hs-od-dos-id {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
  }

  .hs-od-dos-kicker {
    margin: 0;
    color: var(--hs-rim-text);
    font-size: var(--hs-text-label);
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.35;
    text-transform: uppercase;
  }

  .hs-od-dos-name {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.9rem, 2.7vw, 2.5rem);
    font-weight: 800;
    line-height: 0.9;
    letter-spacing: -0.01em;
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }

  .hs-od-dos-meta {
    margin: 0.1rem 0 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-ui);
    font-weight: 600;
    line-height: 1.4;
  }

  .hs-od-dos-meta strong {
    color: var(--hs-gold-bright);
    font-weight: 800;
  }

  .hs-od-dos-team {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.45rem;
    margin: 0.1rem 0 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
  }

  .hs-od-lock {
    display: flex;
    align-items: flex-start;
    gap: 0.45rem;
    margin: 0;
    padding: 0.5rem 0.75rem;
    border-left: 3px solid var(--hs-gold);
    background: rgb(230 179 75 / 0.08);
    color: var(--hs-ink);
    font-size: var(--hs-text-ui);
    font-weight: 600;
    line-height: 1.45;
  }

  .hs-od-dos-body {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }

  .hs-od-pitch,
  .hs-od-offer {
    display: grid;
    align-content: start;
    gap: 0.65rem;
    min-width: 0;
  }

  .hs-od-mini-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem 0.75rem;
    min-width: 0;
  }

  .hs-od-label {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    line-height: 1.1;
  }

  .hs-od-pitch-line {
    margin: 0;
    color: var(--hs-rim-text);
    font-size: var(--hs-text-subhead);
    font-weight: 700;
    line-height: 1.35;
  }

  .hs-od-quote {
    margin: 0;
    padding: 0.15rem 0 0.15rem 0.7rem;
    border-left: 3px solid var(--hs-rim);
    color: var(--hs-muted);
    font-size: var(--hs-text-ui);
    font-style: italic;
    line-height: 1.5;
  }

  .hs-od-pitch-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.6rem 0.95rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-od-pitch-cell {
    --pitch-color: var(--hs-rim);
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas:
      'value name'
      'bar bar';
    align-items: baseline;
    gap: 0.12rem 0.45rem;
    min-width: 0;
  }

  .hs-od-pitch-cell[data-tone='good'] {
    --pitch-color: var(--hs-good);
  }

  .hs-od-pitch-cell[data-tone='mid'] {
    --pitch-color: var(--hs-warn);
  }

  .hs-od-pitch-cell[data-tone='low'] {
    --pitch-color: var(--hs-bad);
  }

  .hs-od-pitch-val {
    grid-area: value;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.55rem;
    font-weight: 800;
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }

  .hs-od-pitch-name {
    grid-area: name;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
    line-height: 1.2;
  }

  .hs-od-pitch-bar {
    grid-area: bar;
    height: 0.24rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.1);
  }

  .hs-od-pitch-bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--pitch-color);
  }

  .hs-od-pitch-cell[data-leading='true'] .hs-od-pitch-val {
    color: var(--hs-gold-bright);
  }

  .hs-od-pitch-cell[data-leading='true'] .hs-od-pitch-name {
    color: var(--hs-ink);
    font-weight: 700;
  }

  .hs-od-pitch-note {
    margin: 0;
    color: var(--hs-dim);
    font-size: var(--hs-text-label);
    line-height: 1.4;
  }

  :global(.hs-od-meet) {
    min-height: 2.6rem;
    font-weight: 700;
  }

  .hs-od-offer-ask {
    margin: 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
    white-space: nowrap;
  }

  .hs-od-offer-ask strong {
    color: var(--hs-ink);
    font-weight: 800;
  }

  .hs-od-offer-big {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 0.35rem;
    margin: 0;
  }

  .hs-od-offer-big strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(2rem, 2.6vw, 2.6rem);
    font-weight: 800;
    line-height: 0.88;
    letter-spacing: -0.01em;
    font-variant-numeric: tabular-nums;
  }

  .hs-od-offer-big span {
    color: var(--hs-muted);
    font-family: var(--hs-font-display);
    font-size: 1.1rem;
    font-weight: 700;
  }

  .hs-od-offer-big em {
    margin-left: 0.35rem;
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
    font-style: normal;
  }

  .hs-od-tool-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .hs-od-tool {
    display: grid;
    gap: 0.05rem;
    align-content: center;
    min-height: 2.7rem;
    padding: 0.25rem 0.6rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.4rem;
    background: rgb(243 241 235 / 0.03);
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    text-align: left;
    cursor: pointer;
    transition:
      border-color 140ms ease,
      background 140ms ease;
  }

  .hs-od-tool strong {
    color: var(--hs-ink);
    font-size: var(--hs-text-label);
    font-weight: 700;
    line-height: 1.15;
  }

  .hs-od-tool span {
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 600;
    line-height: 1.15;
    white-space: nowrap;
  }

  .hs-od-tool:hover:not(:disabled) {
    border-color: var(--hs-line-strong);
    background: rgb(243 241 235 / 0.06);
  }

  .hs-od-tool[aria-pressed='true'] {
    border-color: var(--hs-gold);
    background: color-mix(in oklab, var(--hs-gold) 12%, transparent);
  }

  .hs-od-tool[aria-pressed='true'] strong {
    color: var(--hs-gold-bright);
  }

  .hs-od-tool:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-od-tool:disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }

  .hs-od-tool-note {
    margin: 0;
    color: var(--hs-dim);
    font-size: var(--hs-text-label);
    line-height: 1.4;
  }

  .hs-od-terms {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.6rem 1rem;
  }

  .hs-od-field-salary {
    flex: 1 1 8rem;
    max-width: 13rem;
  }

  .hs-od-field-years {
    flex: 0 1 auto;
  }

  .hs-od-fine {
    padding-top: 0.55rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-od-fine > summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    min-height: 2.2rem;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    cursor: pointer;
    list-style: none;
    outline: none;
  }

  .hs-od-fine > summary::-webkit-details-marker {
    display: none;
  }

  .hs-od-fine > summary::before {
    content: '+';
    display: inline-grid;
    place-items: center;
    width: 1.15rem;
    height: 1.15rem;
    flex: none;
    border: 1px solid var(--hs-line-strong);
    border-radius: 0.25rem;
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-body);
    font-size: 0.85rem;
    font-weight: 700;
    line-height: 1;
  }

  .hs-od-fine[open] > summary::before {
    content: '–';
  }

  .hs-od-fine > summary span {
    color: var(--hs-dim);
    font-family: var(--hs-font-body);
    font-size: var(--hs-text-label);
    font-weight: 600;
    letter-spacing: 0;
    text-transform: none;
  }

  .hs-od-fine > summary:focus-visible {
    border-radius: 0.25rem;
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-od-fine-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.6rem 0.75rem;
    padding-top: 0.55rem;
  }

  .hs-od-check {
    display: flex;
    align-items: center;
    align-self: end;
    gap: 0.45rem;
    min-height: 2.75rem;
    color: var(--hs-ink);
    font-size: var(--hs-text-ui);
    font-weight: 600;
    cursor: pointer;
  }

  .hs-od-check input {
    width: 1.15rem;
    height: 1.15rem;
    flex: none;
    accent-color: var(--hs-gold);
  }

  .hs-od-fine-note {
    margin: 0.45rem 0 0;
    color: var(--hs-dim);
    font-size: var(--hs-text-label);
    line-height: 1.45;
  }

  .hs-od-counter {
    display: grid;
    gap: 0.45rem;
    padding: 0.65rem 0.8rem;
    border-left: 3px solid var(--hs-gold);
    background: rgb(230 179 75 / 0.07);
  }

  .hs-od-counter-top {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.35rem;
  }

  .hs-od-counter-top strong {
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-od-counter-top span {
    color: var(--hs-ink);
    font-size: var(--hs-text-ui);
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-od-counter-detail {
    margin: 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
  }

  .hs-od-counter-note {
    margin: 0;
    color: var(--hs-ink);
    font-size: var(--hs-text-ui);
    line-height: 1.45;
  }

  :global(.hs-od-match) {
    justify-self: start;
    min-height: 2.6rem;
    font-weight: 800;
  }

  .hs-od-rfa {
    margin: 0;
    padding: 0.5rem 0.7rem;
    border-left: 3px solid var(--hs-gold);
    background: rgb(230 179 75 / 0.07);
    color: var(--hs-ink);
    font-size: var(--hs-text-ui);
    line-height: 1.45;
  }

  .hs-od-rfa strong {
    font-weight: 800;
  }

  .hs-od-preview {
    display: grid;
    gap: 0.4rem;
    padding-top: 0.6rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-od-preview-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hs-od-preview-top p {
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
    margin: 0;
    color: var(--hs-ink);
    font-size: var(--hs-text-ui);
  }

  .hs-od-preview-top strong {
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .hs-od-preview-text {
    margin: 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-ui);
    line-height: 1.45;
  }

  .hs-od-preview-rival {
    margin: 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 700;
  }

  .hs-od-preview-violation {
    margin: 0;
    color: var(--hs-bad);
    font-size: var(--hs-text-label);
    font-weight: 700;
    line-height: 1.4;
  }

  .hs-od-offer-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: 0.55rem;
    padding-top: 0.55rem;
  }

  :global(.hs-od-preview-btn) {
    min-height: 3rem;
    padding-inline: 1.1rem;
    font-weight: 700;
  }

  :global(.hs-od-submit) {
    flex: 1 1 11rem;
    max-width: 22rem;
    min-height: 3rem;
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.28),
      0 12px 26px -12px color-mix(in oklab, var(--hs-rim) 75%, transparent);
  }

  :global(.hs-od-withdraw) {
    min-height: 3rem;
    padding-inline: 0.9rem;
    color: var(--hs-bad);
    font-weight: 700;
  }

  :global(.hs-od-withdraw:hover:not(:disabled)) {
    background: color-mix(in oklab, var(--hs-bad) 12%, transparent);
  }

  .hs-od-snt-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem 0.75rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-od-snt-copy {
    flex: 1 1 12rem;
    margin: 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
    line-height: 1.4;
  }

  .hs-od-facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(7.5rem, 1fr));
    gap: 0;
    margin: 0;
    padding-top: 0.7rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-od-facts > div {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
    padding: 0.1rem 0.85rem;
    border-left: 1px solid var(--hs-line-soft);
  }

  .hs-od-facts > div:first-child {
    padding-left: 0;
    border-left: 0;
  }

  .hs-od-facts dt {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .hs-od-facts dd {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  /* Sign-and-trade dialog (portalled under .hs-theme, so it keeps its own tokens) */
  .hs-od-snt-head {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
    padding-right: 2rem;
  }

  .hs-od-snt-title {
    font-family: var(--hs-font-display);
    font-size: clamp(1.6rem, 3vw, 2.1rem);
    font-weight: 800;
    line-height: 0.95;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }

  .hs-od-snt-desc {
    margin: 0.2rem 0 0;
    color: var(--hs-muted);
    font-size: var(--hs-text-ui);
    line-height: 1.5;
  }

  .hs-od-snt-body {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
    padding-top: 0.85rem;
  }

  .hs-od-snt-fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
  }

  .hs-od-snt-group {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }

  .hs-od-snt-group-title {
    margin: 0;
    padding-bottom: 0.35rem;
    border-bottom: 1px solid var(--hs-line-soft);
    color: var(--hs-muted);
    font-family: var(--hs-font-display);
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-od-snt-list {
    display: grid;
    max-height: 13.5rem;
    overflow-y: auto;
  }

  .hs-od-snt-row {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.45rem 0.2rem;
    border-bottom: 1px solid var(--hs-line-soft);
    font-size: var(--hs-text-ui);
    cursor: pointer;
  }

  .hs-od-snt-row:hover {
    background: rgb(243 241 235 / 0.04);
  }

  .hs-od-snt-row input {
    width: 1.15rem;
    height: 1.15rem;
    flex: none;
    accent-color: var(--hs-gold);
  }

  .hs-od-snt-row-copy {
    display: flex;
    flex: 1 1 auto;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.6rem;
    min-width: 0;
  }

  .hs-od-snt-row-copy strong {
    overflow: hidden;
    color: var(--hs-ink);
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-od-snt-row-copy span {
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .hs-od-snt-empty {
    margin: 0;
    padding: 0.45rem 0.2rem;
    color: var(--hs-dim);
    font-size: var(--hs-text-label);
  }

  .hs-od-snt-projection {
    margin: 0;
    padding: 0.55rem 0.7rem;
    border-left: 3px solid var(--hs-rim);
    background: rgb(243 241 235 / 0.035);
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
    line-height: 1.55;
  }

  .hs-od-snt-projection strong {
    color: var(--hs-ink);
  }

  .hs-od-snt-hint {
    margin: 0;
    color: var(--hs-gold-bright);
    font-size: var(--hs-text-label);
    font-weight: 700;
  }

  /* Responsive */
  @media (min-width: 1024px) {
    .hs-od {
      gap: 1.05rem;
      padding: 1.2rem 1.35rem 1.3rem;
    }

    .hs-od-market-grid {
      gap: 1.2rem;
    }

    .hs-od-market-grid {
      grid-template-columns: minmax(17.5rem, 22rem) minmax(0, 1fr);
    }

    .hs-od-fa-list {
      max-height: 46rem;
      overflow-y: auto;
      padding-right: 0.3rem;
      scrollbar-width: thin;
    }
  }

  @media (min-width: 1280px) {
    .hs-od-market-main {
      padding-left: 1.35rem;
      border-left: 1px solid var(--hs-line-soft);
    }

    .hs-od-dos-body {
      grid-template-columns: minmax(13rem, 0.82fr) minmax(21rem, 1.18fr);
      gap: 1.2rem;
      align-items: start;
    }

    .hs-od-pitch + .hs-od-offer {
      padding-left: 1.2rem;
      border-left: 1px solid var(--hs-line-soft);
    }

    .hs-od-dos-well {
      width: 6.25rem;
      height: 7rem;
    }
  }

  @media (max-width: 1023px) {
    .hs-od-head-side {
      flex: 1 1 100%;
      justify-items: start;
      margin-left: 0;
    }

    .hs-od-actions {
      justify-content: flex-start;
    }

    .hs-od-head-note {
      text-align: left;
    }

    .hs-od-cap {
      grid-template-columns: auto auto minmax(0, 1fr);
    }

    .hs-od-cap-side {
      grid-column: 1 / -1;
    }

    .hs-od-capbar {
      grid-column: 1 / -1;
      order: 4;
    }

    .hs-od-fa-list {
      max-height: 24rem;
      overflow-y: auto;
      padding-right: 0.25rem;
      scrollbar-width: thin;
    }
  }

  @media (max-width: 759px) {
    .hs-od {
      padding: 0.9rem 0.8rem 1rem;
    }

    .hs-od-title {
      font-size: clamp(1.85rem, 8vw, 2.4rem);
    }

    .hs-od-actions {
      width: 100%;
    }

    .hs-od-actions :global(.ui-btn) {
      flex: 1 1 auto;
      justify-content: center;
    }

    .hs-od-cap {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.55rem 0.75rem;
    }

    .hs-od-stat {
      min-width: 0;
    }

    .hs-od-stat + .hs-od-stat {
      padding-left: 0.75rem;
    }

    .hs-od-card-main,
    .hs-od-card[data-solo='true'] .hs-od-card-main {
      grid-template-columns: 6.1rem minmax(0, 1fr);
      gap: 0.7rem;
    }

    .hs-od-well,
    .hs-od-card[data-solo='true'] .hs-od-well {
      min-height: 8.5rem;
    }

    .hs-od-name,
    .hs-od-card[data-solo='true'] .hs-od-name {
      font-size: 1.5rem;
    }

    .hs-od-card-foot :global(.ui-btn),
    .hs-od-card[data-solo='true'] .hs-od-card-foot :global(.ui-btn) {
      flex: 1 1 100%;
    }

    .hs-od-dos-head {
      grid-template-columns: auto minmax(0, 1fr);
    }

    .hs-od-dos-head > :last-child {
      grid-column: 1 / -1;
      justify-self: start;
    }

    .hs-od-dos-well {
      width: 4.5rem;
      height: 5.25rem;
    }

    .hs-od-dos-name {
      font-size: clamp(1.7rem, 8vw, 2.1rem);
    }

    .hs-od-facts > div {
      padding: 0.25rem 0.65rem;
    }

    .hs-od-facts > div:nth-child(odd) {
      padding-left: 0;
      border-left: 0;
    }

    .hs-od-fine-grid,
    .hs-od-snt-fields {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 440px) {
    .hs-od-pitch-grid {
      gap: 0.55rem 0.65rem;
    }

    .hs-od-card-main,
    .hs-od-card[data-solo='true'] .hs-od-card-main {
      grid-template-columns: 5.4rem minmax(0, 1fr);
    }

    .hs-od-facts {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-od-card,
    .hs-od-card:hover,
    .hs-od-progress i {
      transition: none;
      transform: none;
    }
  }
</style>
