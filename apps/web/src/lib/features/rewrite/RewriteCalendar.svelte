<script lang="ts">
  import type {
    RewriteEmphasis,
    RewriteGameResult,
    RewriteRunState,
    RewriteScenario,
  } from '@hoop-rush/data-contracts';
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
  import RewriteBracket from './RewriteBracket.svelte';
  import RewritePlayerFace from './RewritePlayerFace.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
  import type { RewriteProgress } from './rewrite-worker-protocol.js';
  import {
    REWRITE_EMPHASIS_OPTIONS,
    buildRewriteSchedule,
    emphasisLabel,
    findPlayer,
    formatRewriteMonthYear,
    formatRewriteShortDate,
    lastTenRecord,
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
  const lastTen = $derived(lastTenRecord(run, scenario));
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

  const focusMeta = $derived.by(() => {
    switch (run.coaching.trainingFocus) {
      case 'shooting':
        return { label: 'SHOOTAROUND', kind: 'practice' as const };
      case 'conditioning':
        return { label: 'CONDITIONING', kind: 'conditioning' as const };
      case 'film':
        return { label: 'FILM SESSION', kind: 'film' as const };
      default:
        return { label: 'RECOVERY', kind: 'recovery' as const };
    }
  });

  function offDayKind(key: string): 'practice' | 'rest' {
    let hash = 0;
    for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) | 0;
    if (run.coaching.trainingFocus === 'recovery') return 'rest';
    return Math.abs(hash) % 2 === 0 ? 'practice' : 'rest';
  }

  interface CalendarEntry {
    readonly key: string;
    readonly slot: number;
    readonly dayOffset: number;
    readonly monthKey: string;
    readonly dateLabel: string;
    readonly isHome: boolean;
    readonly opponentTeamId: string;
    readonly playedGame: RewriteGameResult | null;
    readonly isNextGame: boolean;
  }

  const playedBySlot = $derived.by(() => {
    const map = new Map<number, RewriteGameResult>();
    for (const game of run.games) {
      if (game.phase !== 'regular') continue;
      if (game.homeTeamId === scenario.teamId || game.awayTeamId === scenario.teamId) {
        map.set(game.slot, game);
      }
    }
    return map;
  });

  const userSchedule = $derived.by((): CalendarEntry[] => {
    const schedule = buildRewriteSchedule(scenario, run.runSeed);
    const entries: CalendarEntry[] = [];
    for (const g of schedule.games) {
      if (g.homeTeamId !== scenario.teamId && g.awayTeamId !== scenario.teamId) continue;
      const isHome = g.homeTeamId === scenario.teamId;
      const opponentTeamId = isHome ? g.awayTeamId : g.homeTeamId;
      const playedGame = playedBySlot.get(g.slot) ?? null;
      const isNextGame = fixture?.phase === 'regular' && fixture.gameId === g.gameId;
      entries.push({
        key: g.gameId,
        slot: g.slot,
        dayOffset: g.dayOffset,
        monthKey: rewriteMonthKey(scenario.seasonKey, g.dayOffset),
        dateLabel: formatRewriteShortDate(scenario.seasonKey, g.dayOffset),
        isHome,
        opponentTeamId,
        playedGame,
        isNextGame,
      });
    }
    return entries.sort((a, b) => a.dayOffset - b.dayOffset || a.slot - b.slot);
  });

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
    return [...seen.values()];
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
  const latestSimGameId = $derived(progress?.latest?.userGameId ?? null);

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

  interface DayCell {
    readonly kind: 'empty' | 'off' | 'game';
    readonly key: string;
    readonly dayLabel: string;
    readonly entry: CalendarEntry | null;
  }

  // Trimmed 7-column calendar grid (opens directly onto game weeks, like NBA 2K!)
  const monthGrid = $derived.by((): DayCell[] => {
    if (!activeMonth) return [];
    const [yearStr = '2024', monthStr = '10'] = activeMonth.key.split('-');
    const year = Number.parseInt(yearStr, 10);
    const monthIndex = Number.parseInt(monthStr, 10) - 1;
    const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1));
    const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    const startWeekday = firstOfMonth.getUTCDay();

    const byDay = new Map<number, CalendarEntry>();
    for (const entry of userSchedule) {
      if (entry.monthKey !== activeMonth.key) continue;
      const d = rewriteCalendarDate(scenario.seasonKey, entry.dayOffset).getUTCDate();
      byDay.set(d, entry);
    }

    const cells: DayCell[] = [];
    for (let i = 0; i < startWeekday; i += 1) {
      cells.push({ kind: 'empty', key: `pad-${i}`, dayLabel: '', entry: null });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const entry = byDay.get(day) ?? null;
      cells.push({
        kind: entry ? 'game' : 'off',
        key: `${activeMonth.key}-${day}`,
        dayLabel: `${activeMonth.shortLabel} ${day}`,
        entry,
      });
    }
    const trailing = (7 - (cells.length % 7)) % 7;
    for (let i = 0; i < trailing; i += 1) {
      cells.push({ kind: 'empty', key: `trail-${i}`, dayLabel: '', entry: null });
    }
    let firstGameWeek = 0;
    let lastGameWeek = Math.max(0, Math.floor((cells.length - 1) / 7));
    const firstGameIdx = cells.findIndex((c) => c.kind === 'game');
    if (firstGameIdx >= 0) firstGameWeek = Math.floor(firstGameIdx / 7);
    for (let i = cells.length - 1; i >= 0; i -= 1) {
      if (cells[i]?.kind === 'game') {
        lastGameWeek = Math.floor(i / 7);
        break;
      }
    }
    return cells.slice(firstGameWeek * 7, (lastGameWeek + 1) * 7);
  });

  const activeMonthGames = $derived(
    userSchedule.filter((entry) => entry.monthKey === activeMonthKey),
  );
  const regularRemaining = $derived(Math.max(0, 82 - run.completedRegularSlots));
  const showBracket = $derived(run.completedRegularSlots >= 82 || run.playoffs.series.length > 0);
  const weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

  function selectEntry(key: string): void {
    selectedEntryKey = key;
    inspectorDismissed = false;
  }
</script>

<div class="rw-calendar">
  <!-- Unified NBA 2K Game-Day Command Strip -->
  <header class="rw-cal-banner">
    <div class="rw-cal-banner-left">
      <p class="rw-cal-kicker">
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
      <div class="rw-cal-banner-ranks">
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

    <div class="rw-cal-banner-actions">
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

  <!-- Month Tabs -->
  <div class="rw-cal-months" role="tablist" aria-label="Schedule months">
    {#each months as month (month.key)}
      {@const active = month.key === activeMonthKey}
      <button
        type="button"
        role="tab"
        aria-selected={active}
        class="rw-cal-month-btn"
        data-active={active ? 'true' : undefined}
        onclick={() => (chosenMonthKey = month.key)}
      >
        <span class="rw-cal-month-name">{month.shortLabel}</span>
        <span class="rw-cal-month-meta">
          {#if month.wins + month.losses > 0}
            {month.wins}–{month.losses}
          {:else}
            {month.count}G
          {/if}
        </span>
      </button>
    {/each}
  </div>

  <!-- Optional Inline Postseason Bracket Banner when in Playoffs -->
  {#if showBracket}
    <section class="rw-cal-bracket" aria-label="Playoff bracket">
      <RewriteBracket
        {scenario}
        series={run.playoffs.series}
        championTeamId={run.playoffs.championTeamId}
      />
    </section>
  {/if}

  <!-- ONE BIG FULL-WIDTH NBA 2K CALENDAR -->
  <div class="rw-cal-desktop">
    <div class="rw-cal-weekdays" aria-hidden="true">
      {#each weekdays as wd (wd)}
        <span>{wd}</span>
      {/each}
    </div>
    <div class="rw-cal-grid" role="grid" aria-label={`${activeMonth?.label ?? 'Season'} schedule`}>
      {#each monthGrid as cell (cell.key)}
        {#if cell.kind === 'empty'}
          <div class="rw-cal-cell rw-cal-cell-empty" aria-hidden="true"></div>
        {:else if cell.kind === 'off'}
          {@const kind = offDayKind(cell.key)}
          <div
            class="rw-cal-cell rw-cal-cell-off"
            title={kind === 'practice' ? `${focusMeta.label} day` : 'Rest & recovery day'}
          >
            <span class="rw-cal-cell-date rw-cal-cell-date-dim">{cell.dayLabel}</span>
            <div class="rw-cal-off-badge" data-kind={kind} aria-hidden="true">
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
          </div>
        {:else if cell.entry !== null}
          {@const entry = cell.entry}
          {@const opp = teamOf(scenario, entry.opponentTeamId)}
          {@const result = entry.playedGame
            ? userGameResult(entry.playedGame, scenario.teamId)
            : null}
          {@const isSelected = selectedEntry?.key === entry.key}
          {@const inPreviewSpan =
            previewTargetSlot !== null &&
            entry.playedGame === null &&
            entry.slot > run.completedRegularSlots &&
            entry.slot <= previewTargetSlot}
          {@const isJustSimmed = latestSimGameId === entry.key}
          <button
            type="button"
            class="rw-cal-cell rw-cal-cell-game"
            data-venue={entry.isHome ? 'home' : 'away'}
            data-next={entry.isNextGame ? 'true' : undefined}
            data-result={result ? (result.won ? 'win' : 'loss') : undefined}
            data-selected={isSelected ? 'true' : undefined}
            data-preview={inPreviewSpan ? 'true' : undefined}
            data-pop={isJustSimmed ? 'true' : undefined}
            onclick={() => selectEntry(entry.key)}
          >
            <div class="rw-cal-cell-top">
              <span class="rw-cal-cell-date">{cell.dayLabel}</span>
              {#if entry.isNextGame}
                <span class="rw-cal-next-tag">NEXT</span>
              {:else if result !== null}
                <span class="rw-cal-wl" data-won={result.won ? 'true' : 'false'}>
                  {result.won ? 'W' : 'L'}
                </span>
              {:else}
                <span class="rw-cal-venue-tag">{entry.isHome ? 'VS' : '@'}</span>
              {/if}
            </div>
            <div class="rw-cal-cell-body">
              <div class="rw-cal-cell-copy">
                <span class="rw-cal-opp-abbr">{opp.abbreviation}</span>
                {#if result !== null}
                  <span class="rw-cal-score">{result.userPoints}–{result.opponentPoints}</span>
                {:else}
                  <span class="rw-cal-slot">G{entry.slot}</span>
                {/if}
              </div>
              <RewriteTeamLogo team={opp} seasonKey={scenario.seasonKey} size="lg" />
            </div>
          </button>
        {/if}
      {/each}
    </div>
  </div>

  <!-- Mobile Vertical Schedule List -->
  <div class="rw-cal-mobile" aria-label={`${activeMonth?.label ?? 'Season'} games`}>
    {#each activeMonthGames as entry (entry.key)}
      {@const opp = teamOf(scenario, entry.opponentTeamId)}
      {@const result = entry.playedGame ? userGameResult(entry.playedGame, scenario.teamId) : null}
      {@const isSelected = selectedEntry?.key === entry.key}
      <button
        type="button"
        class="rw-cal-m-row"
        data-venue={entry.isHome ? 'home' : 'away'}
        data-next={entry.isNextGame ? 'true' : undefined}
        data-selected={isSelected ? 'true' : undefined}
        onclick={() => selectEntry(entry.key)}
      >
        <span class="rw-cal-m-date">
          <strong>{entry.dateLabel}</strong>
          <em>G{entry.slot}</em>
        </span>
        <span class="rw-cal-m-venue">{entry.isHome ? 'HOME' : 'AWAY'}</span>
        <RewriteTeamLogo team={opp} seasonKey={scenario.seasonKey} size="sm" />
        <span class="rw-cal-m-opp">
          <strong>{entry.isHome ? 'vs' : '@'} {opp.displayName}</strong>
          <em>{opp.realWins}–{opp.realLosses} real</em>
        </span>
        <span class="rw-cal-m-status">
          {#if result !== null}
            <b class="rw-cal-wl" data-won={result.won ? 'true' : 'false'}>
              {result.won ? 'W' : 'L'}
              {result.userPoints}–{result.opponentPoints}
            </b>
          {:else if entry.isNextGame}
            <b class="rw-cal-next-tag">NEXT</b>
          {:else}
            <em class="rw-cal-m-up">G{entry.slot}</em>
          {/if}
        </span>
      </button>
    {/each}
  </div>

  <!-- Focused Inline Matchup / Emphasis / Box-Score Strip -->
  {#if selectedEntry !== null && selectedOpponent !== null}
    <section class="rw-cal-ins" aria-label="Selected matchup">
      <div class="rw-cal-ins-top">
        <div class="rw-cal-ins-match">
          <RewriteTeamLogo team={userTeam} seasonKey={scenario.seasonKey} size="md" />
          <div class="rw-cal-ins-copy">
            <span class="rw-cal-ins-kicker">
              {selectedEntry.dateLabel} · GAME {selectedEntry.slot} OF 82 · {selectedEntry.isHome
                ? 'HOME'
                : 'AWAY'}
            </span>
            <h3 class="rw-cal-ins-title">
              {selectedEntry.isHome ? 'VS' : '@'}
              {selectedOpponent.displayName}
            </h3>
            {#if selectedResult !== null}
              <p class="rw-cal-ins-score" data-won={selectedResult.won ? 'true' : 'false'}>
                <b>{selectedResult.won ? 'WIN' : 'LOSS'}</b>
                <strong>{selectedResult.userPoints}–{selectedResult.opponentPoints}</strong>
              </p>
            {:else}
              <p class="rw-cal-ins-real">
                Real {scenario.seasonKey}:
                <span>{selectedOpponent.realWins}–{selectedOpponent.realLosses}</span>
              </p>
            {/if}
          </div>
          <RewriteTeamLogo team={selectedOpponent} seasonKey={scenario.seasonKey} size="md" />
        </div>

        <div class="rw-cal-ins-actions">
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
            class="rw-cal-ins-close"
            aria-label="Hide matchup bar"
            onclick={() => (inspectorDismissed = true)}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      <!-- Compact Point of Emphasis only for Next Game -->
      {#if selectedEntry.isNextGame}
        <div class="rw-cal-emp-row">
          <span class="rw-cal-emp-label">EMPHASIS</span>
          <div class="rw-cal-emp-bar" role="group" aria-label="Game emphasis">
            {#each REWRITE_EMPHASIS_OPTIONS as option (option.value)}
              {@const active = effectiveEmphasis === option.value}
              {@const isDefault = option.value === run.coaching.defaultEmphasis}
              <button
                type="button"
                class="rw-cal-emp-btn"
                data-active={active ? 'true' : undefined}
                onclick={() => onSetEmphasis(isDefault && overrideActive ? null : option.value)}
              >
                {option.label}
              </button>
            {/each}
          </div>
          {#if overrideActive}
            <button type="button" class="rw-cal-emp-reset" onclick={() => onSetEmphasis(null)}>
              Reset ({emphasisLabel(run.coaching.defaultEmphasis)})
            </button>
          {/if}
        </div>
        {#if restWarning !== null}
          <p class="rw-cal-rest-warn">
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
        <div class="rw-cal-box">
          <div class="rw-cal-qs">
            {#each uQ as pts, i (i)}
              <span>
                <em>{i < 4 ? `Q${i + 1}` : `OT${i - 3}`}</em>
                <b>{pts}</b>
                <i>{oQ[i] ?? 0}</i>
              </span>
            {/each}
          </div>
          {#if selectedStars.length > 0}
            <div class="rw-cal-stars">
              {#each selectedStars as star (star.playerId)}
                {@const face = findPlayer(scenario, star.playerId)?.player ?? null}
                <div class="rw-cal-star">
                  {#if face}
                    <RewritePlayerFace player={face} size="xs" ring="soft" />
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
  <div class="rw-cal-legend">
    <div class="rw-cal-status-facts">
      <span>Record: <b>{userStanding?.wins ?? 0}–{userStanding?.losses ?? 0}</b></span>
      <span>Fit: <b>{Math.round(run.identityFit)}%</b></span>
      <span>Mastery: <b>{Math.round(run.playbookMastery)}%</b></span>
      <span>Health: <b class="rw-cal-health">{rosterHealthyPct}%</b></span>
      <span>Focus: <b>{focusMeta.label}</b></span>
    </div>
    <div class="rw-cal-keys">
      <span class="rw-cal-key"><i data-swatch="away"></i> AWAY</span>
      <span class="rw-cal-key"><i data-swatch="home"></i> HOME</span>
      <span class="rw-cal-key"><i data-swatch="next"></i> NEXT</span>
      <span class="rw-cal-key"><i data-swatch="win"></i> W</span>
      <span class="rw-cal-key"><i data-swatch="loss"></i> L</span>
    </div>
  </div>
</div>

<style>
  .rw-calendar {
    display: grid;
    gap: 0.65rem;
    color: var(--rw-ink);
  }

  .rw-cal-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding: 0.72rem 0.9rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.24rem;
    background: var(--rw-bg-elev);
  }

  .rw-cal-banner-left {
    display: grid;
    gap: 0.22rem;
    min-width: 0;
  }

  .rw-cal-kicker {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    color: var(--rw-ink);
    font-family: var(--font-display);
    font-size: 1.08rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .rw-cal-banner-ranks {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.9rem;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.06em;
  }

  .rw-cal-banner-ranks strong {
    color: #ffffff;
  }

  .rw-cal-banner-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.42rem;
  }

  /* Month strip */
  .rw-cal-months {
    display: flex;
    gap: 0.25rem;
    overflow-x: auto;
    padding-bottom: 0.1rem;
  }

  .rw-cal-month-btn {
    display: inline-flex;
    flex: none;
    align-items: baseline;
    gap: 0.38rem;
    padding: 0.4rem 0.78rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.2rem;
    background: var(--rw-bg-elev);
    color: var(--rw-muted);
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease;
  }

  .rw-cal-month-btn:hover {
    background: var(--rw-bg-hover);
    color: var(--rw-ink);
  }

  .rw-cal-month-btn[data-active='true'] {
    border-color: #ffffff;
    background: #ffffff;
    color: #0b0d10;
  }

  .rw-cal-month-name {
    font-family: var(--font-display);
    font-size: 0.92rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-cal-month-meta {
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    opacity: 0.78;
  }

  /* Desktop BIG Calendar */
  .rw-cal-desktop {
    display: none;
  }

  @media (min-width: 760px) {
    .rw-cal-desktop {
      display: grid;
      gap: 0.2rem;
    }
    .rw-cal-mobile {
      display: none !important;
    }
  }

  .rw-cal-weekdays {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 2px;
    padding: 0.18rem 0;
  }

  .rw-cal-weekdays span {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-align: center;
  }

  .rw-cal-grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 2px;
    padding: 2px;
    background: #07080b;
    border: 1px solid rgb(255 255 255 / 0.15);
    border-radius: 0.2rem;
  }

  .rw-cal-cell {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 6.15rem;
    padding: 0.45rem 0.52rem;
    border: 0;
    border-radius: 0.08rem;
    text-align: left;
  }

  .rw-cal-cell-empty {
    background: #131419;
  }

  .rw-cal-cell-off {
    background: #22242b;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.04);
  }

  .rw-cal-cell-date-dim {
    color: rgb(255 255 255 / 0.62);
  }

  .rw-cal-off-badge {
    align-self: flex-end;
    display: grid;
    place-items: center;
    width: 2.35rem;
    height: 2.35rem;
    border-radius: 0.22rem;
    background: rgb(255 255 255 / 0.055);
    color: rgb(255 255 255 / 0.36);
  }

  .rw-cal-off-badge[data-kind='practice'] {
    color: rgb(255 255 255 / 0.65);
    background: rgb(255 255 255 / 0.09);
    border: 1px solid rgb(255 255 255 / 0.12);
  }

  .rw-cal-cell-game {
    cursor: pointer;
    color: #f8f9fb;
    transition:
      transform 120ms ease,
      filter 120ms ease;
  }

  .rw-cal-cell-game[data-venue='home'] {
    background: #0a4482;
  }

  .rw-cal-cell-game[data-venue='away'] {
    background: #7f0d2b;
  }

  .rw-cal-cell-game[data-venue='home'][data-next='true'] {
    background: #1562b6;
    box-shadow: inset 0 0 0 2px #d4f536;
  }

  .rw-cal-cell-game[data-venue='away'][data-next='true'] {
    background: #c8143b;
    box-shadow: inset 0 0 0 2px #d4f536;
  }

  .rw-cal-cell-game[data-result='win'] {
    box-shadow: inset 0 -3px 0 #22c55e;
  }

  .rw-cal-cell-game[data-result='loss'] {
    filter: saturate(0.75) brightness(0.88);
    box-shadow: inset 0 -3px 0 #ef4444;
  }

  .rw-cal-cell-game[data-selected='true'] {
    outline: 2px solid #ffffff;
    outline-offset: -2px;
    z-index: 2;
  }

  .rw-cal-cell-game[data-preview='true'] {
    box-shadow: inset 0 0 0 2px rgb(212 245 54 / 0.72);
  }

  .rw-cal-cell-game[data-pop='true'] {
    animation: rw-tile-pop 340ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  @keyframes rw-tile-pop {
    0% {
      transform: scale(1.06);
      filter: brightness(1.45);
    }
    100% {
      transform: scale(1);
      filter: brightness(1);
    }
  }

  .rw-cal-cell-game:hover {
    filter: brightness(1.14);
  }

  .rw-cal-cell-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.25rem;
    width: 100%;
  }

  .rw-cal-cell-date {
    color: rgb(255 255 255 / 0.9);
    font-family: var(--font-sans);
    font-size: 0.66rem;
    font-weight: 700;
  }

  .rw-cal-venue-tag {
    color: rgb(255 255 255 / 0.68);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
  }

  .rw-cal-next-tag {
    padding: 0.08rem 0.3rem;
    border-radius: 0.14rem;
    background: #d4f536;
    color: #0b0d10;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 800;
    letter-spacing: 0.06em;
  }

  .rw-cal-wl {
    display: inline-flex;
    align-items: center;
    padding: 0.06rem 0.28rem;
    border-radius: 0.14rem;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
  }

  .rw-cal-wl[data-won='true'] {
    background: #22c55e;
    color: #07140b;
  }

  .rw-cal-wl[data-won='false'] {
    background: #ef4444;
    color: #ffffff;
  }

  .rw-cal-cell-body {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.25rem;
    width: 100%;
    margin-top: 0.2rem;
  }

  .rw-cal-cell-copy {
    display: grid;
    justify-items: start;
    line-height: 1.05;
  }

  .rw-cal-cell-body :global(.rw-logo) {
    width: 3.15rem;
    height: 3.15rem;
    margin-right: -0.08rem;
    margin-bottom: -0.08rem;
  }

  .rw-cal-opp-abbr {
    font-family: var(--font-display);
    font-size: 1.2rem;
    font-weight: 800;
    letter-spacing: 0.03em;
  }

  .rw-cal-score,
  .rw-cal-slot {
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    color: rgb(255 255 255 / 0.88);
    font-variant-numeric: tabular-nums;
  }

  /* Mobile List */
  .rw-cal-mobile {
    display: grid;
    gap: 0.32rem;
  }

  .rw-cal-m-row {
    display: grid;
    grid-template-columns: 3.5rem 2.9rem 1.85rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.45rem;
    padding: 0.58rem 0.62rem;
    border: 1px solid var(--rw-line-soft);
    border-left-width: 4px;
    border-radius: 0.22rem;
    background: var(--rw-bg-elev);
    color: var(--rw-ink);
    text-align: left;
    cursor: pointer;
  }

  .rw-cal-m-row[data-venue='home'] {
    border-left-color: #1562b6;
  }
  .rw-cal-m-row[data-venue='away'] {
    border-left-color: #a11435;
  }
  .rw-cal-m-row[data-next='true'] {
    border-left-color: #d4f536;
    background: linear-gradient(90deg, rgb(212 245 54 / 0.12), #181a21 60%);
  }
  .rw-cal-m-row[data-selected='true'] {
    border-color: #ffffff;
  }

  .rw-cal-m-date {
    display: grid;
    line-height: 1.1;
  }
  .rw-cal-m-date strong {
    font-size: 0.72rem;
  }
  .rw-cal-m-date em {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-style: normal;
  }

  .rw-cal-m-venue {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
  }

  .rw-cal-m-opp {
    display: grid;
    min-width: 0;
    line-height: 1.15;
  }
  .rw-cal-m-opp strong {
    font-family: var(--font-display);
    font-size: 0.96rem;
    font-weight: 800;
    text-transform: uppercase;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rw-cal-m-opp em {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-style: normal;
  }

  .rw-cal-m-up {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-style: normal;
    font-weight: 700;
  }

  /* Inline Matchup Strip */
  .rw-cal-ins {
    display: grid;
    gap: 0.6rem;
    padding: 0.75rem 0.9rem;
    border: 1px solid rgb(212 245 54 / 0.36);
    border-radius: 0.24rem;
    background: linear-gradient(135deg, #1b1d26 0%, #121319 100%);
  }

  .rw-cal-ins-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
  }

  .rw-cal-ins-match {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    min-width: 0;
  }

  .rw-cal-ins-copy {
    display: grid;
    line-height: 1.08;
    min-width: 0;
  }

  .rw-cal-ins-kicker {
    color: var(--rw-lime);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-cal-ins-title {
    margin: 0.1rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.25rem, 2.8vw, 1.65rem);
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-cal-ins-score {
    display: flex;
    align-items: baseline;
    gap: 0.45rem;
    margin: 0.18rem 0 0;
  }

  .rw-cal-ins-score b {
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
  }
  .rw-cal-ins-score[data-won='true'] b {
    color: #4ade80;
  }
  .rw-cal-ins-score[data-won='false'] b {
    color: #f87171;
  }
  .rw-cal-ins-score strong {
    font-family: var(--font-display);
    font-size: 1.3rem;
    font-weight: 800;
  }

  .rw-cal-ins-real {
    margin: 0.18rem 0 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
  }
  .rw-cal-ins-real span {
    color: var(--rw-real);
    font-weight: 700;
  }

  .rw-cal-ins-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  .rw-cal-ins-close {
    display: grid;
    place-items: center;
    width: 1.9rem;
    height: 1.9rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.18rem;
    background: transparent;
    color: var(--rw-muted);
    cursor: pointer;
  }
  .rw-cal-ins-close:hover {
    color: #ffffff;
    border-color: var(--rw-line-strong);
  }

  /* Compact Emphasis Row */
  .rw-cal-emp-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.7rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--rw-line-soft);
  }

  .rw-cal-emp-label {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.09em;
  }

  .rw-cal-emp-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.16rem;
    padding: 0.14rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.2rem;
    background: #0d0e13;
  }

  .rw-cal-emp-btn {
    padding: 0.24rem 0.56rem;
    border: 0;
    border-radius: 0.14rem;
    background: transparent;
    color: var(--rw-muted);
    font-family: var(--font-display);
    font-size: 0.76rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    cursor: pointer;
  }
  .rw-cal-emp-btn:hover:not([data-active='true']) {
    color: #ffffff;
    background: rgb(255 255 255 / 0.08);
  }
  .rw-cal-emp-btn[data-active='true'] {
    background: #d4f536;
    color: #0b0d10;
  }

  .rw-cal-emp-reset {
    margin-left: auto;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--rw-lime);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
    text-transform: uppercase;
    cursor: pointer;
    text-decoration: underline;
  }

  .rw-cal-rest-warn {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    color: #fcd34d;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
  }

  /* Compact Played Box */
  .rw-cal-box {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.55rem 1rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--rw-line-soft);
  }

  .rw-cal-qs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .rw-cal-qs span {
    display: inline-flex;
    align-items: baseline;
    gap: 0.25rem;
    padding: 0.2rem 0.45rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.16rem;
    background: #101116;
    font-family: var(--font-mono);
    font-size: 0.58rem;
  }
  .rw-cal-qs em {
    color: var(--rw-dim);
    font-style: normal;
  }
  .rw-cal-qs b {
    color: #ffffff;
  }
  .rw-cal-qs i {
    color: var(--rw-muted);
    font-style: normal;
  }

  .rw-cal-stars {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem 0.9rem;
  }
  .rw-cal-star {
    display: inline-flex;
    align-items: center;
    gap: 0.38rem;
    font-size: 0.72rem;
    color: var(--rw-muted);
  }
  .rw-cal-star strong {
    color: #ffffff;
  }

  /* Bottom Status Bar */
  .rw-cal-legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1.25rem;
    padding: 0.5rem 0.8rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.2rem;
    background: #0a0b0f;
  }

  .rw-cal-status-facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 1rem;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
  }
  .rw-cal-status-facts b {
    color: #ffffff;
  }
  .rw-cal-health {
    color: #4ade80 !important;
  }

  .rw-cal-keys {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.85rem;
  }

  .rw-cal-key {
    display: inline-flex;
    align-items: center;
    gap: 0.32rem;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }
  .rw-cal-key i {
    display: inline-block;
    width: 0.62rem;
    height: 0.62rem;
    border-radius: 0.08rem;
  }
  .rw-cal-key i[data-swatch='away'] {
    background: #7f0d2b;
  }
  .rw-cal-key i[data-swatch='home'] {
    background: #0a4482;
  }
  .rw-cal-key i[data-swatch='next'] {
    background: transparent;
    border: 2px solid #d4f536;
  }
  .rw-cal-key i[data-swatch='win'] {
    background: #22c55e;
  }
  .rw-cal-key i[data-swatch='loss'] {
    background: #ef4444;
  }

  .rw-cal-bracket {
    margin-bottom: 0.1rem;
  }
</style>
