<script lang="ts">
  import type {
    FranchiseId,
    OffseasonContractOption,
    OffseasonContractType,
    OffseasonSigningTool,
    PlayerId,
    UniverseOffseasonBoard,
    UniverseOffseasonFreeAgentView,
    UniverseOffseasonOfferResult,
    UniverseRoleExpectation,
    UniverseState,
  } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, ArrowRight, CalendarDays, Gavel, Handshake, Lock, Sparkles } from '@lucide/svelte';
  import { Dialog } from 'bits-ui';
  import { developmentStaffScoreForTeam } from '@hoop-rush/engine';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import { useUniverseController } from '../universe-context.js';
  import {
    capPresentationForState,
    contractTypeLabel,
    displayDollarYearLabelForRun,
    displayMillionsInputOf,
    formatMoneyForScenario,
    motivationLabel,
    negotiationStatusLabel,
    optionTypeLabel,
    PITCH_DIMENSIONS,
    appearanceByPlayerIdOf,
    roleExpectationLabel,
    teamColorsOf,
    teamIdentityOf,
    userRosterOf,
    userTeamOf,
    waveLabel,
  } from '../universe-presentation.js';
  import { ownerAbbrOf } from '../universe-presentation-teams.ts';
  import { salaryFromMillions } from '../universe-presentation-money.js';
  import {
    bidFormForFreeAgent,
    bidSalaryInputForAsk,
    maxedSalaryInputForTool,
    salaryAfterToolChange,
  } from './free-agency-offer-defaults.js';

  let { run, offseason }: { run: UniverseState; offseason: UniverseOffseasonBoard } = $props();

  const controller = useUniverseController();
  const team = $derived(userTeamOf(run));
  const appearanceByPlayerId = $derived(appearanceByPlayerIdOf(run));
  const scenarioId = $derived(run.header.scenarioId);
  const teamById = $derived(new Map(run.teams.map((entry) => [entry.teamId, entry])));
  const roster = $derived(userRosterOf(run));
  const userAssets = $derived(
    run.draftAssets.filter((asset) => asset.ownerTeamId === run.userTeamId).sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );
  const capPresentation = $derived(capPresentationForState(run, controller.capSummary));

  // The form opens pre-filled for the first unsigned free agent (current
  // wave first), so the salary shows his ask — or his filed bid — from the
  // first paint instead of a placeholder the effect corrects later.
  const initialFreeAgent =
    offseason.freeAgents.find((fa) => !fa.signed && fa.wave === offseason.currentWave) ??
    offseason.freeAgents.find((fa) => !fa.signed) ??
    null;
  const initialBidForm =
    initialFreeAgent === null
      ? null
      : bidFormForFreeAgent(initialFreeAgent, offseason.capSheet.tools, run.userTeamId, run.header.scenarioId);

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

  let faSearch = $state('');
  let faWaveFilter = $state<'current' | 'all'>('current');
  let activeFaId = $state<string | null>(null);
  let bidTool = $state<OffseasonContractType>(initialBidForm?.contractType ?? 'full-mle');
  let bidSalaryM = $state(initialBidForm?.salaryM ?? '6.0');
  // A manually typed salary is never auto-refilled; only selection, a tool
  // pick on an untouched form, or the shortcuts below may reset it.
  let salaryEdited = $state(initialBidForm?.salaryEdited ?? false);
  let bidYears = $state(initialBidForm?.years ?? '2');
  let bidOption = $state<OffseasonContractOption>(initialBidForm?.option ?? 'none');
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

  // The dossier resolves against every unsigned free agent, not just the
  // filtered list, so searching or filtering never drops the player (and
  // their in-progress offer) the user is negotiating with.
  const allUnsignedFreeAgents = $derived(offseason.freeAgents.filter((fa) => !fa.signed));
  const activeFa = $derived(
    activeFaId === null ? (visibleFreeAgents[0] ?? null) : (allUnsignedFreeAgents.find((fa) => fa.playerId === activeFaId) ?? null),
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
  // Open the room on the top free agent so the meeting panel is populated;
  // the derived fallback above covers the first render before this runs.
  // Selection only resets deliberately: when the selected player leaves the
  // unsigned board (signed/wave resolved), fall forward to the top visible
  // free agent instead of going blank mid-negotiation.
  $effect(() => {
    if (activeFaId !== null && allUnsignedFreeAgents.every((fa) => fa.playerId !== activeFaId)) {
      const first = visibleFreeAgents[0];
      if (first !== undefined) selectFreeAgent(first);
      else activeFaId = null;
      return;
    }
    if (offseason?.stage === 'free-agency' && activeFaId === null && visibleFreeAgents.length > 0) {
      const first = visibleFreeAgents[0];
      if (first !== undefined) selectFreeAgent(first);
    }
  });
  const selectedTool = $derived(offseason?.capSheet.tools.find((tool) => tool.tool === bidTool) ?? null);
  const askBidInput = $derived(
    activeFa === null || selectedTool === null ? null : bidSalaryInputForAsk(activeFa.expectedSalaryDollars, selectedTool, scenarioId),
  );
  const maxedBidInput = $derived(selectedTool === null ? null : maxedSalaryInputForTool(selectedTool, scenarioId));
  const bidSalaryNote = $derived.by(() => {
    if (activeFa === null || selectedTool === null) return null;
    const toolLabel = contractTypeLabel(selectedTool.tool);
    const bidSim = salaryFromMillions(bidSalaryM, scenarioId);
    if (bidSim === null) return { tone: 'bad', text: 'Enter a salary of at least $0.1M/yr.' };
    if (selectedTool.tool === 'veteran-minimum') {
      return { tone: 'muted', text: `Veteran Minimum pays exactly ${money(selectedTool.maxSalaryDollars)}/yr.` };
    }
    if (bidSim > selectedTool.maxSalaryDollars) {
      return {
        tone: 'bad',
        text: `Above the ${toolLabel} max of ${money(selectedTool.maxSalaryDollars)} — lower the salary or pick a bigger tool.`,
      };
    }
    if (bidSalaryM === askBidInput && activeFa.expectedSalaryDollars > selectedTool.maxSalaryDollars) {
      return { tone: 'good', text: `Filled to the ${toolLabel} max — his ask is ${money(activeFa.expectedSalaryDollars)}/yr.` };
    }
    if (bidSalaryM === askBidInput) {
      return { tone: 'good', text: `At his ask of ${money(activeFa.expectedSalaryDollars)}/yr — adjust the number freely.` };
    }
    if (bidSalaryM === maxedBidInput) {
      return { tone: 'good', text: `Maxed the ${toolLabel} at ${money(selectedTool.maxSalaryDollars)}/yr.` };
    }
    const askSim = salaryFromMillions(displayMillionsInputOf(activeFa.expectedSalaryDollars, scenarioId), scenarioId);
    if (askSim !== null && bidSim > askSim) {
      return { tone: 'muted', text: `Above his ask of ${money(activeFa.expectedSalaryDollars)}/yr — that should sharpen his interest.` };
    }
    return { tone: 'muted', text: `Below his ask of ${money(activeFa.expectedSalaryDollars)}/yr.` };
  });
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
    salaryEdited = true;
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
    // Opens at the camp's ask clamped to the preferred tool's max (a filed
    // bid restores its own terms instead); the salary stays freely editable.
    const form = bidFormForFreeAgent(fa, offseason.capSheet.tools, run.userTeamId, scenarioId);
    bidTool = form.contractType;
    bidSalaryM = form.salaryM;
    salaryEdited = form.salaryEdited;
    bidYears = form.years;
    bidOption = form.option;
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

  function selectTool(tool: OffseasonSigningTool): void {
    bidTool = tool.tool;
    offerPreview = null;
    if (activeFa !== null) {
      bidSalaryM = salaryAfterToolChange(bidSalaryM, salaryEdited, activeFa, tool, scenarioId);
    }
    const years = Number(bidYears);
    if (Number.isFinite(years) && years > tool.maxYears) {
      bidYears = String(tool.maxYears);
      if (tool.maxYears < 2) bidOption = 'none';
    }
  }

  function useAskSalary(): void {
    if (askBidInput === null) return;
    bidSalaryM = askBidInput;
    salaryEdited = false;
    offerPreview = null;
    previewError = null;
  }

  function useMaxSalary(): void {
    if (maxedBidInput === null) return;
    bidSalaryM = maxedBidInput;
    salaryEdited = true;
    offerPreview = null;
    previewError = null;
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
</script>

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
          <Button
            variant="surface"
            class="hs-od-fa"
            aria-pressed={activeFaId === fa.playerId || (activeFaId === null && activeFa?.playerId === fa.playerId)}
            data-active={activeFa?.playerId === fa.playerId ? 'true' : undefined}
            onclick={() => selectFreeAgent(fa)}
          >
            <span class="hs-od-fa-face" aria-hidden="true">
              <PlayerPortrait
                playerId={fa.playerId}
                displayName={fa.displayName}
                appearance={appearanceByPlayerId.get(fa.playerId)}
                variant="circle"
              />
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
          </Button>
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
                <PlayerPortrait
                  playerId={activeFa.playerId}
                  displayName={activeFa.displayName}
                  appearance={appearanceByPlayerId.get(activeFa.playerId)}
                  variant="cutout"
                  frame="card"
                />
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
                    <Button
                      variant="surface"
                      class="hs-od-tool"
                      aria-pressed={bidTool === tool.tool}
                      disabled={!tool.available || !waveOpen || controller.busy}
                      title={tool.reason}
                      onclick={() => selectTool(tool)}
                    >
                      <strong>{contractTypeLabel(tool.tool)}</strong>
                      <span>{tool.available ? `Max ${money(tool.maxSalaryDollars)}` : 'Unavailable'}</span>
                    </Button>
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
                          salaryEdited = true;
                        }}
                      />
                      <span class="hs-od-affix" aria-hidden="true">M</span>
                    </span>
                  </label>
                  <div class="hs-od-field hs-od-field-years">
                    <span class="hs-od-micro">Years</span>
                    <div class="hs-od-pills" role="group" aria-label="Offer length in years">
                      {#each bidYearOptions as yearOption (yearOption)}
                        <Button
                          variant="chip"
                          aria-pressed={Number(bidYears) === yearOption}
                          disabled={!waveOpen}
                          onclick={() => {
                            bidYears = String(yearOption);
                            if (yearOption < 2) bidOption = 'none';
                            offerPreview = null;
                          }}
                        >
                          {yearOption}
                        </Button>
                      {/each}
                    </div>
                  </div>
                </div>

                {#if bidSalaryNote !== null}
                  {@const note = bidSalaryNote}
                  <p class="hs-od-bid-note" data-tone={note.tone}>{note.text}</p>
                {/if}
                {#if selectedTool !== null && selectedTool.tool !== 'veteran-minimum'}
                  {@const tool = selectedTool}
                  <div class="hs-od-bid-quick" role="group" aria-label="Salary shortcuts">
                    <Button
                      variant="chip"
                      disabled={!waveOpen || controller.busy || bidSalaryM === askBidInput}
                      onclick={() => useAskSalary()}
                    >
                      Use ask{activeFa !== null && activeFa.expectedSalaryDollars > tool.maxSalaryDollars
                        ? ` · ${contractTypeLabel(tool.tool)} max`
                        : ''}
                    </Button>
                    <Button
                      variant="chip"
                      disabled={!waveOpen || controller.busy || bidSalaryM === maxedBidInput}
                      onclick={() => useMaxSalary()}
                    >
                      Max {contractTypeLabel(tool.tool)}
                    </Button>
                  </div>
                {/if}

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

            <StatGrid class="hs-od-facts" columns={5} mobile={2} gap="sm" aria-label="Cap context">
              <StatTile label="Payroll" value={money(offseason.capSheet.payrollDollars)} />
              <StatTile label="Cap space" value={money(offseason.capSheet.capSpaceDollars)} />
              <StatTile
                label={`${contractTypeLabel(bidTool)} max`}
                value={selectedTool !== null ? money(selectedTool.maxSalaryDollars) : '—'}
              />
              <StatTile
                label="Your bid"
                value={activeFa.userOffer !== null
                  ? `${money(activeFa.userOffer.firstYearSalaryDollars)}/yr · ${String(activeFa.userOffer.years)}yr`
                  : 'None yet'}
              />
              <StatTile label="First apron" value={moneyOf(capPresentation.lines.firstApronDollars)} />
            </StatGrid>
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
            : 'cap space if they are under the cap'}), fully guaranteed for 1–4 years, then trades him to you. His ask is
          {money(activeFa.expectedSalaryDollars)}/yr and the deal box opens on it — adjust it to fit. You are hard-capped at the first
          apron, the package must clear league trade review, and the player must want the move.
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
