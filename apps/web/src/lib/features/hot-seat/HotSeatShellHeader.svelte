<script lang="ts">
  import { resolve } from '$app/paths';
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import {
    ArrowLeft,
    CheckCircle2,
    Film,
    LoaderCircle,
    Newspaper,
    TriangleAlert,
    Trophy,
    Zap,
  } from '@lucide/svelte';
  import LiteModeToggle from '#lib/components/LiteModeToggle.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import StepIndicator from '#lib/components/ui/StepIndicator.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import HotSeatSeatGauge from './HotSeatSeatGauge.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import { liveHotSeatIncomingOffers } from './hot-seat-trade.js';
  import {
    deadlineStatusOf,
    isDarkLogoTeam,
    phaseLabel,
    regularSeasonPacingOf,
    seasonIndexOf,
    seasonLoopSteps,
    teamIdentityOf,
    titlesWonByUser,
    userRecordOf,
    userTeamOf,
  } from './hot-seat-presentation.js';

  let {
    controller,
    run,
    primaryAction = null,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
    primaryAction?: { readonly label: string; readonly run: () => void } | null;
  } = $props();

  const team = $derived(userTeamOf(run));
  const record = $derived(userRecordOf(run));
  const pacing = $derived(regularSeasonPacingOf(run));
  const deadline = $derived(deadlineStatusOf(run));
  const outlook = $derived(controller.seatOutlook);
  const darkLogo = $derived(isDarkLogoTeam(team.teamId));
  const titles = $derived(titlesWonByUser(run));
  const steps = $derived(seasonLoopSteps(run.phase));
  const wireBadgeCount = $derived(run.gmLedger.length + run.patienceEvents.length);
  const injuredCount = $derived(
    Object.values(run.season.health[run.userTeamId]?.players ?? {}).filter(
      (player) => player.injuryGamesRemaining > 0,
    ).length,
  );
  const liveOfferCount = $derived(liveHotSeatIncomingOffers(run).length);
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
      label: 'Office',
      badge: liveOfferCount > 0 ? String(liveOfferCount) : officeNeedsAction ? '!' : null,
    },
    { value: 'around' as const, label: 'Around', badge: null },
    { value: 'league' as const, label: 'League', badge: null },
    { value: 'awards' as const, label: 'Awards', badge: null },
    { value: 'legacy' as const, label: 'Legacy', badge: null },
  ]);
</script>

<header class="hs-shell-header hs-glass" aria-label="Franchise scorebar">
  <div class="hs-shell-banner">
    <div class="hs-shell-identity">
      <span class={['hs-shell-crest', darkLogo && 'hs-logo-plate']}>
        <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="xl" eager />
      </span>
      <div class="hs-shell-titles">
        <p class="hs-shell-kicker">
          <span>{run.seasonKey}</span>
          <span class="hs-meta-sep" aria-hidden="true">·</span>
          <span>Year {seasonIndexOf(run)} of {run.header.clockYears}</span>
          <span class="hs-meta-sep" aria-hidden="true">·</span>
          <span class="hs-shell-phase">{phaseLabel(run.phase)}</span>
        </p>
        <div class="hs-shell-name-row">
          <h1 class="hs-shell-team">{team.displayName}</h1>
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

      <div class="hs-shell-seat">
        <HotSeatSeatGauge
          status={outlook?.seatStatus ?? 'safe'}
          ungraded={run.status === 'continued'}
          variant="compact"
        />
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
      <a class="hs-shell-modes" href={resolve('/')} aria-label="Back to modes menu">
        <ArrowLeft size={14} aria-hidden="true" />
        <span>Modes</span>
      </a>

      <span class="hs-shell-save" aria-live="polite">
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

      <Button
        size="sm"
        tone="ghost"
        aria-label="Back to Pressure Wall"
        onclick={() => controller.backToShelf()}
      >
        <ArrowLeft size={14} aria-hidden="true" />
        <span class="hidden sm:inline">Wall</span>
      </Button>

      {#if run.frozenOutcome !== null}
        <Button size="sm" tone="ghost" onclick={() => controller.openFrozenReport()}>Report</Button>
      {/if}

      <Button size="sm" tone="secondary" onclick={() => controller.setWireOpen(true)}>
        <Newspaper size={14} aria-hidden="true" />
        <span>Wire</span>
        {#if wireBadgeCount > 0}
          {#key wireBadgeCount}
            <span class="hs-wire-count hs-value-pop">{wireBadgeCount}</span>
          {/key}
        {/if}
      </Button>

      <Button
        size="sm"
        tone="ghost"
        aria-pressed={controller.simPreference === 'quick'}
        aria-label={controller.simPreference === 'quick'
          ? 'Quick sim mode. Switch to stepped sim mode.'
          : 'Stepped sim mode with GameCast replays. Switch to quick sim mode.'}
        title={controller.simPreference === 'quick'
          ? 'Quick sim: advances in chunks without GameCast'
          : 'Stepped: game-by-game tick and GameCast on single games'}
        onclick={() =>
          controller.setSimPreference(controller.simPreference === 'quick' ? 'stepped' : 'quick')}
      >
        {#if controller.simPreference === 'quick'}
          <Zap size={14} aria-hidden="true" />
          <span class="hidden lg:inline">Quick sim</span>
        {:else}
          <Film size={14} aria-hidden="true" />
          <span class="hidden lg:inline">Replay on</span>
        {/if}
      </Button>

      <LiteModeToggle />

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
  </div>

  <div class="hs-shell-nav">
    <div class="hs-hub-tabs-wrap">
      <Tabs
        label="Hot Seat hub"
        value={controller.activeTab}
        options={tabOptions}
        onchange={(next) => controller.setTab(next)}
        variant="underline"
        idPrefix="hs-hub"
      />
    </div>
    <div class="hs-phase-rail hidden shrink-0 xl:block">
      <StepIndicator {steps} variant="chips" ariaLabel="Season phase" />
    </div>
  </div>
</header>

<style>
  .hs-shell-header {
    position: relative;
    display: grid;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    border-radius: 0.5rem;
    border-color: var(--hs-line);
    background:
      radial-gradient(
        46% 140% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 26%, transparent) 0%,
        transparent 70%
      ),
      radial-gradient(
        40% 125% at 100% 0%,
        color-mix(in oklab, var(--hs-rim-2) 14%, transparent) 0%,
        transparent 70%
      ),
      linear-gradient(155deg, #161b24 0%, #10141b 55%, #0b0e13 100%);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.08),
      var(--hs-shadow-panel);
  }

  :global([data-lite]) .hs-shell-header {
    background: var(--hs-surface-1);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    box-shadow: none;
  }

  :global([data-lite]) .hs-shell-header::after {
    display: none;
  }

  .hs-shell-header::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 3px;
    background: linear-gradient(
      90deg,
      var(--hs-rim) 0%,
      var(--hs-rim) 42%,
      var(--hs-rim-2) 68%,
      var(--hs-rim) 100%
    );
    z-index: 2;
  }

  .hs-shell-header::after {
    content: '';
    position: absolute;
    inset: 3px 0 auto;
    height: 100%;
    pointer-events: none;
    background-image: repeating-linear-gradient(
      -32deg,
      rgb(243 241 235 / 0.024) 0 1px,
      transparent 1px 18px
    );
    mask-image: linear-gradient(180deg, black 0%, transparent 72%);
    -webkit-mask-image: linear-gradient(180deg, black 0%, transparent 72%);
  }

  .hs-shell-banner {
    position: relative;
    z-index: 1;
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      'identity'
      'pulse'
      'actions';
    align-items: center;
    gap: 0.65rem 0.9rem;
    padding: 0.8rem 0.8rem 0.75rem;
  }

  .hs-shell-identity {
    grid-area: identity;
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.8rem;
  }

  .hs-shell-crest {
    display: grid;
    flex: none;
    place-items: center;
    width: clamp(3.6rem, 8vw, 4.25rem);
    height: clamp(3.6rem, 8vw, 4.25rem);
    padding: 0.35rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hs-rim) 46%, rgb(243 241 235 / 0.16));
    border-radius: 999px;
    background: radial-gradient(
      circle at 34% 28%,
      color-mix(in oklab, var(--hs-rim) 38%, #2b323d) 0%,
      #151a22 64%,
      #0b0e13 100%
    );
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.18),
      0 16px 30px -18px rgb(0 0 0 / 0.95);
  }

  .hs-shell-crest :global(.team-logo[data-size='xl']) {
    width: 100%;
    height: 100%;
  }

  .hs-shell-crest :global(.team-logo-img) {
    filter: drop-shadow(0 3px 8px rgb(0 0 0 / 0.65));
  }

  .hs-shell-titles {
    display: grid;
    min-width: 0;
    gap: 0.18rem;
  }

  .hs-shell-kicker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.12rem 0.38rem;
    margin: 0;
    color: color-mix(in oklab, var(--hs-ink) 66%, transparent);
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1.25;
  }

  .hs-shell-phase {
    color: var(--hs-rim-text);
  }

  .hs-shell-name-row {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.5rem;
  }

  .hs-shell-team {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: #ffffff;
    font-family: var(--hs-font-display);
    font-size: clamp(1.55rem, 3.4vw, 2.35rem);
    font-weight: 800;
    line-height: 0.9;
    letter-spacing: 0.012em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
    text-shadow: 0 2px 0 rgb(0 0 0 / 0.28);
  }

  .hs-shell-pulse {
    grid-area: pulse;
    display: flex;
    min-width: 0;
    align-items: center;
    justify-content: space-between;
    gap: 0.85rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-shell-record {
    display: grid;
    justify-items: start;
    gap: 0.08rem;
  }

  .hs-shell-record-value {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(2.3rem, 4vw, 3.3rem);
    font-weight: 800;
    line-height: 0.84;
    letter-spacing: -0.015em;
    font-variant-numeric: tabular-nums;
    text-shadow: 0 2px 0 rgb(0 0 0 / 0.25);
  }

  .hs-shell-record-label {
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }

  .hs-shell-seat {
    display: grid;
    min-width: 0;
    justify-items: end;
    gap: 0.24rem;
  }

  .hs-shell-deadline {
    max-width: 11rem;
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-weight: 600;
    line-height: 1.15;
    text-align: right;
    transition:
      color 250ms ease,
      opacity 250ms ease;
  }

  .hs-shell-deadline[data-urgent='true'] {
    color: #fcd34d;
  }

  .hs-shell-deadline-muted {
    opacity: 0.72;
  }

  .hs-shell-actions {
    grid-area: actions;
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-start;
    gap: 0.4rem;
  }

  .hs-shell-modes {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    min-height: 2.75rem;
    padding: 0.45rem 0.8rem;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-radius: 0.3rem;
    background: transparent;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: var(--hs-text-ui);
    font-weight: 700;
    line-height: 1;
    text-decoration: none;
    transition:
      color 150ms ease,
      background-color 150ms ease,
      border-color 150ms ease;
  }

  .hs-shell-modes:hover {
    color: var(--hs-ink);
    background: rgb(243 241 235 / 0.07);
    border-color: rgb(243 241 235 / 0.3);
  }

  .hs-shell-modes:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-shell-save {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .hs-wire-count {
    display: inline-grid;
    place-items: center;
    min-width: 1.25rem;
    height: 1.25rem;
    padding-inline: 0.3rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.12);
    font-size: 0.6875rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .hs-shell-nav {
    position: relative;
    z-index: 1;
    display: flex;
    min-width: 0;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.3rem 0.6rem;
    border-top: 1px solid var(--hs-line-soft);
    background: rgb(7 9 13 / 0.5);
  }

  .hs-hub-tabs-wrap {
    width: 100%;
    min-width: 0;
    max-width: 100%;
    flex: 1 1 auto;
  }

  .hs-shell-nav :global(.ui-tabs[data-variant='underline']) {
    width: 100%;
    max-width: 100%;
    min-width: 0;
    justify-content: flex-start;
    gap: 0.3rem;
    padding: 0.24rem 0;
    border-bottom: 0;
    overflow-x: auto;
  }

  .hs-shell-nav :global(.ui-tabs[data-variant='underline'] .ui-tab) {
    min-height: 2.65rem;
    padding: 0.45rem 0.92rem;
    border: 1px solid transparent;
    border-radius: 0.28rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-display);
    font-size: clamp(0.94rem, 1.25vw, 1.14rem);
    font-weight: 800;
    letter-spacing: 0.035em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-shell-nav :global(.ui-tabs[data-variant='underline'] .ui-tab:hover:not(:disabled)) {
    color: var(--hs-ink);
    background: rgb(243 241 235 / 0.07);
  }

  .hs-shell-nav :global(.ui-tabs[data-variant='underline'] .ui-tab[aria-selected='true']) {
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
    box-shadow: 0 8px 20px -12px rgb(255 218 70 / 0.75);
  }

  .hs-shell-nav :global(.ui-tabs[data-variant='underline'] .ui-tab[aria-selected='true']::after) {
    display: none;
  }

  .hs-shell-nav :global(.ui-tabs[data-variant='underline'] .ui-tab:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  @media (min-width: 640px) {
    .hs-shell-banner {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas:
        'identity pulse'
        'actions actions';
      gap: 0.7rem 1.15rem;
      padding: 0.9rem 1.05rem 0.8rem;
    }

    .hs-shell-crest {
      width: 4.5rem;
      height: 4.5rem;
    }

    .hs-shell-pulse {
      padding-top: 0;
      border-top: 0;
    }

    .hs-shell-record {
      justify-items: end;
    }

    .hs-shell-nav {
      padding: 0.3rem 0.9rem;
    }
  }

  @media (min-width: 1080px) {
    .hs-shell-header {
      position: sticky;
      top: 0.5rem;
      z-index: 20;
    }

    .hs-shell-modes {
      min-height: 2.65rem;
      padding: 0.55rem 1rem;
    }

    .hs-shell-team {
      font-size: clamp(2rem, 2.4vw, 2.9rem);
    }

    .hs-shell-record-value {
      font-size: clamp(2.8rem, 3vw, 3.9rem);
    }

    .hs-shell-banner {
      grid-template-columns: minmax(0, 1fr) auto auto;
      grid-template-areas: 'identity pulse actions';
      gap: 0.9rem 1.3rem;
      padding: 0.85rem 1.2rem 0.8rem;
    }

    .hs-shell-crest {
      width: 5.5rem;
      height: 5.5rem;
    }

    .hs-shell-pulse {
      padding-left: 1.15rem;
      border-left: 1px solid var(--hs-line-soft);
    }

    .hs-shell-actions {
      justify-content: flex-end;
    }
  }

  @media (max-width: 639px) {
    .hs-shell-header::after {
      display: none;
    }

    .hs-shell-team {
      font-size: clamp(1.42rem, 6.8vw, 1.72rem);
    }

    .hs-shell-actions {
      justify-content: flex-start;
      padding-top: 0.1rem;
    }

    .hs-shell-actions :global(.ui-btn) {
      min-height: 2.75rem;
    }

    .hs-shell-nav {
      padding: 0.25rem 0.45rem;
    }

    .hs-shell-nav :global(.ui-tabs[data-variant='underline'] .ui-tab) {
      min-height: 2.75rem;
      padding: 0.42rem 0.72rem;
      font-size: 0.9rem;
      letter-spacing: 0.02em;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-shell-banner {
      gap: 0.793rem 1.098rem;
      padding: 0.976rem 0.976rem 0.915rem;
    }
    .hs-shell-identity {
      gap: 0.976rem;
    }
    .hs-shell-crest {
      padding: 0.427rem;
    }
    .hs-shell-titles {
      gap: 0.2196rem;
    }
    .hs-shell-kicker {
      gap: 0.1464rem 0.4636rem;
      font-size: 0.9144rem;
    }
    .hs-shell-name-row {
      gap: 0.427rem 0.61rem;
    }
    .hs-shell-pulse {
      gap: 1.037rem;
      padding-top: 0.671rem;
    }
    .hs-shell-record {
      gap: 0.0976rem;
    }
    .hs-shell-record-label {
      font-size: 0.9144rem;
    }
    .hs-shell-seat {
      gap: 0.2928rem;
    }
    .hs-shell-deadline {
      font-size: 0.889rem;
    }
    .hs-shell-actions {
      gap: 0.488rem;
    }
    .hs-shell-save {
      gap: 0.366rem;
      font-size: 0.9144rem;
    }
    .hs-wire-count {
      padding-inline: 0.366rem;
      font-size: 0.8731rem;
    }
    .hs-shell-nav {
      gap: 0.915rem;
      padding: 0.366rem 0.732rem;
    }
    .hs-shell-nav :global(.ui-tabs[data-variant='underline']) {
      gap: 0.366rem;
      padding: 0.2928rem 0;
    }
    .hs-shell-nav :global(.ui-tabs[data-variant='underline'] .ui-tab) {
      padding: 0.549rem 1.1224rem;
    }
  }
</style>
