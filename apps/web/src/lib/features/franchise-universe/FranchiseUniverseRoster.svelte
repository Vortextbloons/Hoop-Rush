<script lang="ts">
  import { tick } from 'svelte';
  import type { UniversePlayer, UniverseState } from '@hoop-rush/data-contracts';
  import { UNIVERSE_MAX_ROSTER_SIZE, UNIVERSE_MIN_ROSTER_SIZE } from '@hoop-rush/data-contracts';
  import { rosterCountsForTeam } from '@hoop-rush/engine';
  import { rotationProjectionOf } from './universe-snapshot-cache.ts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import { useUniverseController } from './universe-context.js';
  import FranchiseUniversePlayerProfileDialog from './FranchiseUniversePlayerProfileDialog.svelte';
  import FranchiseUniverseRosterList from './FranchiseUniverseRosterList.svelte';
  import FranchiseUniverseRosterSpotlight from './FranchiseUniverseRosterSpotlight.svelte';
  import FranchiseUniverseTeamStats from './FranchiseUniverseTeamStats.svelte';
  import { cycleRosterIndex } from './universe-roster-presenter.js';
  import { flavorMapOf } from './universe-flavor.js';
  import { perGameOf, seasonLineOf } from './universe-league.ts';
  import { revealTabPanel } from './universe-motion.js';
  import { formatPositions } from '#lib/player-positions.js';
  import { deadlineStatusOf, formatMoneyForScenario, userRosterOf, userTeamOf } from './universe-presentation.js';
  import { isRecord, pickEnum, readViewPrefs, viewPrefKey, writeViewPrefs } from './universe-view-prefs.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId);
  const roster = $derived(userRosterOf(run));
  const deadline = $derived(deadlineStatusOf(run));
  const tradeLockReason = $derived(
    deadline.open ? null : run.phase === 'regular-season' ? 'Trade deadline passed' : 'Trades locked during this phase',
  );
  const patienceBoard = $derived(controller.patienceBoard);
  const healthPlayers = $derived(run.season.health[run.userTeamId]?.players ?? {});
  const projection = $derived(rotationProjectionOf(run));
  const projectionByPlayerId = $derived(
    new Map(projection.players.map((player) => [player.playerId, { starter: player.starter, projectedMinutes: player.projectedMinutes }])),
  );

  const slotCounts = $derived(rosterCountsForTeam(run, run.userTeamId));
  const flavorByPlayerId = $derived(flavorMapOf(run, projectionByPlayerId));
  type RosterColumnPreset = 'overview' | 'production' | 'contracts' | 'development' | 'health';
  const ROSTER_COLUMN_PRESETS: readonly RosterColumnPreset[] = ['overview', 'production', 'contracts', 'development', 'health'];
  const rosterPrefs = readViewPrefs<{ columnPreset: RosterColumnPreset }>(
    viewPrefKey('roster-columns'),
    { columnPreset: 'overview' },
    (raw) => (isRecord(raw) ? { columnPreset: pickEnum(raw.columnPreset, ROSTER_COLUMN_PRESETS, 'overview') } : null),
  );
  let columnPreset = $state<RosterColumnPreset>(rosterPrefs.columnPreset);
  $effect(() => {
    writeViewPrefs(viewPrefKey('roster-columns'), { columnPreset });
  });
  const productionByPlayerId = $derived.by(() => {
    const map = new Map<string, { pointsPerGame: number; reboundsPerGame: number; assistsPerGame: number }>();
    for (const player of roster) {
      const line = perGameOf(seasonLineOf(run.season.regularPlayerStats ?? run.season.playerStats, player.playerId));
      if (line !== null) map.set(player.playerId, line);
    }
    return map;
  });
  const salaryLabelByPlayerId = $derived(
    new Map(roster.map((player) => [player.playerId, formatMoneyForScenario(player.contract.salaryDollars, scenarioId)])),
  );

  let rosterView = $state<'roster' | 'team-stats'>('roster');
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
    inspectedPlayerId === null ? null : (roster.find((player) => player.playerId === inspectedPlayerId) ?? null),
  );
  const selectedPerGame = $derived(
    selectedPlayer === null ? null : perGameOf(seasonLineOf(run.season.playerStats, selectedPlayer.playerId)),
  );

  const rosterOutOfBounds = $derived(
    slotCounts.standardSlotsUsed > UNIVERSE_MAX_ROSTER_SIZE ||
      (run.phase !== 'options-extensions-fa' && slotCounts.standardSlotsUsed < UNIVERSE_MIN_ROSTER_SIZE),
  );
  const shopAvailable = $derived(deadline.open && !controller.busy);
  const shopDisabledReason = $derived(
    tradeLockReason ?? (controller.busy ? 'Save in progress' : !deadline.open ? 'Shopping unavailable' : null),
  );

  function patienceOf(player: UniversePlayer) {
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

  function requestShopPlayer(player: UniversePlayer): void {
    if (!deadline.open || controller.busy) return;
    controller.openShopTarget({ kind: 'player', playerId: player.playerId });
  }

  function requestShopById(playerId: string): void {
    const player = roster.find((entry) => entry.playerId === playerId);
    if (player !== undefined) requestShopPlayer(player);
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-3">
  {#if rosterOutOfBounds}
    <Alert tone="warning" title="Standard slots outside bounds">
      Keep {UNIVERSE_MIN_ROSTER_SIZE}–{UNIVERSE_MAX_ROSTER_SIZE} standard-slot players (currently {slotCounts.standardSlotsUsed}). Open
      Front Office → Moves &amp; slots to sign a free agent or a 10-day deal.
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
        { value: 'team-stats', label: 'Team stats' },
      ]}
    />
  </div>

  {#key rosterView}
    <div class="hs-enter min-w-0">
      {#if rosterView === 'roster'}
        <div role="tabpanel" id="hs-roster-view-panel-roster" aria-labelledby="hs-roster-view-tab-roster" class="hs-tab-panel min-w-0">
          <Panel as="section" padding="sm" class="hs-glass grid min-w-0 max-w-full gap-3">
            <h2 class="sr-only">{team.displayName} roster</h2>

            {#if selectedPlayer !== null}
              <div class="hs-roster-workspace">
                <div class="grid min-w-0 max-w-full content-start gap-2">
                  <SegmentedControl
                    class="hs-roster-columns"
                    label="Roster columns"
                    value={columnPreset}
                    onchange={(next) => (columnPreset = next)}
                    options={[
                      { value: 'overview' as const, label: 'Overview' },
                      { value: 'production' as const, label: 'Production' },
                      { value: 'contracts' as const, label: 'Contracts' },
                      { value: 'development' as const, label: 'Development' },
                      { value: 'health' as const, label: 'Health' },
                    ]}
                  />
                  <FranchiseUniverseRosterList
                    players={roster}
                    {flavorByPlayerId}
                    {projectionByPlayerId}
                    {healthPlayers}
                    completedRegularSlots={run.season.completedRegularSlots}
                    selectedPlayerId={selectedPlayer.playerId}
                    shopEnabled={shopAvailable}
                    shopLockReason={shopDisabledReason}
                    metaPreset={columnPreset}
                    {productionByPlayerId}
                    {salaryLabelByPlayerId}
                    onSelect={selectPlayer}
                    onOpenProfile={openProfile}
                    onShop={requestShopById}
                  />
                </div>

                <FranchiseUniverseRosterSpotlight
                  player={selectedPlayer}
                  flavor={flavorByPlayerId.get(selectedPlayer.playerId) ?? null}
                  teamAbbreviation={team.abbreviation}
                  starter={projectionByPlayerId.get(selectedPlayer.playerId)?.starter ?? false}
                  projectedMinutes={projectionByPlayerId.get(selectedPlayer.playerId)?.projectedMinutes ?? 0}
                  injured={(healthPlayers[selectedPlayer.playerId]?.injuryGamesRemaining ?? 0) > 0}
                  injuryGamesRemaining={healthPlayers[selectedPlayer.playerId]?.injuryGamesRemaining ?? 0}
                  injurySeverity={healthPlayers[selectedPlayer.playerId]?.injurySeverity ?? null}
                  developmentFocus={run.coaching.developmentPlayerId === selectedPlayer.playerId}
                  patienceValue={patienceOf(selectedPlayer)?.patience ?? selectedPlayer.starPatience}
                  salaryLabel={formatMoneyForScenario(selectedPlayer.contract.salaryDollars, scenarioId)}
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
      {:else}
        <div
          role="tabpanel"
          id="hs-roster-view-panel-team-stats"
          aria-labelledby="hs-roster-view-tab-team-stats"
          class="hs-tab-panel min-w-0"
        >
          <FranchiseUniverseTeamStats {run} onOpenProfile={openProfile} />
        </div>
      {/if}
    </div>
  {/key}
</div>

<FranchiseUniversePlayerProfileDialog
  {run}
  player={inspectedPlayer}
  patienceValue={inspectedPlayer !== null ? (patienceOf(inspectedPlayer)?.patience ?? null) : null}
  starter={inspectedPlayer !== null ? (projectionByPlayerId.get(inspectedPlayer.playerId)?.starter ?? null) : null}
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

  /* Phones: five presets in one scrolling row hid Development/Health.
     Wrap to 3+2 rows at full width instead (desktop stays one row). */
  @media (max-width: 639px) {
    :global(.hs-roster-columns) {
      display: flex;
      flex-wrap: wrap;
      overflow: visible;
      width: 100%;
    }
    :global(.hs-roster-columns button) {
      flex: 1 1 30%;
      min-width: 0;
    }
  }
</style>
