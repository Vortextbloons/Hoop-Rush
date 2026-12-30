<script lang="ts">
  import type { HotSeatState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { AlertTriangle, ArrowRight, FastForward, Play, Square } from '@lucide/svelte';
  import { flip } from 'svelte/animate';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { buildHotSeatCalendar } from './hot-seat-calendar.js';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    deadlineStatusOf,
    isDarkLogoTeam,
    regularSeasonPacingOf,
    teamColorsOf,
    teamIdentityOf,
    userTeamOf,
  } from './hot-seat-presentation.js';
  import { flipDurationMs } from './hot-seat-motion.js';

  const flipDuration = flipDurationMs();

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  const userTeam = $derived(userTeamOf(run));
  const pacing = $derived(regularSeasonPacingOf(run));
  const deadline = $derived(deadlineStatusOf(run));
  const calendar = $derived(buildHotSeatCalendar(run));
  const nextGame = $derived(calendar.nextGame);
  const teamById = $derived(
    new Map<string, HotSeatTeam>(run.teams.map((team) => [team.teamId, team])),
  );

  const teamRecords = $derived.by(() => {
    const records = new Map<string, { wins: number; losses: number }>();
    for (const team of run.teams) records.set(team.teamId, { wins: 0, losses: 0 });
    for (const game of run.season.games) {
      if (game.phase !== 'regular') continue;
      const home = records.get(game.homeTeamId) ?? { wins: 0, losses: 0 };
      const away = records.get(game.awayTeamId) ?? { wins: 0, losses: 0 };
      if (game.homePoints > game.awayPoints) {
        home.wins += 1;
        away.losses += 1;
      } else {
        away.wins += 1;
        home.losses += 1;
      }
      records.set(game.homeTeamId, home);
      records.set(game.awayTeamId, away);
    }
    return records;
  });

  const seedByTeamId = $derived.by(() => {
    const map = new Map<string, number>();
    const data = controller.standings;
    if (data !== null) {
      for (const row of [...data.west, ...data.east]) map.set(row.teamId, row.seed);
    }
    return map;
  });

  const nextOpponent = $derived(
    nextGame === null ? null : (teamById.get(nextGame.opponentTeamId) ?? null),
  );
  const awayTeam = $derived.by((): HotSeatTeam | null => {
    if (nextGame === null) return null;
    if (nextGame.isHome) {
      return nextOpponent ?? fallbackTeam(nextGame.opponentTeamId);
    }
    return userTeam;
  });
  const homeTeam = $derived.by((): HotSeatTeam | null => {
    if (nextGame === null) return null;
    if (nextGame.isHome) return userTeam;
    return nextOpponent ?? fallbackTeam(nextGame.opponentTeamId);
  });

  const awayColors = $derived(awayTeam === null ? null : teamColorsOf(awayTeam.teamId));
  const homeColors = $derived(homeTeam === null ? null : teamColorsOf(homeTeam.teamId));
  const marqueeStyle = $derived(
    awayColors !== null && homeColors !== null
      ? `--hs-away:${awayColors.primary};--hs-away-2:${awayColors.secondary};--hs-home:${homeColors.primary};--hs-home-2:${homeColors.secondary};`
      : '',
  );

  const playedGames = $derived(calendar.games.filter((entry) => entry.result !== null));
  const recentForm = $derived(
    playedGames.slice(-5).map((entry) => ({
      gameId: entry.key,
      slot: entry.slot,
      won: entry.result === 'win',
    })),
  );
  const lastTen = $derived.by(() => {
    const slice = playedGames.slice(-10);
    let wins = 0;
    let losses = 0;
    for (const entry of slice) {
      if (entry.result === 'win') wins += 1;
      else losses += 1;
    }
    return { wins, losses, total: slice.length };
  });
  const streakLabel = $derived.by(() => {
    const last = playedGames.at(-1);
    if (last === undefined) return '—';
    const won = last.result === 'win';
    let count = 0;
    for (let i = playedGames.length - 1; i >= 0; i -= 1) {
      if ((playedGames[i]?.result === 'win') !== won) break;
      count += 1;
    }
    return `${won ? 'W' : 'L'}${String(count)}`;
  });
  const streakIsWin = $derived(streakLabel.startsWith('W'));
  const latestGame = $derived(calendar.latestGame);

  const nextMonthKey = $derived(nextGame?.monthKey ?? null);
  const nextMonth = $derived(calendar.months.find((month) => month.key === nextMonthKey) ?? null);
  const rawLastSlotInNextMonth = $derived(
    nextMonthKey === null
      ? 0
      : (calendar.games.filter((entry) => entry.monthKey === nextMonthKey).at(-1)?.slot ?? 0),
  );
  const monthTargetSlot = $derived(
    pacing.beforeDeadline
      ? Math.min(rawLastSlotInNextMonth, pacing.lastOpenTradeGame)
      : rawLastSlotInNextMonth,
  );
  const monthCappedByDeadline = $derived(
    pacing.beforeDeadline && rawLastSlotInNextMonth > pacing.lastOpenTradeGame,
  );
  const simMonthRemaining = $derived(
    nextMonthKey === null || pacing.atLastChance
      ? 0
      : Math.max(0, monthTargetSlot - pacing.gamesPlayed),
  );

  const simBusy = $derived(controller.busy || controller.batchSimulating);
  const singleSimBusy = $derived(controller.busy && !controller.batchSimulating);
  const liveStatus = $derived.by(() => {
    if (!controller.busy && !controller.batchSimulating) return null;
    const base = controller.busyLabel ?? 'Simulating…';
    if (controller.batchSimulating && controller.simStopRequested) {
      return `${base} Pausing after this game.`;
    }
    return base;
  });

  function fallbackTeam(teamId: string): HotSeatTeam {
    return {
      teamId: teamId as HotSeatTeam['teamId'],
      displayName: teamId,
      abbreviation: teamId.slice(0, 3).toUpperCase(),
      conference: 'west',
      gmPersonality: 'balanced',
    };
  }

  function recordOf(teamId: string): { wins: number; losses: number } {
    return teamRecords.get(teamId) ?? { wins: 0, losses: 0 };
  }
</script>

{#snippet teamSpotlight(team: HotSeatTeam, side: 'away' | 'home')}
  {@const rec = recordOf(team.teamId)}
  {@const seed = seedByTeamId.get(team.teamId)}
  {@const isUser = team.teamId === run.userTeamId}
  {@const darkLogo = isDarkLogoTeam(team.teamId)}
  <div class="hs-marquee-team" data-side={side} data-user={isUser ? 'true' : undefined}>
    <span class={['hs-marquee-crest', darkLogo && 'hs-marquee-crest-light']}>
      <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="hero" eager />
    </span>
    <div class="hs-marquee-team-copy">
      <div class="hs-marquee-team-top">
        <span class="hs-marquee-abbr">{team.abbreviation}</span>
        {#if isUser}
          <span class="hs-marquee-you">You</span>
        {/if}
      </div>
      <strong class="hs-marquee-name">{team.displayName}</strong>
      <div class="hs-marquee-team-meta">
        <span class="hs-marquee-record">{rec.wins}–{rec.losses}</span>
        {#if seed !== undefined}
          <span>{team.conference === 'east' ? 'East' : 'West'} #{seed}</span>
        {/if}
      </div>
    </div>
  </div>
{/snippet}

{#if nextGame !== null && awayTeam !== null && homeTeam !== null}
  <section
    class="hs-marquee hs-glass"
    style={marqueeStyle}
    aria-label={`Next game: ${awayTeam.displayName} at ${homeTeam.displayName}, ${nextGame.dateLabel}, game ${nextGame.slot} of ${pacing.totalGames}`}
  >
    <div class="hs-marquee-top">
      <p class="hs-marquee-kicker">
        <span class="hs-marquee-live-dot" aria-hidden="true"></span>
        <span>Next game</span>
        <span class="hs-meta-sep" aria-hidden="true">·</span>
        <span>{nextGame.isHome ? 'Home' : 'Away'}</span>
        <span class="hs-meta-sep" aria-hidden="true">·</span>
        <span>Game {nextGame.slot} of {pacing.totalGames}</span>
      </p>
      <span
        class="hs-marquee-deadline"
        data-urgent={deadline.urgent ? 'true' : undefined}
        data-open={deadline.open ? 'true' : undefined}
      >
        {#if deadline.urgent}
          <AlertTriangle size={12} aria-hidden="true" />
        {/if}
        {deadline.open
          ? deadline.lastChance
            ? 'Deadline: last chance'
            : `${deadline.label}: ${deadline.value}`
          : `${deadline.label}: ${deadline.value}`}
      </span>
    </div>

    {#key `${awayTeam.teamId}@${homeTeam.teamId}:${String(nextGame.slot)}`}
      <div class="hs-marquee-teams hs-enter-fast">
        {@render teamSpotlight(awayTeam, 'away')}
        <div class="hs-marquee-center" aria-hidden="true">
          <span class="hs-marquee-at">@</span>
          <span class="hs-marquee-date">{nextGame.dateLabel}</span>
          <span class="hs-marquee-slot">G{nextGame.slot} / {pacing.totalGames}</span>
        </div>
        {@render teamSpotlight(homeTeam, 'home')}
      </div>
    {/key}

    <div class="hs-marquee-footer">
      <div class="hs-marquee-context">
        <div class="hs-marquee-form-row">
          <span class="hs-marquee-context-label">Form</span>
          {#if recentForm.length === 0}
            <span class="hs-marquee-opening">Opening night</span>
          {:else}
            <div class="hs-marquee-form-pills" aria-label="Last five results">
              {#each recentForm as entry (entry.gameId)}
                <span
                  animate:flip={{ duration: flipDuration }}
                  class="hs-form-pill"
                  data-won={entry.won ? 'true' : 'false'}
                  title={`Game ${String(entry.slot)}: ${entry.won ? 'Win' : 'Loss'}`}
                  aria-label={`Game ${String(entry.slot)}: ${entry.won ? 'Win' : 'Loss'}`}
                  role="img"
                >
                  {entry.won ? 'W' : 'L'}
                </span>
              {/each}
            </div>
          {/if}
          <span class="hs-marquee-stat">
            L10
            <strong
              >{lastTen.total > 0
                ? `${String(lastTen.wins)}–${String(lastTen.losses)}`
                : '—'}</strong
            >
          </span>
          <span class="hs-marquee-stat">
            Streak
            <strong
              class={streakIsWin
                ? 'hs-marquee-good'
                : streakLabel.startsWith('L')
                  ? 'hs-marquee-bad'
                  : undefined}
            >
              {streakLabel}
            </strong>
          </span>
        </div>

        {#if latestGame !== null && latestGame.result !== null}
          {#key latestGame.key}
            <div class="hs-marquee-last hs-enter-fast">
              <span class="hs-marquee-context-label">Last</span>
              <span class="hs-last-badge" data-won={latestGame.result === 'win' ? 'true' : 'false'}>
                {latestGame.result === 'win' ? 'W' : 'L'}
              </span>
              <strong class="hs-last-score">{latestGame.scoreLabel ?? '—'}</strong>
              <span class="hs-last-opponent">
                {latestGame.isHome ? 'vs' : '@'}
                {latestGame.opponentTeam?.abbreviation ?? latestGame.opponentTeamId}
              </span>
            </div>
          {/key}
        {/if}
      </div>

      <div class="hs-marquee-actions">
        {#if pacing.atLastChance}
          <Button
            tone="primary"
            class="hs-sim-cta"
            loading={singleSimBusy}
            disabled={simBusy}
            onclick={() => void controller.closeDeadlineAndSim()}
          >
            <FastForward size={16} aria-hidden="true" />
            {singleSimBusy && controller.busyLabel ? controller.busyLabel : 'Close deadline & sim'}
          </Button>
          <Button
            tone="secondary"
            disabled={simBusy}
            onclick={() => controller.openFrontOffice('trade')}
          >
            Open Trade Room <ArrowRight size={13} aria-hidden="true" />
          </Button>
        {:else if pacing.beforeDeadline}
          <Button
            tone="primary"
            class="hs-sim-cta"
            loading={singleSimBusy}
            disabled={simBusy}
            onclick={() => void controller.advanceRegularGames(1)}
          >
            <Play size={16} aria-hidden="true" />
            {singleSimBusy && controller.busyLabel ? controller.busyLabel : 'Sim next game'}
          </Button>
          {#if simMonthRemaining > 1 && nextMonth !== null}
            <Button
              tone="secondary"
              disabled={simBusy}
              onclick={() => void controller.simRegularToSlot(monthTargetSlot)}
            >
              <FastForward size={13} aria-hidden="true" />
              {nextMonth.shortLabel} ({simMonthRemaining}G{monthCappedByDeadline ? ' cap' : ''})
            </Button>
          {/if}
          <Button tone="ghost" disabled={simBusy} onclick={() => void controller.simToDeadline()}>
            To deadline ({pacing.gamesLeftToLastChance}G)
          </Button>
          <Button tone="ghost" onclick={() => controller.openFrontOffice('trade')}>
            Trade <ArrowRight size={13} aria-hidden="true" />
          </Button>
        {:else if !pacing.atLastChance}
          <Button
            tone="primary"
            class="hs-sim-cta"
            loading={singleSimBusy}
            disabled={simBusy || pacing.gamesLeftToSeasonEnd === 0}
            onclick={() => void controller.advanceRegularGames(1)}
          >
            <Play size={16} aria-hidden="true" />
            {singleSimBusy && controller.busyLabel ? controller.busyLabel : 'Sim next game'}
          </Button>
          {#if simMonthRemaining > 1 && nextMonth !== null}
            <Button
              tone="secondary"
              disabled={simBusy}
              onclick={() => void controller.simRegularToSlot(monthTargetSlot)}
            >
              <FastForward size={13} aria-hidden="true" />
              {nextMonth.shortLabel} ({simMonthRemaining}G)
            </Button>
          {/if}
          {#if pacing.gamesLeftToSeasonEnd > 0}
            <Button
              tone="ghost"
              disabled={simBusy}
              onclick={() => void controller.finishRegularSeason()}
            >
              Finish ({pacing.gamesLeftToSeasonEnd}G)
            </Button>
          {/if}
        {/if}

        {#if controller.batchSimulating}
          <Button
            tone="danger"
            disabled={controller.simStopRequested}
            onclick={() => controller.requestStopSimulation()}
          >
            <Square size={11} aria-hidden="true" />
            {controller.simStopRequested ? 'Pausing…' : 'Pause'}
          </Button>
        {/if}
      </div>
    </div>

    {#if liveStatus !== null}
      <p class="hs-marquee-live" role="status" aria-live="polite">
        <span class="hs-marquee-live-dot" aria-hidden="true"></span>
        <span>{liveStatus}</span>
      </p>
    {/if}
  </section>
{:else}
  <section class="hs-marquee hs-glass" aria-label="Regular season complete">
    <div class="hs-marquee-empty">
      <p class="hs-label text-[var(--hs-rim-text)]">Regular season · {run.seasonKey}</p>
      <h2 class="hs-marquee-empty-title">Season complete</h2>
      <p class="hs-body max-w-[52ch]">
        All {pacing.totalGames} regular-season games are in the books. Keep an eye on the standings while
        the postseason picture settles.
      </p>
      <Button tone="primary" class="hs-sim-cta" onclick={() => controller.setTab('league')}>
        View league <ArrowRight size={15} aria-hidden="true" />
      </Button>
    </div>
  </section>
{/if}

<style>
  .hs-marquee {
    position: relative;
    display: grid;
    gap: 0.85rem;
    min-width: 0;
    overflow: hidden;
    padding: 1.05rem 1.15rem;
  }
  .hs-marquee::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 2px;
    background: linear-gradient(90deg, var(--hs-rim), var(--hs-rim-2));
  }
  .hs-marquee-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem;
  }
  .hs-marquee-kicker {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.76rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .hs-marquee-live-dot {
    width: 0.4rem;
    height: 0.4rem;
    border-radius: 999px;
    background: var(--hs-good);
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--hs-good) 20%, transparent);
  }
  .hs-marquee-deadline {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-height: 1.9rem;
    padding: 0.25rem 0.65rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 700;
  }
  .hs-marquee-deadline[data-open='true'] {
    border-color: color-mix(in oklab, var(--hs-good) 38%, var(--hs-line));
    color: #86efac;
  }
  .hs-marquee-deadline[data-urgent='true'] {
    border-color: rgb(239 77 77 / 0.5);
    background: rgb(239 77 77 / 0.12);
    color: #fca5a5;
  }
  /* Stretch both teams to the row height and center their contents:
     with align-items:center on the grid, each side centers independently,
     so a taller logo (wordmark logos) pushes that side's text block down
     and the LAC/MEM baselines drift apart. */
  .hs-marquee-teams {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: stretch;
    gap: 0.6rem;
    min-width: 0;
  }
  .hs-marquee-team {
    display: flex;
    align-items: center;
    height: 100%;
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-marquee-team[data-side='home'] {
    flex-direction: row-reverse;
    text-align: right;
  }
  .hs-marquee-crest {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 5.2rem;
    height: 5.2rem;
    padding: 0.3rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: radial-gradient(circle at 36% 28%, rgb(243 241 235 / 0.16), rgb(9 11 15 / 0.4));
  }
  /* The hero logo box (6rem) is larger than the crest well; without this it
     overflows the circle and each logo renders at its own intrinsic height. */
  .hs-marquee-crest :global(.team-logo[data-size='hero']) {
    width: 100%;
    height: 100%;
  }
  .hs-marquee-crest-light {
    background: rgb(243 241 235 / 0.08);
  }
  .hs-marquee-team-copy {
    display: grid;
    align-content: center;
    gap: 0.16rem;
    min-width: 0;
    min-height: 5.2rem;
  }
  .hs-marquee-team-top {
    display: flex;
    align-items: flex-start;
    gap: 0.35rem;
    min-height: 2.15rem;
  }
  .hs-marquee-team[data-side='home'] .hs-marquee-team-top {
    justify-content: flex-end;
  }
  .hs-marquee-abbr {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.7rem, 2.6vw, 2.4rem);
    font-weight: 800;
    line-height: 0.9;
    letter-spacing: -0.01em;
  }
  .hs-marquee-you {
    padding: 0.08rem 0.3rem;
    border-radius: 999px;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .hs-marquee-name {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.82rem;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-marquee-team-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.74rem;
  }
  .hs-marquee-team[data-side='home'] .hs-marquee-team-meta {
    justify-content: flex-end;
  }
  .hs-marquee-record {
    color: var(--hs-ink);
    font-weight: 700;
  }
  .hs-marquee-center {
    display: grid;
    align-self: center;
    justify-items: center;
    gap: 0.12rem;
    min-width: 4.2rem;
  }
  .hs-marquee-at {
    color: var(--hs-dim);
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1;
  }
  .hs-marquee-date {
    color: var(--hs-muted);
    font-size: 0.64rem;
    font-weight: 700;
    white-space: nowrap;
  }
  .hs-marquee-slot {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.58rem;
  }
  .hs-marquee-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.7rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-marquee-context {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
  }
  .hs-marquee-form-row,
  .hs-marquee-last {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.42rem;
  }
  .hs-marquee-context-label {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .hs-marquee-opening {
    color: var(--hs-muted);
    font-size: 0.8rem;
    font-weight: 600;
  }
  .hs-marquee-form-pills {
    display: inline-flex;
    gap: 0.18rem;
  }
  .hs-form-pill {
    display: inline-grid;
    place-items: center;
    width: 1.6rem;
    height: 1.6rem;
    border-radius: 999px;
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    font-weight: 800;
  }
  .hs-form-pill[data-won='true'] {
    background: rgb(46 201 113 / 0.16);
    color: #86efac;
    border: 1px solid rgb(46 201 113 / 0.34);
  }
  .hs-form-pill[data-won='false'] {
    background: rgb(239 77 77 / 0.14);
    color: #fca5a5;
    border: 1px solid rgb(239 77 77 / 0.34);
  }
  .hs-marquee-stat {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
  }
  .hs-marquee-stat strong {
    color: var(--hs-ink);
    margin-left: 0.2rem;
    font-weight: 700;
  }
  .hs-marquee-stat .hs-marquee-good {
    color: #86efac;
  }
  .hs-marquee-stat .hs-marquee-bad {
    color: #fca5a5;
  }
  .hs-last-badge {
    display: inline-grid;
    place-items: center;
    width: 1.6rem;
    height: 1.6rem;
    border-radius: 999px;
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    font-weight: 800;
  }
  .hs-last-badge[data-won='true'] {
    background: rgb(46 201 113 / 0.16);
    color: #86efac;
  }
  .hs-last-badge[data-won='false'] {
    background: rgb(239 77 77 / 0.14);
    color: #fca5a5;
  }
  .hs-last-score {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    font-weight: 800;
  }
  .hs-last-opponent {
    color: var(--hs-muted);
    font-size: 0.78rem;
  }
  .hs-marquee-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .hs-marquee-actions :global(.ui-btn) {
    min-height: 3rem;
    padding-inline: 1.05rem;
    font-size: 0.92rem;
  }
  .hs-marquee-actions :global(.ui-btn.hs-sim-cta) {
    min-height: 3.35rem;
    padding-inline: 1.35rem;
    font-size: 1.02rem;
    font-weight: 800;
  }
  .hs-marquee-live {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.68rem;
  }
  .hs-marquee-empty {
    display: grid;
    justify-items: start;
    gap: 0.35rem;
    padding: 0.4rem 0;
  }
  .hs-marquee-empty-title {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.9rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }
  @media (max-width: 760px) {
    .hs-marquee {
      padding: 0.85rem;
    }
    /* Keep the face-off side-by-side on phones: teams stack into two tall
       rows otherwise and the sim actions fall far below the fold. */
    .hs-marquee-teams {
      gap: 0.45rem;
    }
    .hs-marquee-team {
      gap: 0.45rem;
    }
    .hs-marquee-crest {
      width: 3.1rem;
      height: 3.1rem;
      padding: 0.2rem;
    }
    .hs-marquee-abbr {
      font-size: 1.35rem;
    }
    .hs-marquee-name {
      font-size: 0.68rem;
    }
    .hs-marquee-team-meta {
      font-size: 0.66rem;
    }
    .hs-marquee-team-copy {
      min-height: 3.1rem;
    }
    .hs-marquee-team-top {
      min-height: 1.5rem;
    }
    .hs-marquee-center {
      min-width: 3.2rem;
    }
    .hs-marquee-at {
      font-size: 1rem;
    }
    .hs-marquee-date {
      font-size: 0.62rem;
      white-space: normal;
      text-align: center;
    }
    .hs-marquee-actions {
      width: 100%;
    }
    .hs-marquee-actions :global(.ui-btn) {
      flex: 1 1 auto;
      min-height: 3rem;
    }
    .hs-marquee-actions :global(.ui-btn.hs-sim-cta) {
      flex-basis: 100%;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-marquee * {
      animation: none !important;
    }
  }
  @media (min-width: 1024px) {
    .hs-marquee-teams {
      gap: 1rem;
    }
  }
</style>
