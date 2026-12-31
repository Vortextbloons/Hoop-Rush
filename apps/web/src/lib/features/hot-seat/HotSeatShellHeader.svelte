<script lang="ts">
  import { untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import {
    ArrowLeft,
    CheckCircle2,
    Film,
    LoaderCircle,
    Newspaper,
    SlidersHorizontal,
    TriangleAlert,
    Trophy,
    Zap,
  } from '@lucide/svelte';
  import CapBar from '#lib/components/CapBar.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { formatMillions } from '#lib/format.js';
  import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
  import Button from '#lib/components/ui/Button.svelte';
  import StepIndicator from '#lib/components/ui/StepIndicator.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import HotSeatSeatGauge from './HotSeatSeatGauge.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import { liveHotSeatIncomingOffers } from './hot-seat-trade.js';
  import {
    brandOfRun,
    canOpenFrozenReport,
    capPresentationForState,
    capTierLabel,
    capTierTone,
    clockLabelForRun,
    controllerTabForShellTab,
    deadlineStatusOf,
    displayDollarsOf,
    formatMoneyForScenario,
    isDarkLogoTeam,
    phaseLabel,
    regularSeasonPacingOf,
    seasonLoopSteps,
    shellTabForControllerTab,
    showsChallengeReport,
    showsOwnerPressure,
    teamIdentityOf,
    titlesWonByUser,
    userRecordOf,
    userTeamOf,
    variantOfRun,
    type MyNbaShellTab,
  } from './hot-seat-presentation.js';

  let {
    run,
    primaryAction = null,
  }: {
    run: HotSeatState;
    primaryAction?: { readonly label: string; readonly run: () => void } | null;
  } = $props();

  const controller = useHotSeatController();

  const capPresentation = $derived(capPresentationForState(run, controller.capSummary));
  const capLines = $derived(capPresentation.lines);
  const payrollDisplay = $derived(
    displayDollarsOf(capPresentation.payrollDollars, run.header.scenarioId),
  );

  $effect(() => {
    // Gate on the loading flag too, and untrack the fetch itself: this
    // effect reads the query state it triggers, so an untracked,
    // already-loading-aware ensure keeps the fetch from re-triggering
    // itself (effect_update_depth_exceeded).
    if (
      controller.standings === null &&
      controller.queryLoading['standings'] !== true &&
      controller.queryErrors['standings'] == null
    ) {
      untrack(() => void controller.ensureStandings());
    }
  });

  const standingsRow = $derived.by(() => {
    const data = controller.standings;
    if (data === null) return null;
    return [...data.west, ...data.east].find((row) => row.teamId === run.userTeamId) ?? null;
  });
  const seedLabel = $derived(
    standingsRow === null
      ? '—'
      : `${standingsRow.conference === 'east' ? 'East' : 'West'} #${String(standingsRow.seed)}`,
  );

  const team = $derived(userTeamOf(run));
  const record = $derived(userRecordOf(run));
  const pacing = $derived(regularSeasonPacingOf(run));
  const deadline = $derived(deadlineStatusOf(run));
  const outlook = $derived(controller.seatOutlook);
  const darkLogo = $derived(isDarkLogoTeam(team.teamId));
  const titles = $derived(titlesWonByUser(run));
  const steps = $derived(seasonLoopSteps(run.phase));
  const wireBadgeCount = $derived(controller.wireUnreadCount);
  const injuredCount = $derived(
    Object.values(run.season.health[run.userTeamId]?.players ?? {}).filter(
      (player) => player.injuryGamesRemaining > 0,
    ).length,
  );
  const liveOfferCount = $derived(liveHotSeatIncomingOffers(run).length);
  const primaryBusyLabel = $derived(
    controller.busy && controller.busyIsPrimaryAction ? controller.busyLabel : null,
  );
  const variant = $derived(variantOfRun(run));
  const brand = $derived(brandOfRun(run));
  const ownerPressure = $derived(showsOwnerPressure(variant));
  const shellTab = $derived(shellTabForControllerTab(controller.activeTab));
  const officeNeedsAction = $derived(
    (run.phase === 'lottery-and-draft' && run.draft?.completed !== true) ||
      (run.phase === 'options-extensions-fa' && run.offseason?.completed !== true) ||
      run.phase === 'progression-and-retirements' ||
      run.phase === 'next-season-setup' ||
      (run.phase === 'regular-season' && deadline.lastChance) ||
      liveOfferCount > 0,
  );
  const tabOptions = $derived([
    { value: 'home' as const, label: 'Home', badge: null },
    {
      value: 'team' as const,
      label: 'Team',
      badge: injuredCount > 0 ? String(injuredCount) : null,
    },
    {
      value: 'office' as const,
      label: 'Front Office',
      badge: liveOfferCount > 0 ? String(liveOfferCount) : officeNeedsAction ? '!' : null,
    },
    { value: 'league' as const, label: 'League', badge: null },
    { value: 'history' as const, label: 'History', badge: null },
  ] satisfies readonly { value: MyNbaShellTab; label: string; badge: string | null }[]);
</script>

<header class="hs-shell-header hs-glass" aria-label="Franchise scorebar">
  <div class="hs-shell-banner">
    <div class="hs-shell-identity">
      <span class={['hs-shell-crest', darkLogo && 'hs-logo-plate']}>
        <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="xl" eager />
      </span>
      <div class="hs-shell-titles">
        <p class="hs-shell-kicker">
          <span class="hs-shell-brand">{brand.label}</span>
          <span class="hs-meta-sep" aria-hidden="true">·</span>
          <span>{run.seasonKey}</span>
          <span class="hs-meta-sep" aria-hidden="true">·</span>
          <span>{clockLabelForRun(run, variant)}</span>
          <span class="hs-meta-sep" aria-hidden="true">·</span>
          <span class="hs-shell-phase">{phaseLabel(run.phase)}</span>
          {#if controller.saveStatus !== 'idle'}
            <span class="hs-meta-sep" aria-hidden="true">·</span>
            <span class="hs-shell-save" aria-live="polite">
              {#key controller.saveStatus}
                <span class="hs-save-state">
                  {#if controller.saveStatus === 'saving'}
                    <LoaderCircle size={11} class="animate-spin" aria-hidden="true" /> Saving
                  {:else if controller.saveStatus === 'saved'}
                    <CheckCircle2 size={11} class="text-[var(--hs-good)]" aria-hidden="true" /> Saved
                  {:else if controller.saveStatus === 'error'}
                    <TriangleAlert size={11} class="text-[var(--hs-bad)]" aria-hidden="true" /> Save error
                  {/if}
                </span>
              {/key}
            </span>
          {/if}
        </p>
        <div class="hs-shell-name-row">
          <h1 class="hs-shell-team">{team.displayName}</h1>
          <span
            class="hs-shell-seed"
            aria-label={standingsRow === null
              ? 'Conference seed loading'
              : `Current conference seed: ${seedLabel}`}
          >
            {seedLabel}
          </span>
          {#if titles > 0}
            <span
              class="hs-gold-seal hs-enter-fast inline-flex items-center gap-1 rounded-[0.25rem] px-2 py-0.5 text-[0.72rem] font-bold"
            >
              <Trophy size={12} class="hs-gold-text" aria-hidden="true" />
              {titles} title{titles === 1 ? '' : 's'}
            </span>
          {/if}
        </div>
      </div>
    </div>

    <div class="hs-shell-right">
      <div class="hs-shell-pulse">
        <div
          class="hs-shell-record"
          aria-label={`Record ${record.wins} wins, ${record.losses} losses`}
        >
          <strong class="hs-shell-record-value">
            {#key `${record.wins}-${record.losses}`}
              <span class="hs-value-pop">{record.wins}–{record.losses}</span>
            {/key}
          </strong>
          <span class="hs-shell-record-label">
            {#if run.phase === 'regular-season'}
              Game {pacing.gamesPlayed}/{pacing.totalGames}
            {:else}
              Season record
            {/if}
          </span>
        </div>

        <div
          class="hs-shell-payroll"
          aria-label={`Payroll ${formatMoneyForScenario(capPresentation.payrollDollars, run.header.scenarioId)}, ${capTierLabel(capPresentation.tier)}`}
        >
          <div class="hs-payroll-id">
            <span class="hs-payroll-label">Payroll</span>
            <span class="hs-payroll-amount">
              {formatMoneyForScenario(capPresentation.payrollDollars, run.header.scenarioId)}
            </span>
          </div>
          <div class="hs-payroll-barwrap">
            <CapBar
              payrollDollars={payrollDisplay}
              hardLimitDollars={capLines.secondApronDisplay}
              capLineDollars={capLines.capLineDisplay}
              firstApronDollars={capLines.firstApronDisplay}
              ariaLabel="Payroll relative to cap and aprons"
              size="md"
            />
            <div class="hs-payroll-labels" aria-hidden="true">
              <span>$0</span>
              <span>Cap {formatMillions(capLines.capLineDisplay)}</span>
              <span class="hs-payroll-label-mid">
                1st {formatMillions(capLines.firstApronDisplay)}
              </span>
              <span class="hs-payroll-label-mid">
                2nd {formatMillions(capLines.secondApronDisplay)}
              </span>
            </div>
          </div>
          <Badge tone={capTierTone(capPresentation.tier)}>
            {capTierLabel(capPresentation.tier)}
          </Badge>
        </div>

        <div class="hs-shell-seat">
          {#if ownerPressure}
            <HotSeatSeatGauge
              status={outlook?.seatStatus ?? 'safe'}
              ungraded={run.status === 'continued'}
              variant="compact"
            />
          {/if}
          <span
            class={['hs-shell-deadline', !deadline.open && 'hs-shell-deadline-muted']}
            data-urgent={deadline.urgent ? 'true' : undefined}
          >
            {#if deadline.open}
              {deadline.lastChance
                ? 'Deadline: last chance'
                : `${deadline.label}: ${deadline.value}`}
            {:else}
              {deadline.label}: {deadline.value}
            {/if}
          </span>
        </div>
      </div>

      <div class="hs-shell-actions">
        <span class="hs-shell-nav-actions">
          <a class="hs-shell-modes" href={resolve('/')} aria-label="Back to modes menu">
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Modes</span>
          </a>

          <Button
            size="sm"
            tone="ghost"
            aria-label={ownerPressure ? 'Back to Pressure Wall' : 'Back to saves'}
            onclick={() => controller.backToShelf()}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span class="hidden sm:inline">{ownerPressure ? 'Wall' : 'Saves'}</span>
          </Button>

          {#if canOpenFrozenReport(run)}
            <Button size="sm" tone="ghost" onclick={() => controller.openFrozenReport()}>
              {showsChallengeReport(variant) ? 'Challenge report' : 'Report'}
            </Button>
          {/if}
        </span>

        <span class="hs-shell-tool-actions">
          <Button
            size="sm"
            tone="ghost"
            class="hs-shell-staff"
            aria-label="Game settings: staff, trade desk, and display"
            title="Staff, trade desk & display settings"
            onclick={() => controller.setSettingsOpen(true)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span class="hidden lg:inline">Settings</span>
          </Button>

          <Button
            size="sm"
            tone="secondary"
            class="hs-shell-wire"
            onclick={() => controller.setWireOpen(true)}
          >
            <Newspaper size={14} aria-hidden="true" />
            <span>Wire</span>
            {#if wireBadgeCount > 0}
              {#key wireBadgeCount}
                <span class="hs-wire-count hs-value-pop">{wireBadgeCount}</span>
              {/key}
            {/if}
          </Button>
        </span>

        <span class="hs-shell-sim-cluster">
          <Button
            size="sm"
            tone="ghost"
            class="hs-sim-pref"
            aria-pressed={controller.simPreference === 'quick'}
            aria-label={controller.simPreference === 'quick'
              ? 'Quick sim mode. Switch to stepped sim mode.'
              : 'Stepped sim mode with GameCast replays. Switch to quick sim mode.'}
            title={controller.simPreference === 'quick'
              ? 'Quick sim: advances in chunks without GameCast'
              : 'Stepped: game-by-game tick and GameCast on single games'}
            onclick={() =>
              controller.setSimPreference(
                controller.simPreference === 'quick' ? 'stepped' : 'quick',
              )}
          >
            {#if controller.simPreference === 'quick'}
              <Zap size={14} aria-hidden="true" />
              <span class="hidden lg:inline">Quick sim</span>
            {:else}
              <Film size={14} aria-hidden="true" />
              <span class="hidden lg:inline">Replay on</span>
            {/if}
          </Button>

          {#if primaryAction !== null}
            <Button
              size="sm"
              tone="primary"
              class="hs-shell-primary"
              loading={controller.busy}
              onclick={() => primaryAction?.run()}
            >
              {#key primaryBusyLabel ?? primaryAction.label}
                <span class="hs-enter-fast">
                  {primaryBusyLabel ?? primaryAction.label}
                </span>
              {/key}
            </Button>
          {:else}
            <Button
              size="sm"
              tone="primary"
              class="hs-shell-primary"
              disabled
              aria-label="No sim action available right now"
            >
              Sim
            </Button>
          {/if}
        </span>
      </div>
    </div>
  </div>

  <div class="hs-shell-nav">
    <div class="hs-hub-tabs-wrap">
      <Tabs
        label={`${FRANCHISE_UNIVERSE_NAME} hub`}
        value={shellTab}
        options={tabOptions}
        onchange={(next) => controller.setTab(controllerTabForShellTab(next))}
        variant="underline"
        fullWidth
        idPrefix="hs-hub"
      />
    </div>
    <div class="hs-phase-rail hidden w-full min-w-0 lg:block">
      <StepIndicator {steps} variant="chips" ariaLabel="Season phase" />
    </div>
  </div>
</header>

<style>
  .hs-shell-header {
    position: relative;
    display: grid;
    gap: 0.55rem;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    padding: 0.95rem 1rem 0.65rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 0.5rem;
    background:
      radial-gradient(
        46% 140% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 24%, transparent),
        transparent 70%
      ),
      linear-gradient(155deg, #161b24 0%, #10141b 55%, #0b0e13 100%);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.08),
      var(--hs-shadow-panel);
  }
  .hs-shell-header::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 3px;
    background: linear-gradient(90deg, var(--hs-rim), var(--hs-rim-2));
    z-index: 2;
  }
  :global([data-lite]) .hs-shell-header {
    background: var(--hs-surface-1);
    box-shadow: none;
  }
  :global([data-lite]) .hs-shell-header::after {
    display: none;
  }
  .hs-shell-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.55rem 0.75rem;
    min-width: 0;
  }
  .hs-shell-identity {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 0.7rem;
    min-width: 0;
  }
  .hs-shell-crest {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 4.4rem;
    height: 4.4rem;
  }
  .hs-shell-crest :global(.team-logo[data-size='xl']) {
    width: 100%;
    height: 100%;
  }
  .hs-shell-crest :global(.team-logo-img) {
    object-fit: contain;
  }
  .hs-shell-titles {
    display: grid;
    gap: 0.14rem;
    min-width: 0;
  }
  .hs-shell-kicker {
    margin: 0;
    color: var(--hs-rim-text);
    font-family: var(--hs-font-mono);
    font-size: clamp(0.68rem, 0.9vw, 0.8rem);
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }
  .hs-shell-phase {
    margin-left: 0.35rem;
    color: var(--hs-muted);
  }
  .hs-shell-brand {
    color: var(--hs-ink);
  }
  .hs-shell-name-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.45rem;
    min-width: 0;
  }
  .hs-shell-team {
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.9rem, 3.2vw, 2.7rem);
    font-weight: 800;
    line-height: 0.9;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .hs-shell-seed {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    min-width: 5.2rem;
    min-height: 1.65rem;
    padding: 0.2rem 0.55rem;
    border: 1px solid var(--hs-rim-border);
    border-radius: 999px;
    background: var(--hs-rim-soft);
    color: var(--hs-rim-text);
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-shell-right {
    display: flex;
    flex: 0 1 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.45rem;
    margin-left: auto;
    min-width: 0;
  }
  .hs-shell-pulse {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.95rem;
    color: var(--hs-muted);
    font-size: 0.8rem;
  }
  .hs-shell-record {
    display: inline-flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
    width: 9.2rem;
  }
  .hs-shell-record-value {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .hs-shell-record-label {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    text-align: right;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .hs-shell-payroll {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
  }
  .hs-payroll-id {
    display: grid;
    gap: 0.05rem;
    flex: none;
  }
  .hs-payroll-label {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .hs-payroll-amount {
    min-width: 5.2rem;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-payroll-barwrap {
    width: 12rem;
    min-width: 9.5rem;
  }
  .hs-payroll-labels {
    display: flex;
    justify-content: space-between;
    gap: 0.35rem;
    margin-top: 0.15rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.54rem;
    white-space: nowrap;
  }
  @media (max-width: 639px) {
    .hs-payroll-barwrap {
      width: 9.5rem;
      min-width: 8.5rem;
    }
    /* $0 / Cap labels carry the scale on small screens; 1st/2nd stay in the aria-label. */
    .hs-payroll-label-mid {
      display: none;
    }
  }
  .hs-shell-seat,
  .hs-shell-deadline {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-height: 2rem;
    font-size: 0.78rem;
    font-weight: 700;
  }
  .hs-shell-deadline {
    justify-content: center;
    min-width: 10.8rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-shell-deadline[data-urgent='true'] {
    color: #fca5a5;
  }
  .hs-shell-deadline-muted {
    color: var(--hs-dim);
  }
  .hs-shell-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.6rem;
  }
  .hs-shell-nav-actions,
  .hs-shell-tool-actions {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem;
  }
  .hs-shell-modes {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 2.65rem;
    padding: 0.4rem 0.7rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.3rem;
    background: rgb(243 241 235 / 0.04);
    color: var(--hs-muted);
    font-size: 0.82rem;
    font-weight: 700;
    cursor: pointer;
  }
  .hs-shell-modes:hover {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
  }
  .hs-shell-modes:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }
  .hs-shell-save {
    display: inline-flex;
    align-items: center;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }
  .hs-save-state {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }
  .hs-wire-count {
    display: inline-grid;
    place-items: center;
    min-width: 1.05rem;
    height: 1.05rem;
    padding: 0 0.22rem;
    border-radius: 999px;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.56rem;
    font-weight: 800;
  }
  .hs-shell-nav {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
    border-top: 1px solid var(--hs-line-soft);
    padding-top: 0.35rem;
  }
  .hs-hub-tabs-wrap {
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }
  /* Tabs and the season-phase rail share one row on md+ instead of the
     rail taking a dedicated full-width row under them. Labels drop out
     below 1280px (numbered dots only) so the row never overflows. */
  @media (min-width: 768px) {
    .hs-shell-nav {
      display: flex;
      align-items: center;
      gap: 0.5rem 1rem;
    }
    .hs-hub-tabs-wrap {
      flex: 1 1 auto;
      width: auto;
    }
    .hs-phase-rail {
      flex: none;
      width: auto;
    }
    .hs-phase-rail :global(.ui-step-label) {
      display: none;
    }
    .hs-phase-rail :global(.ui-step) {
      padding-inline: 0.45rem;
    }
  }
  @media (min-width: 1280px) {
    .hs-phase-rail :global(.ui-step-label) {
      display: inline;
    }
  }
  .hs-shell-nav :global(.ui-tabs[data-variant='underline']) {
    width: 100%;
    max-width: 100%;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-shell-nav :global(.ui-tabs[data-variant='underline'] .ui-tab:hover:not(:disabled)) {
    color: var(--hs-ink);
  }
  .hs-shell-nav :global(.ui-tabs[data-variant='underline'] .ui-tab[aria-selected='true']) {
    color: var(--hs-ink);
  }
  .hs-shell-nav :global(.ui-tabs[data-variant='underline'] .ui-tab[aria-selected='true']::after) {
    background: var(--hs-select);
    height: 4px;
  }
  .hs-shell-nav :global(.ui-tabs[data-variant='underline'] .ui-tab:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: -2px;
  }
  .hs-shell-actions :global(.ui-btn) {
    min-height: 2.65rem;
    padding-inline: 0.85rem;
  }
  /* Stable sim cluster: pinned right, fixed slot widths so label or
     presence changes never shift the other header buttons. */
  .hs-shell-sim-cluster {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    margin-left: auto;
    padding-left: 0.8rem;
    border-left: 1px solid var(--hs-line-soft);
  }
  .hs-shell-actions :global(.hs-sim-pref) {
    min-width: 7.4rem;
    border-color: color-mix(in oklab, var(--hs-rim) 45%, transparent);
    color: var(--hs-rim-text);
  }
  .hs-shell-actions :global(.hs-sim-pref[aria-pressed='true']) {
    border-color: color-mix(in oklab, var(--hs-rim) 70%, transparent);
    background: color-mix(in oklab, var(--hs-rim) 22%, transparent);
    color: #fff;
  }
  .hs-shell-actions :global(.hs-shell-wire) {
    border-color: color-mix(in oklab, var(--hs-gold) 55%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 16%, transparent);
    color: var(--hs-gold-bright);
  }
  .hs-shell-actions :global(.hs-shell-wire:hover:not(:disabled)) {
    background: color-mix(in oklab, var(--hs-gold) 24%, transparent);
  }
  .hs-shell-actions :global(.hs-shell-primary) {
    min-width: 7.75rem;
    max-width: 11rem;
    min-height: 2.85rem;
    padding-inline: 1.15rem;
    font-size: 0.95rem;
  }
  .hs-shell-actions :global(.hs-shell-primary > span) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  @media (min-width: 640px) {
    .hs-shell-seat {
      min-width: 18.25rem;
      justify-content: flex-end;
    }
  }
  @media (max-width: 1100px) {
    /* Title + scorebar no longer fit on one line: stack the scorebar as a
       full-width left-aligned row instead of right-floating fragments. */
    .hs-shell-right,
    .hs-shell-pulse,
    .hs-shell-actions {
      justify-content: flex-start;
      width: 100%;
      margin-left: 0;
    }
    .hs-shell-sim-cluster {
      margin-left: 0;
    }
  }
  @media (max-width: 639px) {
    .hs-shell-header {
      padding: 0.8rem 0.8rem 0.55rem;
    }
    .hs-shell-right,
    .hs-shell-pulse,
    .hs-shell-actions {
      justify-content: flex-start;
      width: 100%;
      margin-left: 0;
    }
    .hs-shell-record {
      width: auto;
      min-width: 8.6rem;
    }
    .hs-shell-deadline {
      min-width: 0;
    }
    .hs-shell-actions :global(.ui-btn) {
      min-height: 2.75rem;
    }
    .hs-shell-crest {
      width: 3.4rem;
      height: 3.4rem;
    }
    .hs-shell-team {
      font-size: 1.65rem;
    }
    .hs-shell-record-value {
      font-size: 1.15rem;
    }
  }
  @media (min-width: 1280px) {
    .hs-shell-crest {
      width: 5rem;
      height: 5rem;
    }
  }
</style>
