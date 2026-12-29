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
          justPlayed: latestSimGameId === entry.key,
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
      <div class="rw-cal-off-badge" data-kind={kind}>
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
    <section class="rw-cal-ins" aria-label="Selected matchup">
      <div class="rw-cal-ins-top">
        <div class="rw-cal-ins-match">
          <TeamLogo team={userTeam} seasonKey={scenario.seasonKey} size="md" />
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
          <TeamLogo team={selectedOpponent} seasonKey={scenario.seasonKey} size="md" />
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
  <div class="rw-cal-legend">
    <div class="rw-cal-status-facts">
      <span>Record: <b>{userStanding?.wins ?? 0}–{userStanding?.losses ?? 0}</b></span>
      <span>Fit: <b>{Math.round(run.identityFit)}%</b></span>
      <span>Mastery: <b>{Math.round(run.playbookMastery)}%</b></span>
      <span>Health: <b class="rw-cal-health">{rosterHealthyPct}%</b></span>
      <span>Focus: <b>{focusMeta.label}</b></span>
    </div>
    <div class="rw-cal-keys">
      <span class="rw-cal-key"><i style="background:#7f0d2b"></i> AWAY</span>
      <span class="rw-cal-key"><i style="background:#0a4482"></i> HOME</span>
      <span class="rw-cal-key">
        <i style="background:transparent;border:2px solid #d4f536"></i> NEXT
      </span>
      <span class="rw-cal-key"><i style="background:#22c55e"></i> W</span>
      <span class="rw-cal-key"><i style="background:#ef4444"></i> L</span>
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

  /* Off-day (training/rest) badge rendered through the shared calendar's snippet */
  .rw-cal-off-badge {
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
</style>
