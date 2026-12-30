<script lang="ts">
  import type { HotSeatPlayer, HotSeatState } from '@hoop-rush/data-contracts';
  import {
    HOT_SEAT_MAX_ROSTER_SIZE,
    HOT_SEAT_MIN_ROSTER_SIZE,
    HOT_SEAT_TEN_DAY_MAX_CONSECUTIVE_STINTS,
    HOT_SEAT_TWO_WAY_GAME_LIMIT,
    HOT_SEAT_TWO_WAY_MAX,
  } from '@hoop-rush/data-contracts';
  import {
    buyoutTermsFor,
    rosterCountsForTeam,
    rosterSlotOf,
    twoWayEligibilityReason,
  } from '@hoop-rush/engine';
  import { ArrowLeftRight, Clock, Lock, UserPlus } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import { formatMoneyForScenario, userRosterOf } from './hot-seat-presentation.js';
  import { rosterSlotLabelOf, tenDayGamesRemainingOf } from './hot-seat-roster-presenter.js';
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  const scenarioId = $derived(run.header.scenarioId ?? 'okc-2012');
  const counts = $derived(rosterCountsForTeam(run, run.userTeamId));
  const roster = $derived(userRosterOf(run));
  const pool = $derived(run.freeAgentPlayers);
  const healthPlayers = $derived(run.season.health[run.userTeamId]?.players ?? {});
  const phaseLocked = $derived(
    run.phase === 'lottery-and-draft' || run.phase === 'progression-and-retirements',
  );
  const lockReason = $derived(
    phaseLocked ? `Roster moves are closed during ${run.phase}. They reopen next phase.` : null,
  );
  const seasonBuyouts = $derived(
    run.buyouts.filter(
      (buyout) => buyout.teamId === run.userTeamId && buyout.seasonKey === run.seasonKey,
    ),
  );
  const deadMoneyDue = $derived(
    seasonBuyouts.reduce((sum, buyout) => sum + buyout.dueThisSeasonDollars, 0),
  );
  const standardPct = $derived(
    Math.min(100, (counts.standardSlotsUsed / HOT_SEAT_MAX_ROSTER_SIZE) * 100),
  );
  const minPct = (HOT_SEAT_MIN_ROSTER_SIZE / HOT_SEAT_MAX_ROSTER_SIZE) * 100;

  let confirmWaive = $state<{ playerId: HotSeatPlayer['playerId']; negotiated: boolean } | null>(
    null,
  );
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

  function teamNameOf(teamId: string): string {
    return run.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
  }

  function twoWayGamesOf(player: HotSeatPlayer): number {
    return healthPlayers[player.playerId]?.gamesPlayed ?? 0;
  }

  function tenDayStintsUsed(player: HotSeatPlayer): number {
    return player.tenDayTeamId === run.userTeamId ? (player.consecutiveTenDayStints ?? 0) : 0;
  }

  function standardSignReason(): string | null {
    if (counts.standardSlotsUsed >= HOT_SEAT_MAX_ROSTER_SIZE) {
      return `Standard slots full (${counts.standardSlotsUsed}/${HOT_SEAT_MAX_ROSTER_SIZE})`;
    }
    return null;
  }

  function tenDaySignReason(player: HotSeatPlayer): string | null {
    if (run.phase !== 'regular-season') return '10-day deals are regular-season only';
    const standard = standardSignReason();
    if (standard !== null) return standard;
    if (tenDayStintsUsed(player) >= HOT_SEAT_TEN_DAY_MAX_CONSECUTIVE_STINTS) {
      return 'Already used both 10-day deals with your team this season';
    }
    return null;
  }

  function twoWaySignReason(player: HotSeatPlayer): string | null {
    if (counts.twoWay >= HOT_SEAT_TWO_WAY_MAX) {
      return `Two-way slots full (${counts.twoWay}/${HOT_SEAT_TWO_WAY_MAX})`;
    }
    return twoWayEligibilityReason(player);
  }

  function money(dollars: number): string {
    return formatMoneyForScenario(dollars, scenarioId);
  }

  async function signPlayer(
    player: HotSeatPlayer,
    contractKind: 'standard-minimum' | 'ten-day' | 'two-way',
  ): Promise<void> {
    await controller.dispatch({
      type: 'sign-hot-seat-free-agent',
      playerId: player.playerId,
      contractKind,
      ...(contractKind === 'standard-minimum' ? { years: 1 } : {}),
    });
  }

  async function convertPlayer(
    player: HotSeatPlayer,
    toSlot: 'standard' | 'two-way',
  ): Promise<void> {
    await controller.dispatch({
      type: 'convert-hot-seat-roster-slot',
      playerId: player.playerId,
      toSlot,
    });
  }

  async function confirmWaivePlayer(): Promise<void> {
    const waive = confirmWaive;
    if (waive === null) return;
    const ok = await controller.dispatch({
      type: 'waive-hot-seat-player',
      playerId: waive.playerId,
      negotiated: waive.negotiated,
    });
    if (ok) confirmWaive = null;
  }
</script>

<div class="grid min-w-0 gap-4">
  {#if lockReason !== null}
    <Alert tone="warning" title="Roster moves locked">
      <span class="flex items-center gap-1.5">
        <Lock size={13} aria-hidden="true" />
        {lockReason}
      </span>
    </Alert>
  {/if}

  <Panel as="section" padding="md" class="hs-glass grid gap-3" aria-label="Roster slots">
    <div>
      <p class="hs-kicker">Front office desk</p>
      <h2 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
        Slots &amp; signings
      </h2>
      <p class="m-0 mt-1 text-xs text-[var(--hs-muted)]">
        Standard slots carry 12–15 players (a 10-day deal fills one until it expires). Two-way slots
        sit outside that count, max {HOT_SEAT_TWO_WAY_MAX}, for at most{' '}
        {HOT_SEAT_TWO_WAY_GAME_LIMIT} regular-season appearances each.
      </p>
    </div>

    <div class="hs-slot-board">
      <div class="hs-slot-card">
        <p class="hs-slot-label">Standard slots</p>
        <p class="hs-slot-count">
          {counts.standardSlotsUsed}<small>/{HOT_SEAT_MAX_ROSTER_SIZE}</small>
        </p>
        <div class="hs-slot-track" aria-hidden="true">
          <span class="hs-slot-fill" style:width={`${standardPct}%`}></span>
          <span class="hs-slot-min-marker" style:left={`${minPct}%`}></span>
        </div>
        <p class="hs-slot-note">
          {counts.standard} standard · {counts.tenDay} ten-day
          {#if counts.standardSlotsUsed < HOT_SEAT_MIN_ROSTER_SIZE}
            <strong class="text-[var(--hs-bad)]">
              Below the {HOT_SEAT_MIN_ROSTER_SIZE} minimum — sign a standard or 10-day deal.
            </strong>
          {:else if counts.standardSlotsUsed >= HOT_SEAT_MAX_ROSTER_SIZE}
            Full. Waive or trade a player to open a slot.
          {:else}
            {HOT_SEAT_MAX_ROSTER_SIZE - counts.standardSlotsUsed} spot{HOT_SEAT_MAX_ROSTER_SIZE -
              counts.standardSlotsUsed ===
            1
              ? ''
              : 's'} open.
          {/if}
        </p>
      </div>

      <div class="hs-slot-card">
        <p class="hs-slot-label">Two-way slots</p>
        <p class="hs-slot-count">{counts.twoWay}<small>/{HOT_SEAT_TWO_WAY_MAX}</small></p>
        {#if counts.twoWay === 0}
          <p class="hs-slot-note">Both slots open for rookies and young pros (age 27 or under).</p>
        {:else}
          <ul class="m-0 grid list-none gap-1 p-0">
            {#each roster.filter((p) => rosterSlotOf(p) === 'two-way') as player (player.playerId)}
              <li class="hs-slot-person">
                <span>{player.displayName}</span>
                <Badge
                  tone={twoWayGamesOf(player) >= HOT_SEAT_TWO_WAY_GAME_LIMIT
                    ? 'negative'
                    : 'neutral'}
                >
                  {twoWayGamesOf(player)}/{HOT_SEAT_TWO_WAY_GAME_LIMIT} GP
                </Badge>
              </li>
            {/each}
          </ul>
        {/if}
      </div>

      <div class="hs-slot-card">
        <p class="hs-slot-label">10-day deals</p>
        <p class="hs-slot-count">{counts.tenDay}<small> active</small></p>
        {#if counts.tenDay === 0}
          <p class="hs-slot-note">
            No expiring deals. A 10-day fills a standard slot for ten games, then the player returns
            to the pool.
          </p>
        {:else}
          <ul class="m-0 grid list-none gap-1 p-0">
            {#each roster.filter((p) => rosterSlotOf(p) === 'ten-day') as player (player.playerId)}
              {@const remaining = tenDayGamesRemainingOf(player, run.season.completedRegularSlots)}
              <li class="hs-slot-person">
                <span class="flex items-center gap-1">
                  <Clock size={12} aria-hidden="true" />
                  {player.displayName}
                </span>
                <Badge tone="accent">
                  {remaining !== null ? `${remaining}G left` : '10-Day'}
                </Badge>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </div>

    {#if seasonBuyouts.length > 0}
      <p
        class="m-0 flex flex-wrap items-center gap-2 font-mono text-[0.6875rem] text-[var(--hs-muted)]"
      >
        <span>
          Dead money due this season: <strong class="text-[var(--hs-ink)]"
            >{money(deadMoneyDue)}</strong
          >
          ({seasonBuyouts.length} buyout{seasonBuyouts.length === 1 ? '' : 's'} — already inside payroll)
        </span>
      </p>
    {/if}
  </Panel>

  <Panel as="section" padding="md" class="hs-glass grid gap-3" aria-label="Unsigned free agents">
    <div>
      <p class="hs-kicker">Unsigned players</p>
      <h3 class="m-0 font-display text-xl leading-none font-extrabold uppercase">
        Sign a free agent
      </h3>
      <p class="m-0 mt-1 text-xs text-[var(--hs-muted)]">
        Waived, bought-out, expired-contract, and unsigned offseason players land here. Standard
        deals use the veteran-minimum exception.
      </p>
    </div>

    {#if pool.length === 0}
      <div class="hs-empty">
        <strong>No unsigned players right now</strong>
        <span>Waived players and expired 10-day or two-way deals will appear here to sign.</span>
      </div>
    {:else}
      <ul class="m-0 grid list-none gap-2 p-0" aria-label="Unsigned free agents">
        {#each pool as player (player.playerId)}
          {@const standardReason = standardSignReason()}
          {@const tenDayReason = tenDaySignReason(player)}
          {@const twoWayReason = twoWaySignReason(player)}
          <li class="hs-agent-row">
            <span class="hs-agent-main">
              <span
                class="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]"
              >
                <HotSeatPortrait
                  playerId={player.playerId}
                  displayName={player.displayName}
                  variant="circle"
                />
              </span>
              <span class="min-w-0">
                <strong class="hs-agent-name">{player.displayName}</strong>
                <span class="hs-agent-meta">
                  {formatPositions(player.positions.playable)} · Age {player.age} · Last:{' '}
                  {teamNameOf(player.teamId)}
                </span>
              </span>
            </span>
            <HotSeatOverallRing
              overall={Math.max(0, Math.min(100, Math.round(player.summaryRatings.overallRating)))}
              size="sm"
            />
            <span class="hs-agent-actions">
              <Button
                size="sm"
                tone="secondary"
                disabled={phaseLocked || controller.busy || standardReason !== null}
                title={standardReason ?? `Sign ${player.displayName} to a veteran-minimum deal`}
                aria-label={standardReason
                  ? `Sign ${player.displayName} unavailable: ${standardReason}`
                  : `Sign ${player.displayName} to a standard veteran-minimum deal`}
                onclick={() => signPlayer(player, 'standard-minimum')}
              >
                <UserPlus size={13} aria-hidden="true" /> Standard (min)
              </Button>
              <Button
                size="sm"
                tone="ghost"
                disabled={phaseLocked || controller.busy || tenDayReason !== null}
                title={tenDayReason ?? `Sign ${player.displayName} to a 10-day contract`}
                aria-label={tenDayReason
                  ? `Sign ${player.displayName} on a 10-day unavailable: ${tenDayReason}`
                  : `Sign ${player.displayName} to a 10-day contract`}
                onclick={() => signPlayer(player, 'ten-day')}
              >
                <Clock size={13} aria-hidden="true" /> 10-Day
              </Button>
              <Button
                size="sm"
                tone="ghost"
                disabled={phaseLocked || controller.busy || twoWayReason !== null}
                title={twoWayReason ?? `Sign ${player.displayName} to a two-way contract`}
                aria-label={twoWayReason
                  ? `Sign ${player.displayName} to a two-way unavailable: ${twoWayReason}`
                  : `Sign ${player.displayName} to a two-way contract`}
                onclick={() => signPlayer(player, 'two-way')}
              >
                Two-Way
              </Button>
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </Panel>

  <Panel as="section" padding="md" class="hs-glass grid gap-3" aria-label="Your roster moves">
    <div>
      <p class="hs-kicker">Your roster</p>
      <h3 class="m-0 font-display text-xl leading-none font-extrabold uppercase">
        Convert or release
      </h3>
      <p class="m-0 mt-1 text-xs text-[var(--hs-muted)]">
        Converting to a two-way slot frees a standard spot. A negotiated buyout saves 15% of the
        remaining money; released players become unsigned free agents.
      </p>
    </div>

    {#if confirmPlayer !== null && confirmWaive !== null && confirmTerms !== null}
      <div class="hs-confirm" role="alert">
        <p class="m-0">
          <strong>
            {confirmWaive.negotiated ? 'Buy out' : 'Waive'}
            {confirmPlayer.displayName}?
          </strong>
          Dead money: <strong>{money(confirmTerms.buyoutDollars)}</strong> total ({money(
            confirmTerms.dueThisSeasonDollars,
          )} due this season) of {money(confirmTerms.remainingGuaranteedDollars)} remaining.
        </p>
        <span class="flex flex-wrap gap-2">
          <Button
            size="sm"
            tone="danger"
            disabled={controller.busy}
            aria-label={confirmWaive.negotiated
              ? `Confirm buyout of ${confirmPlayer.displayName}`
              : `Confirm waive of ${confirmPlayer.displayName}`}
            onclick={confirmWaivePlayer}
          >
            Confirm {confirmWaive.negotiated ? 'buyout' : 'waive'}
          </Button>
          <Button size="sm" tone="ghost" onclick={() => (confirmWaive = null)}>Cancel</Button>
        </span>
      </div>
    {/if}

    <ul class="m-0 grid list-none gap-2 p-0" aria-label="Rostered players">
      {#each roster as player (player.playerId)}
        {@const slot = rosterSlotOf(player)}
        {@const twoWayReason =
          counts.twoWay >= HOT_SEAT_TWO_WAY_MAX
            ? `Two-way slots full (${counts.twoWay}/${HOT_SEAT_TWO_WAY_MAX})`
            : twoWayEligibilityReason(player)}
        {@const standardReason =
          slot === 'two-way' && counts.standardSlotsUsed >= HOT_SEAT_MAX_ROSTER_SIZE
            ? `Standard slots full (${counts.standardSlotsUsed}/${HOT_SEAT_MAX_ROSTER_SIZE})`
            : null}
        <li class="hs-agent-row">
          <span class="hs-agent-main">
            <span class="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
              <HotSeatPortrait
                playerId={player.playerId}
                displayName={player.displayName}
                variant="circle"
              />
            </span>
            <span class="min-w-0">
              <strong class="hs-agent-name">{player.displayName}</strong>
              <span class="hs-agent-meta">
                {rosterSlotLabelOf(player)} ·
                {slot === 'two-way'
                  ? `${twoWayGamesOf(player)}/${HOT_SEAT_TWO_WAY_GAME_LIMIT} GP`
                  : money(player.contract.salaryDollars)}
              </span>
            </span>
          </span>
          <span class="hs-agent-actions">
            {#if slot !== 'two-way'}
              <Button
                size="sm"
                tone="ghost"
                disabled={phaseLocked || controller.busy || twoWayReason !== null}
                title={twoWayReason ?? `Convert ${player.displayName} to a two-way slot`}
                aria-label={twoWayReason
                  ? `Convert ${player.displayName} to two-way unavailable: ${twoWayReason}`
                  : `Convert ${player.displayName} to a two-way slot`}
                onclick={() => convertPlayer(player, 'two-way')}
              >
                <ArrowLeftRight size={13} aria-hidden="true" /> To two-way
              </Button>
            {:else}
              <Button
                size="sm"
                tone="ghost"
                disabled={phaseLocked || controller.busy || standardReason !== null}
                title={standardReason ?? `Convert ${player.displayName} to a standard deal`}
                aria-label={standardReason
                  ? `Convert ${player.displayName} to standard unavailable: ${standardReason}`
                  : `Convert ${player.displayName} to a standard deal`}
                onclick={() => convertPlayer(player, 'standard')}
              >
                <ArrowLeftRight size={13} aria-hidden="true" /> To standard
              </Button>
            {/if}
            <Button
              size="sm"
              tone="ghost"
              disabled={phaseLocked || controller.busy}
              aria-label={`Waive ${player.displayName}`}
              onclick={() => (confirmWaive = { playerId: player.playerId, negotiated: false })}
            >
              Waive
            </Button>
            <Button
              size="sm"
              tone="secondary"
              disabled={phaseLocked || controller.busy}
              aria-label={`Buy out ${player.displayName}`}
              onclick={() => (confirmWaive = { playerId: player.playerId, negotiated: true })}
            >
              Buy out
            </Button>
          </span>
        </li>
      {/each}
    </ul>
  </Panel>
</div>

<style>
  .hs-slot-board {
    display: grid;
    gap: 0.6rem;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .hs-slot-card {
    min-width: 0;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.3rem;
    background: rgb(8 10 14 / 0.5);
  }

  .hs-slot-label {
    margin: 0;
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: var(--hs-muted);
    text-transform: uppercase;
  }

  .hs-slot-count {
    margin: 0.15rem 0 0.45rem;
    font-family: var(--hs-font-display);
    font-size: clamp(1.6rem, 2.6vw, 2.1rem);
    font-weight: 800;
    line-height: 1;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }

  .hs-slot-count small {
    font-family: var(--hs-font-body);
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--hs-muted);
  }

  .hs-slot-track {
    position: relative;
    height: 0.45rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.12);
  }

  .hs-slot-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hs-rim-2), var(--hs-rim));
    transition: width 160ms ease;
  }

  .hs-slot-min-marker {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--hs-ink);
  }

  .hs-slot-note {
    margin: 0.5rem 0 0;
    font-size: 0.72rem;
    line-height: 1.45;
    color: var(--hs-muted);
  }

  .hs-slot-person {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.75rem;
    color: var(--hs-ink);
  }

  .hs-agent-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 0.85rem;
    min-width: 0;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.3rem;
    background: rgb(18 22 29 / 0.72);
  }

  .hs-agent-main {
    display: flex;
    flex: 1 1 12rem;
    min-width: 0;
    align-items: center;
    gap: 0.6rem;
  }

  .hs-agent-name {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-body);
    font-size: 0.8125rem;
    font-weight: 700;
    color: var(--hs-ink);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-agent-meta {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    color: var(--hs-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-agent-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    margin-left: auto;
  }

  .hs-confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid color-mix(in oklab, var(--hs-bad) 55%, transparent);
    border-radius: 0.3rem;
    background: rgb(239 77 77 / 0.1);
    font-size: 0.8rem;
    color: var(--hs-ink);
  }

  .hs-empty {
    display: grid;
    gap: 0.18rem;
    padding: 0.75rem 0.85rem;
    border: 1px dashed var(--hs-line-strong);
    border-radius: 0.3rem;
    background: rgb(8 10 14 / 0.35);
  }

  .hs-empty strong {
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .hs-empty span {
    color: var(--hs-muted);
    font-size: 0.75rem;
    line-height: 1.4;
  }

  @media (max-width: 760px) {
    .hs-slot-board {
      grid-template-columns: minmax(0, 1fr);
    }

    .hs-agent-actions {
      margin-left: 0;
    }
  }
</style>
