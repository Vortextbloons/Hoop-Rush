<script lang="ts">
  import type {
    RewriteEmphasis,
    RewriteRunState,
    RewriteScenario,
  } from '@hoop-rush/data-contracts';
  import { onDestroy } from 'svelte';
  import { ArrowLeft, CalendarDays, RefreshCw, TriangleAlert } from '@lucide/svelte';
  import { Dialog } from 'bits-ui';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamBroadcastShell from '#lib/components/screens/TeamBroadcastShell.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import RewriteBlockReport from './RewriteBlockReport.svelte';
  import RewriteCalendar from './RewriteCalendar.svelte';
  import RewriteCoaching from './RewriteCoaching.svelte';
  import RewriteHistory from './RewriteHistory.svelte';
  import RewriteLeague from './RewriteLeague.svelte';
  import RewriteRoster from './RewriteRoster.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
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

  type HubTab = 'calendar' | 'roster' | 'league' | 'history';
  type CalendarSection = 'schedule' | 'coaching';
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
    {
      value: 'league',
      label: inPostseason ? 'Playoffs' : 'League',
    },
    { value: 'history', label: 'History' },
  ]);
  let tab = $state<HubTab>('calendar');
  let calendarSection = $state<CalendarSection>('schedule');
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
    if (next === tab) {
      if (next === 'calendar') calendarSection = 'schedule';
      return;
    }
    tab = next;
    if (next === 'calendar') calendarSection = 'schedule';
    controller.clearError();
  }

  function selectCalendarSection(next: CalendarSection): void {
    calendarSection = next;
    controller.clearError();
  }

  // The sim trigger is disabled/replaced while simulating, so bits-ui's
  // default close-focus target is gone by the time the report closes.
  // Capture it on activation and restore it (or a stable sim action) on close.
  let reportReturnFocus: HTMLElement | null = null;

  function captureSimTrigger(): void {
    const active = document.activeElement;
    reportReturnFocus = active instanceof HTMLElement ? active : null;
  }

  function focusReportReturnTarget(): boolean {
    const panel = document.getElementById(`rw-hub-panel-${tab}`);
    const candidates: (HTMLElement | null | undefined)[] = [reportReturnFocus];
    if (panel !== null) {
      const simAction = [
        ...panel.querySelectorAll<HTMLButtonElement>('button:not([disabled])'),
      ].find((button) => /sim next|tip off/i.test(button.textContent ?? ''));
      candidates.push(simAction);
    }
    candidates.push(document.getElementById(`rw-hub-tab-${tab}`));

    for (const candidate of candidates) {
      if (candidate === null || candidate === undefined || !candidate.isConnected) continue;
      if ('disabled' in candidate && candidate.disabled) continue;
      candidate.focus({ preventScroll: true });
      if (document.activeElement === candidate) return true;
    }
    return false;
  }

  function handleReportCloseAutoFocus(event: Event): void {
    event.preventDefault();
    // The sim controls may still be re-rendering/re-enabling after dismissal,
    // so retry across a few frames before giving up.
    let attempts = 0;
    const attempt = (): void => {
      if (focusReportReturnTarget() || attempts >= 12) return;
      attempts += 1;
      requestAnimationFrame(attempt);
    };
    attempt();
    setTimeout(() => focusReportReturnTarget(), 250);
  }

  function simNext(): void {
    captureSimTrigger();
    void controller.simulateRegular(1);
  }

  function simTen(): void {
    captureSimTrigger();
    void controller.simulateRegular(10);
  }

  function simToSlot(targetSlot: number): void {
    captureSimTrigger();
    void controller.simulateRegularToSlot(targetSlot);
  }

  function simPlayoff(): void {
    captureSimTrigger();
    void controller.simulatePlayoffGame();
  }

  function simPlayoffSeries(): void {
    captureSimTrigger();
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
</script>

<!-- Team header / navigation / status composition is shared via
     TeamBroadcastShell; Rewrite keeps only its gameplay widgets below. -->
<TeamBroadcastShell
  class="rw-hub"
  style={themeVars(scenario)}
  title={team.displayName}
  eyebrow="REWRITE"
  eyebrowBadge={inPostseason ? 'POSTSEASON' : 'SEASON'}
>
  {#snippet logo()}
    <TeamLogo {team} seasonKey={scenario.seasonKey} size="md" eager className="rw-logo" />
  {/snippet}
  {#snippet subtitle()}
    <span>{scenario.seasonKey}</span>
    <b>·</b>
    <span>{scenario.coachName}</span>
    <b>·</b>
    <span>{systemName(run.coaching.systemId)}</span>
  {/snippet}
  {#snippet meta()}
    <div class="tb-kpi">
      <span>RECORD</span>
      <strong>{userRow?.wins ?? 0}–{userRow?.losses ?? 0}</strong>
    </div>
    <div class="tb-kpi">
      <span>{scenario.conference === 'east' ? 'EAST' : 'WEST'}</span>
      <strong>#{userRow?.seed ?? 1}</strong>
    </div>
    <div class="tb-kpi tb-kpi--hide-narrow">
      <span>DATE</span>
      <strong>{dateLabel}</strong>
    </div>
    <button type="button" class="tb-exit" onclick={() => controller.backToShelf()}>
      <ArrowLeft size={14} aria-hidden="true" />
      <span>Eras</span>
    </button>
  {/snippet}
  {#snippet nav()}
    <Tabs
      label="Rewrite franchise hub"
      value={tab}
      options={tabOptions}
      onchange={selectTab}
      variant="underline"
      idPrefix="rw-hub"
    />
  {/snippet}
  {#snippet status()}
    <CalendarDays size={12} aria-hidden="true" />
    <span>{userStatus}</span>
  {/snippet}
  {#snippet footer()}
    <div
      class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-[0.2rem] border border-[var(--rw-line)] bg-[#090a0e] px-3 py-2 font-mono text-[0.6875rem] font-bold tracking-[0.05em]"
      aria-label="Franchise status ticker"
    >
      <div
        class="flex items-center gap-x-3.5 gap-y-1 whitespace-nowrap [&>span]:text-[var(--rw-muted)] [&_b]:text-white"
      >
        <span>REC <b>{userRow?.wins ?? 0}–{userRow?.losses ?? 0}</b></span>
        <span>FIT <b>{Math.round(run.identityFit)}%</b></span>
        <span>MASTERY <b>{Math.round(run.playbookMastery)}%</b></span>
        <span class={injuredCount > 0 ? '[&>b]:text-[#ef4444]' : undefined}>
          OUT <b>{injuredCount}</b>
        </span>
      </div>
      <div class="flex items-center gap-x-3.5 gap-y-1 whitespace-nowrap">
        {#if scoringLeaders.length > 0}
          <span
            class="rounded-[0.12rem] bg-[var(--rw-lime)] px-1 py-0.5 text-[0.6875rem] font-extrabold text-[#0b0d10]"
          >
            LEADERS
          </span>
          {#each scoringLeaders as entry (entry.rank)}
            <span
              class="text-[#c9ced8] [&>em]:text-[var(--rw-real)] [&>em]:not-italic [&>b]:text-white"
            >
              <em>{entry.rank}</em>
              {entry.name} <b>{entry.displayValue}</b>
            </span>
          {/each}
        {:else if fixture !== null}
          <span
            class="rounded-[0.12rem] bg-[var(--rw-lime)] px-1 py-0.5 text-[0.6875rem] font-extrabold text-[#0b0d10]"
          >
            NEXT
          </span>
          <span
            class="text-[#c9ced8] [&>em]:text-[var(--rw-real)] [&>em]:not-italic [&>b]:text-white"
          >
            {fixture.userHome ? 'VS' : '@'}
            {fixture.opponentAbbreviation} · {fixture.label}
          </span>
        {:else}
          <span
            class="text-[#c9ced8] [&>em]:text-[var(--rw-real)] [&>em]:not-italic [&>b]:text-white"
          >
            {userStatus}
          </span>
        {/if}
      </div>
    </div>
  {/snippet}

  <!-- Compact History Pace Bar -->
  <div
    class="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[0.2rem] border border-[var(--rw-line-soft)] bg-[#121319] px-3 py-1.5 font-mono text-[0.6875rem] font-bold tracking-[0.05em]"
    aria-label="History tracker"
  >
    <span class="text-[var(--rw-dim)]">VS HISTORY</span>
    <span
      class="text-[var(--rw-ink)] [&>b]:text-[var(--rw-lime)] [&>em]:text-[var(--rw-muted)] [&>em]:not-italic"
    >
      YOU <b>{tracker.wins}–{tracker.losses}</b>
      {#if tracker.gamesPlayed > 0}
        <em>({Math.round(tracker.winPace)}W PACE)</em>
      {/if}
    </span>
    <div
      class="relative h-1.5 min-w-16 flex-[1_1_6rem] rounded-full bg-[#232630]"
      aria-hidden="true"
    >
      <span
        class="block h-full rounded-full bg-[linear-gradient(90deg,#94e829,#d4f536)] transition-[width] duration-[260ms]"
        style:width={`${tracker.gamesPlayed === 0 ? 0 : Math.min(100, (tracker.winPace / 82) * 100)}%`}
      ></span>
      <i
        class="absolute -top-[0.18rem] -bottom-[0.18rem] w-0.5 bg-[var(--rw-real)] shadow-[0_0_0_2px_#121319]"
        style:left={`${Math.min(100, (tracker.realWins / 82) * 100)}%`}
      ></i>
    </div>
    <span class="text-[var(--rw-real)]">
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
    <DialogShell
      open={controller.blockReport !== null}
      onOpenChange={(open) => {
        if (!open) controller.clearBlockReport();
      }}
      size="xl"
      layout="center"
      showClose={false}
      closeLabel="Close simulation report"
      contentClass="broadcast-root broadcast-root--bare rw-report-dialog"
      onCloseAutoFocus={handleReportCloseAutoFocus}
    >
      {#snippet header()}
        <Dialog.Title class="sr-only">Simulation report</Dialog.Title>
        <Dialog.Description class="sr-only">
          Results from the games you just simulated. Press Escape or use Continue to close.
        </Dialog.Description>
      {/snippet}
      <div class="flex min-h-0 flex-[1_1_auto] flex-col" style={themeVars(scenario)}>
        <RewriteBlockReport
          {scenario}
          report={controller.blockReport}
          onDismiss={() => controller.clearBlockReport()}
        />
      </div>
    </DialogShell>
  {/if}

  <div
    id={`rw-hub-panel-${tab}`}
    role="tabpanel"
    aria-labelledby={`rw-hub-tab-${tab}`}
    class="min-w-0"
  >
    {#if tab === 'calendar'}
      <div class="grid gap-2.5">
        <div class="rw-hub-subbar">
          <div class="rw-hub-subtabs">
            <SegmentedControl
              label="Calendar section"
              value={calendarSection}
              size="md"
              options={[
                { value: 'schedule', label: 'Schedule' },
                { value: 'coaching', label: 'Coaching' },
              ]}
              onchange={selectCalendarSection}
            />
          </div>
          <p class="rw-hub-subhint">
            {#if calendarSection === 'coaching'}
              System, game plan, and training focus
            {:else}
              Game day, sim controls, and the full season calendar
            {/if}
          </p>
        </div>

        {#if calendarSection === 'coaching'}
          <RewriteCoaching
            {scenario}
            {run}
            busy={controller.busy || controller.simulating}
            onSave={saveCoaching}
            onSetEmphasis={setEmphasis}
          />
        {:else}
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
            onGoCoaching={() => selectCalendarSection('coaching')}
            onStop={() => controller.requestStopSim()}
            stopRequested={controller.stopRequested}
            simSpeed={controller.simSpeed}
            onToggleSpeed={() =>
              controller.setSimSpeed(controller.simSpeed === 'normal' ? 'fast' : 'normal')}
          />
        {/if}
      </div>
    {:else if tab === 'roster'}
      <RewriteRoster
        {scenario}
        {run}
        busy={controller.busy || controller.simulating}
        onSetTier={(playerId, tier) => void controller.setTier(playerId, tier)}
        onSetMinutes={(playerId, minutes) => void controller.setPlayerMinutes(playerId, minutes)}
        onClearMinutes={(playerId) => void controller.clearPlayerMinutes(playerId)}
        onSetMinuteTargets={(targets) => void controller.setMinuteTargets(targets)}
        onResetMinutes={() => void controller.resetMinutes()}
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
      <div
        class="mt-3.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded border border-red-500/30 bg-red-500/[0.08] px-3.5 py-3"
      >
        <div>
          <p class="bcast-kicker">Run management</p>
          <p class="mt-0.5 mb-0 text-[0.74rem] leading-[1.45] text-[var(--rw-muted)]">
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
</TeamBroadcastShell>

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
  .rw-hub-subbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.75rem;
    padding: 0.32rem 0.42rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.25rem;
    background: #0d0e13;
  }

  .rw-hub-subtabs {
    display: inline-flex;
    min-width: 0;
  }
  .rw-hub-subtabs :global(.ui-segmented) {
    border-color: var(--rw-line-strong);
    background: #08090d;
  }
  .rw-hub-subtabs :global(button) {
    min-height: 2rem;
    padding: 0.35rem 0.85rem;
    font-size: 0.7rem;
  }
  .rw-hub-subtabs :global(button[aria-pressed='true']) {
    background: #f4f1e8;
    color: #0b0d10;
  }

  .rw-hub-subhint {
    margin: 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  @media (max-width: 560px) {
    .rw-hub-subhint {
      display: none;
    }
    .rw-hub-subtabs {
      width: 100%;
    }
    .rw-hub-subtabs :global(.ui-segmented) {
      width: 100%;
    }
    .rw-hub-subtabs :global(button) {
      flex: 1;
    }
  }

  /* Constrain the portal to the viewport so the report body scrolls internally
     and its footer stays reachable/visible (desktop and mobile). */
  :global(.ui-dialog-center.rw-report-dialog) {
    /* .broadcast-root sets position:relative, which would drop the portal
       into normal flow at the end of the document instead of centering it. */
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - 2rem);
    overflow: hidden;
  }
  /* Tabs own directional scroll fades through the shared scroll-edge action. */
</style>
