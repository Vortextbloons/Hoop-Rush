<script lang="ts">
  import type {
    RewriteEmphasis,
    RewriteRunState,
    RewriteScenario,
  } from '@hoop-rush/data-contracts';
  import { rewriteLastTenRecord } from '@hoop-rush/engine';
  import {
    CalendarDays,
    ClipboardList,
    Dumbbell,
    FastForward,
    Film,
    Gauge,
    HeartPulse,
    Play,
    ShieldAlert,
    Trophy,
    X,
  } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import SeasonCalendar from '#lib/components/basketball/SeasonCalendar.svelte';
  import {
    buildSeasonMonthCells,
    type SeasonCalendarGame,
  } from '#lib/components/basketball/season-calendar.ts';
  import RewriteBracket from './RewriteBracket.svelte';
  import type { RewriteProgress } from './rewrite-worker-protocol.js';
  import {
    REWRITE_EMPHASIS_OPTIONS,
    buildRewriteSchedule,
    emphasisLabel,
    findPlayer,
    formatRewriteMonthYear,
    formatRewriteShortDate,
    rewriteCalendarDate,
    rewriteMonthKey,
    rewriteNextUserFixture,
    rewriteStandings,
    teamOf,
    topPerformers,
    userGameResult,
    userTeamOf,
  } from './rewrite-presentation.js';

  let {
    scenario,
    run,
    simulating,
    progress = null,
    onSimNext,
    onSimTen,
    onSimToSlot,
    onSimPlayoff,
    onSimPlayoffSeries = undefined,
    onSetEmphasis,
    onGoCoaching,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    simulating: boolean;
    progress?: RewriteProgress | null;
    onSimNext: () => void;
    onSimTen: () => void;
    onSimToSlot: (targetSlot: number) => void;
    onSimPlayoff: () => void;
    onSimPlayoffSeries?: () => void;
    onSetEmphasis: (emphasis: RewriteEmphasis | null) => void;
    onGoCoaching: () => void;
  } = $props();

  const userTeam = $derived(userTeamOf(scenario));
  const fixture = $derived(rewriteNextUserFixture(run, scenario));
  const standings = $derived(rewriteStandings(run, scenario));
  const lastTen = $derived(rewriteLastTenRecord(run, scenario));
  const userStanding = $derived(
    [...standings.east, ...standings.west].find((row) => row.teamId === scenario.teamId) ?? null,
  );
  const overallRank = $derived.by(() => {
    const all = [...standings.east, ...standings.west].sort(
      (a, b) => b.wins - a.wins || a.losses - b.losses,
    );
    const idx = all.findIndex((row) => row.teamId === scenario.teamId);
    return idx >= 0 ? idx + 1 : 1;
  });

  const userHealth = $derived(run.health[scenario.teamId]);
  const rosterHealthyPct = $derived.by(() => {
    const players = Object.values(userHealth?.players ?? {});
    if (players.length === 0) return 100;
    const healthy = players.filter((p) => p.injuryGamesRemaining === 0).length;
    return Math.round((healthy / players.length) * 100);
  });

  const overrideActive = $derived(
    fixture !== null &&
      run.emphasisOverride !== null &&
      run.emphasisOverride.gameId === fixture.gameId,
  );
  const effectiveEmphasis = $derived<RewriteEmphasis>(
    overrideActive && run.emphasisOverride !== null
      ? run.emphasisOverride.emphasis
      : run.coaching.defaultEmphasis,
  );

  const restWarning = $derived.by(() => {
    if (fixture === null || fixture.phase !== 'regular' || userHealth === undefined) return null;
    const tiredStars = Object.entries(userHealth.players)
      .filter(
        ([playerId, health]) => run.coaching.tiers[playerId] === 'star' && health.fatigue >= 70,
      )
      .map(
        ([playerId]) =>
          userTeam.roster.find((player) => player.playerId === playerId)?.displayName ?? playerId,
      );
    if (tiredStars.length === 0) return null;
    return `${tiredStars.join(' & ')} carrying heavy legs — consider Recovery focus or lowering tier.`;
  });

  const focusMeta = $derived(
    {
      shooting: { label: 'SHOOTAROUND', kind: 'practice' },
      conditioning: { label: 'CONDITIONING', kind: 'conditioning' },
      film: { label: 'FILM SESSION', kind: 'film' },
      recovery: { label: 'RECOVERY', kind: 'recovery' },
    }[run.coaching.trainingFocus] ?? { label: 'RECOVERY', kind: 'recovery' },
  );

  function offDayKind(key: string): 'practice' | 'rest' {
    let hash = 0;
    for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) | 0;
    if (run.coaching.trainingFocus === 'recovery') return 'rest';
    return Math.abs(hash) % 2 === 0 ? 'practice' : 'rest';
  }

  const playedBySlot = $derived.by(
    () =>
      new Map(
        run.games
          .filter(
            (game) =>
              game.phase === 'regular' &&
              (game.homeTeamId === scenario.teamId || game.awayTeamId === scenario.teamId),
          )
          .map((game) => [game.slot, game] as const),
      ),
  );

  const userSchedule = $derived.by(() =>
    buildRewriteSchedule(scenario, run.runSeed)
      .games.filter((g) => g.homeTeamId === scenario.teamId || g.awayTeamId === scenario.teamId)
      .map((g) => {
        const isHome = g.homeTeamId === scenario.teamId;
        return {
          key: g.gameId,
          slot: g.slot,
          dayOffset: g.dayOffset,
          dayOfMonth: rewriteCalendarDate(scenario.seasonKey, g.dayOffset).getUTCDate(),
          monthKey: rewriteMonthKey(scenario.seasonKey, g.dayOffset),
          dateLabel: formatRewriteShortDate(scenario.seasonKey, g.dayOffset),
          isHome,
          opponentTeamId: isHome ? g.awayTeamId : g.homeTeamId,
          playedGame: playedBySlot.get(g.slot) ?? null,
          isNextGame: fixture?.phase === 'regular' && fixture.gameId === g.gameId,
        };
      })
      .sort((a, b) => a.dayOffset - b.dayOffset || a.slot - b.slot),
  );

  const months = $derived.by(() => {
    const seen = new Map<
      string,
      {
        key: string;
        label: string;
        shortLabel: string;
        count: number;
        wins: number;
        losses: number;
      }
    >();
    for (const entry of userSchedule) {
      let bucket = seen.get(entry.monthKey);
      if (!bucket) {
        const label = formatRewriteMonthYear(scenario.seasonKey, entry.dayOffset);
        bucket = {
          key: entry.monthKey,
          label,
          shortLabel: label.split(' ')[0]?.slice(0, 3) ?? label,
          count: 0,
          wins: 0,
          losses: 0,
        };
        seen.set(entry.monthKey, bucket);
      }
      bucket.count += 1;
      if (entry.playedGame) {
        const result = userGameResult(entry.playedGame, scenario.teamId);
        if (result?.won) bucket.wins += 1;
        else bucket.losses += 1;
      }
    }
    return [...seen.values()].map((month) => ({
      key: month.key,
      label: month.label,
      shortLabel: month.shortLabel,
      meta: month.wins + month.losses > 0 ? `${month.wins}–${month.losses}` : `${month.count}G`,
    }));
  });

  const defaultMonthKey = $derived.by(() => {
    if (fixture?.phase === 'regular') {
      return rewriteMonthKey(scenario.seasonKey, fixture.dayOffset);
    }
    return months.at(-1)?.key ?? '';
  });

  let chosenMonthKey = $state<string | null>(null);
  let selectedEntryKey = $state<string | null>(null);
  let inspectorDismissed = $state(false);

  $effect(() => {
    if (simulating && fixture?.phase === 'regular') {
      chosenMonthKey = rewriteMonthKey(scenario.seasonKey, fixture.dayOffset);
      inspectorDismissed = false;
      selectedEntryKey = null;
    }
  });

  const activeMonthKey = $derived(
    chosenMonthKey !== null && months.some((m) => m.key === chosenMonthKey)
      ? chosenMonthKey
      : defaultMonthKey,
  );
  const activeMonth = $derived(months.find((m) => m.key === activeMonthKey) ?? months[0] ?? null);

  const lastSlotInActiveMonth = $derived.by(() => {
    const games = userSchedule.filter((entry) => entry.monthKey === activeMonthKey);
    return games.at(-1)?.slot ?? 0;
  });
  const simMonthRemaining = $derived(
    Math.max(0, lastSlotInActiveMonth - run.completedRegularSlots),
  );

  const selectedEntry = $derived(
    inspectorDismissed
      ? null
      : selectedEntryKey === null
        ? (userSchedule.find((entry) => entry.isNextGame) ?? null)
        : (userSchedule.find((entry) => entry.key === selectedEntryKey) ?? null),
  );
  const previewTargetSlot = $derived(
    !simulating &&
      selectedEntry !== null &&
      selectedEntry.playedGame === null &&
      !selectedEntry.isNextGame
      ? selectedEntry.slot
      : null,
  );
  const selectedOpponent = $derived(
    selectedEntry === null ? null : teamOf(scenario, selectedEntry.opponentTeamId),
  );
  const selectedResult = $derived(
    selectedEntry?.playedGame ? userGameResult(selectedEntry.playedGame, scenario.teamId) : null,
  );
  const selectedStars = $derived(
    selectedEntry?.playedGame
      ? topPerformers(selectedEntry.playedGame, scenario.teamId, scenario, 3)
      : [],
  );

  // Map this franchise's fixtures into the shared calendar's neutral view model.
  // Dates, results, and next-game state are derived here; presentation is shared.
  const activeCalendarGames = $derived.by((): SeasonCalendarGame[] =>
    userSchedule
      .filter((entry) => entry.monthKey === activeMonthKey)
      .map((entry) => {
        const opponent = teamOf(scenario, entry.opponentTeamId);
        const result = entry.playedGame ? userGameResult(entry.playedGame, scenario.teamId) : null;
        return {
          key: entry.key,
          day: entry.dayOfMonth,
          dateLabel: entry.dateLabel,
          opponentDisplayName: opponent.displayName,
          opponentTeam: opponent,
          seasonKey: scenario.seasonKey,
          isHome: entry.isHome,
          slotLabel: `G${entry.slot}`,
          scoreLabel: result ? `${result.userPoints}–${result.opponentPoints}` : null,
          result: result ? (result.won ? 'win' : 'loss') : null,
          isNext: entry.isNextGame,
          selected: selectedEntry?.key === entry.key,
          inPreview:
            previewTargetSlot !== null &&
            entry.playedGame === null &&
            entry.slot > run.completedRegularSlots &&
            entry.slot <= previewTargetSlot,
          justPlayed: progress?.latest?.userGameId === entry.key,
          detailLabel: `${opponent.realWins}–${opponent.realLosses} real`,
        };
      }),
  );

  const calendarCells = $derived.by(() =>
    activeMonth === null
      ? []
      : buildSeasonMonthCells({
          monthKey: activeMonth.key,
          shortLabel: activeMonth.shortLabel,
          games: activeCalendarGames,
          offDayTitle: ({ day }) =>
            offDayKind(`${activeMonth.key}-${day}`) === 'practice'
              ? `${focusMeta.label} day`
              : 'Rest & recovery day',
        }),
  );

  const regularRemaining = $derived(Math.max(0, 82 - run.completedRegularSlots));
  const showBracket = $derived(run.completedRegularSlots >= 82 || run.playoffs.series.length > 0);

  function selectEntry(key: string): void {
    selectedEntryKey = key;
    inspectorDismissed = false;
  }
</script>

<div class="grid gap-2.5 text-[var(--rw-ink)]">
  <!-- Unified NBA 2K Game-Day Command Strip -->
  <header
    class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-3.5 py-3"
  >
    <div class="grid min-w-0 gap-1">
      <p
        class="m-0 inline-flex items-center gap-1.5 font-display text-[1.08rem] leading-[1.05] font-extrabold tracking-[0.04em] text-[var(--rw-ink)] uppercase"
      >
        <CalendarDays size={14} aria-hidden="true" />
        <span>
          {#if fixture !== null}
            GAME DAY · {fixture.userHome
              ? `${teamOf(scenario, fixture.opponentTeamId).displayName} @ ${userTeam.displayName}`
              : `${userTeam.displayName} @ ${teamOf(scenario, fixture.opponentTeamId).displayName}`}
          {:else if run.completedRegularSlots >= 82}
            POSTSEASON · {run.status === 'completed' ? 'SEASON COMPLETE' : 'PLAYOFFS ACTIVE'}
          {:else}
            REGULAR SEASON CALENDAR
          {/if}
        </span>
      </p>
      <div
        class="flex flex-wrap gap-x-3.5 gap-y-1 font-mono text-[0.58rem] font-bold tracking-[0.06em] text-[var(--rw-muted)] [&_strong]:text-white"
      >
        <span>POWER: <strong>#{overallRank}</strong></span>
        <span>
          {scenario.conference === 'east' ? 'EAST' : 'WEST'}:
          <strong>#{userStanding?.seed ?? 1}</strong>
        </span>
        <span>L10: <strong>{lastTen.wins}–{lastTen.losses}</strong></span>
        <span>
          {fixture?.phase === 'regular'
            ? `GAME ${fixture.slot}/82`
            : `${run.completedRegularSlots}/82 PLAYED`}
        </span>
      </div>
    </div>

    <div class="flex flex-wrap gap-1.5">
      {#if fixture?.phase === 'playoff'}
        <Button tone="primary" size="sm" loading={simulating} onclick={onSimPlayoff}>
          <Trophy size={14} aria-hidden="true" /> Sim Playoff Game
        </Button>
        {#if onSimPlayoffSeries}
          <Button tone="secondary" size="sm" disabled={simulating} onclick={onSimPlayoffSeries}>
            <FastForward size={14} aria-hidden="true" /> Sim Series
          </Button>
        {/if}
      {:else if regularRemaining > 0}
        <Button tone="primary" size="sm" loading={simulating} onclick={onSimNext}>
          <Play size={14} aria-hidden="true" /> Sim Next
        </Button>
        <Button tone="secondary" size="sm" disabled={simulating} onclick={onSimTen}>
          <FastForward size={14} aria-hidden="true" /> Sim 10
        </Button>
        {#if simMonthRemaining > 1}
          <Button
            tone="ghost"
            size="sm"
            disabled={simulating}
            onclick={() => onSimToSlot(lastSlotInActiveMonth)}
          >
            Sim {activeMonth?.shortLabel ?? 'Mo'} ({simMonthRemaining}G)
          </Button>
        {/if}
      {:else if run.status === 'active'}
        <Button tone="primary" size="sm" loading={simulating} onclick={onSimPlayoff}>
          <Trophy size={14} aria-hidden="true" /> Advance Postseason
        </Button>
      {/if}
    </div>
  </header>

  <!-- Shared month calendar: tabs + trimmed month grid (training-day icons stay mode-owned) -->
  <SeasonCalendar
    {months}
    {activeMonthKey}
    onMonthSelect={(key) => (chosenMonthKey = key)}
    label={`${activeMonth?.label ?? 'Season'} schedule`}
    cells={calendarCells}
    onSelectGame={selectEntry}
  >
    {#snippet offDay(cell)}
      {@const kind = offDayKind(cell.key)}
      <div
        class="grid h-9.5 w-9.5 place-items-center rounded-[0.22rem] bg-white/[0.055] text-white/35 data-[kind=practice]:border data-[kind=practice]:border-white/[0.12] data-[kind=practice]:bg-white/[0.09] data-[kind=practice]:text-white/65"
        data-kind={kind}
      >
        {#if kind === 'practice'}
          {#if focusMeta.kind === 'film'}
            <Film size={22} strokeWidth={1.6} />
          {:else if focusMeta.kind === 'conditioning'}
            <Dumbbell size={22} strokeWidth={1.6} />
          {:else}
            <ClipboardList size={22} strokeWidth={1.6} />
          {/if}
        {:else}
          <HeartPulse size={22} strokeWidth={1.5} />
        {/if}
      </div>
    {/snippet}
  </SeasonCalendar>

  <!-- Optional Inline Postseason Bracket Banner when in Playoffs -->
  {#if showBracket}
    <section aria-label="Playoff bracket">
      <RewriteBracket
        {scenario}
        series={run.playoffs.series}
        championTeamId={run.playoffs.championTeamId}
      />
    </section>
  {/if}

  <!-- Focused Inline Matchup / Emphasis / Box-Score Strip -->
  {#if selectedEntry !== null && selectedOpponent !== null}
    <section
      class="grid gap-2.5 rounded-[0.24rem] border border-[rgb(212_245_54/0.36)] bg-[linear-gradient(135deg,#1b1d26_0%,#121319_100%)] px-3.5 py-3"
      aria-label="Selected matchup"
    >
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
        <div class="flex min-w-0 items-center gap-2.5">
          <TeamLogo team={userTeam} seasonKey={scenario.seasonKey} size="md" />
          <div class="grid min-w-0 leading-[1.08]">
            <span
              class="font-mono text-[0.54rem] font-extrabold tracking-[0.08em] text-[var(--rw-lime)]"
            >
              {selectedEntry.dateLabel} · GAME {selectedEntry.slot} OF 82 · {selectedEntry.isHome
                ? 'HOME'
                : 'AWAY'}
            </span>
            <h3
              class="mt-0.5 mb-0 font-display text-[clamp(1.25rem,2.8vw,1.65rem)] leading-none font-extrabold uppercase"
            >
              {selectedEntry.isHome ? 'VS' : '@'}
              {selectedOpponent.displayName}
            </h3>
            {#if selectedResult !== null}
              <p
                class="mt-0.5 mb-0 flex items-baseline gap-1.5 data-[won=false]:[&>b]:text-[#f87171] data-[won=true]:[&>b]:text-[#4ade80] [&>b]:font-mono [&>b]:text-[0.56rem] [&>b]:font-extrabold [&>strong]:font-display [&>strong]:text-[1.3rem] [&>strong]:font-extrabold"
                data-won={selectedResult.won ? 'true' : 'false'}
              >
                <b>{selectedResult.won ? 'WIN' : 'LOSS'}</b>
                <strong>{selectedResult.userPoints}–{selectedResult.opponentPoints}</strong>
              </p>
            {:else}
              <p
                class="mt-0.5 mb-0 font-mono text-[0.58rem] text-[var(--rw-muted)] [&>span]:font-bold [&>span]:text-[var(--rw-real)]"
              >
                Real {scenario.seasonKey}:
                <span>{selectedOpponent.realWins}–{selectedOpponent.realLosses}</span>
              </p>
            {/if}
          </div>
          <TeamLogo team={selectedOpponent} seasonKey={scenario.seasonKey} size="md" />
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          {#if selectedEntry.isNextGame}
            <Button tone="primary" size="sm" loading={simulating} onclick={onSimNext}>
              <Play size={14} aria-hidden="true" /> Tip Off
            </Button>
            <Button tone="ghost" size="sm" onclick={onGoCoaching}>
              <Gauge size={13} aria-hidden="true" /> Coaching
            </Button>
          {:else if selectedEntry.playedGame === null && selectedEntry.slot > run.completedRegularSlots}
            {#if selectedEntry.slot - 1 > run.completedRegularSlots}
              <Button
                tone="primary"
                size="sm"
                disabled={simulating}
                onclick={() => onSimToSlot(selectedEntry.slot - 1)}
              >
                <FastForward size={14} aria-hidden="true" /> Sim to {selectedEntry.dateLabel}
              </Button>
            {/if}
            <Button
              tone="secondary"
              size="sm"
              disabled={simulating}
              onclick={() => onSimToSlot(selectedEntry.slot)}
            >
              Sim Through G{selectedEntry.slot}
            </Button>
          {/if}
          <button
            type="button"
            class="grid h-[1.9rem] w-[1.9rem] cursor-pointer place-items-center rounded-[0.18rem] border border-[var(--rw-line)] bg-transparent text-[var(--rw-muted)] hover:border-[var(--rw-line-strong)] hover:text-white"
            aria-label="Hide matchup bar"
            onclick={() => (inspectorDismissed = true)}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      <!-- Compact Point of Emphasis only for Next Game -->
      {#if selectedEntry.isNextGame}
        <div
          class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-[var(--rw-line-soft)] pt-2"
        >
          <span
            class="font-mono text-[0.54rem] font-extrabold tracking-[0.09em] text-[var(--rw-dim)]"
          >
            EMPHASIS
          </span>
          <div
            class="flex flex-wrap gap-0.5 rounded-[0.2rem] border border-[var(--rw-line)] bg-[#0d0e13] p-0.5"
            role="group"
            aria-label="Game emphasis"
          >
            {#each REWRITE_EMPHASIS_OPTIONS as option (option.value)}
              {@const active = effectiveEmphasis === option.value}
              {@const isDefault = option.value === run.coaching.defaultEmphasis}
              <button
                type="button"
                class="cursor-pointer rounded-[0.14rem] border-0 bg-transparent px-2 py-1 font-display text-[0.76rem] font-extrabold tracking-[0.04em] text-[var(--rw-muted)] uppercase hover:bg-white/[0.08] hover:text-white data-[active=true]:bg-[#d4f536] data-[active=true]:text-[#0b0d10]"
                data-active={active ? 'true' : undefined}
                onclick={() => onSetEmphasis(isDefault && overrideActive ? null : option.value)}
              >
                {option.label}
              </button>
            {/each}
          </div>
          {#if overrideActive}
            <button
              type="button"
              class="ml-auto cursor-pointer border-0 bg-transparent p-0 font-mono text-[0.54rem] font-extrabold tracking-[0.08em] text-[var(--rw-lime)] uppercase underline"
              onclick={() => onSetEmphasis(null)}
            >
              Reset ({emphasisLabel(run.coaching.defaultEmphasis)})
            </button>
          {/if}
        </div>
        {#if restWarning !== null}
          <p
            class="m-0 flex items-center gap-1.5 font-mono text-[0.58rem] font-bold text-[#fcd34d]"
          >
            <ShieldAlert size={13} aria-hidden="true" />
            {restWarning}
          </p>
        {/if}
      {/if}

      <!-- Compact Linescore + Top Performers for Played Games -->
      {#if selectedEntry.playedGame !== null && selectedResult !== null}
        {@const g = selectedEntry.playedGame}
        {@const uQ = g.homeTeamId === scenario.teamId ? g.home.quarters : g.away.quarters}
        {@const oQ = g.homeTeamId === scenario.teamId ? g.away.quarters : g.home.quarters}
        <div
          class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[var(--rw-line-soft)] pt-2"
        >
          <div
            class="flex flex-wrap gap-1 [&>span]:inline-flex [&>span]:items-baseline [&>span]:gap-1 [&>span]:rounded-[0.16rem] [&>span]:border [&>span]:border-[var(--rw-line-soft)] [&>span]:bg-[#101116] [&>span]:px-1.5 [&>span]:py-0.5 [&>span]:font-mono [&>span]:text-[0.58rem] [&_em]:text-[var(--rw-dim)] [&_em]:not-italic [&_b]:text-white [&_i]:text-[var(--rw-muted)] [&_i]:not-italic"
          >
            {#each uQ as pts, i (i)}
              <span>
                <em>{i < 4 ? `Q${i + 1}` : `OT${i - 3}`}</em>
                <b>{pts}</b>
                <i>{oQ[i] ?? 0}</i>
              </span>
            {/each}
          </div>
          {#if selectedStars.length > 0}
            <div class="flex flex-wrap gap-x-3.5 gap-y-1.5">
              {#each selectedStars as star (star.playerId)}
                {@const face = findPlayer(scenario, star.playerId)?.player ?? null}
                <div
                  class="inline-flex items-center gap-1.5 text-[0.72rem] text-[var(--rw-muted)] [&_strong]:text-white"
                >
                  {#if face}
                    <PlayerFace player={face} size="xs" ring="soft" legacyMask />
                  {/if}
                  <span><strong>{star.displayName}</strong> {star.line}</span>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
    </section>
  {/if}

  <!-- Bottom 2K Status + Key Strip -->
  <div
    class="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 rounded-[0.2rem] border border-[var(--rw-line)] bg-[#0a0b0f] px-3 py-2"
  >
    <div
      class="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[0.6rem] font-bold text-[var(--rw-muted)] [&>span>b]:text-white"
    >
      <span>Record: <b>{userStanding?.wins ?? 0}–{userStanding?.losses ?? 0}</b></span>
      <span>Fit: <b>{Math.round(run.identityFit)}%</b></span>
      <span>Mastery: <b>{Math.round(run.playbookMastery)}%</b></span>
      <span>Health: <b style="color:#4ade80">{rosterHealthyPct}%</b></span>
      <span>Focus: <b>{focusMeta.label}</b></span>
    </div>
    <div class="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
      <span
        class="inline-flex items-center gap-1 font-mono text-[0.56rem] font-extrabold tracking-[0.08em] text-[var(--rw-muted)] [&>i]:inline-block [&>i]:h-2.5 [&>i]:w-2.5 [&>i]:rounded-[0.08rem]"
      >
        <i style="background:#7f0d2b"></i> AWAY
      </span>
      <span
        class="inline-flex items-center gap-1 font-mono text-[0.56rem] font-extrabold tracking-[0.08em] text-[var(--rw-muted)] [&>i]:inline-block [&>i]:h-2.5 [&>i]:w-2.5 [&>i]:rounded-[0.08rem]"
      >
        <i style="background:#0a4482"></i> HOME
      </span>
      <span
        class="inline-flex items-center gap-1 font-mono text-[0.56rem] font-extrabold tracking-[0.08em] text-[var(--rw-muted)] [&>i]:inline-block [&>i]:h-2.5 [&>i]:w-2.5 [&>i]:rounded-[0.08rem]"
      >
        <i style="background:transparent;border:2px solid #d4f536"></i> NEXT
      </span>
      <span
        class="inline-flex items-center gap-1 font-mono text-[0.56rem] font-extrabold tracking-[0.08em] text-[var(--rw-muted)] [&>i]:inline-block [&>i]:h-2.5 [&>i]:w-2.5 [&>i]:rounded-[0.08rem]"
      >
        <i style="background:#22c55e"></i> W
      </span>
      <span
        class="inline-flex items-center gap-1 font-mono text-[0.56rem] font-extrabold tracking-[0.08em] text-[var(--rw-muted)] [&>i]:inline-block [&>i]:h-2.5 [&>i]:w-2.5 [&>i]:rounded-[0.08rem]"
      >
        <i style="background:#ef4444"></i> L
      </span>
    </div>
  </div>
</div>
