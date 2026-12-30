<script lang="ts">
  import { untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import {
    CheckCircle2,
    Clock,
    FastForward,
    Film,
    FolderOpen,
    LayoutGrid,
    LoaderCircle,
    Newspaper,
    TriangleAlert,
    Trophy,
  } from '@lucide/svelte';
  import CapBar from '#lib/components/CapBar.svelte';
  import LiteModeToggle from '#lib/components/LiteModeToggle.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
  import Button from '#lib/components/ui/Button.svelte';
  import StepIndicator from '#lib/components/ui/StepIndicator.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import TogglePill from '#lib/components/ui/TogglePill.svelte';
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
  const payrollAriaLabel = $derived(
    `Payroll ${formatMoneyForScenario(capPresentation.payrollDollars, run.header.scenarioId)}, ${capTierLabel(capPresentation.tier)}. ` +
      `Cap line ${formatMoneyForScenario(capLines.capLineDisplay, run.header.scenarioId)}, ` +
      `first apron ${formatMoneyForScenario(capLines.firstApronDisplay, run.header.scenarioId)}, ` +
      `second apron ${formatMoneyForScenario(capLines.secondApronDisplay, run.header.scenarioId)}`,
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
  // Expand the engine's terse "48G left" into plain words for the scorebar.
  const deadlineValue = $derived.by(() => {
    if (deadline.lastChance) return 'Last chance';
    const gamesLeft = /^(\d+)G left$/.exec(deadline.value);
    return gamesLeft === null ? deadline.value : `${gamesLeft[1]} games left`;
  });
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

    {#if primaryAction !== null}
      <Button
        size="sm"
        tone="primary"
        class="hs-shell-primary"
        loading={controller.busy}
        onclick={() => primaryAction?.run()}
      >
        {#key controller.busy && controller.busyLabel ? controller.busyLabel : primaryAction.label}
          <span class="hs-enter-fast">
            {controller.busy && controller.busyLabel ? controller.busyLabel : primaryAction.label}
          </span>
        {/key}
      </Button>
    {/if}
  </div>

  <div class="hs-shell-statusrow">
    <div class="hs-shell-pulse" role="group" aria-label="Season status">
      <div
        class="hs-pulse-seg hs-seg-record"
        role="group"
        aria-label={`Record ${String(record.wins)} wins, ${String(record.losses)} losses`}
      >
        <span class="hs-seg-label">
          {#if run.phase === 'regular-season'}
            Game {pacing.gamesPlayed} of {pacing.totalGames}
          {:else}
            Season record
          {/if}
        </span>
        <strong class="hs-seg-value">
          {#key `${record.wins}-${record.losses}`}
            <span class="hs-value-pop">{record.wins}–{record.losses}</span>
          {/key}
        </strong>
      </div>

      <div
        class="hs-pulse-seg hs-seg-payroll"
        role="group"
        aria-label={payrollAriaLabel}
        title={payrollAriaLabel}
      >
        <div class="hs-payroll-top">
          <span class="hs-seg-label">Payroll</span>
          <Badge tone={capTierTone(capPresentation.tier)}>
            {capTierLabel(capPresentation.tier)}
          </Badge>
        </div>
        <div class="hs-payroll-main">
          <span class="hs-payroll-amount">
            {formatMoneyForScenario(capPresentation.payrollDollars, run.header.scenarioId)}
          </span>
          <div class="hs-payroll-barwrap">
            <CapBar
              payrollDollars={payrollDisplay}
              hardLimitDollars={capLines.secondApronDisplay}
              capLineDollars={capLines.capLineDisplay}
              firstApronDollars={capLines.firstApronDisplay}
              ariaLabel="Payroll relative to cap and aprons"
              size="md"
            />
          </div>
        </div>
      </div>

      {#if ownerPressure}
        <div class="hs-pulse-seg hs-seg-seat">
          <span class="hs-seg-label">Seat pressure</span>
          <HotSeatSeatGauge
            status={outlook?.seatStatus ?? 'safe'}
            ungraded={run.status === 'continued'}
            variant="compact"
          />
        </div>
      {/if}

      <div
        class="hs-pulse-seg hs-seg-deadline"
        role="group"
        aria-label={`${deadline.label}: ${deadlineValue}`}
        data-urgent={deadline.urgent ? 'true' : undefined}
        data-open={deadline.open ? 'true' : undefined}
      >
        <span class="hs-seg-label">{deadline.label}</span>
        <span class="hs-seg-deadline-value">
          <Clock size={13} aria-hidden="true" />
          {deadlineValue}
        </span>
      </div>
    </div>

    <div class="hs-shell-utilities">
      <div class="hs-util-group" role="group" aria-label="Leave this run">
        <ActionLink href={resolve('/')} tone="ghost" size="sm" aria-label="Back to modes menu">
          <LayoutGrid size={14} aria-hidden="true" />
          <span>Modes</span>
        </ActionLink>

        <Button
          size="sm"
          tone="ghost"
          aria-label={ownerPressure ? 'Back to Pressure Wall' : 'Back to saves'}
          onclick={() => controller.backToShelf()}
        >
          <FolderOpen size={14} aria-hidden="true" />
          <span class="hidden sm:inline">{ownerPressure ? 'Wall' : 'Saves'}</span>
        </Button>

        <span class="hs-shell-save" data-status={controller.saveStatus} aria-live="polite">
          {#key controller.saveStatus}
            <span class="hs-enter-fast inline-flex items-center gap-1.5">
              {#if controller.saveStatus === 'saving'}
                <LoaderCircle size={13} class="animate-spin" aria-hidden="true" /> Saving
              {:else if controller.saveStatus === 'saved'}
                <CheckCircle2 size={13} class="text-[var(--hs-good)]" aria-hidden="true" /> Saved
              {:else if controller.saveStatus === 'error'}
                <TriangleAlert size={13} class="text-[var(--hs-bad)]" aria-hidden="true" /> Save error
              {/if}
            </span>
          {/key}
        </span>
      </div>

      <div class="hs-util-group" role="group" aria-label="Wire and reports">
        <Button size="sm" tone="secondary" onclick={() => controller.setWireOpen(true)}>
          <Newspaper size={14} aria-hidden="true" />
          <span>Wire</span>
          {#if wireBadgeCount > 0}
            {#key wireBadgeCount}
              <span class="hs-wire-count hs-value-pop">{wireBadgeCount}</span>
            {/key}
          {/if}
        </Button>

        {#if canOpenFrozenReport(run)}
          <Button size="sm" tone="ghost" onclick={() => controller.openFrozenReport()}>
            {showsChallengeReport(variant) ? 'Challenge report' : 'Report'}
          </Button>
        {/if}
      </div>

      <div class="hs-util-group" role="group" aria-label="Playback and display settings">
        <TogglePill
          active={controller.simPreference === 'stepped'}
          aria-label={controller.simPreference === 'quick'
            ? 'Quick sim mode. Switch to stepped sim mode.'
            : 'Stepped sim mode with GameCast replays. Switch to quick sim mode.'}
          title={controller.simPreference === 'quick'
            ? 'Quick sim: advances in chunks without GameCast'
            : 'Stepped: game-by-game tick and GameCast on single games'}
          class="min-w-11 sm:min-w-[7.5rem]"
          onclick={() =>
            controller.setSimPreference(controller.simPreference === 'quick' ? 'stepped' : 'quick')}
        >
          {#if controller.simPreference === 'quick'}
            <FastForward size={14} aria-hidden="true" />
            <span class="hidden sm:inline">Quick sim</span>
          {:else}
            <Film size={14} aria-hidden="true" />
            <span class="hidden sm:inline">Replay on</span>
          {/if}
        </TogglePill>

        <LiteModeToggle />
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
    <div class="hs-phase-rail hidden min-w-0 shrink-0 md:block">
      <StepIndicator {steps} variant="chips" ariaLabel="Season phase" />
    </div>
  </div>
</header>

<style>
  .hs-shell-header {
    position: relative;
    display: grid;
    gap: 0.6rem;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    padding: 0.85rem 1rem 0.6rem;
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
    gap: 0.55rem 0.9rem;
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
    width: 4rem;
    height: 4rem;
    padding: 0.3rem;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-radius: 999px;
    background: radial-gradient(circle at 36% 28%, rgb(243 241 235 / 0.18), rgb(9 11 15 / 0.5));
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
    font-size: clamp(1.75rem, 3vw, 2.4rem);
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
  :global(.hs-shell-primary) {
    flex: none;
    margin-left: auto;
    min-height: 2.85rem;
    padding-inline: 1.15rem;
    font-size: 0.95rem;
  }
  .hs-shell-statusrow {
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: 0.55rem 0.75rem;
    min-width: 0;
  }
  .hs-shell-pulse {
    display: flex;
    flex: 1 1 24rem;
    flex-wrap: wrap;
    align-items: stretch;
    min-width: 0;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 0.45rem;
    background: rgb(243 241 235 / 0.045);
    color: var(--hs-muted);
  }
  .hs-pulse-seg {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 0.3rem;
    min-width: 0;
    padding: 0.5rem 0.8rem;
  }
  .hs-pulse-seg + .hs-pulse-seg {
    border-left: 1px solid var(--hs-line-soft);
  }
  .hs-seg-label {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .hs-seg-value {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-seg-record {
    flex: 0 0 auto;
  }
  .hs-seg-payroll {
    flex: 1 1 13rem;
    min-width: 12rem;
  }
  .hs-payroll-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .hs-payroll-main {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-payroll-amount {
    flex: none;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-payroll-barwrap {
    flex: 1 1 5rem;
    min-width: 4.5rem;
  }
  .hs-seg-seat {
    flex: 0 0 auto;
  }
  .hs-seg-deadline {
    flex: 0 1 auto;
  }
  .hs-seg-deadline-value {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-seg-deadline[data-urgent='true'] .hs-seg-label,
  .hs-seg-deadline[data-urgent='true'] .hs-seg-deadline-value {
    color: #fca5a5;
  }
  .hs-seg-deadline[data-open='false'] .hs-seg-deadline-value {
    color: var(--hs-dim);
  }
  .hs-shell-utilities {
    display: flex;
    flex: 0 1 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.45rem 0.6rem;
    margin-left: auto;
    min-width: 0;
  }
  .hs-util-group {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  .hs-util-group + .hs-util-group {
    margin-left: 0.15rem;
    padding-left: 0.6rem;
    border-left: 1px solid var(--hs-line-soft);
  }
  .hs-shell-save {
    display: inline-flex;
    align-items: center;
    min-width: 4.6rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
  }
  .hs-shell-save[data-status='error'] {
    color: #fca5a5;
    font-weight: 700;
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
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 1rem;
    min-width: 0;
    border-top: 1px solid var(--hs-line-soft);
    padding-top: 0.35rem;
  }
  .hs-hub-tabs-wrap {
    flex: 1 1 16rem;
    min-width: 0;
    max-width: 100%;
  }
  .hs-phase-rail {
    margin-left: auto;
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
  .hs-shell-utilities :global(.ui-btn),
  .hs-shell-utilities :global(.ui-toggle-pill) {
    min-height: 2.65rem;
    padding-inline: 0.85rem;
  }
  @media (max-width: 639px) {
    .hs-shell-header {
      padding: 0.8rem 0.8rem 0.55rem;
    }
    :global(.hs-shell-primary) {
      flex: 1 1 100%;
    }
    .hs-pulse-seg {
      padding: 0.45rem 0.65rem;
    }
    .hs-seg-payroll {
      flex: 1 1 100%;
      min-width: 0;
    }
    .hs-shell-utilities {
      justify-content: flex-start;
      margin-left: 0;
    }
    .hs-util-group + .hs-util-group {
      margin-left: 0;
      padding-left: 0;
      border-left: 0;
    }
    .hs-shell-utilities :global(.ui-btn) {
      min-height: 2.75rem;
    }
    .hs-shell-crest {
      width: 3.4rem;
      height: 3.4rem;
    }
    .hs-shell-team {
      font-size: 1.65rem;
    }
    .hs-seg-value,
    .hs-payroll-amount {
      font-size: 1.15rem;
    }
  }
  @media (min-width: 1280px) {
    .hs-shell-crest {
      width: 4.6rem;
      height: 4.6rem;
    }
  }
</style>
