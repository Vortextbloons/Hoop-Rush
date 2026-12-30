<script lang="ts">
  import type {
    FranchiseId,
    HotSeatOffseasonFreeAgentView,
    HotSeatOffseasonOfferResult,
    HotSeatState,
    OffseasonContractOption,
    OffseasonContractType,
    PlayerId,
  } from '@hoop-rush/data-contracts';
  import {
    ArrowLeftRight,
    ArrowRight,
    CheckCircle2,
    Eye,
    FastForward,
    Lock,
    Sparkles,
    UserCheck,
    XCircle,
  } from '@lucide/svelte';
  import CapBar from '#lib/components/CapBar.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import { formatMillions } from '#lib/format.js';
  import HotSeatTradeRoom from './HotSeatTradeRoom.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    assetShortLabel,
    capThresholdsForScenario,
    capTierLabel,
    capTierTone,
    contractTypeLabel,
    deadlineStatusOf,
    displayDollarsOf,
    formatMoneyForScenario,
    moodDotColor,
    motivationLabel,
    patienceBandLabel,
    patienceBandTone,
    prospectInitials,
    simulationDollarsFromDisplay,
    teamIdentityOf,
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
  const thresholds = $derived(capThresholdsForScenario(scenarioId));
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

  // Draft room state
  const lottery = $derived(controller.lotteryView);
  const draftBoard = $derived(controller.draftBoard);
  const draftLoading = $derived(
    controller.queryLoading['draft'] === true || controller.queryLoading['lottery'] === true,
  );
  const draftError = $derived(
    controller.queryErrors['draft'] ?? controller.queryErrors['lottery'] ?? null,
  );
  let draftSearch = $state('');
  let draftPosFilter = $state<'ALL' | 'PG' | 'SG' | 'SF' | 'PF' | 'C'>('ALL');
  let selectedProspectId = $state<string | null>(null);

  const filteredProspects = $derived.by(() => {
    const entries = draftBoard?.entries ?? [];
    const q = draftSearch.trim().toLowerCase();
    return entries.filter((entry) => {
      if (entry.drafted) return false;
      if (draftPosFilter !== 'ALL' && entry.scouted.primaryPosition !== draftPosFilter) {
        return false;
      }
      if (q !== '' && !entry.scouted.displayName.toLowerCase().includes(q)) return false;
      return true;
    });
  });

  const selectedProspect = $derived(
    selectedProspectId === null
      ? (filteredProspects[0] ?? null)
      : (draftBoard?.entries.find(
          (e) => e.scouted.prospectId === selectedProspectId && !e.drafted,
        ) ??
          filteredProspects[0] ??
          null),
  );

  const workoutIds = $derived(new Set(run.draft?.workoutProspectIds ?? []));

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
      ? null
      : (offseason?.freeAgents.find((fa) => fa.playerId === activeFaId) ?? null),
  );

  const availableTools = $derived(offseason?.capSheet.tools.filter((tool) => tool.available) ?? []);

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
  }

  function currentBidSimInput(): {
    readonly contractType: OffseasonContractType;
    readonly firstYearSalaryDollars: number;
    readonly years: number;
    readonly option: OffseasonContractOption;
  } | null {
    const millions = Number(bidSalaryM);
    const years = Math.max(1, Math.min(4, Math.round(Number(bidYears))));
    if (!Number.isFinite(millions) || millions <= 0) return null;
    const simDollars = simulationDollarsFromDisplay(Math.round(millions * 1_000_000), scenarioId);
    if (simDollars <= 0) return null;
    const option: OffseasonContractOption = years >= 2 ? bidOption : 'none';
    return { contractType: bidTool, firstYearSalaryDollars: simDollars, years, option };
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

  function ovrPct(val: number): number {
    return Math.min(100, Math.max(0, ((val - 40) / 59) * 100));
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
    { value: 'trade', label: 'Trade Room' },
    { value: 'draft', label: 'Draft' },
    { value: 'offseason', label: 'Offseason' },
    { value: 'picks', label: `Picks (${userAssets.length})` },
  ];
</script>

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
    <SegmentedControl
      label="Front Office section"
      value={section}
      onchange={(next) => controller.setFrontOfficeSection(next)}
      options={sectionOptions}
    />
  </div>

  {#if section === 'trade'}
    <HotSeatTradeRoom {controller} {run} />
  {:else if section === 'draft'}
    {#if run.phase !== 'lottery-and-draft'}
      <Panel as="section" padding="md" class="hs-glass grid gap-2">
        <p class="hs-kicker">Draft room</p>
        <h2 class="m-0 font-display text-2xl font-extrabold uppercase">Opens after the playoffs</h2>
        <p class="m-0 text-xs text-[var(--hs-muted)]">
          Finish the current season and playoffs to enter the lottery reveal and prospect board.
        </p>
      </Panel>
    {:else}
      <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid min-w-0 gap-4">
        <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div>
            <p class="hs-kicker">
              {draftBoard ? `${draftBoard.draftYear} NBA Draft` : 'Lottery & Draft'}
            </p>
            <h2 class="m-0 font-display text-3xl leading-none font-extrabold uppercase">
              {draftBoard?.completed
                ? 'Draft complete'
                : draftBoard?.onClock
                  ? `Pick #${draftBoard.currentPickNumber} · You are on the clock`
                  : 'Lottery & Draft Room'}
            </h2>
          </div>

          <div class="flex flex-wrap gap-2">
            {#if draftBoard?.completed}
              <Button
                size="sm"
                tone="primary"
                disabled={controller.busy}
                onclick={() =>
                  void controller.dispatch(
                    { type: 'run-hot-seat-draft' },
                    { busyLabel: 'Opening offseason…' },
                  )}
              >
                Start offseason <ArrowRight size={14} aria-hidden="true" />
              </Button>
            {:else if lottery !== null && !lottery.fullyRevealed}
              <Button
                size="sm"
                tone="primary"
                disabled={controller.busy}
                onclick={() =>
                  void controller.dispatch(
                    { type: 'reveal-hot-seat-lottery', entries: 1 },
                    { busyLabel: 'Revealing lottery card…' },
                  )}
              >
                Reveal next card
              </Button>
              <Button
                size="sm"
                tone="secondary"
                disabled={controller.busy}
                onclick={() =>
                  void controller.dispatch(
                    {
                      type: 'reveal-hot-seat-lottery',
                      entries: Math.max(1, lottery.totalEntries - lottery.revealCount),
                    },
                    { busyLabel: 'Revealing full lottery…' },
                  )}
              >
                Reveal all
              </Button>
            {:else if draftBoard !== null && !draftBoard.onClock}
              <Button
                size="sm"
                tone="primary"
                disabled={controller.busy}
                onclick={() =>
                  void controller.dispatch(
                    { type: 'simulate-hot-seat-draft-picks' },
                    { busyLabel: 'Simulating picks…' },
                  )}
              >
                <FastForward size={14} aria-hidden="true" />
                {draftBoard.nextUserPickNumber
                  ? `Sim to pick #${draftBoard.nextUserPickNumber}`
                  : 'Finish draft'}
              </Button>
            {/if}
            {#if draftBoard !== null && !draftBoard.completed}
              <Badge tone="neutral">Workouts: {draftBoard.workoutsRemaining} / 3</Badge>
              <Button
                size="sm"
                tone="ghost"
                disabled={controller.busy}
                onclick={() =>
                  void controller.dispatch(
                    { type: 'run-hot-seat-draft' },
                    { busyLabel: 'Auto-completing draft…' },
                  )}
              >
                Auto-draft rest
              </Button>
            {/if}
          </div>
        </div>

        {#if draftLoading && draftBoard === null && lottery === null}
          <LoadingState variant="skeleton" lines={5} title="Loading draft room" />
        {:else if draftError !== null}
          <Alert tone="danger" title="Draft room failed to load">
            {draftError}
            {#snippet actions()}
              <Button
                size="sm"
                tone="secondary"
                onclick={() => {
                  void controller.ensureLottery(true);
                  void controller.ensureDraftBoard(true);
                }}
              >
                Retry
              </Button>
            {/snippet}
          </Alert>
        {:else if lottery === null || draftBoard === null}
          <div class="flex flex-wrap items-center justify-between gap-3">
            <p class="m-0 text-sm text-[var(--hs-muted)]">
              Open the lottery envelope draw to set draft order and unlock your scouting board.
            </p>
            <Button
              tone="primary"
              disabled={controller.busy}
              onclick={() =>
                void controller.dispatch(
                  { type: 'reveal-hot-seat-lottery', entries: 1 },
                  { busyLabel: 'Opening lottery…' },
                )}
            >
              Start lottery reveal
            </Button>
          </div>
        {:else}
          <section class="grid gap-2" aria-label="Lottery reveal">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="hs-kicker">
                Lottery board ({lottery.revealCount} / {lottery.totalEntries} revealed)
              </span>
              {#if lottery.conveyances.length > 0}
                <Badge tone="accent">{lottery.conveyances.length} obligation(s) settled</Badge>
              {/if}
            </div>
            {#if lottery.picks.length === 0}
              <p class="m-0 text-xs text-[var(--hs-muted)]">
                No envelopes opened yet. Reveal the first pick to begin.
              </p>
            {:else}
              <div class="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                {#each lottery.picks as entry (entry.finalPick)}
                  {@const original = teamById.get(entry.teamId)}
                  {@const topFour = entry.finalPick <= 4}
                  <div
                    class={[
                      'flex min-w-0 items-center justify-between gap-2 rounded-[0.35rem] border px-2.5 py-2',
                      entry.ownerTeamId === run.userTeamId
                        ? 'border-[var(--hs-rim)] bg-[color-mix(in_oklab,var(--hs-rim)_14%,transparent)]'
                        : topFour
                          ? 'border-[rgb(244_245_248/0.35)] bg-[rgb(244_245_248/0.06)]'
                          : 'border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.5)]',
                    ]}
                  >
                    <div class="flex min-w-0 items-center gap-2">
                      <span class="hs-num w-7 text-xl font-extrabold">#{entry.finalPick}</span>
                      {#if original}
                        <TeamLogo
                          team={teamIdentityOf(original)}
                          seasonKey={run.seasonKey}
                          size="xs"
                        />
                      {/if}
                      <div class="min-w-0">
                        <strong class="block truncate text-xs font-semibold">
                          {entry.displayName}
                        </strong>
                        <span class="hs-mono-num block text-[0.6875rem] text-[var(--hs-muted)]">
                          Pre #{entry.preLotterySlot} · {entry.oddsPct.toFixed(1)}%
                          {#if entry.protectedRetained}· Prot.{/if}
                        </span>
                      </div>
                    </div>
                    {#if entry.movement !== 0}
                      <Badge tone={entry.movement > 0 ? 'positive' : 'neutral'} class="shrink-0">
                        {entry.movement > 0 ? `↑+${entry.movement}` : `↓${entry.movement}`}
                      </Badge>
                    {/if}
                  </div>
                {/each}
              </div>
            {/if}
            {#if lottery.conveyances.length > 0}
              <Disclosure
                summary="Pick conveyances & protections"
                meta={`${lottery.conveyances.length} notes`}
              >
                <ul class="m-0 list-disc space-y-1 pl-4 text-xs text-[var(--hs-muted)]">
                  {#each lottery.conveyances as conv (conv.pickId)}
                    <li>{conv.note}</li>
                  {/each}
                </ul>
              </Disclosure>
            {/if}
          </section>

          {#if !draftBoard.completed}
            <div
              class="grid min-w-0 gap-4 border-t border-[var(--hs-line-soft)] pt-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.75fr)]"
            >
              <div class="grid min-w-0 content-start gap-3">
                <FilterBar
                  bind:search={draftSearch}
                  searchLabel="Search prospects"
                  searchPlaceholder="Search prospect name…"
                  options={[
                    { value: 'ALL', label: 'All' },
                    { value: 'PG', label: 'PG' },
                    { value: 'SG', label: 'SG' },
                    { value: 'SF', label: 'SF' },
                    { value: 'PF', label: 'PF' },
                    { value: 'C', label: 'C' },
                  ]}
                  value={draftPosFilter}
                  onchange={(next) => (draftPosFilter = next)}
                  countLabel={`${filteredProspects.length} left`}
                />

                <div class="grid max-h-[26rem] gap-1.5 overflow-y-auto pr-1">
                  {#each filteredProspects.slice(0, 35) as entry (entry.scouted.prospectId)}
                    {@const s = entry.scouted}
                    {@const active = selectedProspect?.scouted.prospectId === s.prospectId}
                    {@const workedOut = workoutIds.has(s.prospectId)}
                    <button
                      type="button"
                      onclick={() => (selectedProspectId = s.prospectId)}
                      class={[
                        'grid cursor-pointer grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-[0.35rem] border px-3 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--hs-rim)]',
                        active
                          ? 'border-[#f4f5f8] bg-[rgb(244_245_248/0.1)]'
                          : 'border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.5)] hover:border-[var(--hs-line-strong)]',
                      ]}
                    >
                      <span
                        class="grid h-10 w-10 place-items-center rounded-[0.3rem] border border-[var(--hs-line)] bg-[var(--hs-surface-2)] font-display text-sm font-extrabold"
                      >
                        {prospectInitials(s.displayName)}
                      </span>
                      <div class="grid min-w-0 gap-1">
                        <div class="flex flex-wrap items-center gap-1.5">
                          <strong class="truncate text-sm font-semibold">{s.displayName}</strong>
                          <Badge tone="neutral">{s.primaryPosition}</Badge>
                          {#if workedOut}
                            <Badge tone="positive">Worked out</Badge>
                          {/if}
                        </div>
                        <div class="hs-range-track" aria-hidden="true">
                          <span
                            class="hs-range-band"
                            style:left={`${ovrPct(s.floorOverall)}%`}
                            style:width={`${Math.max(4, ovrPct(s.ceilingOverall) - ovrPct(s.floorOverall))}%`}
                          ></span>
                          <span class="hs-range-pin" style:left={`${ovrPct(s.scoutedOverall)}%`}
                          ></span>
                        </div>
                        <p class="m-0 truncate text-[0.6875rem] text-[var(--hs-muted)]">
                          Age {s.age} · {s.compArchetype} · {s.floorOverall}/{s.scoutedOverall}/{s.ceilingOverall}
                        </p>
                      </div>
                      <span class="hs-num text-2xl font-extrabold">{s.scoutedOverall}</span>
                    </button>
                  {/each}
                </div>
              </div>

              <aside class="grid min-w-0 content-start gap-3">
                {#if selectedProspect !== null}
                  {@const s = selectedProspect.scouted}
                  {@const workedOut = workoutIds.has(s.prospectId)}
                  <Panel as="section" padding="md" class="hs-glass grid gap-3">
                    <div class="flex items-start justify-between gap-2">
                      <div>
                        <p class="hs-kicker">
                          {s.primaryPosition} · Age {s.age} · {workedOut
                            ? 'Full workout'
                            : s.scoutingLevel}
                        </p>
                        <h3 class="m-0 font-display text-2xl font-extrabold uppercase">
                          {s.displayName}
                        </h3>
                        <p class="m-0 text-xs text-[var(--hs-muted)]">{s.compArchetype}</p>
                      </div>
                      <div class="text-right">
                        <span class="block font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                          Scout
                        </span>
                        <strong class="hs-num text-4xl leading-none font-extrabold">
                          {s.scoutedOverall}
                        </strong>
                      </div>
                    </div>

                    <div class="grid gap-1.5">
                      <div
                        class="hs-mono-num flex justify-between text-[0.6875rem] text-[var(--hs-muted)]"
                      >
                        <span>Floor {s.floorOverall}</span>
                        <span class="text-[var(--hs-ink)]">Mid {s.scoutedOverall}</span>
                        <span>Ceil {s.ceilingOverall}</span>
                      </div>
                      <div class="hs-range-track" aria-hidden="true">
                        <span
                          class="hs-range-band"
                          style:left={`${ovrPct(s.floorOverall)}%`}
                          style:width={`${Math.max(4, ovrPct(s.ceilingOverall) - ovrPct(s.floorOverall))}%`}
                        ></span>
                        <span class="hs-range-pin" style:left={`${ovrPct(s.scoutedOverall)}%`}
                        ></span>
                      </div>
                    </div>

                    <div class="grid grid-cols-5 gap-1.5 text-center">
                      {#each [['SHO', s.skillTiers.shooting], ['CRE', s.skillTiers.creation], ['DEF', s.skillTiers.defense], ['REB', s.skillTiers.rebounding], ['ATH', s.skillTiers.athleticism]] as const as [label, grade] (label)}
                        <div
                          class="rounded border border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.55)] px-1 py-1.5"
                        >
                          <span class="block font-mono text-[0.625rem] text-[var(--hs-muted)]">
                            {label}
                          </span>
                          <strong class="font-display text-base font-extrabold">{grade}</strong>
                        </div>
                      {/each}
                    </div>

                    <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">{s.blurb}</p>

                    <div class="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        tone="secondary"
                        disabled={controller.busy ||
                          workedOut ||
                          draftBoard.workoutsRemaining === 0}
                        onclick={() =>
                          void controller.dispatch(
                            { type: 'scout-hot-seat-prospect', prospectId: s.prospectId },
                            { busyLabel: `Working out ${s.displayName}…` },
                          )}
                      >
                        <Eye size={14} aria-hidden="true" />
                        {workedOut ? 'Scouted' : `Workout (${draftBoard.workoutsRemaining} left)`}
                      </Button>
                      {#if draftBoard.onClock}
                        <Button
                          size="sm"
                          tone="primary"
                          disabled={controller.busy}
                          onclick={() =>
                            void controller.dispatch(
                              { type: 'make-hot-seat-draft-pick', prospectId: s.prospectId },
                              { busyLabel: `Drafting ${s.displayName}…` },
                            )}
                        >
                          Draft #{draftBoard.currentPickNumber}
                        </Button>
                      {/if}
                    </div>
                  </Panel>
                {/if}

                {#if draftBoard.picks.length > 0}
                  <Disclosure summary="Recent draft picks" meta={`${draftBoard.picks.length} made`}>
                    <div class="grid max-h-56 gap-1 overflow-y-auto text-xs">
                      {#each [...draftBoard.picks].reverse().slice(0, 20) as pick (pick.pickNumber)}
                        <div
                          class="flex items-center justify-between gap-2 border-b border-[var(--hs-line-soft)] py-1 last:border-0"
                        >
                          <span class="truncate">
                            <strong class="font-mono">#{pick.pickNumber}</strong>
                            {pick.prospectName}
                            <span class="text-[var(--hs-muted)]">({pick.primaryPosition})</span>
                          </span>
                          <span class="shrink-0 font-mono text-[var(--hs-muted)]">
                            {pick.teamId === run.userTeamId
                              ? team.abbreviation
                              : abbrOf(pick.teamId)}
                          </span>
                        </div>
                      {/each}
                    </div>
                  </Disclosure>
                {/if}
              </aside>
            </div>
          {/if}
        {/if}
      </Panel>
    {/if}
  {:else if section === 'offseason'}
    {#if run.phase !== 'options-extensions-fa'}
      <Panel as="section" padding="md" class="hs-glass grid gap-2">
        <p class="hs-kicker">Offseason pitch room</p>
        <h2 class="m-0 font-display text-2xl font-extrabold uppercase">Opens after the draft</h2>
        <p class="m-0 text-xs text-[var(--hs-muted)]">
          Finish the season, playoffs, and draft to open options, extensions, and free agency waves.
        </p>
      </Panel>
    {:else}
      <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid min-w-0 gap-4">
        <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div>
            <p class="hs-kicker">
              Offseason pitch room · {offseason ? waveLabel(offseason.currentWave) : 'Not started'}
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
              Open the offseason desk to decide team options, pitch early extensions, and bid in
              free agency waves.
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
                Cap space: {formatMoneyForScenario(offseason.capSheet.capSpaceDollars, scenarioId)}
              </span>
            </div>
            <CapBar
              payrollDollars={displayDollarsOf(offseason.capSheet.payrollDollars, scenarioId)}
              hardLimitDollars={thresholds.secondApronDisplay}
              capLineDollars={thresholds.capLineDisplay}
              firstApronDollars={thresholds.firstApronDisplay}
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

          {#if offseason.stage === 'options-and-extensions'}
            <section class="grid gap-2.5" aria-label="Team options">
              <p class="hs-kicker">Team options ({offseason.pendingOptions.length} pending)</p>
              {#if offseason.pendingOptions.length === 0}
                <p class="m-0 text-xs text-[var(--hs-muted)]">All team options resolved.</p>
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
                      <p class="mt-2 mb-3 text-xs text-[var(--hs-muted)]">{opt.recommendation}</p>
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
              <p class="hs-kicker">Early extensions ({offseason.extensionCandidates.length})</p>
              {#if offseason.extensionCandidates.length === 0}
                <p class="m-0 text-xs text-[var(--hs-muted)]">No eligible extensions right now.</p>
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
                          <p class="hs-mono-num m-0 text-[0.6875rem] text-[var(--hs-muted)]">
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
                            class={cand.accepted ? 'text-[var(--hs-good)]' : 'text-[var(--hs-bad)]'}
                          >
                            {cand.accepted ? 'Accepted' : 'Declined'}:
                          </strong>
                          {cand.reason}
                        </p>
                      {:else}
                        <div class="grid grid-cols-[1fr_5rem_auto] items-end gap-2">
                          <TextField
                            label="$/yr (M)"
                            size="sm"
                            type="number"
                            step="0.5"
                            min="1"
                            value={extSalaryOf(cand.playerId, cand.expectedSalaryDollars)}
                            oninput={(event) => {
                              extSalaryDraft = {
                                ...extSalaryDraft,
                                [cand.playerId]: (event.currentTarget as HTMLInputElement).value,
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
                                [cand.playerId]: (event.currentTarget as HTMLInputElement).value,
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
            <div class="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(19rem,0.85fr)]">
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
                        'flex cursor-pointer items-center justify-between gap-3 rounded-[0.35rem] border px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--hs-rim)]',
                        activeFaId === fa.playerId
                          ? 'border-[#f4f5f8] bg-[rgb(244_245_248/0.1)]'
                          : 'border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.5)] hover:border-[var(--hs-line-strong)]',
                      ]}
                    >
                      <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-1.5">
                          <strong class="truncate text-sm font-semibold">{fa.displayName}</strong>
                          <Badge tone="neutral">{fa.positions[0]}</Badge>
                          {#if fa.userOffer !== null}
                            <Badge tone="positive">Bid live</Badge>
                          {/if}
                        </div>
                        <p class="hs-mono-num m-0 text-[0.6875rem] text-[var(--hs-muted)]">
                          Age {fa.age} · {motivationLabel(fa.motivation)} · Ask {formatMoneyForScenario(
                            fa.expectedSalaryDollars,
                            scenarioId,
                          )}
                        </p>
                      </div>
                      <span class="hs-num text-2xl font-extrabold">{fa.overall}</span>
                    </button>
                  {/each}
                </div>
              </div>

              <aside class="grid min-w-0 content-start gap-3">
                {#if activeFa !== null}
                  <Panel as="section" padding="md" class="hs-glass grid gap-3">
                    <div>
                      <p class="hs-kicker">
                        {waveLabel(activeFa.wave)} · {motivationLabel(activeFa.motivation)}
                      </p>
                      <h3 class="m-0 font-display text-2xl font-extrabold uppercase">
                        {activeFa.displayName}
                      </h3>
                      <p class="hs-mono-num m-0 text-xs text-[var(--hs-muted)]">
                        {activeFa.overall} OVR · Ask {formatMoneyForScenario(
                          activeFa.expectedSalaryDollars,
                          scenarioId,
                        )}
                        {#if activeFa.birdRights && activeFa.incumbentTeamId === run.userTeamId}
                          · Bird rights
                        {/if}
                      </p>
                    </div>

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

                    <div class="grid grid-cols-3 gap-2">
                      <TextField
                        label="$/yr (M)"
                        size="sm"
                        type="number"
                        step="0.5"
                        min="0.5"
                        bind:value={bidSalaryM}
                      />
                      <Select label="Years" size="sm" bind:value={bidYears}>
                        <option value="1">1 yr</option>
                        <option value="2">2 yrs</option>
                        <option value="3">3 yrs</option>
                        <option value="4">4 yrs</option>
                      </Select>
                      <Select label="Option" size="sm" bind:value={bidOption}>
                        <option value="none">None</option>
                        <option value="team">Team</option>
                        <option value="player">Player</option>
                      </Select>
                    </div>

                    {#if previewError !== null}
                      <p class="m-0 text-xs font-semibold text-[var(--hs-bad)]">{previewError}</p>
                    {/if}

                    {#if offerPreview !== null}
                      <div
                        class="grid gap-1.5 rounded-[0.3rem] border border-[var(--hs-line)] bg-[rgb(10_12_16/0.6)] p-2.5 text-xs"
                      >
                        <div class="flex items-center justify-between gap-2">
                          <strong class="uppercase">
                            Interest: {offerPreview.interest.interestLabel}
                          </strong>
                          <Badge tone={offerPreview.interest.legal ? 'positive' : 'negative'}>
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
                        <p class="m-0 text-[var(--hs-muted)]">{offerPreview.interest.summary}</p>
                        {#if offerPreview.interest.rivalTeamName}
                          <p class="m-0 font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                            Top rival: {offerPreview.interest.rivalTeamName}
                          </p>
                        {/if}
                        {#each offerPreview.interest.violations as v (v.code)}
                          <p class="m-0 font-semibold text-[var(--hs-bad)]">{v.message}</p>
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
                        Submit bid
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
                  </Panel>
                {:else}
                  <Panel as="section" padding="md" class="hs-glass">
                    <p class="m-0 text-xs text-[var(--hs-muted)]">
                      Select any free agent to choose a cap tool, preview interest, and submit a
                      real offer.
                    </p>
                  </Panel>
                {/if}

                <Button
                  tone="primary"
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
              </aside>
            </div>
          {:else}
            <p class="m-0 text-sm text-[var(--hs-muted)]">
              Free agency complete. Advance to Progression to process growth and retirements.
            </p>
          {/if}
        {/if}
      </Panel>
    {/if}
  {:else}
    <Panel as="section" padding="md" class="hs-glass grid min-w-0 gap-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="hs-kicker">{team.abbreviation} draft cupboard ({userAssets.length})</p>
        <span class="font-mono text-[0.6875rem] text-[var(--hs-muted)]">
          Cap {formatMillions(thresholds.capLineDisplay)}
        </span>
      </div>
      {#if tradeLockReason !== null}
        <p class="m-0 flex items-center gap-1.5 font-mono text-[0.6875rem] text-[var(--hs-muted)]">
          <Lock size={12} class="shrink-0" aria-hidden="true" />
          <span>Shop disabled: {tradeLockReason}.</span>
        </p>
      {/if}
      {#if userAssets.length === 0}
        <p class="m-0 text-xs text-[var(--hs-muted)]">
          No owned future draft assets right now. Open the Trade Room to acquire picks.
        </p>
      {:else}
        <div class="grid min-w-0 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {#each userAssets as asset (asset.pickId)}
            {@const assetLabel = assetShortLabel(asset, abbrOf)}
            <div
              class="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-[0.3rem] border border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.5)] px-3 py-2 text-xs"
            >
              <div class="flex min-w-0 flex-1 items-center gap-2">
                <span class="min-w-0 truncate font-semibold">{assetLabel}</span>
                <Badge tone="neutral" class="shrink-0">{asset.protection}</Badge>
              </div>
              <Button
                size="sm"
                tone="ghost"
                class="shrink-0"
                disabled={!deadline.open || controller.busy}
                title={tradeLockReason ?? `Shop ${assetLabel} in Trade Room`}
                aria-label={tradeLockReason !== null
                  ? `Shop ${assetLabel} disabled: ${tradeLockReason}`
                  : `Shop ${assetLabel}`}
                onclick={() =>
                  controller.openShopTarget({ kind: 'draft-asset', assetId: asset.pickId })}
              >
                <ArrowLeftRight size={13} aria-hidden="true" />
                <span>Shop</span>
              </Button>
            </div>
          {/each}
        </div>
      {/if}
    </Panel>
  {/if}
</div>
