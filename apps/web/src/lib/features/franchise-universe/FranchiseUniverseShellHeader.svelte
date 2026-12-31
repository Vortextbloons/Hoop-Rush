<script lang="ts">
  import { untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { ArrowLeft, CheckCircle2, Film, LoaderCircle, Newspaper, SlidersHorizontal, TriangleAlert, Trophy, Zap } from '@lucide/svelte';
  import CapBar from '#lib/components/CapBar.svelte';
  import SimActionCluster, { type SimPrimaryAction } from '#lib/components/basketball/SimActionCluster.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { formatMillions } from '#lib/format.js';
  import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
  import Button from '#lib/components/ui/Button.svelte';
  import StepIndicator from '#lib/components/ui/StepIndicator.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import HotSeatSeatGauge from './variants/hot-seat/HotSeatSeatGauge.svelte';
  import { useUniverseController } from './universe-context.js';
  import { liveUniverseIncomingOffers } from './universe-trade.js';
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
    type UniverseShellTab,
  } from './universe-presentation.js';

  let { run, primaryAction = null }: { run: UniverseState; primaryAction?: { readonly label: string; readonly run: () => void } | null } =
    $props();

  const controller = useUniverseController();

  const capPresentation = $derived(capPresentationForState(run, controller.capSummary));
  const capLines = $derived(capPresentation.lines);
  const payrollDisplay = $derived(displayDollarsOf(capPresentation.payrollDollars, run.header.scenarioId));

  $effect(() => {
    // Gate on the loading flag too, and untrack the fetch itself: this
    // effect reads the query state it triggers, so an untracked,
    // already-loading-aware ensure keeps the fetch from re-triggering
    // itself (effect_update_depth_exceeded).
    if (controller.standings === null && controller.queryLoading['standings'] !== true && controller.queryErrors['standings'] == null) {
      untrack(() => void controller.ensureStandings());
    }
  });

  const standingsRow = $derived.by(() => {
    const data = controller.standings;
    if (data === null) return null;
    return [...data.west, ...data.east].find((row) => row.teamId === run.userTeamId) ?? null;
  });
  const seedLabel = $derived(
    standingsRow === null ? '—' : `${standingsRow.conference === 'east' ? 'East' : 'West'} #${String(standingsRow.seed)}`,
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
    Object.values(run.season.health[run.userTeamId]?.players ?? {}).filter((player) => player.injuryGamesRemaining > 0).length,
  );
  const liveOfferCount = $derived(liveUniverseIncomingOffers(run).length);
  const primaryBusyLabel = $derived(controller.busy && controller.busyIsPrimaryAction ? controller.busyLabel : null);
  const clusterPrimary = $derived.by((): SimPrimaryAction | null => {
    if (primaryAction === null) return null;
    return { label: primaryBusyLabel ?? primaryAction.label, onclick: () => primaryAction.run(), loading: controller.busy };
  });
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
    { value: 'team' as const, label: 'Team', badge: injuredCount > 0 ? String(injuredCount) : null },
    { value: 'office' as const, label: 'Office', badge: liveOfferCount > 0 ? String(liveOfferCount) : officeNeedsAction ? '!' : null },
    { value: 'league' as const, label: 'League', badge: null },
    { value: 'history' as const, label: 'History', badge: null },
  ] satisfies readonly { value: UniverseShellTab; label: string; badge: string | null }[]);
</script>

<header class="hs-shell-header hs-glass" aria-label="Franchise scorebar">
  <div class="hs-shell-banner">
    <div class="hs-shell-identity">
      <span class={['hs-shell-crest', darkLogo && 'hs-logo-plate']}>
        <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="xl" eager />
      </span>
      <div class="hs-shell-titles">
        <p class="hs-shell-kicker m-0 font-mono font-bold uppercase">
          <span class="hs-shell-brand">{brand.label}</span>
          <span class="hs-meta-sep" aria-hidden="true">·</span>
          <span>{run.seasonKey}</span>
          <span class="hs-meta-sep" aria-hidden="true">·</span>
          <span class="hs-shell-clock">{clockLabelForRun(run, variant)}</span>
          <span class="hs-meta-sep" aria-hidden="true">·</span>
          <span class="hs-shell-phase">{phaseLabel(run.phase)}</span>
          {#if controller.saveStatus !== 'idle'}
            <span class="hs-meta-sep" aria-hidden="true">·</span>
            <span class="hs-shell-save inline-flex items-center text-[var(--hs-dim)] font-mono hs-type-label font-bold" aria-live="polite">
              {#key controller.saveStatus}
                <span class="inline-flex items-center gap-1">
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
          <h1 class="hs-shell-team text-[var(--hs-ink)] font-display font-extrabold uppercase truncate">
            {team.displayName}
          </h1>
          <span
            class="hs-shell-seed inline-flex flex-none items-center rounded-full font-mono hs-type-label font-extrabold tabular-nums whitespace-nowrap"
            aria-label={standingsRow === null ? 'Conference seed loading' : `Current conference seed: ${seedLabel}`}
          >
            {seedLabel}
          </span>
          {#if titles > 0}
            <span class="hs-gold-seal hs-enter-fast inline-flex items-center gap-1 rounded-[0.25rem] px-2 py-0.5 hs-type-label font-bold">
              <Trophy size={12} class="hs-gold-text" aria-hidden="true" />
              {titles} title{titles === 1 ? '' : 's'}
            </span>
          {/if}
        </div>
      </div>
    </div>

    <div class="hs-shell-right">
      <div class="hs-shell-pulse flex flex-wrap items-center text-[var(--hs-muted)] hs-type-ui">
        <div class="hs-shell-record" aria-label={`Record ${record.wins} wins, ${record.losses} losses`}>
          <strong class="hs-shell-record-value text-[var(--hs-ink)] font-display font-extrabold leading-none tabular-nums">
            {#key `${record.wins}-${record.losses}`}
              <span class="hs-value-pop">{record.wins}–{record.losses}</span>
            {/key}
          </strong>
          <span class="hs-shell-record-label text-[var(--hs-dim)] font-mono hs-type-micro uppercase whitespace-nowrap">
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
            <span class="hs-payroll-amount text-[var(--hs-ink)] font-display font-extrabold leading-none tabular-nums whitespace-nowrap">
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
            <div class="hs-payroll-labels flex justify-between text-[var(--hs-dim)] font-mono whitespace-nowrap" aria-hidden="true">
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
            <HotSeatSeatGauge status={outlook?.seatStatus ?? 'safe'} ungraded={run.status === 'continued'} variant="compact" />
          {/if}
          <span
            class={['hs-shell-deadline', !deadline.open && 'hs-shell-deadline-muted']}
            data-urgent={deadline.urgent ? 'true' : undefined}
          >
            {#if deadline.open}
              {deadline.lastChance ? 'Deadline: last chance' : `${deadline.label}: ${deadline.value}`}
            {:else}
              {deadline.label}: {deadline.value}
            {/if}
          </span>
        </div>
      </div>

      <div class="hs-shell-actions">
        <span class="hs-shell-nav-actions">
          <a
            class="hs-shell-modes inline-flex items-center text-[var(--hs-muted)] hs-type-ui font-bold"
            href={resolve('/')}
            aria-label="Back to modes menu"
          >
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

          <Button size="sm" tone="secondary" class="hs-shell-wire" onclick={() => controller.setWireOpen(true)}>
            <Newspaper size={14} aria-hidden="true" />
            <span>Wire</span>
            {#if wireBadgeCount > 0}
              {#key wireBadgeCount}
                <span class="hs-wire-count hs-value-pop">{wireBadgeCount}</span>
              {/key}
            {/if}
          </Button>
        </span>

        <div class="hs-shell-sim-cluster">
          <SimActionCluster primary={clusterPrimary} reservePrimary primaryPlaceholder="Sim">
            {#snippet utilities()}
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
                onclick={() => controller.setSimPreference(controller.simPreference === 'quick' ? 'stepped' : 'quick')}
              >
                {#if controller.simPreference === 'quick'}
                  <Zap size={14} aria-hidden="true" />
                  <span class="hidden lg:inline">Quick sim</span>
                {:else}
                  <Film size={14} aria-hidden="true" />
                  <span class="hidden lg:inline">Replay on</span>
                {/if}
              </Button>
            {/snippet}
          </SimActionCluster>
        </div>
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
      radial-gradient(46% 140% at 0% 0%, color-mix(in oklab, var(--hs-rim) 24%, transparent), transparent 70%),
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
    color: var(--hs-rim-text);
    font-size: clamp(0.68rem, 0.9vw, 0.8rem);
    letter-spacing: 0.07em;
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
    font-size: clamp(1.9rem, 3.2vw, 2.7rem);
    line-height: 0.9;
  }
  .hs-shell-seed {
    justify-content: center;
    min-width: 5.2rem;
    min-height: 1.65rem;
    padding: 0.2rem 0.55rem;
    border: 1px solid var(--hs-rim-border);
    background: var(--hs-rim-soft);
    color: var(--hs-rim-text);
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
    justify-content: flex-end;
    gap: 0.95rem;
  }
  .hs-shell-record {
    display: inline-flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
    width: 9.2rem;
  }
  .hs-shell-record-value {
    font-size: 1.35rem;
  }
  .hs-shell-record-label {
    text-align: right;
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
    font-size: 1.35rem;
  }
  .hs-payroll-barwrap {
    width: 12rem;
    min-width: 9.5rem;
  }
  .hs-payroll-labels {
    gap: 0.35rem;
    margin-top: 0.15rem;
    font-size: 0.54rem;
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
    gap: 0.35rem;
    min-height: 2.65rem;
    padding: 0.4rem 0.7rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.3rem;
    background: rgb(243 241 235 / 0.04);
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
    letter-spacing: 0.04em;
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
  /* Stable sim cluster: pinned right; SimActionCluster owns the reserved
     primary slot and utility grouping so presence/label changes never shift
     the header buttons. */
  .hs-shell-sim-cluster {
    --sim-action-primary-width: 10.25rem;
    --sim-action-primary-height: 2.65rem;
    margin-left: auto;
    padding-left: 0.8rem;
    border-left: 1px solid var(--hs-line-soft);
    min-width: 0;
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
  .hs-shell-sim-cluster :global(.ui-sim-action-primary) {
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 0.92rem;
  }
  .hs-shell-sim-cluster :global(.ui-sim-action-cluster-primary[data-state='inapplicable']) {
    opacity: 0.55;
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
      padding-left: 0;
      border: 0;
    }
    .hs-shell-sim-cluster :global(.ui-sim-action-cluster) {
      justify-content: flex-end;
    }
  }
  /* Phones: one symmetric stack — identity row, an equal two-cell
     Record | Payroll scorebar with the seat/deadline strip full-width
     beneath it, one row of utility buttons, then the Sim primary as a
     full-width thumb target. Nothing wraps into a ragged scatter. */
  @media (max-width: 639px) {
    .hs-shell-header {
      padding: 0.6rem 0.65rem 0.5rem;
      gap: 0.45rem;
    }
    .hs-shell-banner {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.5rem;
    }
    .hs-shell-identity {
      gap: 0.55rem;
    }
    .hs-shell-crest {
      width: 2.6rem;
      height: 2.6rem;
    }
    .hs-shell-team {
      font-size: clamp(1.25rem, 5.6vw, 1.5rem);
    }
    .hs-shell-kicker {
      font-size: 0.62rem;
      letter-spacing: 0.04em;
      line-height: 1.3;
      /* Season + phase + save status carry the context on phones; the
         brand and clock duplicate the page title and the deadline strip. */
      .hs-shell-brand,
      .hs-shell-clock {
        display: none;
      }
      .hs-shell-brand + .hs-meta-sep,
      .hs-shell-clock + .hs-meta-sep {
        display: none;
      }
    }
    .hs-shell-seed {
      min-width: 0;
      min-height: 1.4rem;
      padding: 0.15rem 0.45rem;
      font-size: 0.68rem;
    }
    .hs-shell-right {
      display: grid;
      gap: 0.5rem;
      width: 100%;
      margin-left: 0;
    }
    .hs-shell-pulse {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0;
      justify-content: stretch;
      width: 100%;
      overflow: hidden;
      border: 1px solid var(--hs-line-soft);
      border-radius: 0.4rem;
      background: rgb(8 10 14 / 0.45);
    }
    .hs-shell-record {
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.12rem;
      width: auto;
      min-width: 0;
      padding: 0.4rem 0.4rem;
      text-align: center;
    }
    .hs-shell-record-label {
      text-align: center;
    }
    .hs-shell-record-value {
      font-size: 1.15rem;
    }
    /* Payroll mirrors the record cell: amount row + cap bar, centered
       against the record. The tier badge drops out on phones — the
       payroll block's aria-label still announces it, and the Cap &
       Assets screen carries it visually. */
    .hs-shell-payroll {
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.22rem;
      min-width: 0;
      padding: 0.4rem 0.5rem;
      border-left: 1px solid var(--hs-line-soft);
      text-align: center;
    }
    .hs-payroll-id {
      display: flex;
      align-items: baseline;
      justify-content: center;
      gap: 0.4rem;
      min-width: 0;
    }
    .hs-shell-payroll :global(.ui-badge) {
      display: none;
    }
    .hs-payroll-amount {
      min-width: 0;
      font-size: 1.15rem;
    }
    .hs-payroll-barwrap {
      width: 100%;
      min-width: 0;
    }
    .hs-shell-payroll :global(.ui-badge) {
      padding: 0.12rem 0.5rem;
      font-size: 0.68rem;
    }
    .hs-shell-seat {
      grid-column: 1 / -1;
      justify-content: center;
      min-width: 0;
      min-height: 0;
      padding: 0.32rem 0.5rem;
      border-top: 1px solid var(--hs-line-soft);
      background: rgb(243 241 235 / 0.03);
    }
    .hs-shell-deadline {
      min-width: 0;
      min-height: 0;
      font-size: 0.75rem;
      line-height: 1.25;
      white-space: normal;
      text-align: center;
    }
    .hs-shell-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem;
      width: 100%;
    }
    .hs-shell-nav-actions {
      flex: none;
    }
    /* Utility row: Modes / Saves / Settings collapse to 44px icon
       buttons (their aria-labels carry the meaning and the visible row
       stays one line), leaving Wire as the flexible labeled button. */
    .hs-shell-nav-actions .hs-shell-modes {
      flex: none;
      width: 2.75rem;
      justify-content: center;
      padding-inline: 0;
    }
    .hs-shell-nav-actions .hs-shell-modes > span {
      display: none;
    }
    .hs-shell-tool-actions {
      flex: 1 1 auto;
    }
    .hs-shell-nav-actions :global(.ui-btn),
    .hs-shell-tool-actions :global(.ui-btn) {
      flex: none;
    }
    .hs-shell-tool-actions :global(.ui-btn.hs-shell-wire) {
      flex: 1 1 auto;
      justify-content: center;
    }
    .hs-shell-actions :global(.ui-btn) {
      min-height: 2.75rem;
    }
    .hs-shell-sim-cluster {
      flex: 1 1 100%;
      width: 100%;
      margin-left: 0;
      padding-left: 0;
      border: 0;
      --sim-action-primary-width: auto;
      --sim-action-primary-height: 2.75rem;
    }
    .hs-shell-sim-cluster :global(.ui-sim-action-cluster) {
      display: flex;
      flex-wrap: nowrap;
      width: 100%;
    }
    .hs-shell-sim-cluster :global(.ui-sim-action-cluster-utilities) {
      flex: none;
    }
    .hs-shell-sim-cluster :global(.ui-sim-action-cluster-primary) {
      flex: 1 1 auto;
      width: auto;
      min-height: 2.75rem;
    }
    .hs-shell-sim-cluster :global(.ui-sim-action-primary) {
      font-size: 0.95rem;
    }
    .hs-shell-actions :global(.hs-sim-pref) {
      min-width: 2.75rem;
    }
  }
  @media (max-width: 374px) {
    .hs-shell-team {
      font-size: 1.3rem;
    }
    .hs-shell-seat {
      flex-wrap: wrap;
    }
  }
  @media (min-width: 1280px) {
    .hs-shell-crest {
      width: 5rem;
      height: 5rem;
    }
  }
</style>
