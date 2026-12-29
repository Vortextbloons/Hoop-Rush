<script lang="ts">
  import type {
    RewriteEmphasis,
    RewriteRunState,
    RewriteScenario,
  } from '@hoop-rush/data-contracts';
  import { onDestroy } from 'svelte';
  import {
    ArrowLeft,
    CalendarDays,
    FastForward,
    RefreshCw,
    Square,
    TriangleAlert,
  } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import RewriteBlockReport from './RewriteBlockReport.svelte';
  import RewriteCalendar from './RewriteCalendar.svelte';
  import RewriteCoaching from './RewriteCoaching.svelte';
  import RewriteHistory from './RewriteHistory.svelte';
  import RewriteLeague from './RewriteLeague.svelte';
  import RewriteRoster from './RewriteRoster.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
  import RewriteTeamStats from './RewriteTeamStats.svelte';
  import type { RewriteController } from './rewrite-controller.svelte.js';
  import {
    formatRewriteShortDate,
    phaseLabel,
    rewriteHistoryTracker,
    rewriteLeaderboards,
    rewriteNextUserFixture,
    rewriteStandings,
    scenarioYearParts,
    systemName,
    themeVars,
    userTeamOf,
  } from './rewrite-presentation.js';

  let {
    controller,
    scenario,
    run,
  }: {
    controller: RewriteController;
    scenario: RewriteScenario;
    run: RewriteRunState;
  } = $props();

  type HubTab = 'calendar' | 'roster' | 'stats' | 'coaching' | 'league' | 'history';
  const injuredCount = $derived(
    Object.values(run.health[scenario.teamId]?.players ?? {}).filter(
      (entry) => entry.injuryGamesRemaining > 0,
    ).length,
  );
  const inPostseason = $derived(run.completedRegularSlots >= 82 && run.status === 'active');

  const tabOptions = $derived<
    readonly { readonly value: HubTab; readonly label: string; readonly badge?: string | null }[]
  >([
    { value: 'calendar', label: 'Calendar' },
    {
      value: 'roster',
      label: 'Roster',
      badge: injuredCount > 0 ? String(injuredCount) : null,
    },
    { value: 'stats', label: 'Stats' },
    { value: 'coaching', label: 'Coaching' },
    {
      value: 'league',
      label: inPostseason ? 'Playoffs' : 'League',
    },
    { value: 'history', label: 'History' },
  ]);
  let tab = $state<HubTab>('calendar');
  let confirmAbandon = $state(false);

  const team = $derived(userTeamOf(scenario));
  const year = $derived(scenarioYearParts(scenario.seasonKey));
  const fixture = $derived(rewriteNextUserFixture(run, scenario));
  const standings = $derived(rewriteStandings(run, scenario));
  const tracker = $derived(rewriteHistoryTracker(run, scenario));
  const userRow = $derived(
    [...standings.east, ...standings.west].find((row) => row.teamId === scenario.teamId) ?? null,
  );
  const userStatus = $derived(
    run.status === 'completed' ? 'COMPLETE' : phaseLabel(run).toUpperCase(),
  );
  const dateLabel = $derived(
    fixture !== null
      ? formatRewriteShortDate(scenario.seasonKey, fixture.dayOffset)
      : run.completedRegularSlots >= 82
        ? 'POSTSEASON'
        : `OPENING ${year.start}`,
  );
  const scoringLeaders = $derived.by(() => {
    const boards = rewriteLeaderboards(run, scenario);
    const pts = boards.find((b) => b.id === 'ppg' || b.label.toLowerCase().includes('point'));
    return pts?.entries.slice(0, 4) ?? [];
  });

  function selectTab(next: HubTab): void {
    if (next === tab) return;
    tab = next;
    controller.clearError();
  }

  function simNext(): void {
    void controller.simulateRegular(1);
  }

  function simTen(): void {
    void controller.simulateRegular(10);
  }

  function simToSlot(targetSlot: number): void {
    void controller.simulateRegularToSlot(targetSlot);
  }

  function simPlayoff(): void {
    void controller.simulatePlayoffGame();
  }

  function simPlayoffSeries(): void {
    void controller.simulatePlayoffSeries();
  }

  function setEmphasis(emphasis: RewriteEmphasis | null): Promise<void> {
    return controller.setEmphasisOverride(emphasis);
  }

  function saveCoaching(coaching: Parameters<RewriteController['saveCoaching']>[0]): Promise<void> {
    return controller.saveCoaching(coaching);
  }

  async function abandon(): Promise<void> {
    await controller.abandonRun(run.runId);
    confirmAbandon = false;
    controller.backToShelf();
  }

  onDestroy(() => {
    controller.clearBlockReport();
  });

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && controller.blockReport !== null) {
      controller.clearBlockReport();
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="rw-hub" style={themeVars(scenario)}>
  <!-- Broadcast Top Header (Screenshot 1 Association Regular Season vibe) -->
  <header class="rw-hub-header">
    <div class="rw-hub-brand-block">
      <div class="rw-hub-emblem">
        <em>REWRITE</em>
        <span>{inPostseason ? 'POSTSEASON' : 'SEASON'}</span>
      </div>
      <div class="rw-hub-divider" aria-hidden="true"></div>
      <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="md" eager />
      <div class="rw-hub-identity-copy">
        <h1 class="rw-hub-title">{team.displayName}</h1>
        <p class="rw-hub-sub">
          <span>{scenario.seasonKey}</span>
          <b>·</b>
          <span>{scenario.coachName}</span>
          <b>·</b>
          <span>{systemName(run.coaching.systemId)}</span>
        </p>
      </div>
    </div>

    <div class="rw-hub-right">
      <div class="rw-hub-kpi">
        <span>RECORD</span>
        <strong>{userRow?.wins ?? 0}–{userRow?.losses ?? 0}</strong>
      </div>
      <div class="rw-hub-kpi">
        <span>{scenario.conference === 'east' ? 'EAST' : 'WEST'}</span>
        <strong>#{userRow?.seed ?? 1}</strong>
      </div>
      <div class="rw-hub-kpi rw-hub-kpi-date">
        <span>DATE</span>
        <strong>{dateLabel}</strong>
      </div>
      <button type="button" class="rw-hub-exit" onclick={() => controller.backToShelf()}>
        <ArrowLeft size={14} aria-hidden="true" />
        <span>Eras</span>
      </button>
    </div>
  </header>

  <!-- Signature Solid-White Active Tab Strip (Screenshots 1 & 3) -->
  <div class="rw-hub-navstrip">
    <Tabs
      label="Rewrite franchise hub"
      value={tab}
      options={tabOptions}
      onchange={selectTab}
      variant="underline"
      idPrefix="rw-hub"
    />
    <div class="rw-hub-status-chip" aria-hidden="true">
      <CalendarDays size={12} />
      <span>{userStatus}</span>
    </div>
  </div>

  <!-- Compact History Pace Bar -->
  <div class="rw-hub-pace" aria-label="History tracker">
    <span class="rw-pace-label">VS HISTORY</span>
    <span class="rw-pace-sim">
      YOU <b>{tracker.wins}–{tracker.losses}</b>
      {#if tracker.gamesPlayed > 0}
        <em>({Math.round(tracker.winPace)}W PACE)</em>
      {/if}
    </span>
    <div class="rw-pace-track" aria-hidden="true">
      <span
        class="rw-pace-fill"
        style:width={`${tracker.gamesPlayed === 0 ? 0 : Math.min(100, (tracker.winPace / 82) * 100)}%`}
      ></span>
      <i style:left={`${Math.min(100, (tracker.realWins / 82) * 100)}%`}></i>
    </div>
    <span class="rw-pace-real">
      REAL <b>{tracker.realWins}–{tracker.realLosses}</b>
    </span>
  </div>

  {#if controller.error !== null}
    <Alert tone="danger" class="rw-hub-alert" title="Rewrite hit a snag">
      {controller.error}
      {#snippet actions()}
        <Button size="sm" tone="secondary" onclick={() => void controller.load()}>
          <RefreshCw size={14} aria-hidden="true" /> Reload save
        </Button>
        <Button size="sm" tone="ghost" onclick={() => controller.clearError()}>Dismiss</Button>
      {/snippet}
    </Alert>
  {/if}

  {#if controller.blockReport !== null}
    <div class="rw-report-overlay" role="dialog" aria-modal="true" aria-label="Simulation report">
      <button
        type="button"
        class="rw-report-backdrop"
        aria-label="Dismiss simulation report"
        onclick={() => controller.clearBlockReport()}
      ></button>
      <div class="rw-report-modal">
        <RewriteBlockReport
          {scenario}
          report={controller.blockReport}
          onDismiss={() => controller.clearBlockReport()}
        />
      </div>
    </div>
  {/if}

  <div
    id={`rw-hub-panel-${tab}`}
    role="tabpanel"
    aria-labelledby={`rw-hub-tab-${tab}`}
    class="rw-hub-panel"
  >
    {#if tab === 'calendar'}
      <RewriteCalendar
        {scenario}
        {run}
        simulating={controller.simulating}
        progress={controller.progress}
        onSimNext={simNext}
        onSimTen={simTen}
        onSimToSlot={simToSlot}
        onSimPlayoff={simPlayoff}
        onSimPlayoffSeries={simPlayoffSeries}
        onSetEmphasis={setEmphasis}
        onGoCoaching={() => selectTab('coaching')}
      />
    {:else if tab === 'roster'}
      <RewriteRoster
        {scenario}
        {run}
        busy={controller.busy || controller.simulating}
        onSetTier={(playerId, tier) => void controller.setTier(playerId, tier)}
        onSetMinutes={(playerId, minutes) => void controller.setPlayerMinutes(playerId, minutes)}
        onResetMinutes={() => void controller.resetMinutes()}
      />
    {:else if tab === 'stats'}
      <RewriteTeamStats {scenario} {run} />
    {:else if tab === 'coaching'}
      <RewriteCoaching
        {scenario}
        {run}
        busy={controller.busy || controller.simulating}
        onSave={saveCoaching}
        onSetEmphasis={setEmphasis}
      />
    {:else if tab === 'league'}
      <RewriteLeague {scenario} {run} />
    {:else}
      <RewriteHistory
        {scenario}
        {run}
        runs={controller.runs}
        onOpenReport={(runId) => void controller.openRun(runId)}
      />
      <div class="rw-hub-danger-zone">
        <div>
          <p class="rw-kicker">Run management</p>
          <p class="rw-hub-danger-copy">
            Abandoning deletes this active save and its season. Completed reports for this scenario
            stay on the shelf.
          </p>
        </div>
        <Button
          tone="danger"
          size="sm"
          loading={controller.busy}
          onclick={() => (confirmAbandon = true)}
        >
          <TriangleAlert size={14} aria-hidden="true" /> Abandon run
        </Button>
      </div>
    {/if}
  </div>

  {#if controller.simulating && controller.progress !== null}
    {@const p = controller.progress}
    {@const pct = p.total > 0 ? Math.min(100, (p.completed / p.total) * 100) : 0}
    <div class="rw-sim-dock" role="status" aria-live="polite">
      <div class="rw-sim-dock-main">
        <div class="rw-sim-dock-top">
          <span class="rw-sim-dock-live">
            <i></i>
            SIMULATING · {dateLabel}
          </span>
          <span class="rw-sim-dock-rec">
            {userRow?.wins ?? 0}–{userRow?.losses ?? 0}
          </span>
          <span class="rw-sim-dock-count">{p.completed} / {p.total}</span>
        </div>
        <div class="rw-sim-dock-track">
          <span style:width={`${pct}%`}></span>
        </div>
        {#if p.latest}
          <div class="rw-sim-dock-latest">
            <b data-won={p.latest.won ? 'true' : 'false'}>{p.latest.won ? 'W' : 'L'}</b>
            <span
              >{p.latest.slot > 0 ? `G${p.latest.slot}` : 'PLAYOFFS'} vs {p.latest
                .opponentAbbreviation}</span
            >
            <strong>{p.latest.userPoints}–{p.latest.opponentPoints}</strong>
          </div>
        {/if}
      </div>
      <div class="rw-sim-dock-controls">
        <button
          type="button"
          class="rw-sim-speed"
          data-fast={controller.simSpeed === 'fast' ? 'true' : undefined}
          onclick={() =>
            controller.setSimSpeed(controller.simSpeed === 'normal' ? 'fast' : 'normal')}
        >
          <FastForward size={13} aria-hidden="true" />
          {controller.simSpeed === 'fast' ? 'FAST' : '1×'}
        </button>
        <button
          type="button"
          class="rw-sim-stop"
          disabled={controller.stopRequested}
          onclick={() => controller.requestStopSim()}
        >
          <Square size={11} aria-hidden="true" />
          {controller.stopRequested ? 'STOPPING' : 'STOP'}
        </button>
      </div>
    </div>
  {/if}

  <!-- Persistent Broadcast Bottom Ticker Bar (Screenshots 1 & 3) -->
  <footer class="rw-ticker" aria-label="Franchise status ticker">
    <div class="rw-ticker-left">
      <span>REC <b>{userRow?.wins ?? 0}–{userRow?.losses ?? 0}</b></span>
      <span>FIT <b>{Math.round(run.identityFit)}%</b></span>
      <span>MASTERY <b>{Math.round(run.playbookMastery)}%</b></span>
      <span class:rw-ticker-warn={injuredCount > 0}>
        OUT <b>{injuredCount}</b>
      </span>
    </div>
    <div class="rw-ticker-right">
      {#if scoringLeaders.length > 0}
        <span class="rw-ticker-kicker">LEADERS</span>
        {#each scoringLeaders as entry (entry.rank)}
          <span class="rw-ticker-item">
            <em>{entry.rank}</em>
            {entry.name} <b>{entry.displayValue}</b>
          </span>
        {/each}
      {:else if fixture !== null}
        <span class="rw-ticker-kicker">NEXT</span>
        <span class="rw-ticker-item">
          {fixture.userHome ? 'VS' : '@'}
          {fixture.opponentAbbreviation} · {fixture.label}
        </span>
      {:else}
        <span class="rw-ticker-item">{userStatus}</span>
      {/if}
    </div>
  </footer>
</div>

<ConfirmDialog
  open={confirmAbandon}
  onOpenChange={(open) => (confirmAbandon = open)}
  title="Abandon this Rewrite season?"
  description={`This deletes the active ${scenario.teamName} ${scenario.seasonKey} save. Completed season reports on the shelf are not affected.`}
  confirmLabel="Abandon season"
  cancelLabel="Keep season"
  tone="danger"
  busy={controller.busy}
  onConfirm={() => void abandon()}
/>

<style>
  .rw-kicker {
    margin: 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .rw-hub {
    display: grid;
    gap: 0.7rem;
    color: var(--rw-ink);
  }

  /* Broadcast Header */
  .rw-hub-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1.25rem;
    padding: 0.65rem 0.9rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.3rem;
    background: linear-gradient(
      95deg,
      color-mix(in oklab, var(--rw-accent) 22%, #13141a) 0%,
      #14151c 42%,
      #111218 100%
    );
  }

  .rw-hub-brand-block {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    flex: 1 1 16rem;
  }

  .rw-hub-emblem {
    display: none;
  }

  @media (min-width: 720px) {
    .rw-hub-emblem {
      display: grid;
      justify-items: start;
      line-height: 0.85;
      flex: none;
    }
    .rw-hub-divider {
      width: 1px;
      height: 2.35rem;
      background: var(--rw-line-strong);
      flex: none;
    }
  }

  .rw-hub-emblem em {
    color: #ef4444;
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-style: italic;
    font-weight: 800;
  }

  .rw-hub-emblem span {
    margin-top: 0.1rem;
    padding: 0.08rem 0.32rem;
    background: #1968b8;
    color: #ffffff;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-hub-identity-copy {
    min-width: 0;
  }

  .rw-hub-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(1.35rem, 3vw, 2rem);
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 0.96;
    text-transform: uppercase;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rw-hub-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.15rem 0.35rem;
    margin: 0.18rem 0 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .rw-hub-sub b {
    color: var(--rw-dim);
  }

  .rw-hub-right {
    display: flex;
    align-items: center;
    gap: 0.65rem;
  }

  .rw-hub-kpi {
    display: grid;
    justify-items: end;
    padding-right: 0.65rem;
    border-right: 1px solid var(--rw-line);
    line-height: 1;
  }

  .rw-hub-kpi span {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-hub-kpi strong {
    margin-top: 0.12rem;
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  @media (max-width: 560px) {
    .rw-hub-kpi-date {
      display: none;
    }
  }

  .rw-hub-exit {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 2.2rem;
    padding: 0.35rem 0.68rem;
    border: 1px solid var(--rw-line-strong);
    border-radius: 0.2rem;
    background: #1a1c24;
    color: #f8f9fb;
    font-family: var(--font-display);
    font-size: 0.84rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      background-color 140ms ease,
      color 140ms ease;
  }

  .rw-hub-exit:hover {
    background: #ffffff;
    color: #0b0d10;
  }

  /* Solid-White Active Tab Strip */
  .rw-hub-navstrip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.28rem 0.4rem 0;
    border: 1px solid var(--rw-line);
    border-bottom: 2px solid #ffffff;
    border-radius: 0.25rem 0.25rem 0 0;
    background: var(--rw-bg-chrome);
    min-width: 0;
  }

  .rw-hub-navstrip :global(.ui-tabs) {
    flex: 1 1 0;
    min-width: 0;
  }

  .rw-hub-status-chip {
    display: none;
  }

  @media (min-width: 820px) {
    .rw-hub-status-chip {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: 0.35rem;
      padding: 0 0.55rem 0.35rem;
      color: var(--rw-muted);
      font-family: var(--font-mono);
      font-size: 0.58rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      white-space: nowrap;
    }
  }

  /* History Pace Strip */
  .rw-hub-pace {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.75rem;
    padding: 0.42rem 0.75rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.2rem;
    background: #121319;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.05em;
  }

  .rw-pace-label {
    color: var(--rw-dim);
  }

  .rw-pace-sim {
    color: var(--rw-ink);
  }

  .rw-pace-sim b {
    color: var(--rw-lime);
  }

  .rw-pace-sim em {
    color: var(--rw-muted);
    font-style: normal;
  }

  .rw-pace-real {
    color: var(--rw-real);
  }

  .rw-pace-track {
    position: relative;
    flex: 1 1 6rem;
    min-width: 4rem;
    height: 0.36rem;
    border-radius: 999px;
    background: #232630;
  }

  .rw-pace-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, #94e829, #d4f536);
    transition: width 260ms var(--ease-out, ease-out);
  }

  .rw-pace-track i {
    position: absolute;
    top: -0.18rem;
    bottom: -0.18rem;
    width: 2px;
    background: var(--rw-real);
    box-shadow: 0 0 0 2px #121319;
  }

  .rw-hub-panel {
    min-width: 0;
  }

  .rw-report-overlay {
    position: fixed;
    inset: 0;
    z-index: var(--z-dialog, 50);
    display: grid;
    place-items: center;
    padding: 1rem;
    overflow-y: auto;
  }

  .rw-report-backdrop {
    position: fixed;
    inset: 0;
    border: 0;
    background: rgb(6 7 10 / 0.78);
    backdrop-filter: blur(4px);
    cursor: pointer;
  }

  .rw-report-modal {
    position: relative;
    z-index: 1;
    width: min(52rem, 100%);
    max-height: calc(100dvh - 2rem);
    overflow-y: auto;
    border-radius: 0.3rem;
    box-shadow: 0 28px 80px -16px rgb(0 0 0 / 0.92);
  }

  .rw-hub-danger-zone {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    margin-top: 0.9rem;
    padding: 0.8rem 0.9rem;
    border: 1px solid rgb(239 68 68 / 0.3);
    border-radius: 0.25rem;
    background: rgb(239 68 68 / 0.08);
  }

  .rw-hub-danger-copy {
    margin: 0.2rem 0 0;
    color: var(--rw-muted);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .rw-sim-dock {
    position: sticky;
    bottom: 0.65rem;
    z-index: var(--z-dock, 30);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding: 0.7rem 0.9rem;
    border: 1.5px solid #d4f536;
    border-radius: 0.28rem;
    background: rgb(12 13 18 / 0.96);
    box-shadow:
      0 18px 40px -12px rgb(0 0 0 / 0.9),
      0 0 0 1px rgb(212 245 54 / 0.2);
    backdrop-filter: blur(8px);
  }

  .rw-sim-dock-main {
    display: grid;
    gap: 0.35rem;
    flex: 1 1 15rem;
    min-width: 0;
  }

  .rw-sim-dock-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.85rem;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-sim-dock-live {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: #d4f536;
  }

  .rw-sim-dock-live i {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 999px;
    background: #d4f536;
    animation: rw-live-pulse 900ms ease-in-out infinite alternate;
  }

  @keyframes rw-live-pulse {
    from {
      opacity: 0.35;
      transform: scale(0.85);
    }
    to {
      opacity: 1;
      transform: scale(1.15);
    }
  }

  .rw-sim-dock-rec {
    color: #ffffff;
  }

  .rw-sim-dock-count {
    margin-left: auto;
    color: var(--rw-muted);
  }

  .rw-sim-dock-track {
    height: 0.38rem;
    border-radius: 999px;
    background: #232632;
    overflow: hidden;
  }

  .rw-sim-dock-track span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, #94e829, #d4f536);
    transition: width 160ms ease-out;
  }

  .rw-sim-dock-latest {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    color: #dcdfe6;
  }

  .rw-sim-dock-latest b {
    padding: 0.08rem 0.3rem;
    border-radius: 0.12rem;
    font-size: 0.54rem;
    font-weight: 800;
  }

  .rw-sim-dock-latest b[data-won='true'] {
    background: #16a34a;
    color: #ffffff;
  }

  .rw-sim-dock-latest b[data-won='false'] {
    background: #b91c1c;
    color: #ffffff;
  }

  .rw-sim-dock-latest strong {
    color: #ffffff;
    font-variant-numeric: tabular-nums;
  }

  .rw-sim-dock-controls {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  .rw-sim-speed {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-height: 2.2rem;
    padding: 0.3rem 0.65rem;
    border: 1px solid rgba(255, 255, 255, 0.2);
    border-radius: 0.2rem;
    background: #1b1d26;
    color: #f8f9fb;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 800;
    cursor: pointer;
  }

  .rw-sim-speed[data-fast='true'] {
    border-color: #d4f536;
    background: rgb(212 245 54 / 0.18);
    color: #d4f536;
  }

  .rw-sim-stop {
    display: inline-flex;
    align-items: center;
    gap: 0.32rem;
    min-height: 2.2rem;
    padding: 0.3rem 0.8rem;
    border: 1px solid #ef4444;
    border-radius: 0.2rem;
    background: #dc2626;
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 0.86rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    cursor: pointer;
  }

  .rw-sim-stop:hover:not(:disabled) {
    background: #ef4444;
  }

  .rw-sim-stop:disabled {
    opacity: 0.6;
    cursor: wait;
  }

  /* Broadcast Bottom Ticker Bar */
  .rw-ticker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem 1rem;
    padding: 0.48rem 0.75rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.2rem;
    background: #090a0e;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    overflow-x: auto;
  }

  .rw-ticker-left,
  .rw-ticker-right {
    display: flex;
    align-items: center;
    gap: 0.35rem 0.85rem;
    white-space: nowrap;
  }

  .rw-ticker-left span {
    color: var(--rw-muted);
  }

  .rw-ticker-left b {
    color: #ffffff;
  }

  .rw-ticker-warn b {
    color: #ef4444;
  }

  .rw-ticker-kicker {
    padding: 0.08rem 0.3rem;
    border-radius: 0.12rem;
    background: var(--rw-lime);
    color: #0b0d10;
    font-size: 0.5rem;
    font-weight: 800;
  }

  .rw-ticker-item {
    color: #c9ced8;
  }

  .rw-ticker-item em {
    color: var(--rw-real);
    font-style: normal;
  }

  .rw-ticker-item b {
    color: #ffffff;
  }
</style>
