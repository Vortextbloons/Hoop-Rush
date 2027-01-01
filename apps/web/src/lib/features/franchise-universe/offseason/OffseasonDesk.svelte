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
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { formatMillions } from '#lib/format.js';
  import { formatPositions } from '#lib/player-positions.js';
  import { useUniverseController } from '../universe-context.js';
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
    portraitByPlayerIdOf,
    roleExpectationLabel,
    teamColorsOf,
    teamIdentityOf,
    userRosterOf,
    userTeamOf,
    waveLabel,
  } from '../universe-presentation.js';
  import { ownerAbbrOf } from '../universe-presentation-teams.ts';
  import { salaryFromMillions } from '../universe-presentation-money.js';
  import OffseasonFreeAgency from './OffseasonFreeAgency.svelte';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  const team = $derived(userTeamOf(run));
  const portraitByPlayerId = $derived(portraitByPlayerIdOf(run));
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
  const noDecisionsAtAll = $derived(totalDecisions === 0);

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
                <Meter
                  class="hs-od-progress"
                  value={settledCount}
                  min={0}
                  max={totalDecisions}
                  size="sm"
                  tone="accent"
                  ariaLabel="Contract decisions settled"
                  valueText={`${settledCount} of ${totalDecisions} settled`}
                />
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
                        <PlayerPortrait
                          playerId={opt.playerId}
                          displayName={opt.displayName}
                          descriptor={portraitByPlayerId.get(opt.playerId)}
                          variant="cutout"
                          frame="card"
                        />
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
                        <PlayerPortrait
                          playerId={cand.playerId}
                          displayName={cand.displayName}
                          descriptor={portraitByPlayerId.get(cand.playerId)}
                          variant="cutout"
                          frame="card"
                        />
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
                                <Button
                                  variant="chip"
                                  aria-pressed={years === yearOption}
                                  onclick={() => {
                                    extYearsDraft = { ...extYearsDraft, [cand.playerId]: String(yearOption) };
                                  }}
                                >
                                  {yearOption}
                                </Button>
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

        <OffseasonFreeAgency {run} {offseason} />
      {/if}
    {/if}
  </section>
</div>
