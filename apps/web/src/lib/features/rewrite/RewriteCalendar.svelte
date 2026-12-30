<script lang="ts">
  import type {
    RewriteEmphasis,
    RewriteRunState,
    RewriteScenario,
  } from '@hoop-rush/data-contracts';
  import { rewriteLastTenRecord } from '@hoop-rush/engine';
  import {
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
  import SeasonSimSurface from '#lib/components/basketball/SeasonSimSurface.svelte';
  import {
    buildSeasonCalendarModel,
    type SeasonSimLatestResult,
  } from '#lib/components/basketball/season-calendar.ts';
  import { seasonCalendarDateFromKey } from '#lib/season-calendar-dates.js';
  import RewriteBracket from './RewriteBracket.svelte';
  import type { RewriteProgress } from './rewrite-worker-protocol.js';
  import {
    REWRITE_EMPHASIS_OPTIONS,
    buildRewriteSchedule,
    emphasisLabel,
    findPlayer,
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
    onStop = undefined,
    stopRequested = false,
    simSpeed = null,
    onToggleSpeed = undefined,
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
    onStop?: (() => void) | undefined;
    stopRequested?: boolean;
    simSpeed?: 'normal' | 'fast' | null;
    onToggleSpeed?: (() => void) | undefined;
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
    return `${tiredStars.join(' & ')} carrying heavy legs. Consider Recovery focus or lowering tier.`;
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

  // Raw Rewrite schedule entries: the mode owns the fixture list, played
  // results, and next-game identity; the shared calendar model derives each
  // game's day/date label/month bucket from its date.
  const scheduleDrafts = $derived.by(() =>
    buildRewriteSchedule(scenario, run.runSeed)
      .games.filter((g) => g.homeTeamId === scenario.teamId || g.awayTeamId === scenario.teamId)
      .map((g) => {
        const isHome = g.homeTeamId === scenario.teamId;
        return {
          date: seasonCalendarDateFromKey(scenario.seasonKey, g.dayOffset),
          key: g.gameId,
          slot: g.slot,
          dayOffset: g.dayOffset,
          isHome,
          opponentTeamId: isHome ? g.awayTeamId : g.homeTeamId,
          playedGame: playedBySlot.get(g.slot) ?? null,
          isNextGame: fixture?.phase === 'regular' && fixture.gameId === g.gameId,
        };
      })
      .sort((a, b) => a.dayOffset - b.dayOffset || a.slot - b.slot),
  );

  let selectedEntryKey = $state<string | null>(null);
  let inspectorDismissed = $state(false);

  $effect(() => {
    if (simulating && fixture?.phase === 'regular') {
      inspectorDismissed = false;
      selectedEntryKey = null;
    }
  });

  const selectedKey = $derived(
    inspectorDismissed
      ? null
      : (selectedEntryKey ?? (fixture?.phase === 'regular' ? fixture.gameId : null)),
  );
  const previewTargetSlot = $derived.by(() => {
    if (simulating || selectedKey === null) return null;
    const entry = scheduleDrafts.find((draft) => draft.key === selectedKey);
    return entry !== undefined && entry.playedGame === null && !entry.isNextGame
      ? entry.slot
      : null;
  });

  // Map this franchise's full fixture list into the shared calendar model.
  // Dates, month buckets, results, and next-game state are derived here; the
  // calendar streams every month into one continuous schedule. Emphasis,
  // rest warnings, and the matchup inspector stay Rewrite-owned below.
  const calendarModel = $derived.by(() =>
    buildSeasonCalendarModel({
      entries: scheduleDrafts.map((entry) => {
        const opponent = teamOf(scenario, entry.opponentTeamId);
        const result = entry.playedGame ? userGameResult(entry.playedGame, scenario.teamId) : null;
        return {
          date: entry.date,
          key: entry.key,
          slot: entry.slot,
          dayOffset: entry.dayOffset,
          opponentTeamId: entry.opponentTeamId,
          playedGame: entry.playedGame,
          isNextGame: entry.isNextGame,
          opponentDisplayName: opponent.displayName,
          opponentTeam: opponent,
          seasonKey: scenario.seasonKey,
          isHome: entry.isHome,
          slotLabel: `G${entry.slot}`,
          scoreLabel: result ? `${result.userPoints}–${result.opponentPoints}` : null,
          result: result ? (result.won ? 'win' : 'loss') : null,
          isNext: entry.isNextGame,
          selected: selectedKey === entry.key,
          inPreview:
            previewTargetSlot !== null &&
            entry.playedGame === null &&
            entry.slot > run.completedRegularSlots &&
            entry.slot <= previewTargetSlot,
          justPlayed: progress?.latest?.userGameId === entry.key,
          detailLabel: `${opponent.realWins}–${opponent.realLosses} real`,
        };
      }),
      nextGameOf: (games) => games.find((game) => game.isNextGame) ?? null,
    }),
  );
  const userSchedule = $derived(calendarModel.games);
  const months = $derived(calendarModel.months);

  const nextMonthKey = $derived(calendarModel.nextGame?.monthKey ?? null);
  const nextMonth = $derived(months.find((month) => month.key === nextMonthKey) ?? null);
  const lastSlotInNextMonth = $derived(
    userSchedule.filter((entry) => entry.monthKey === nextMonthKey).at(-1)?.slot ?? 0,
  );
  const simMonthRemaining = $derived(
    nextMonthKey === null ? 0 : Math.max(0, lastSlotInNextMonth - run.completedRegularSlots),
  );

  const selectedEntry = $derived(
    selectedKey === null
      ? null
      : (calendarModel.games.find((entry) => entry.key === selectedKey) ?? null),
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

  const regularRemaining = $derived(Math.max(0, 82 - run.completedRegularSlots));
  const showBracket = $derived(run.completedRegularSlots >= 82 || run.playoffs.series.length > 0);

  function selectEntry(key: string): void {
    selectedEntryKey = key;
    inspectorDismissed = false;
  }

  const simEyebrow = $derived(
    fixture !== null
      ? 'GAME DAY'
      : run.completedRegularSlots >= 82
        ? 'POSTSEASON'
        : 'REGULAR SEASON CALENDAR',
  );
  const simTitle = $derived(
    fixture !== null
      ? fixture.userHome
        ? `${teamOf(scenario, fixture.opponentTeamId).displayName} @ ${userTeam.displayName}`
        : `${userTeam.displayName} @ ${teamOf(scenario, fixture.opponentTeamId).displayName}`
      : run.completedRegularSlots >= 82
        ? run.status === 'completed'
          ? 'SEASON COMPLETE'
          : 'PLAYOFFS ACTIVE'
        : `${userTeam.displayName} Calendar`,
  );
  const simStatusLabel = $derived(
    fixture?.phase === 'regular'
      ? `GAME ${String(fixture.slot)} OF 82`
      : `${String(run.completedRegularSlots)}/82 PLAYED`,
  );
  const simRecordLabel = $derived(
    `${String(userStanding?.wins ?? 0)}–${String(userStanding?.losses ?? 0)}`,
  );
  const simLatest: SeasonSimLatestResult | null = $derived(
    progress?.latest
      ? {
          won: progress.latest.won,
          label: progress.latest.opponentAbbreviation,
          scoreLabel: `${String(progress.latest.userPoints)}–${String(progress.latest.opponentPoints)}`,
        }
      : null,
  );
  const simMetrics = $derived.by(() => [
    { label: 'POWER', value: `#${String(overallRank)}` },
    {
      label: scenario.conference === 'east' ? 'EAST' : 'WEST',
      value: `#${String(userStanding?.seed ?? 1)}`,
    },
    { label: 'L10', value: `${String(lastTen.wins)}–${String(lastTen.losses)}` },
  ]);
  const offDayTitle = $derived(
    ({ monthKey, day }: { readonly monthKey: string; readonly day: number }): string =>
      offDayKind(`${monthKey}-${day}`) === 'practice'
        ? `${focusMeta.label} day`
        : 'Rest & recovery day',
  );
</script>

<SeasonSimSurface
  eyebrow={simEyebrow}
  title={simTitle}
  metrics={simMetrics}
  statusLabel={simStatusLabel}
  recordLabel={simRecordLabel}
  latestResult={simLatest}
  {months}
  games={calendarModel.games}
  label={`${userTeam.displayName} ${scenario.seasonKey} schedule`}
  onSelectGame={selectEntry}
  {offDayTitle}
  {simulating}
  {onStop}
  {stopRequested}
  {simSpeed}
  {onToggleSpeed}
>
  {#snippet headerLead()}
    <TeamLogo team={userTeam} seasonKey={scenario.seasonKey} size="md" eager className="rw-logo" />
  {/snippet}

  {#snippet simActions()}
    {#if fixture?.phase === 'playoff'}
      <Button tone="primary" size="sm" loading={simulating} onclick={onSimPlayoff}>
        <Play size={14} aria-hidden="true" /> Sim next game
      </Button>
      {#if onSimPlayoffSeries}
        <Button tone="secondary" size="sm" disabled={simulating} onclick={onSimPlayoffSeries}>
          <FastForward size={14} aria-hidden="true" /> Sim series
        </Button>
      {/if}
    {:else if regularRemaining > 0}
      <Button tone="primary" size="sm" loading={simulating} onclick={onSimNext}>
        <Play size={14} aria-hidden="true" /> Sim next game
      </Button>
      <Button tone="secondary" size="sm" disabled={simulating} onclick={onSimTen}>
        <FastForward size={14} aria-hidden="true" /> Sim 10
      </Button>
      {#if simMonthRemaining > 1 && nextMonth !== null}
        <Button
          tone="ghost"
          size="sm"
          disabled={simulating}
          onclick={() => onSimToSlot(lastSlotInNextMonth)}
        >
          <FastForward size={14} aria-hidden="true" /> Sim {nextMonth.shortLabel} ({simMonthRemaining}G)
        </Button>
      {/if}
      {#if regularRemaining > 10}
        <Button tone="ghost" size="sm" disabled={simulating} onclick={() => onSimToSlot(82)}>
          <FastForward size={14} aria-hidden="true" /> Sim remaining
        </Button>
      {/if}
    {:else if run.status === 'active'}
      <Button tone="primary" size="sm" loading={simulating} onclick={onSimPlayoff}>
        <Trophy size={14} aria-hidden="true" /> Advance postseason
      </Button>
    {/if}
  {/snippet}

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

  {#snippet aboveCalendar()}
    <!-- Inline Postseason Bracket above the regular-season calendar when in Playoffs -->
    {#if showBracket}
      <section aria-label="Playoff bracket">
        <RewriteBracket
          {scenario}
          series={run.playoffs.series}
          championTeamId={run.playoffs.championTeamId}
        />
      </section>
    {/if}
  {/snippet}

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
              class="font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-lime)]"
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
                class="mt-0.5 mb-0 flex items-baseline gap-1.5 data-[won=false]:[&>b]:text-[#f87171] data-[won=true]:[&>b]:text-[#4ade80] [&>b]:font-mono [&>b]:text-[0.6875rem] [&>b]:font-extrabold [&>strong]:font-display [&>strong]:text-[1.3rem] [&>strong]:font-extrabold"
                data-won={selectedResult.won ? 'true' : 'false'}
              >
                <b>{selectedResult.won ? 'WIN' : 'LOSS'}</b>
                <strong>{selectedResult.userPoints}–{selectedResult.opponentPoints}</strong>
              </p>
            {:else}
              <p
                class="mt-0.5 mb-0 font-mono text-[0.6875rem] text-[var(--rw-muted)] [&>span]:font-bold [&>span]:text-[var(--rw-real)]"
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
              <Play size={14} aria-hidden="true" /> Sim next game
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
            class="grid h-11 w-11 cursor-pointer place-items-center rounded-[0.18rem] border border-[var(--rw-line)] bg-transparent text-[var(--rw-muted)] hover:border-[var(--rw-line-strong)] hover:text-white"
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
            class="font-mono text-[0.6875rem] font-extrabold tracking-[0.09em] text-[var(--rw-dim)]"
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
                class="inline-flex min-h-11 cursor-pointer items-center rounded-[0.14rem] border-0 bg-transparent px-3 font-display text-[0.76rem] font-extrabold tracking-[0.04em] text-[var(--rw-muted)] uppercase hover:bg-white/[0.08] hover:text-white data-[active=true]:bg-[#d4f536] data-[active=true]:text-[#0b0d10]"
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
              class="ml-auto inline-flex min-h-11 cursor-pointer items-center border-0 bg-transparent px-1 font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-lime)] uppercase underline"
              onclick={() => onSetEmphasis(null)}
            >
              Reset ({emphasisLabel(run.coaching.defaultEmphasis)})
            </button>
          {/if}
        </div>
        {#if restWarning !== null}
          <p
            class="m-0 flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold text-[#fcd34d]"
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
            class="flex flex-wrap gap-1 [&>span]:inline-flex [&>span]:items-baseline [&>span]:gap-1 [&>span]:rounded-[0.16rem] [&>span]:border [&>span]:border-[var(--rw-line-soft)] [&>span]:bg-[#101116] [&>span]:px-1.5 [&>span]:py-0.5 [&>span]:font-mono [&>span]:text-[0.6875rem] [&_em]:text-[var(--rw-dim)] [&_em]:not-italic [&_b]:text-white [&_i]:text-[var(--rw-muted)] [&_i]:not-italic"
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

  {#snippet footer()}
    <!-- Bottom 2K Status + Key Strip -->
    <div
      class="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 rounded-[0.2rem] border border-[var(--rw-line)] bg-[#0a0b0f] px-3 py-2"
    >
      <div
        class="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[0.6875rem] font-bold text-[var(--rw-muted)] [&>span>b]:text-white"
      >
        <span>Record: <b>{userStanding?.wins ?? 0}–{userStanding?.losses ?? 0}</b></span>
        <span>Fit: <b>{Math.round(run.identityFit)}%</b></span>
        <span>Mastery: <b>{Math.round(run.playbookMastery)}%</b></span>
        <span>Health: <b style="color:#4ade80">{rosterHealthyPct}%</b></span>
        <span>Focus: <b>{focusMeta.label}</b></span>
      </div>
      <div class="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
        <span
          class="inline-flex items-center gap-1 font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-muted)] [&>i]:inline-block [&>i]:h-2.5 [&>i]:w-2.5 [&>i]:rounded-[0.08rem]"
        >
          <i style="background:#8c1631"></i> AWAY
        </span>
        <span
          class="inline-flex items-center gap-1 font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-muted)] [&>i]:inline-block [&>i]:h-2.5 [&>i]:w-2.5 [&>i]:rounded-[0.08rem]"
        >
          <i style="background:#0d4b8c"></i> HOME
        </span>
        <span
          class="inline-flex items-center gap-1 font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-muted)] [&>i]:inline-block [&>i]:h-2.5 [&>i]:w-2.5 [&>i]:rounded-[0.08rem]"
        >
          <i style="background:transparent;border:2px solid #d4f536"></i> NEXT
        </span>
        <span
          class="inline-flex items-center gap-1 font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-muted)] [&>i]:inline-block [&>i]:h-2.5 [&>i]:w-2.5 [&>i]:rounded-[0.08rem]"
        >
          <i style="background:#22c55e"></i> W
        </span>
        <span
          class="inline-flex items-center gap-1 font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-muted)] [&>i]:inline-block [&>i]:h-2.5 [&>i]:w-2.5 [&>i]:rounded-[0.08rem]"
        >
          <i style="background:#ef4444"></i> L
        </span>
      </div>
    </div>
  {/snippet}
</SeasonSimSurface>
