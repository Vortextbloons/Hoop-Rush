<script lang="ts">
  import type { UniversePlayer, UniverseState } from '@hoop-rush/data-contracts';
  import {
    UNIVERSE_MAX_ROSTER_SIZE,
    UNIVERSE_MIN_ROSTER_SIZE,
    UNIVERSE_TEN_DAY_MAX_CONSECUTIVE_STINTS,
    UNIVERSE_TWO_WAY_GAME_LIMIT,
    UNIVERSE_TWO_WAY_MAX,
  } from '@hoop-rush/data-contracts';
  import { buyoutTermsFor, rosterCountsForTeam, rosterSlotOf, twoWayConversionReason, twoWayEligibilityReason } from '@hoop-rush/engine';
  import { ArrowLeftRight, ChevronRight, Clock, Lock, Search, UserPlus } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import TabPanelHost from '#lib/components/ui/TabPanelHost.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import { useUniverseController } from './universe-context.js';
  import { deadMoneyDollarsOf, formatMoneyForScenario, userRosterOf, appearanceWithTeamJersey } from './universe-presentation.js';
  import { rosterSlotLabelOf, tenDayGamesRemainingOf } from './universe-roster-presenter.js';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  const scenarioId = $derived(run.header.scenarioId);
  const counts = $derived(rosterCountsForTeam(run, run.userTeamId));
  const roster = $derived(userRosterOf(run));
  const pool = $derived(run.freeAgentPlayers);
  const healthPlayers = $derived(run.season.health[run.userTeamId]?.players ?? {});
  const phaseLocked = $derived(run.phase === 'lottery-and-draft' || run.phase === 'progression-and-retirements');
  const lockReason = $derived(phaseLocked ? `Roster moves are closed during ${run.phase}. They reopen next phase.` : null);
  const seasonBuyouts = $derived(run.buyouts.filter((buyout) => buyout.teamId === run.userTeamId && buyout.seasonKey === run.seasonKey));
  const deadMoneyDue = $derived(deadMoneyDollarsOf(run, run.userTeamId));
  const pipIndexes = Array.from({ length: UNIVERSE_MAX_ROSTER_SIZE }, (_, index) => index);
  const spotsOpen = $derived(Math.max(0, UNIVERSE_MAX_ROSTER_SIZE - counts.standardSlotsUsed));
  const slotState = $derived(
    counts.standardSlotsUsed < UNIVERSE_MIN_ROSTER_SIZE
      ? 'below-minimum'
      : counts.standardSlotsUsed >= UNIVERSE_MAX_ROSTER_SIZE
        ? 'full'
        : 'open',
  );
  const slotHeadline = $derived(
    slotState === 'below-minimum'
      ? `Need ${String(UNIVERSE_MIN_ROSTER_SIZE - counts.standardSlotsUsed)} more to reach the ${String(UNIVERSE_MIN_ROSTER_SIZE)} minimum`
      : slotState === 'full'
        ? 'Roster full — waive or trade to open a spot'
        : `${String(spotsOpen)} spot${spotsOpen === 1 ? '' : 's'} open`,
  );

  type MoveTab = 'roster' | 'agents' | 'recent';
  let moveTab = $state<MoveTab>('roster');
  const moveTabs = $derived([
    { value: 'roster' as const, label: `My roster (${roster.length})` },
    { value: 'agents' as const, label: `Available (${pool.length})` },
    { value: 'recent' as const, label: `Recent moves (${seasonBuyouts.length})` },
  ]);

  let selectedPlayerId = $state<string | null>(null);
  const selectedPlayer = $derived.by(() => {
    if (selectedPlayerId === null) return null;
    return roster.find((player) => player.playerId === selectedPlayerId) ?? null;
  });
  const selectedSlot = $derived(selectedPlayer === null ? null : rosterSlotOf(selectedPlayer));
  const selectedWaiveTerms = $derived(selectedPlayer === null ? null : buyoutTermsFor(selectedPlayer, false, run));
  const selectedBuyoutTerms = $derived(selectedPlayer === null ? null : buyoutTermsFor(selectedPlayer, true, run));
  const selectedTwoWayReason = $derived.by(() => {
    if (selectedPlayer === null || selectedSlot === null) return null;
    if (selectedSlot !== 'two-way' && counts.twoWay >= UNIVERSE_TWO_WAY_MAX) {
      return `Two-way slots full (${counts.twoWay}/${UNIVERSE_TWO_WAY_MAX})`;
    }
    return twoWayConversionReason(selectedPlayer);
  });
  const selectedStandardReason = $derived.by(() => {
    if (selectedPlayer === null || selectedSlot === null) return null;
    if (selectedSlot === 'two-way' && counts.standardSlotsUsed >= UNIVERSE_MAX_ROSTER_SIZE) {
      return `Standard slots full (${counts.standardSlotsUsed}/${UNIVERSE_MAX_ROSTER_SIZE})`;
    }
    return null;
  });

  let agentQuery = $state('');
  const visiblePool = $derived.by(() => {
    const query = agentQuery.trim().toLowerCase();
    if (query === '') return pool;
    return pool.filter(
      (player) =>
        player.displayName.toLowerCase().includes(query) ||
        formatPositions(player.positions.playable).toLowerCase().includes(query) ||
        teamNameOf(player.teamId).toLowerCase().includes(query),
    );
  });

  let confirmWaive = $state<{ playerId: UniversePlayer['playerId']; negotiated: boolean } | null>(null);
  const confirmPlayer = $derived.by(() => {
    const waive = confirmWaive;
    if (waive === null) return null;
    return roster.find((player) => player.playerId === waive.playerId) ?? null;
  });
  const confirmTerms = $derived.by(() => {
    const waive = confirmWaive;
    if (confirmPlayer === null || waive === null) return null;
    return buyoutTermsFor(confirmPlayer, waive.negotiated, run);
  });

  function selectPlayer(playerId: string): void {
    selectedPlayerId = selectedPlayerId === playerId ? null : playerId;
    confirmWaive = null;
  }

  function teamNameOf(teamId: string): string {
    return run.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
  }

  function twoWayGamesOf(player: UniversePlayer): number {
    return healthPlayers[player.playerId]?.gamesPlayed ?? 0;
  }

  function tenDayStintsUsed(player: UniversePlayer): number {
    return player.tenDayTeamId === run.userTeamId ? (player.consecutiveTenDayStints ?? 0) : 0;
  }

  function standardSignReason(): string | null {
    if (counts.standardSlotsUsed >= UNIVERSE_MAX_ROSTER_SIZE) {
      return `Standard slots full (${counts.standardSlotsUsed}/${UNIVERSE_MAX_ROSTER_SIZE})`;
    }
    return null;
  }

  function tenDaySignReason(player: UniversePlayer): string | null {
    if (run.phase !== 'regular-season') return '10-day deals are regular-season only';
    const standard = standardSignReason();
    if (standard !== null) return standard;
    if (tenDayStintsUsed(player) >= UNIVERSE_TEN_DAY_MAX_CONSECUTIVE_STINTS) {
      return 'Already used both 10-day deals with your team this season';
    }
    return null;
  }

  function twoWaySignReason(player: UniversePlayer): string | null {
    if (counts.twoWay >= UNIVERSE_TWO_WAY_MAX) {
      return `Two-way slots full (${counts.twoWay}/${UNIVERSE_TWO_WAY_MAX})`;
    }
    return twoWayEligibilityReason(player);
  }

  function money(dollars: number): string {
    return formatMoneyForScenario(dollars, scenarioId);
  }

  async function signPlayer(player: UniversePlayer, contractKind: 'standard-minimum' | 'ten-day' | 'two-way'): Promise<void> {
    await controller.dispatch({
      type: 'sign-hot-seat-free-agent',
      playerId: player.playerId,
      contractKind,
      ...(contractKind === 'standard-minimum' ? { years: 1 } : {}),
    });
  }

  async function convertPlayer(player: UniversePlayer, toSlot: 'standard' | 'two-way'): Promise<void> {
    await controller.dispatch({ type: 'convert-hot-seat-roster-slot', playerId: player.playerId, toSlot });
  }

  async function confirmWaivePlayer(): Promise<void> {
    const waive = confirmWaive;
    if (waive === null) return;
    const ok = await controller.dispatch({ type: 'waive-hot-seat-player', playerId: waive.playerId, negotiated: waive.negotiated });
    if (ok) {
      confirmWaive = null;
      selectedPlayerId = null;
    }
  }
</script>

<div class="grid min-w-0 gap-4">
  <header class="flex flex-wrap items-end justify-between gap-2">
    <div class="min-w-0">
      <h2 class="hs-title m-0">Roster Moves</h2>
      <p class="hs-moves-strip">
        <span><strong>{counts.standardSlotsUsed}/{UNIVERSE_MAX_ROSTER_SIZE}</strong> standard</span>
        <span><strong>{counts.twoWay}/{UNIVERSE_TWO_WAY_MAX}</strong> two-way</span>
        <span><strong>{counts.tenDay}</strong> ten-day</span>
        {#if seasonBuyouts.length > 0}
          <span>Dead money due <strong>{money(deadMoneyDue)}</strong></span>
        {/if}
      </p>
    </div>
    <Badge tone={slotState === 'below-minimum' ? 'negative' : slotState === 'full' ? 'accent' : 'positive'}>
      {slotHeadline}
    </Badge>
  </header>

  {#if lockReason !== null}
    <Alert tone="warning" title="Roster moves locked">
      <span class="flex items-center gap-1.5">
        <Lock size={13} aria-hidden="true" />
        {lockReason}
      </span>
    </Alert>
  {/if}

  <Panel as="section" padding="md" class="hs-glass grid gap-4" aria-label="Roster slots">
    <div class="hs-slot-hero" data-state={slotState}>
      <div
        class="hs-slot-pips"
        role="img"
        aria-label={`${counts.standardSlotsUsed} of ${UNIVERSE_MAX_ROSTER_SIZE} standard slots used. ${slotHeadline}.`}
      >
        {#each pipIndexes as pip (pip)}
          <i
            data-filled={pip < counts.standardSlotsUsed ? 'true' : undefined}
            data-minimum={pip === UNIVERSE_MIN_ROSTER_SIZE - 1 ? 'true' : undefined}
            aria-hidden="true"
          ></i>
        {/each}
      </div>
      <p class="hs-slot-hero-note m-0 text-[var(--hs-muted)] hs-type-body">
        {counts.standard} standard · {counts.tenDay} on 10-day · {counts.twoWay}/{UNIVERSE_TWO_WAY_MAX} two-way
        <span aria-hidden="true">·</span> <strong>{slotHeadline}</strong>
      </p>
    </div>
  </Panel>

  <TabPanelHost
    label="Roster move sections"
    value={moveTab}
    options={moveTabs}
    onchange={(next) => (moveTab = next)}
    variant="underline"
    fullWidth
    idPrefix="hs-roster-moves"
    panelClass="hs-tab-panel min-w-0"
  >
    {#if moveTab === 'roster'}
      <div class="hs-moves-layout">
        <Panel as="section" padding="md" class="hs-glass grid content-start gap-2" aria-label="Your roster">
          <div class="hs-move-row hs-move-row-head" aria-hidden="true">
            <span class="hs-move-col-player">Player</span>
            <span class="hs-move-col-contract">Contract</span>
            <span class="hs-move-col-status">Status</span>
            <span class="hs-move-col-action"></span>
          </div>
          <ul class="m-0 grid list-none gap-1 p-0" aria-label="Rostered players">
            {#each roster as player (player.playerId)}
              {@const slot = rosterSlotOf(player)}
              {@const isSelected = selectedPlayerId === player.playerId}
              <li>
                <button
                  type="button"
                  class="hs-move-row"
                  data-selected={isSelected ? 'true' : undefined}
                  aria-pressed={isSelected}
                  aria-label={`${isSelected ? 'Close' : 'Manage'} ${player.displayName}`}
                  onclick={() => selectPlayer(player.playerId)}
                >
                  <span class="hs-move-col-player hs-move-player">
                    <span class="hs-move-portrait">
                      <PlayerPortrait
                        playerId={player.playerId}
                        displayName={player.displayName}
                        appearance={appearanceWithTeamJersey(player)}
                        variant="circle"
                      />
                    </span>
                    <span class="min-w-0">
                      <span class="hs-move-name">{player.displayName}</span>
                      <span class="hs-move-meta"
                        >{formatPositions(player.positions.playable)} · Age {player.age} · {Math.round(player.summaryRatings.overallRating)} OVR</span
                      >
                    </span>
                  </span>
                  <span class="hs-move-col-contract hs-move-money">{money(player.contract.salaryDollars)}</span>
                  <span class="hs-move-col-status">
                    <Badge tone={slot === 'two-way' || slot === 'ten-day' ? 'accent' : 'neutral'}>
                      {rosterSlotLabelOf(player)}{slot === 'two-way'
                        ? ` · ${twoWayGamesOf(player)}/${UNIVERSE_TWO_WAY_GAME_LIMIT} GP`
                        : slot === 'ten-day' && tenDayGamesRemainingOf(player, run.season.completedRegularSlots) !== null
                          ? ` · ${tenDayGamesRemainingOf(player, run.season.completedRegularSlots)}G left`
                          : ''}
                    </Badge>
                  </span>
                  <span class="hs-move-col-action hs-move-chevron" aria-hidden="true">
                    <ChevronRight size={18} />
                  </span>
                </button>
              </li>
            {/each}
          </ul>
          {#if roster.length === 0}
            <p class="m-0 text-sm text-[var(--hs-muted)]">No rostered players right now.</p>
          {/if}
        </Panel>

        <aside class="hs-manage-panel" aria-label="Player management">
          {#if selectedPlayer !== null && selectedSlot !== null && selectedWaiveTerms !== null && selectedBuyoutTerms !== null}
            <div class="hs-manage-head">
              <span class="hs-move-portrait hs-manage-portrait">
                <PlayerPortrait
                  playerId={selectedPlayer.playerId}
                  displayName={selectedPlayer.displayName}
                  appearance={appearanceWithTeamJersey(selectedPlayer)}
                  variant="circle"
                />
              </span>
              <span class="min-w-0 flex-1">
                <strong class="hs-manage-name">{selectedPlayer.displayName}</strong>
                <span class="hs-move-meta">
                  {formatPositions(selectedPlayer.positions.playable)} · Age {selectedPlayer.age} · {rosterSlotLabelOf(selectedPlayer)}
                </span>
              </span>
              <RatingRing overall={Math.max(0, Math.min(100, Math.round(selectedPlayer.summaryRatings.overallRating)))} size="md" />
            </div>

            <dl class="hs-manage-facts">
              <div>
                <dt>Salary</dt>
                <dd>{money(selectedPlayer.contract.salaryDollars)}</dd>
              </div>
              <div>
                <dt>Remaining guaranteed</dt>
                <dd>{money(selectedBuyoutTerms.remainingGuaranteedDollars)}</dd>
              </div>
              <div>
                <dt>Designation</dt>
                <dd>{rosterSlotLabelOf(selectedPlayer)}</dd>
              </div>
            </dl>

            <div class="hs-manage-option" data-kind="waive">
              <div>
                <strong>Waive</strong>
                <span
                  >{money(selectedWaiveTerms.buyoutDollars)} dead money · {money(selectedWaiveTerms.dueThisSeasonDollars)} due this season</span
                >
              </div>
              <Button
                size="sm"
                tone="ghost"
                disabled={phaseLocked || controller.busy}
                onclick={() => (confirmWaive = { playerId: selectedPlayer.playerId, negotiated: false })}
              >
                Waive…
              </Button>
            </div>
            <div class="hs-manage-option" data-kind="buyout">
              <div>
                <strong>Buy out</strong>
                <span
                  >Saves 15% · {money(selectedBuyoutTerms.buyoutDollars)} dead money · {money(selectedBuyoutTerms.dueThisSeasonDollars)} due this
                  season</span
                >
              </div>
              <Button
                size="sm"
                tone="secondary"
                disabled={phaseLocked || controller.busy}
                onclick={() => (confirmWaive = { playerId: selectedPlayer.playerId, negotiated: true })}
              >
                Buy out…
              </Button>
            </div>

            {#if confirmPlayer !== null && confirmWaive !== null && confirmTerms !== null && confirmPlayer.playerId === selectedPlayer.playerId}
              <div class="hs-confirm" role="alert">
                <div class="min-w-0">
                  <p class="hs-confirm-title m-0 font-display font-extrabold uppercase">
                    {confirmWaive.negotiated ? 'Buy out' : 'Waive'}
                    {confirmPlayer.displayName}?
                  </p>
                  <p class="hs-confirm-money flex items-baseline text-[var(--hs-muted)] hs-type-ui">
                    <strong>{money(confirmTerms.buyoutDollars)}</strong>
                    <span>
                      dead money · {money(confirmTerms.dueThisSeasonDollars)} due this season{#if confirmTerms.futureYears.length > 0}
                        + {confirmTerms.futureYears.length} future yr{/if} of {money(confirmTerms.remainingGuaranteedDollars)} remaining
                    </span>
                  </p>
                </div>
                <span class="hs-confirm-actions flex flex-wrap gap-2">
                  <Button
                    tone="danger"
                    disabled={controller.busy}
                    aria-label={confirmWaive.negotiated
                      ? `Confirm buyout of ${confirmPlayer.displayName}`
                      : `Confirm waive of ${confirmPlayer.displayName}`}
                    onclick={confirmWaivePlayer}
                  >
                    Confirm {confirmWaive.negotiated ? 'buyout' : 'waive'}
                  </Button>
                  <Button tone="secondary" onclick={() => (confirmWaive = null)}>Keep player</Button>
                </span>
              </div>
            {/if}

            <div class="hs-manage-actions">
              {#if selectedSlot !== 'two-way'}
                <Button
                  tone="secondary"
                  disabled={phaseLocked || controller.busy || selectedTwoWayReason !== null}
                  title={selectedTwoWayReason ?? `Convert ${selectedPlayer.displayName} to a two-way slot`}
                  onclick={() => convertPlayer(selectedPlayer, 'two-way')}
                >
                  <ArrowLeftRight size={16} aria-hidden="true" /> Convert to two-way
                </Button>
              {:else}
                <Button
                  tone="secondary"
                  disabled={phaseLocked || controller.busy || selectedStandardReason !== null}
                  title={selectedStandardReason ?? `Convert ${selectedPlayer.displayName} to a standard deal`}
                  onclick={() => convertPlayer(selectedPlayer, 'standard')}
                >
                  <ArrowLeftRight size={16} aria-hidden="true" /> Convert to standard
                </Button>
              {/if}
              <Button
                tone="secondary"
                disabled={controller.busy}
                onclick={() => controller.openShopTarget({ kind: 'player', playerId: selectedPlayer.playerId })}
              >
                Shop player
              </Button>
              <Button tone="ghost" onclick={() => controller.openPlayerProfile(selectedPlayer.playerId)}>Profile</Button>
            </div>
            {#if selectedSlot !== 'two-way' && selectedTwoWayReason !== null}
              <p class="hs-agent-reason">Two-way: {selectedTwoWayReason}</p>
            {:else if selectedStandardReason !== null}
              <p class="hs-agent-reason">{selectedStandardReason}</p>
            {/if}
          {:else}
            <p class="hs-manage-empty">
              Select a player to see their contract, conversion options, and the cost of waiving or buying them out.
            </p>
          {/if}
        </aside>
      </div>
    {:else if moveTab === 'agents'}
      <Panel as="section" padding="md" class="hs-glass grid gap-3" aria-label="Unsigned free agents">
        {#if pool.length === 0}
          <p class="m-0 text-sm text-[var(--hs-muted)]">
            No unsigned players right now. Waived players and expired 10-day or two-way deals will appear here to sign.
          </p>
        {:else}
          {#if pool.length > 6}
            <TextField
              label="Search free agents"
              hideLabel
              type="search"
              bind:value={agentQuery}
              placeholder="Search by name, position, or last team…"
            >
              {#snippet leading()}<Search size={16} aria-hidden="true" />{/snippet}
            </TextField>
          {/if}
          {#if visiblePool.length === 0}
            <p class="m-0 text-sm text-[var(--hs-muted)]">
              No matches for “{agentQuery}”. Try a name, a position like Guard, or a former team.
            </p>
          {:else}
            <ul class="m-0 grid list-none gap-2 p-0" aria-label="Unsigned free agents">
              {#each visiblePool as player (player.playerId)}
                {@const standardReason = standardSignReason()}
                {@const tenDayReason = tenDaySignReason(player)}
                {@const twoWayReason = twoWaySignReason(player)}
                {@const twoWayEligibility = twoWayEligibilityReason(player)}
                <li class="hs-agent-card">
                  <div class="hs-agent-head">
                    <span class="hs-agent-portrait">
                      <PlayerPortrait
                        playerId={player.playerId}
                        displayName={player.displayName}
                        appearance={appearanceWithTeamJersey(player)}
                        variant="circle"
                      />
                    </span>
                    <span class="min-w-0 flex-1">
                      <strong class="hs-agent-name font-display font-extrabold text-[var(--hs-ink)] uppercase truncate"
                        >{player.displayName}</strong
                      >
                      <span class="hs-agent-meta font-mono hs-type-label text-[var(--hs-muted)] truncate">
                        {formatPositions(player.positions.playable)} · Age {player.age} · Last: {teamNameOf(player.teamId)}
                      </span>
                    </span>
                    <RatingRing overall={Math.max(0, Math.min(100, Math.round(player.summaryRatings.overallRating)))} size="md" />
                  </div>
                  <div class="hs-agent-actions flex flex-wrap items-center gap-2">
                    <Button
                      tone="primary"
                      disabled={phaseLocked || controller.busy || standardReason !== null}
                      title={standardReason ?? `Sign ${player.displayName} to a veteran-minimum deal`}
                      aria-label={standardReason
                        ? `Sign ${player.displayName} unavailable: ${standardReason}`
                        : `Sign ${player.displayName} to a standard veteran-minimum deal`}
                      onclick={() => signPlayer(player, 'standard-minimum')}
                    >
                      <UserPlus size={16} aria-hidden="true" /> Standard · min
                    </Button>
                    <Button
                      tone="secondary"
                      disabled={phaseLocked || controller.busy || tenDayReason !== null}
                      title={tenDayReason ?? `Sign ${player.displayName} to a 10-day contract`}
                      aria-label={tenDayReason
                        ? `Sign ${player.displayName} on a 10-day unavailable: ${tenDayReason}`
                        : `Sign ${player.displayName} to a 10-day contract`}
                      onclick={() => signPlayer(player, 'ten-day')}
                    >
                      <Clock size={16} aria-hidden="true" /> 10-day
                    </Button>
                    <Button
                      tone="secondary"
                      disabled={phaseLocked || controller.busy || twoWayReason !== null}
                      title={twoWayReason ?? `Sign ${player.displayName} to a two-way contract`}
                      aria-label={twoWayReason
                        ? `Sign ${player.displayName} to a two-way unavailable: ${twoWayReason}`
                        : `Sign ${player.displayName} to a two-way contract`}
                      onclick={() => signPlayer(player, 'two-way')}
                    >
                      Two-way
                    </Button>
                  </div>
                  {#if twoWayEligibility !== null}
                    <p class="hs-agent-reason">Two-way: {twoWayEligibility}</p>
                  {:else if standardReason !== null}
                    <p class="hs-agent-reason">{standardReason}</p>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
      </Panel>
    {:else}
      <Panel as="section" padding="md" class="hs-glass grid gap-2" aria-label="Recent roster moves">
        {#if seasonBuyouts.length === 0}
          <p class="m-0 text-sm text-[var(--hs-muted)]">No waivers or buyouts this season.</p>
        {:else}
          <p class="m-0 font-mono hs-type-label text-[var(--hs-muted)]">
            Dead money due this season: <strong class="text-[var(--hs-ink)]">{money(deadMoneyDue)}</strong> (already inside payroll)
          </p>
          <ul class="m-0 grid list-none gap-1.5 p-0">
            {#each seasonBuyouts as buyout (buyout.buyoutId)}
              <li class="hs-recent-row">
                <span class="min-w-0">
                  <strong class="hs-recent-name">{buyout.displayName}</strong>
                  <span class="hs-move-meta">{buyout.negotiated ? 'Buyout' : 'Waived'} · {buyout.seasonKey}</span>
                </span>
                <span class="hs-recent-money">
                  <strong>{money(buyout.buyoutDollars)}</strong>
                  <span>dead · {money(buyout.dueThisSeasonDollars)} due</span>
                </span>
              </li>
            {/each}
          </ul>
        {/if}
      </Panel>
    {/if}
  </TabPanelHost>
</div>

<style>
  .hs-moves-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem 1.1rem;
    margin: 0.4rem 0 0;
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    color: var(--hs-muted);
  }
  .hs-moves-strip strong {
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-slot-hero {
    display: grid;
    gap: 0.55rem;
  }
  .hs-slot-hero[data-state='below-minimum'] {
    border-left: 4px solid var(--hs-bad);
    padding-left: 0.95rem;
  }
  .hs-slot-pips {
    display: flex;
    gap: 0.3rem;
  }
  .hs-slot-pips i {
    flex: 1;
    height: 0.85rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.12);
  }
  .hs-slot-pips i[data-filled='true'] {
    background: linear-gradient(90deg, var(--hs-rim-2), var(--hs-rim));
  }
  .hs-slot-hero[data-state='below-minimum'] .hs-slot-pips i[data-filled='true'] {
    background: var(--hs-bad);
  }
  .hs-slot-pips i[data-minimum='true'] {
    box-shadow: inset 0 0 0 2px var(--hs-ink);
  }
  .hs-slot-hero-note {
    line-height: 1.45;
  }
  .hs-slot-hero-note strong {
    color: var(--hs-ink);
  }
  .hs-moves-layout {
    display: grid;
    gap: 1rem;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
  }
  @media (min-width: 1080px) {
    .hs-moves-layout {
      grid-template-columns: minmax(0, 2fr) minmax(18rem, 1fr);
    }
  }
  .hs-move-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.35rem 0.9rem;
    width: 100%;
    min-width: 0;
    padding: 0.55rem 0.65rem;
    border: 1px solid transparent;
    border-radius: var(--hs-radius-sm);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
  }
  button.hs-move-row {
    cursor: pointer;
  }
  button.hs-move-row:hover {
    background: rgb(243 241 235 / 0.04);
  }
  button.hs-move-row:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  button.hs-move-row[data-selected='true'] {
    border-color: var(--hs-select);
    background: color-mix(in oklab, var(--hs-select) 10%, transparent);
  }
  .hs-move-row-head {
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--hs-dim);
    border-bottom: 1px solid var(--hs-line-soft);
    border-radius: 0;
  }
  .hs-move-col-player {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }
  .hs-move-col-contract,
  .hs-move-col-status {
    display: none;
  }
  .hs-move-col-action {
    justify-self: end;
  }
  @media (min-width: 720px) {
    .hs-move-row {
      grid-template-columns: minmax(0, 1.6fr) minmax(6rem, 0.7fr) minmax(8rem, 0.9fr) 1.8rem;
    }
    .hs-move-col-contract,
    .hs-move-col-status {
      display: block;
    }
  }
  .hs-move-portrait {
    display: block;
    flex: none;
    width: 2.5rem;
    height: 2.5rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--hs-surface-2);
  }
  .hs-move-name,
  .hs-manage-name,
  .hs-recent-name {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--hs-ink);
  }
  .hs-move-meta {
    display: block;
    margin-top: 0.15rem;
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    color: var(--hs-muted);
  }
  .hs-move-money {
    font-family: var(--hs-font-mono);
    font-size: 0.88rem;
    font-weight: 700;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-move-chevron {
    color: var(--hs-muted);
  }
  .hs-manage-panel {
    position: sticky;
    top: 0.75rem;
    display: grid;
    align-content: start;
    gap: 0.7rem;
    min-width: 0;
    padding: 0.95rem 1rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(72% 72% at 100% 0%, color-mix(in oklab, var(--hs-rim) 12%, transparent) 0%, transparent 64%),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
  }
  @media (max-width: 1079px) {
    .hs-manage-panel {
      position: static;
    }
  }
  .hs-manage-head {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-manage-portrait {
    width: 3rem;
    height: 3rem;
  }
  .hs-manage-facts {
    display: grid;
    gap: 0.4rem 1rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
    margin: 0;
    padding: 0.65rem 0;
    border-block: 1px solid var(--hs-line-soft);
  }
  .hs-manage-facts div {
    display: grid;
    gap: 0.15rem;
  }
  .hs-manage-facts dt {
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .hs-manage-facts dd {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: 1.1rem;
    font-weight: 800;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-manage-option {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.8rem;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.5);
  }
  .hs-manage-option strong {
    display: block;
    font-family: var(--hs-font-display);
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .hs-manage-option span {
    display: block;
    margin-top: 0.15rem;
    font-size: 0.8rem;
    line-height: 1.4;
    color: var(--hs-muted);
  }
  .hs-manage-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .hs-manage-empty {
    margin: 0;
    font-size: 0.88rem;
    line-height: 1.5;
    color: var(--hs-muted);
  }
  .hs-agent-card {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
    padding: 0.8rem 0.85rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius);
    background: radial-gradient(60% 120% at 0% 0%, rgb(243 241 235 / 0.04), transparent 60%), rgb(18 22 29 / 0.72);
  }
  .hs-agent-head {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    min-width: 0;
  }
  .hs-agent-portrait {
    display: block;
    flex: none;
    width: 3.5rem;
    height: 3.5rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--hs-surface-2);
  }
  .hs-agent-name {
    display: block;
    font-size: 1.3rem;
    line-height: 1.05;
    letter-spacing: 0.01em;
  }
  .hs-agent-meta {
    display: block;
    margin-top: 0.15rem;
  }
  .hs-agent-actions :global(.ui-btn) {
    flex: 1 1 8.5rem;
    min-height: 2.9rem;
    justify-content: center;
  }
  .hs-agent-reason {
    margin: 0;
    color: var(--hs-warn);
    font-size: 0.78rem;
    line-height: 1.4;
  }
  .hs-recent-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.9rem;
    padding: 0.6rem 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.5);
  }
  .hs-recent-money {
    display: grid;
    justify-items: end;
    gap: 0.1rem;
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    color: var(--hs-muted);
  }
  .hs-recent-money strong {
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    color: var(--hs-bad-ink);
  }
  .hs-confirm {
    display: grid;
    gap: 0.6rem;
    padding: 0.85rem 0.95rem;
    border: 1px solid color-mix(in oklab, var(--hs-bad) 55%, transparent);
    border-radius: var(--hs-radius);
    background: color-mix(in oklab, var(--hs-bad) 10%, transparent);
    color: var(--hs-ink);
  }
  .hs-confirm-title {
    font-size: 1.2rem;
    line-height: 1.1;
  }
  .hs-confirm-money {
    flex-wrap: baseline;
    gap: 0.45rem;
    margin: 0.25rem 0 0;
    line-height: 1.45;
  }
  .hs-confirm-money strong {
    font-family: var(--hs-font-display);
    font-size: 1.6rem;
    font-weight: 800;
    color: var(--hs-bad-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-confirm-actions :global(.ui-btn) {
    min-height: 2.9rem;
  }
  @media (max-width: 760px) {
    .hs-agent-actions :global(.ui-btn) {
      flex-basis: 100%;
    }
  }
</style>
