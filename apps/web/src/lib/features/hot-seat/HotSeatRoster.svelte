<script lang="ts">
  import { tick } from 'svelte';
  import type { HotSeatPlayer, HotSeatState } from '@hoop-rush/data-contracts';
  import { HOT_SEAT_MAX_ROSTER_SIZE, HOT_SEAT_MIN_ROSTER_SIZE } from '@hoop-rush/data-contracts';
  import { hotSeatRotationProjection, rosterCountsForTeam } from '@hoop-rush/engine';
  import { ArrowLeftRight, ClipboardList, Lock } from '@lucide/svelte';
  import CapBar from '#lib/components/CapBar.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import HotSeatPlayerProfileDialog from './HotSeatPlayerProfileDialog.svelte';
  import HotSeatRosterList from './HotSeatRosterList.svelte';
  import HotSeatRosterMoves from './HotSeatRosterMoves.svelte';
  import HotSeatRosterSpotlight from './HotSeatRosterSpotlight.svelte';
  import HotSeatTeamStats from './HotSeatTeamStats.svelte';
  import { cycleRosterIndex } from './hot-seat-roster-presenter.js';
  import { flavorMapOf } from './hot-seat-flavor.js';
  import { perGameOf, seasonLineOf } from './hot-seat-league.ts';
  import { revealTabPanel } from './hot-seat-motion.js';
  import { formatMillions } from '#lib/format.js';
  import { formatPositions } from '#lib/player-positions.js';
  import {
    capPresentationForState,
    capTierLabel,
    capTierTone,
    deadlineStatusOf,
    displayDollarYearLabelForRun,
    displayDollarsOf,
    formatMoneyForScenario,
    userRosterOf,
    userTeamOf,
  } from './hot-seat-presentation.js';

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId);
  const roster = $derived(userRosterOf(run));
  const deadline = $derived(deadlineStatusOf(run));
  const tradeLockReason = $derived(
    deadline.open
      ? null
      : run.phase === 'regular-season'
        ? 'Trade deadline passed'
        : 'Trades locked during this phase',
  );
  const capPresentation = $derived(capPresentationForState(run, controller.capSummary));
  const cap = $derived(capPresentation.summary);
  const patienceBoard = $derived(controller.patienceBoard);
  const capLines = $derived(capPresentation.lines);
  const payrollDisplay = $derived(displayDollarsOf(capPresentation.payrollDollars, scenarioId));
  const healthPlayers = $derived(run.season.health[run.userTeamId]?.players ?? {});
  const projection = $derived(hotSeatRotationProjection(run));
  const projectionByPlayerId = $derived(
    new Map(
      projection.players.map((player) => [
        player.playerId,
        {
          starter: player.starter,
          projectedMinutes: player.projectedMinutes,
        },
      ]),
    ),
  );

  const slotCounts = $derived(rosterCountsForTeam(run, run.userTeamId));
  const flavorByPlayerId = $derived(flavorMapOf(run, projectionByPlayerId));

  let rosterView = $state<'roster' | 'team-stats' | 'moves'>('roster');
  let lastRosterView = rosterView;
  $effect(() => {
    if (rosterView === lastRosterView) return;
    lastRosterView = rosterView;
    void tick().then(() => revealTabPanel(`hs-roster-view-panel-${rosterView}`));
  });
  let selectedPlayerId = $state<string | null>(null);
  let inspectedPlayerId = $state<string | null>(null);
  const selectedIndex = $derived.by(() => {
    if (roster.length === 0) return 0;
    if (selectedPlayerId === null) return 0;
    const found = roster.findIndex((player) => player.playerId === selectedPlayerId);
    return found >= 0 ? found : 0;
  });
  const selectedPlayer = $derived(roster[selectedIndex] ?? null);
  const inspectedPlayer = $derived(
    inspectedPlayerId === null
      ? null
      : (roster.find((player) => player.playerId === inspectedPlayerId) ?? null),
  );
  const selectedPerGame = $derived(
    selectedPlayer === null
      ? null
      : perGameOf(seasonLineOf(run.season.playerStats, selectedPlayer.playerId)),
  );

  const rosterOutOfBounds = $derived(
    slotCounts.standardSlotsUsed > HOT_SEAT_MAX_ROSTER_SIZE ||
      (run.phase !== 'options-extensions-fa' &&
        slotCounts.standardSlotsUsed < HOT_SEAT_MIN_ROSTER_SIZE),
  );
  const shopAvailable = $derived(deadline.open && !controller.busy);
  const shopDisabledReason = $derived(
    tradeLockReason ??
      (controller.busy ? 'Save in progress' : !deadline.open ? 'Shopping unavailable' : null),
  );

  function patienceOf(player: HotSeatPlayer) {
    return patienceBoard?.players.find((entry) => entry.playerId === player.playerId) ?? null;
  }

  function selectPlayer(playerId: string): void {
    selectedPlayerId = playerId;
  }

  function cyclePlayer(delta: number): void {
    if (roster.length === 0) return;
    const nextIndex = cycleRosterIndex(selectedIndex, delta, roster.length);
    selectedPlayerId = roster[nextIndex]?.playerId ?? null;
  }

  function openProfile(playerId: string): void {
    inspectedPlayerId = playerId;
  }

  function requestShopPlayer(player: HotSeatPlayer): void {
    if (!deadline.open || controller.busy) return;
    controller.openShopTarget({ kind: 'player', playerId: player.playerId });
  }

  function requestShopById(playerId: string): void {
    const player = roster.find((entry) => entry.playerId === playerId);
    if (player !== undefined) requestShopPlayer(player);
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <Panel
    as="section"
    padding="md"
    class="hs-glass grid gap-3"
    aria-label="Payroll and apron status"
  >
    <div
      class="grid gap-3 lg:grid-cols-[minmax(160px,200px)_minmax(0,1fr)_minmax(240px,auto)] lg:items-center lg:gap-5"
    >
      <div class="flex items-center justify-between gap-3 lg:block">
        <div>
          <p class="hs-kicker">
            Player payroll · {run.seasonYear} ({displayDollarYearLabelForRun(run)})
          </p>
          <p class="hs-num mt-0.5 text-3xl font-extrabold">
            {formatMoneyForScenario(capPresentation.payrollDollars, scenarioId)}
          </p>
        </div>
        <Badge tone={capTierTone(capPresentation.tier)} class="lg:mt-1">
          {capTierLabel(capPresentation.tier)}
        </Badge>
      </div>

      <div class="min-w-0">
        <CapBar
          payrollDollars={payrollDisplay}
          hardLimitDollars={capLines.secondApronDisplay}
          capLineDollars={capLines.capLineDisplay}
          firstApronDollars={capLines.firstApronDisplay}
          ariaLabel="Payroll relative to cap and aprons"
          size="lg"
        />
        <div class="mt-1.5 flex justify-between font-mono text-[0.6875rem] text-[var(--hs-muted)]">
          <span>$0</span>
          <span>Cap {formatMillions(capLines.capLineDisplay)}</span>
          <span>1st {formatMillions(capLines.firstApronDisplay)}</span>
          <span>2nd {formatMillions(capLines.secondApronDisplay)}</span>
        </div>
      </div>

      <StatGrid columns={3} mobile={3}>
        <StatTile
          label="Roster"
          size="sm"
          surface="tile"
          tone={rosterOutOfBounds ? 'negative' : 'default'}
          value={`${slotCounts.standardSlotsUsed}/${HOT_SEAT_MAX_ROSTER_SIZE}`}
        />
        <StatTile
          label="Expiring"
          size="sm"
          surface="tile"
          value={String(
            cap?.expiringPlayerIds.length ??
              roster.filter((p) => p.contract.yearsRemaining === 1).length,
          )}
        />
        <StatTile
          label="Core"
          size="sm"
          surface="tile"
          value={String(cap?.youngCorePlayerIds.length ?? 0)}
        />
      </StatGrid>
    </div>
  </Panel>

  {#if rosterOutOfBounds}
    <Alert tone="warning" title="Standard slots outside bounds">
      Keep {HOT_SEAT_MIN_ROSTER_SIZE}–{HOT_SEAT_MAX_ROSTER_SIZE} standard-slot players (currently {slotCounts.standardSlotsUsed}).
      Open the Moves tab to sign a free agent or a 10-day deal.
    </Alert>
  {/if}

  <div class="hs-roster-view-tabs">
    <Tabs
      label="Roster view"
      value={rosterView}
      onchange={(next) => (rosterView = next)}
      variant="underline"
      fullWidth
      idPrefix="hs-roster-view"
      options={[
        { value: 'roster', label: 'Roster' },
        { value: 'moves', label: 'Moves & slots' },
        { value: 'team-stats', label: 'Team stats' },
      ]}
    />
  </div>

  {#key rosterView}
    <div class="hs-enter min-w-0">
      {#if rosterView === 'roster'}
        <div
          role="tabpanel"
          id="hs-roster-view-panel-roster"
          aria-labelledby="hs-roster-view-tab-roster"
          class="hs-tab-panel min-w-0"
        >
          <Panel as="section" padding="sm" class="hs-glass grid gap-3">
            <div class="flex flex-wrap items-center justify-between gap-3 px-1 pt-1">
              <div>
                <p class="hs-kicker">Roster viewer &amp; contracts</p>
                <h2 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
                  {team.displayName} roster
                </h2>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <Button size="sm" tone="secondary" onclick={() => controller.openTeam('rotation')}>
                  <ClipboardList size={14} aria-hidden="true" /> Set lineup &amp; minutes
                </Button>
              </div>
            </div>

            {#if tradeLockReason !== null}
              <p
                class="m-0 flex items-center gap-1.5 px-1 font-mono text-[0.6875rem] text-[var(--hs-muted)]"
              >
                <Lock size={12} class="shrink-0" aria-hidden="true" />
                <span>Shop disabled: {tradeLockReason}.</span>
              </p>
            {/if}

            {#if selectedPlayer !== null}
              <div class="hs-roster-workspace">
                <div class="grid min-w-0 content-start gap-2">
                  <div class="flex flex-wrap items-center justify-between gap-2 px-0.5">
                    <p class="m-0 text-xs text-[var(--hs-muted)]">
                      Pick a row to inspect. Use arrows or ← → to cycle players.
                    </p>
                    <span
                      class="inline-flex items-center gap-1 font-mono text-[0.625rem] font-bold tracking-[0.06em] text-[var(--hs-muted)] uppercase"
                    >
                      <ArrowLeftRight size={11} aria-hidden="true" /> Shop from any row
                    </span>
                  </div>
                  <HotSeatRosterList
                    players={roster}
                    {flavorByPlayerId}
                    {projectionByPlayerId}
                    {healthPlayers}
                    completedRegularSlots={run.season.completedRegularSlots}
                    selectedPlayerId={selectedPlayer.playerId}
                    shopEnabled={shopAvailable}
                    shopLockReason={shopDisabledReason}
                    onSelect={selectPlayer}
                    onOpenProfile={openProfile}
                    onShop={requestShopById}
                  />
                </div>

                <HotSeatRosterSpotlight
                  player={selectedPlayer}
                  flavor={flavorByPlayerId.get(selectedPlayer.playerId) ?? null}
                  teamAbbreviation={team.abbreviation}
                  starter={projectionByPlayerId.get(selectedPlayer.playerId)?.starter ?? false}
                  projectedMinutes={projectionByPlayerId.get(selectedPlayer.playerId)
                    ?.projectedMinutes ?? 0}
                  injured={(healthPlayers[selectedPlayer.playerId]?.injuryGamesRemaining ?? 0) > 0}
                  injuryGamesRemaining={healthPlayers[selectedPlayer.playerId]
                    ?.injuryGamesRemaining ?? 0}
                  injurySeverity={healthPlayers[selectedPlayer.playerId]?.injurySeverity ?? null}
                  developmentFocus={run.coaching.developmentPlayerId === selectedPlayer.playerId}
                  patienceValue={patienceOf(selectedPlayer)?.patience ??
                    selectedPlayer.starPatience}
                  salaryLabel={formatMoneyForScenario(
                    selectedPlayer.contract.salaryDollars,
                    scenarioId,
                  )}
                  formatDollars={(sim) => formatMoneyForScenario(sim, scenarioId)}
                  perGame={selectedPerGame}
                  positionLabel={formatPositions(selectedPlayer.positions.playable)}
                  cycleLabel={`${selectedIndex + 1} / ${roster.length}`}
                  canShop={shopAvailable}
                  shopLockReason={shopDisabledReason}
                  onCycle={cyclePlayer}
                  onOpenProfile={() => openProfile(selectedPlayer.playerId)}
                  onShop={() => requestShopPlayer(selectedPlayer)}
                />
              </div>
            {/if}
          </Panel>
        </div>
      {:else if rosterView === 'moves'}
        <div
          role="tabpanel"
          id="hs-roster-view-panel-moves"
          aria-labelledby="hs-roster-view-tab-moves"
          class="hs-tab-panel min-w-0"
        >
          <HotSeatRosterMoves {run} />
        </div>
      {:else}
        <div
          role="tabpanel"
          id="hs-roster-view-panel-team-stats"
          aria-labelledby="hs-roster-view-tab-team-stats"
          class="hs-tab-panel min-w-0"
        >
          <HotSeatTeamStats {run} onOpenProfile={openProfile} />
        </div>
      {/if}
    </div>
  {/key}
</div>

<HotSeatPlayerProfileDialog
  {run}
  player={inspectedPlayer}
  patienceValue={inspectedPlayer !== null ? (patienceOf(inspectedPlayer)?.patience ?? null) : null}
  starter={inspectedPlayer !== null
    ? (projectionByPlayerId.get(inspectedPlayer.playerId)?.starter ?? null)
    : null}
  onClose={() => (inspectedPlayerId = null)}
/>

<style>
  .hs-roster-view-tabs {
    min-width: 0;
    /* Keep the three view tabs a sane width on ultrawide monitors instead
       of stretching one tab across a third of the screen. */
    max-width: min(100%, 46rem);
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-roster-workspace {
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.85rem;
    align-items: stretch;
  }

  @media (min-width: 1120px) {
    .hs-roster-workspace {
      grid-template-columns: minmax(22rem, 27.5rem) minmax(0, 1fr);
      gap: 0.9rem;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-roster-workspace {
      gap: 1.037rem;
    }
  }
</style>
