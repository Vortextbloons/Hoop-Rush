<script lang="ts">
  import type {
    RewriteEmphasis,
    RewriteRunState,
    RewriteScenario,
  } from '@hoop-rush/data-contracts';
  import { onDestroy } from 'svelte';
  import { ArrowLeft, CalendarDays, RefreshCw, TriangleAlert } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import RewriteBlockReport from './RewriteBlockReport.svelte';
  import RewriteCoaching from './RewriteCoaching.svelte';
  import RewriteHistory from './RewriteHistory.svelte';
  import RewriteLeague from './RewriteLeague.svelte';
  import RewriteOverview from './RewriteOverview.svelte';
  import RewriteRoster from './RewriteRoster.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
  import type { RewriteController } from './rewrite-controller.svelte.js';
  import {
    phaseLabel,
    rewriteHistoryTracker,
    rewriteNextUserFixture,
    rewriteStandings,
    scenarioYearParts,
    systemName,
    teamOf,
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

  type HubTab = 'overview' | 'roster' | 'coaching' | 'league' | 'history';
  const tabOptions: readonly { readonly value: HubTab; readonly label: string }[] = [
    { value: 'overview', label: 'Overview' },
    { value: 'roster', label: 'Roster' },
    { value: 'coaching', label: 'Coaching' },
    { value: 'league', label: 'League' },
    { value: 'history', label: 'History' },
  ];
  let tab = $state<HubTab>('overview');
  let confirmAbandon = $state(false);

  const team = $derived(userTeamOf(scenario));
  const year = $derived(scenarioYearParts(scenario.seasonKey));
  const fixture = $derived(rewriteNextUserFixture(run, scenario));
  const standings = $derived(rewriteStandings(run, scenario));
  const tracker = $derived(rewriteHistoryTracker(run, scenario));
  const userRow = $derived(
    [...standings.east, ...standings.west].find((row) => row.teamId === scenario.teamId) ?? null,
  );
  const injuredCount = $derived(
    Object.values(run.health[scenario.teamId]?.players ?? {}).filter(
      (entry) => entry.injuryGamesRemaining > 0,
    ).length,
  );
  const userStatus = $derived(run.status === 'completed' ? 'Complete' : phaseLabel(run));
  const inPostseason = $derived(run.completedRegularSlots >= 82 && run.status === 'active');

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

  function simPlayoff(): void {
    void controller.simulatePlayoffGame();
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
</script>

<div class="rw-hub" style={themeVars(scenario)}>
  <header class="rw-hub-header">
    <div class="rw-hub-identity">
      <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="lg" eager />
      <div class="rw-hub-identity-copy">
        <p class="rw-kicker">
          Rewrite · {scenario.seasonKey} · {scenario.directiveTitle}
        </p>
        <h1 class="rw-hub-title">{team.displayName}</h1>
        <p class="rw-hub-sub">
          {scenario.coachName} · {systemName(run.coaching.systemId)}
          <span class="rw-hub-dot">·</span>
          {scenario.characterName}
        </p>
      </div>
    </div>
    <div class="rw-hub-status">
      <div class="rw-hub-record" aria-label="Season record">
        <span class="rw-hub-record-label">{inPostseason ? 'Postseason' : userStatus}</span>
        <strong>{userRow?.wins ?? 0}–{userRow?.losses ?? 0}</strong>
      </div>
      <button type="button" class="rw-hub-shelf-btn" onclick={() => controller.backToShelf()}>
        <ArrowLeft size={14} aria-hidden="true" /> Scenario shelf
      </button>
    </div>
  </header>

  <div class="rw-hub-pace" aria-label="History tracker">
    <span class="rw-hub-pace-kicker">History tracker</span>
    <span class="rw-hub-pace-sim">
      You {tracker.wins}–{tracker.losses}
      {#if tracker.gamesPlayed > 0}
        · pacing for {Math.round(tracker.winPace)} wins
      {:else}
        · season not started
      {/if}
    </span>
    <div class="rw-hub-pace-track" aria-hidden="true">
      <span
        class="rw-hub-pace-fill"
        style:width={`${tracker.gamesPlayed === 0 ? 0 : Math.min(100, (tracker.winPace / 82) * 100)}%`}
      ></span>
      <i style:left={`${Math.min(100, (tracker.realWins / 82) * 100)}%`}></i>
    </div>
    <span class="rw-hub-pace-real"
      >Real {scenario.seasonKey}: {tracker.realWins}–{tracker.realLosses}</span
    >
  </div>

  <div class="rw-hub-strip">
    <Tabs
      label="Rewrite franchise hub"
      value={tab}
      options={tabOptions}
      onchange={selectTab}
      variant="underline"
      fullWidth
      idPrefix="rw-hub"
    />
    <div class="rw-hub-yearmark" aria-hidden="true">
      <span>{year.start}</span><em>–{year.end}</em>
    </div>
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
    <div class="rw-hub-report">
      <RewriteBlockReport
        {scenario}
        report={controller.blockReport}
        onDismiss={() => {
          controller.clearBlockReport();
          if (tab === 'overview') tab = 'overview';
        }}
      />
    </div>
  {/if}

  <div
    id={`rw-hub-panel-${tab}`}
    role="tabpanel"
    aria-labelledby={`rw-hub-tab-${tab}`}
    class="rw-hub-panel"
  >
    {#if tab === 'overview'}
      <RewriteOverview
        {scenario}
        {run}
        simulating={controller.simulating}
        progress={controller.progress}
        onSimNext={simNext}
        onSimTen={simTen}
        onSimPlayoff={simPlayoff}
        onSetEmphasis={setEmphasis}
        onGoCoaching={() => selectTab('coaching')}
        onGoLeague={() => selectTab('league')}
      />
    {:else if tab === 'roster'}
      <RewriteRoster
        {scenario}
        {run}
        busy={controller.busy || controller.simulating}
        onSetTier={(playerId, tier) => void controller.setTier(playerId, tier)}
      />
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

  <footer class="rw-hub-foot">
    <span><CalendarDays size={13} aria-hidden="true" /> {userStatus}</span>
    <span>
      {#if fixture !== null}
        Next: {fixture.userHome ? 'vs' : '@'} {fixture.opponentAbbreviation} · {fixture.label}
      {:else}
        No fixture scheduled
      {/if}
    </span>
    <span
      >{injuredCount > 0
        ? `${injuredCount} ${injuredCount === 1 ? 'player' : 'players'} out`
        : 'Roster healthy'}</span
    >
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
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.11em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .rw-hub {
    display: grid;
    gap: 0.9rem;
    color: #f3efe6;
  }

  .rw-hub-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.9rem 1.25rem;
    padding: 1.1rem 1.2rem;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 30%, #26323e);
    border-radius: 0.85rem;
    background:
      radial-gradient(
        80% 130% at 0% 0%,
        color-mix(in oklab, var(--rw-accent) 18%, transparent) 0%,
        transparent 56%
      ),
      linear-gradient(150deg, #121a22 0%, #0e151c 100%);
  }

  .rw-hub-identity {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    min-width: 0;
  }

  .rw-hub-identity-copy {
    min-width: 0;
  }

  .rw-hub-title {
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.9rem, 4vw, 2.8rem);
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.92;
    text-transform: uppercase;
  }

  .rw-hub-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.4rem;
    margin: 0.35rem 0 0;
    color: #b7c3ce;
    font-size: 0.78rem;
  }

  .rw-hub-dot {
    color: #5f7182;
  }

  .rw-hub-status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem 0.85rem;
  }

  .rw-hub-record {
    display: grid;
    justify-items: end;
    padding-right: 0.85rem;
    border-right: 1px solid #2a3845;
  }

  .rw-hub-record-label {
    color: #8b9baa;
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-hub-record strong {
    color: #f5f1e8;
    font-family: var(--font-display);
    font-size: 1.85rem;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .rw-hub-shelf-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 2.3rem;
    padding: 0.4rem 0.7rem;
    border: 1px solid #30404e;
    border-radius: 0.45rem;
    background: #0d141b;
    color: #c4cfd9;
    font-family: var(--font-display);
    font-size: 0.82rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    cursor: pointer;
    outline: none;
    transition:
      border-color 150ms ease,
      color 150ms ease;
  }

  .rw-hub-shelf-btn:hover {
    border-color: #4d6072;
    color: #fff;
  }

  .rw-hub-shelf-btn:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: 2px;
  }

  .rw-hub-pace {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.75rem;
    padding: 0.45rem 0.75rem;
    border: 1px solid #22303c;
    border-radius: 0.55rem;
    background: #0d141b;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .rw-hub-pace-kicker {
    color: #8293a3;
  }

  .rw-hub-pace-sim {
    color: #f5f1e8;
  }

  .rw-hub-pace-real {
    color: #e7b04b;
  }

  .rw-hub-pace-track {
    position: relative;
    flex: 1 1 6rem;
    min-width: 4rem;
    height: 0.36rem;
    border-radius: 999px;
    background: #1a2631;
  }

  .rw-hub-pace-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: #f5f1e8;
    transition: width 260ms var(--ease-out, ease-out);
  }

  .rw-hub-pace-track i {
    position: absolute;
    top: -0.16rem;
    bottom: -0.16rem;
    width: 2px;
    border-radius: 999px;
    background: #e7b04b;
    box-shadow: 0 0 0 2px #0d141b;
  }

  .rw-hub-strip {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.75rem;
    min-width: 0;
    border-bottom: 1px solid #26323e;
  }

  .rw-hub-strip :global(.ui-tabs) {
    flex: 1 1 0;
    min-width: 0;
    border-bottom: 0;
    gap: 0;
  }

  .rw-hub-yearmark {
    display: flex;
    flex: none;
    align-items: baseline;
    gap: 0.1rem;
    padding: 0 0.25rem 0.35rem;
    color: #465768;
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    user-select: none;
  }

  .rw-hub-yearmark em {
    font-size: 0.72em;
    font-style: normal;
  }

  .rw-hub-report {
    margin-bottom: 0.15rem;
  }

  .rw-hub-panel {
    min-width: 0;
  }

  .rw-hub-danger-zone {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    margin-top: 1rem;
    padding: 0.85rem 0.95rem;
    border: 1px solid #3a2a2d;
    border-radius: 0.7rem;
    background: rgb(106 42 42 / 0.1);
  }

  .rw-hub-danger-copy {
    margin: 0.2rem 0 0;
    color: #a6b3bf;
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .rw-hub-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 1rem;
    padding-top: 0.75rem;
    border-top: 1px solid #1f2b36;
    color: #8293a3;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-hub-foot span {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }
</style>
