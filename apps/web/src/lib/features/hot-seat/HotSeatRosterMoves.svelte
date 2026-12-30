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
  import { ArrowLeftRight, Clock, Lock, Search, UserPlus } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    deadMoneyDollarsOf,
    formatMoneyForScenario,
    userRosterOf,
  } from './hot-seat-presentation.js';
  import { rosterSlotLabelOf, tenDayGamesRemainingOf } from './hot-seat-roster-presenter.js';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  const scenarioId = $derived(run.header.scenarioId);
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
  const deadMoneyDue = $derived(deadMoneyDollarsOf(run, run.userTeamId));
  const pipIndexes = Array.from({ length: HOT_SEAT_MAX_ROSTER_SIZE }, (_, index) => index);
  const spotsOpen = $derived(Math.max(0, HOT_SEAT_MAX_ROSTER_SIZE - counts.standardSlotsUsed));
  const slotState = $derived(
    counts.standardSlotsUsed < HOT_SEAT_MIN_ROSTER_SIZE
      ? 'below-minimum'
      : counts.standardSlotsUsed >= HOT_SEAT_MAX_ROSTER_SIZE
        ? 'full'
        : 'open',
  );
  const slotHeadline = $derived(
    slotState === 'below-minimum'
      ? `Need ${String(HOT_SEAT_MIN_ROSTER_SIZE - counts.standardSlotsUsed)} more to reach the ${String(HOT_SEAT_MIN_ROSTER_SIZE)} minimum`
      : slotState === 'full'
        ? 'Roster full — waive or trade to open a spot'
        : `${String(spotsOpen)} spot${spotsOpen === 1 ? '' : 's'} open`,
  );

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

  <Panel as="section" padding="md" class="hs-glass grid gap-4" aria-label="Roster slots">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p class="hs-kicker">Front office desk</p>
        <h2 class="m-0 font-display text-3xl leading-none font-extrabold uppercase">
          Slots &amp; signings
        </h2>
      </div>
      <Badge
        tone={slotState === 'below-minimum'
          ? 'negative'
          : slotState === 'full'
            ? 'accent'
            : 'positive'}
      >
        {slotHeadline}
      </Badge>
    </div>

    <div class="hs-slot-hero" data-state={slotState}>
      <div class="hs-slot-hero-count">
        <strong>{counts.standardSlotsUsed}</strong>
        <span>/ {HOT_SEAT_MAX_ROSTER_SIZE} standard slots</span>
      </div>
      <div
        class="hs-slot-pips"
        role="img"
        aria-label={`${counts.standardSlotsUsed} of ${HOT_SEAT_MAX_ROSTER_SIZE} standard slots used. ${slotHeadline}.`}
      >
        {#each pipIndexes as pip (pip)}
          <i
            data-filled={pip < counts.standardSlotsUsed ? 'true' : undefined}
            data-minimum={pip === HOT_SEAT_MIN_ROSTER_SIZE - 1 ? 'true' : undefined}
            aria-hidden="true"
          ></i>
        {/each}
      </div>
      <p class="hs-slot-hero-note">
        {counts.standard} standard · {counts.tenDay} on 10-day
        <span aria-hidden="true">·</span>
        <strong>{slotHeadline}</strong>
      </p>
    </div>

    <div class="hs-slot-board">
      <div class="hs-slot-card">
        <p class="hs-slot-label">Two-way slots</p>
        <p class="hs-slot-count">{counts.twoWay}<small>/{HOT_SEAT_TWO_WAY_MAX}</small></p>
        {#if counts.twoWay === 0}
          <p class="hs-slot-note">
            Both open · max {HOT_SEAT_TWO_WAY_GAME_LIMIT} games each · age 27 or under.
          </p>
        {:else}
          <ul class="m-0 grid list-none gap-1.5 p-0">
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
          <p class="hs-slot-note">None active. A 10-day fills a standard spot for ten games.</p>
        {:else}
          <ul class="m-0 grid list-none gap-1.5 p-0">
            {#each roster.filter((p) => rosterSlotOf(p) === 'ten-day') as player (player.playerId)}
              {@const remaining = tenDayGamesRemainingOf(player, run.season.completedRegularSlots)}
              <li class="hs-slot-person">
                <span class="flex items-center gap-1">
                  <Clock size={13} aria-hidden="true" />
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

  <Panel as="section" padding="md" class="hs-glass grid gap-4" aria-label="Unsigned free agents">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p class="hs-kicker">Unsigned players · veteran-minimum deals</p>
        <h3 class="m-0 font-display text-3xl leading-none font-extrabold uppercase">
          Sign a free agent
        </h3>
      </div>
      <Badge tone="neutral">{pool.length} available</Badge>
    </div>

    {#if pool.length === 0}
      <div class="hs-empty">
        <strong>No unsigned players right now</strong>
        <span>Waived players and expired 10-day or two-way deals will appear here to sign.</span>
      </div>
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
        <div class="hs-empty">
          <strong>No matches for “{agentQuery}”</strong>
          <span>Try a name, a position like Guard, or a former team.</span>
        </div>
      {:else}
        <ul class="m-0 grid list-none gap-3 p-0" aria-label="Unsigned free agents">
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
                    variant="circle"
                  />
                </span>
                <span class="min-w-0 flex-1">
                  <strong class="hs-agent-name">{player.displayName}</strong>
                  <span class="hs-agent-meta">
                    {formatPositions(player.positions.playable)} · Age {player.age} · Last:
                    {teamNameOf(player.teamId)}
                  </span>
                </span>
                <RatingRing
                  overall={Math.max(
                    0,
                    Math.min(100, Math.round(player.summaryRatings.overallRating)),
                  )}
                  size="md"
                />
              </div>
              <div class="hs-agent-actions">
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

  <Panel as="section" padding="md" class="hs-glass grid gap-4" aria-label="Your roster moves">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p class="hs-kicker">Your roster · buyout saves 15%</p>
        <h3 class="m-0 font-display text-3xl leading-none font-extrabold uppercase">
          Convert or release
        </h3>
      </div>
      <Badge tone="neutral">{roster.length} players</Badge>
    </div>

    {#if confirmPlayer !== null && confirmWaive !== null && confirmTerms !== null}
      <div class="hs-confirm" role="alert">
        <div class="min-w-0">
          <p class="hs-confirm-title">
            {confirmWaive.negotiated ? 'Buy out' : 'Waive'}
            {confirmPlayer.displayName}?
          </p>
          <p class="hs-confirm-money">
            <strong>{money(confirmTerms.buyoutDollars)}</strong>
            <span>
              dead money · {money(confirmTerms.dueThisSeasonDollars)} due this season of {money(
                confirmTerms.remainingGuaranteedDollars,
              )} remaining
            </span>
          </p>
        </div>
        <span class="hs-confirm-actions">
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

    <ul class="m-0 grid list-none gap-3 p-0" aria-label="Rostered players">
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
        <li class="hs-agent-card">
          <div class="hs-agent-head">
            <span class="hs-agent-portrait">
              <PlayerPortrait
                playerId={player.playerId}
                displayName={player.displayName}
                variant="circle"
              />
            </span>
            <span class="min-w-0 flex-1">
              <strong class="hs-agent-name">{player.displayName}</strong>
              <span class="hs-agent-meta">
                {formatPositions(player.positions.playable)} · Age {player.age} · {money(
                  player.contract.salaryDollars,
                )}
              </span>
              <span class="hs-agent-tags">
                <Badge
                  tone={slot === 'two-way' ? 'accent' : slot === 'ten-day' ? 'accent' : 'neutral'}
                >
                  {rosterSlotLabelOf(player)}{slot === 'two-way'
                    ? ` · ${twoWayGamesOf(player)}/${HOT_SEAT_TWO_WAY_GAME_LIMIT} GP`
                    : ''}
                </Badge>
              </span>
            </span>
            <RatingRing
              overall={Math.max(0, Math.min(100, Math.round(player.summaryRatings.overallRating)))}
              size="md"
            />
          </div>
          <div class="hs-agent-actions">
            {#if slot !== 'two-way'}
              <Button
                tone="secondary"
                disabled={phaseLocked || controller.busy || twoWayReason !== null}
                title={twoWayReason ?? `Convert ${player.displayName} to a two-way slot`}
                aria-label={twoWayReason
                  ? `Convert ${player.displayName} to two-way unavailable: ${twoWayReason}`
                  : `Convert ${player.displayName} to a two-way slot`}
                onclick={() => convertPlayer(player, 'two-way')}
              >
                <ArrowLeftRight size={16} aria-hidden="true" /> To two-way
              </Button>
            {:else}
              <Button
                tone="secondary"
                disabled={phaseLocked || controller.busy || standardReason !== null}
                title={standardReason ?? `Convert ${player.displayName} to a standard deal`}
                aria-label={standardReason
                  ? `Convert ${player.displayName} to standard unavailable: ${standardReason}`
                  : `Convert ${player.displayName} to a standard deal`}
                onclick={() => convertPlayer(player, 'standard')}
              >
                <ArrowLeftRight size={16} aria-hidden="true" /> To standard
              </Button>
            {/if}
            <Button
              tone="ghost"
              disabled={phaseLocked || controller.busy}
              aria-label={`Waive ${player.displayName}`}
              onclick={() => (confirmWaive = { playerId: player.playerId, negotiated: false })}
            >
              Waive
            </Button>
            <Button
              tone="secondary"
              disabled={phaseLocked || controller.busy}
              aria-label={`Buy out ${player.displayName}`}
              onclick={() => (confirmWaive = { playerId: player.playerId, negotiated: true })}
            >
              Buy out
            </Button>
          </div>
          {#if slot !== 'two-way' && twoWayReason !== null}
            <p class="hs-agent-reason">{twoWayReason}</p>
          {:else if standardReason !== null}
            <p class="hs-agent-reason">{standardReason}</p>
          {/if}
        </li>
      {/each}
    </ul>
  </Panel>
</div>

<style>
  .hs-slot-hero {
    display: grid;
    gap: 0.55rem;
    padding: 0.9rem 0.95rem;
    border: 1px solid var(--hs-line);
    border-left: 4px solid var(--hs-rim);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(70% 140% at 0% 0%, var(--hs-rim-soft), transparent 65%), rgb(8 10 14 / 0.55);
  }

  .hs-slot-hero[data-state='below-minimum'] {
    border-left-color: var(--hs-bad);
  }

  .hs-slot-hero-count {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    min-width: 0;
  }

  .hs-slot-hero-count strong {
    font-family: var(--hs-font-display);
    font-size: clamp(2.6rem, 6vw, 3.4rem);
    font-weight: 800;
    line-height: 0.9;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }

  .hs-slot-hero-count span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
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
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.85rem;
    line-height: 1.45;
  }

  .hs-slot-hero-note strong {
    color: var(--hs-ink);
  }

  .hs-slot-board {
    display: grid;
    gap: 0.7rem;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .hs-slot-card {
    min-width: 0;
    padding: 0.8rem 0.9rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius);
    background: rgb(8 10 14 / 0.5);
  }

  .hs-slot-label {
    margin: 0;
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: var(--hs-muted);
    text-transform: uppercase;
  }

  .hs-slot-count {
    margin: 0.15rem 0 0.4rem;
    font-family: var(--hs-font-display);
    font-size: clamp(2rem, 3vw, 2.5rem);
    font-weight: 800;
    line-height: 1;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }

  .hs-slot-count small {
    font-family: var(--hs-font-body);
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--hs-muted);
  }

  .hs-slot-note {
    margin: 0.4rem 0 0;
    font-size: 0.82rem;
    line-height: 1.45;
    color: var(--hs-muted);
  }

  .hs-slot-person {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.88rem;
    font-weight: 600;
    color: var(--hs-ink);
  }

  .hs-agent-card {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
    padding: 0.8rem 0.85rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(60% 120% at 0% 0%, rgb(243 241 235 / 0.04), transparent 60%),
      rgb(18 22 29 / 0.72);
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
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: 0.01em;
    color: var(--hs-ink);
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-agent-meta {
    display: block;
    overflow: hidden;
    margin-top: 0.15rem;
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    color: var(--hs-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-agent-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin-top: 0.35rem;
  }

  .hs-agent-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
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

  .hs-confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.7rem;
    padding: 0.85rem 0.95rem;
    border: 1px solid color-mix(in oklab, var(--hs-bad) 55%, transparent);
    border-radius: var(--hs-radius);
    background: rgb(239 77 77 / 0.1);
    color: var(--hs-ink);
  }

  .hs-confirm-title {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .hs-confirm-money {
    display: flex;
    flex-wrap: baseline;
    align-items: baseline;
    gap: 0.45rem;
    margin: 0.25rem 0 0;
    color: var(--hs-muted);
    font-size: 0.82rem;
    line-height: 1.45;
  }

  .hs-confirm-money strong {
    font-family: var(--hs-font-display);
    font-size: 1.6rem;
    font-weight: 800;
    color: #fca5a5;
    font-variant-numeric: tabular-nums;
  }

  .hs-confirm-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .hs-confirm-actions :global(.ui-btn) {
    min-height: 2.9rem;
  }

  .hs-empty {
    display: grid;
    gap: 0.25rem;
    padding: 1rem 1rem;
    border: 1px dashed var(--hs-line-strong);
    border-radius: var(--hs-radius);
    background: rgb(8 10 14 / 0.35);
  }

  .hs-empty strong {
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .hs-empty span {
    color: var(--hs-muted);
    font-size: 0.85rem;
    line-height: 1.45;
  }

  @media (max-width: 760px) {
    .hs-slot-board {
      grid-template-columns: minmax(0, 1fr);
    }

    .hs-agent-actions :global(.ui-btn) {
      flex-basis: 100%;
    }

    .hs-confirm-actions {
      width: 100%;
    }

    .hs-confirm-actions :global(.ui-btn) {
      flex: 1 1 9rem;
    }
  }
</style>
