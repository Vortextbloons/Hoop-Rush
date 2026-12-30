<script lang="ts">
  import type { HotSeatState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { AlertTriangle, ArrowRight, FastForward, Play, Square } from '@lucide/svelte';
  import { flip } from 'svelte/animate';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { buildHotSeatCalendar } from './hot-seat-calendar.js';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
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
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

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
  .hs-marquee.hs-glass {
    position: relative;
    overflow: hidden;
    padding: 0;
    border-color: var(--hs-line);
    border-radius: 0.5rem;
    background:
      radial-gradient(
        58% 130% at 0% 0%,
        color-mix(in oklab, var(--hs-away, var(--hs-rim)) 26%, transparent) 0%,
        transparent 70%
      ),
      radial-gradient(
        58% 130% at 100% 0%,
        color-mix(in oklab, var(--hs-home, var(--hs-rim)) 30%, transparent) 0%,
        transparent 70%
      ),
      linear-gradient(155deg, #171c25 0%, #0f131a 56%, #0b0e13 100%);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.08),
      var(--hs-shadow-panel);
    /* Opponent wash crossfades when the next matchup changes. */
    transition:
      --hs-away 400ms ease,
      --hs-away-2 400ms ease,
      --hs-home 400ms ease,
      --hs-home-2 400ms ease;
  }

  :global([data-lite]) .hs-marquee.hs-glass {
    background: var(--hs-surface-1);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    box-shadow: none;
  }

  :global([data-lite]) .hs-marquee::after {
    display: none;
  }

  .hs-marquee::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    z-index: 3;
    height: 3px;
    background: linear-gradient(
      90deg,
      var(--hs-away, var(--hs-rim)) 0%,
      var(--hs-away, var(--hs-rim)) 36%,
      var(--hs-select) 50%,
      var(--hs-home, var(--hs-rim)) 64%,
      var(--hs-home, var(--hs-rim)) 100%
    );
  }

  .hs-marquee::after {
    content: '';
    position: absolute;
    inset: 3px 0 auto;
    height: 100%;
    pointer-events: none;
    background-image: repeating-linear-gradient(
      -32deg,
      rgb(243 241 235 / 0.025) 0 1px,
      transparent 1px 17px
    );
    mask-image: linear-gradient(180deg, black 0%, transparent 68%);
    -webkit-mask-image: linear-gradient(180deg, black 0%, transparent 68%);
  }

  .hs-marquee-top {
    position: relative;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.8rem;
    padding: 0.9rem 1.15rem 0.1rem;
  }

  .hs-marquee-kicker {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.42rem;
    margin: 0;
    color: var(--hs-ink);
    font-size: 0.78rem;
    font-weight: 600;
    line-height: 1.25;
  }

  .hs-marquee-live-dot {
    width: 0.5rem;
    height: 0.5rem;
    flex: none;
    border-radius: 999px;
    background: var(--hs-select);
    box-shadow: 0 0 0 3px rgb(255 218 70 / 0.16);
  }

  .hs-marquee-deadline {
    display: inline-flex;
    align-items: center;
    gap: 0.32rem;
    padding: 0.22rem 0.55rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.25rem;
    background: rgb(8 10 14 / 0.55);
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
  }

  .hs-marquee-deadline[data-urgent='true'] {
    border-color: rgb(245 158 11 / 0.58);
    background: rgb(245 158 11 / 0.14);
    color: #fcd34d;
  }

  .hs-marquee-deadline[data-open='false'] {
    opacity: 0.74;
  }

  .hs-marquee-teams {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 0.55rem 1rem;
    padding: 0.45rem 1.15rem 0.85rem;
  }

  .hs-marquee-team {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.9rem;
  }

  .hs-marquee-team[data-side='away'] {
    --hs-team-tint: var(--hs-away, var(--hs-rim));
    --hs-team-tint-2: var(--hs-away-2, var(--hs-rim-2));
  }

  .hs-marquee-team[data-side='home'] {
    --hs-team-tint: var(--hs-home, var(--hs-rim));
    --hs-team-tint-2: var(--hs-home-2, var(--hs-rim-2));
    flex-direction: row-reverse;
    text-align: right;
  }

  .hs-marquee-crest {
    display: grid;
    flex: none;
    place-items: center;
    width: clamp(4.4rem, 6.6vw, 6rem);
    height: clamp(4.4rem, 6.6vw, 6rem);
    padding: 0.4rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hs-team-tint) 52%, rgb(243 241 235 / 0.12));
    border-radius: 999px;
    background: radial-gradient(
      circle at 34% 28%,
      color-mix(in oklab, var(--hs-team-tint) 42%, #2c333f) 0%,
      color-mix(in oklab, var(--hs-team-tint-2) 12%, #131820) 60%,
      #0a0d12 100%
    );
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.2),
      0 20px 34px -20px rgb(0 0 0 / 0.95);
  }

  .hs-marquee-crest-light {
    border-color: rgb(243 241 235 / 0.35);
    background: radial-gradient(
      circle at 34% 28%,
      #f4f6f9 0%,
      color-mix(in oklab, var(--hs-team-tint) 45%, #c9d0d9) 62%,
      #8d97a5 100%
    );
  }

  .hs-marquee-crest :global(.team-logo[data-size='hero']) {
    width: 100%;
    height: 100%;
  }

  .hs-marquee-crest :global(.team-logo-img) {
    filter: drop-shadow(0 4px 9px rgb(0 0 0 / 0.6));
  }

  .hs-marquee-team-copy {
    display: grid;
    min-width: 0;
    gap: 0.16rem;
  }

  .hs-marquee-team-top {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  .hs-marquee-team[data-side='home'] .hs-marquee-team-top {
    justify-content: flex-end;
  }

  .hs-marquee-abbr {
    color: #ffffff;
    font-family: var(--hs-font-display);
    font-size: clamp(2.1rem, 3.6vw, 3.3rem);
    font-weight: 800;
    line-height: 0.82;
    letter-spacing: 0.015em;
    text-shadow: 0 2px 0 rgb(0 0 0 / 0.28);
  }

  .hs-marquee-you {
    display: inline-flex;
    align-items: center;
    padding: 0.16rem 0.4rem;
    border-radius: 0.2rem;
    background: var(--hs-ink);
    color: var(--hs-bg);
    font-family: var(--hs-font-body);
    font-size: 0.62rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hs-marquee-name {
    display: block;
    min-width: 0;
    overflow: hidden;
    color: color-mix(in oklab, var(--hs-ink) 80%, transparent);
    font-family: var(--hs-font-display);
    font-size: clamp(0.95rem, 1.35vw, 1.2rem);
    font-weight: 700;
    line-height: 1.08;
    letter-spacing: 0.045em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-marquee-team-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 0.5rem;
    color: var(--hs-muted);
    font-size: 0.75rem;
    font-weight: 500;
    line-height: 1.2;
  }

  .hs-marquee-team[data-side='home'] .hs-marquee-team-meta {
    justify-content: flex-end;
  }

  .hs-marquee-record {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.28rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.02em;
    font-variant-numeric: tabular-nums;
  }

  .hs-marquee-center {
    display: grid;
    place-items: center;
    gap: 0.16rem;
    padding-inline: 0.15rem;
  }

  .hs-marquee-at {
    display: grid;
    place-items: center;
    width: 2.85rem;
    height: 2.85rem;
    border: 1px solid color-mix(in oklab, var(--hs-select) 50%, var(--hs-line));
    border-radius: 999px;
    background: rgb(8 10 14 / 0.72);
    color: var(--hs-select);
    font-family: var(--hs-font-display);
    font-size: 1.55rem;
    font-weight: 800;
    line-height: 1;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.08);
  }

  .hs-marquee-date {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 0.92rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-marquee-slot {
    color: var(--hs-muted);
    font-size: 0.66rem;
    font-weight: 600;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .hs-marquee-footer {
    position: relative;
    z-index: 1;
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
    gap: 0.65rem 1rem;
    padding: 0.68rem 1.15rem 0.82rem;
    border-top: 1px solid var(--hs-line-soft);
    background: rgb(7 9 13 / 0.42);
  }

  .hs-marquee-context {
    display: grid;
    min-width: 0;
    gap: 0.35rem;
  }

  .hs-marquee-form-row,
  .hs-marquee-last {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.32rem 0.55rem;
    min-width: 0;
  }

  .hs-marquee-context-label {
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-weight: 600;
    line-height: 1.2;
  }

  .hs-marquee-opening {
    color: var(--hs-muted);
    font-size: 0.72rem;
  }

  .hs-marquee-form-pills {
    display: flex;
    align-items: center;
    gap: 0.18rem;
  }

  .hs-form-pill {
    display: inline-grid;
    place-items: center;
    width: 1.3rem;
    height: 1.3rem;
    border: 1px solid transparent;
    border-radius: 0.2rem;
    font-family: var(--hs-font-body);
    font-size: 0.64rem;
    font-weight: 800;
    line-height: 1;
    animation: hs-pill-in 220ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
  }

  @keyframes hs-pill-in {
    from {
      opacity: 0;
      transform: scale(0.6);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  .hs-form-pill[data-won='true'] {
    border-color: color-mix(in oklab, var(--hs-good) 50%, transparent);
    background: color-mix(in oklab, var(--hs-good) 20%, transparent);
    color: #4ade80;
  }

  .hs-form-pill[data-won='false'] {
    border-color: color-mix(in oklab, var(--hs-bad) 46%, transparent);
    background: color-mix(in oklab, var(--hs-bad) 18%, transparent);
    color: #f87171;
  }

  .hs-marquee-stat {
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .hs-marquee-stat strong {
    margin-left: 0.18rem;
    color: var(--hs-ink);
    font-weight: 700;
  }

  .hs-marquee-good {
    color: #4ade80 !important;
  }

  .hs-marquee-bad {
    color: #f87171 !important;
  }

  .hs-last-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.1rem 0.32rem;
    border-radius: 0.18rem;
    font-family: var(--hs-font-body);
    font-size: 0.62rem;
    font-weight: 800;
    line-height: 1.1;
  }

  .hs-last-badge[data-won='true'] {
    background: var(--hs-good);
    color: #07140b;
  }

  .hs-last-badge[data-won='false'] {
    background: var(--hs-bad);
    color: #ffffff;
  }

  .hs-last-score {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.08rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-last-opponent {
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-weight: 600;
  }

  .hs-marquee-actions {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-start;
    gap: 0.42rem;
  }

  .hs-marquee-actions :global(.ui-btn) {
    min-height: 2.5rem;
    padding-inline: 0.82rem;
    font-size: 0.78rem;
    white-space: nowrap;
  }

  .hs-marquee-actions :global(.ui-btn.hs-sim-cta[data-tone='primary']) {
    min-height: 2.95rem;
    padding-inline: 1.15rem;
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-family: var(--hs-font-display);
    font-size: 1.16rem;
    font-weight: 800;
    letter-spacing: 0.035em;
    text-transform: uppercase;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.36),
      0 10px 24px -12px rgb(255 218 70 / 0.72);
  }

  .hs-marquee-actions :global(.ui-btn.hs-sim-cta[data-tone='primary']:hover:not(:disabled)) {
    filter: brightness(1.06);
  }

  .hs-marquee-actions :global(.ui-btn.hs-sim-cta[data-tone='primary']:focus-visible) {
    outline-color: var(--hs-select);
  }

  .hs-marquee-live {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 0.45rem;
    margin: 0;
    padding: 0.5rem 1.15rem 0.58rem;
    border-top: 1px solid color-mix(in oklab, var(--hs-select) 34%, transparent);
    background: color-mix(in oklab, var(--hs-select) 8%, transparent);
    color: var(--hs-ink);
    font-size: 0.74rem;
    font-weight: 600;
    line-height: 1.25;
  }

  .hs-marquee-empty {
    display: grid;
    gap: 0.65rem;
    justify-items: start;
    padding: 1.35rem 1.2rem 1.4rem;
  }

  .hs-marquee-empty-title {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(2rem, 4vw, 3rem);
    font-weight: 800;
    line-height: 0.9;
    text-transform: uppercase;
  }

  @media (min-width: 980px) {
    .hs-marquee-footer {
      grid-template-columns: minmax(0, 1fr) auto;
    }

    .hs-marquee-actions {
      justify-content: flex-end;
    }
  }

  @media (max-width: 639px) {
    .hs-marquee::after {
      display: none;
    }

    .hs-marquee-top {
      padding: 0.8rem 0.8rem 0.1rem;
    }

    .hs-marquee-teams {
      gap: 0.3rem;
      padding: 0.45rem 0.75rem 0.75rem;
    }

    .hs-marquee-team,
    .hs-marquee-team[data-side='home'] {
      flex-direction: column;
      align-items: center;
      gap: 0.42rem;
      text-align: center;
    }

    .hs-marquee-team-copy {
      justify-items: center;
      gap: 0.12rem;
      width: 100%;
    }

    .hs-marquee-team-top,
    .hs-marquee-team[data-side='home'] .hs-marquee-team-top {
      justify-content: center;
    }

    .hs-marquee-team-meta,
    .hs-marquee-team[data-side='home'] .hs-marquee-team-meta {
      justify-content: center;
    }

    .hs-marquee-crest {
      width: 3.8rem;
      height: 3.8rem;
      padding: 0.26rem;
    }

    .hs-marquee-abbr {
      font-size: 1.85rem;
    }

    .hs-marquee-name {
      max-width: 100%;
      font-size: 0.78rem;
      line-height: 1.05;
      letter-spacing: 0.02em;
      text-overflow: clip;
      white-space: normal;
    }

    .hs-marquee-record {
      font-size: 1.08rem;
    }

    .hs-marquee-at {
      width: 2.2rem;
      height: 2.2rem;
      font-size: 1.1rem;
    }

    .hs-marquee-date {
      font-size: 0.74rem;
    }

    .hs-marquee-slot {
      display: none;
    }

    .hs-marquee-footer {
      padding: 0.62rem 0.8rem 0.78rem;
    }

    .hs-marquee-actions {
      justify-content: stretch;
    }

    .hs-marquee-actions :global(.ui-btn) {
      flex: 1 1 auto;
      min-height: 2.75rem;
    }

    .hs-marquee-actions :global(.ui-btn.hs-sim-cta[data-tone='primary']) {
      flex-basis: 100%;
      min-height: 3.05rem;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .hs-marquee-live .hs-marquee-live-dot {
      animation: hs-marquee-pulse 900ms ease-in-out infinite alternate;
    }

    @keyframes hs-marquee-pulse {
      from {
        opacity: 0.4;
        transform: scale(0.85);
      }
      to {
        opacity: 1;
        transform: scale(1.15);
      }
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-marquee-top {
      gap: 0.488rem 0.976rem;
      padding: 1.098rem 1.403rem 0.122rem;
    }
    .hs-marquee-kicker {
      gap: 0.305rem 0.5124rem;
      font-size: 0.9516rem;
    }
    .hs-marquee-deadline {
      gap: 0.3904rem;
      padding: 0.2684rem 0.671rem;
      font-size: 0.9144rem;
    }
    .hs-marquee-teams {
      gap: 0.671rem 1.22rem;
      padding: 0.549rem 1.403rem 1.037rem;
    }
    .hs-marquee-team {
      gap: 1.098rem;
    }
    .hs-marquee-crest {
      padding: 0.488rem;
    }
    .hs-marquee-team-copy {
      gap: 0.1952rem;
    }
    .hs-marquee-team-top {
      gap: 0.549rem;
    }
    .hs-marquee-you {
      padding: 0.1952rem 0.488rem;
      font-size: 0.8184rem;
    }
    .hs-marquee-team-meta {
      gap: 0.244rem 0.61rem;
      font-size: 0.915rem;
    }
    .hs-marquee-record {
      font-size: 1.4336rem;
    }
    .hs-marquee-center {
      gap: 0.1952rem;
      padding-inline: 0.183rem;
    }
    .hs-marquee-at {
      width: 3.534rem;
      height: 3.534rem;
      font-size: 1.6585rem;
    }
    .hs-marquee-date {
      font-size: 1.0856rem;
    }
    .hs-marquee-slot {
      font-size: 0.8382rem;
    }
    .hs-marquee-footer {
      gap: 0.793rem 1.22rem;
      padding: 0.8296rem 1.403rem 1.0004rem;
    }
    .hs-marquee-context {
      gap: 0.427rem;
    }
    .hs-marquee-form-row,
    .hs-marquee-last {
      gap: 0.3904rem 0.671rem;
    }
    .hs-marquee-context-label {
      font-size: 0.889rem;
    }
    .hs-marquee-opening {
      font-size: 0.9144rem;
    }
    .hs-marquee-form-pills {
      gap: 0.2196rem;
    }
    .hs-form-pill {
      font-size: 0.8128rem;
    }
    .hs-marquee-stat {
      font-size: 0.9144rem;
    }
    .hs-last-badge {
      padding: 0.122rem 0.3904rem;
      font-size: 0.8184rem;
    }
    .hs-last-score {
      font-size: 1.2096rem;
    }
    .hs-last-opponent {
      font-size: 0.9144rem;
    }
    .hs-marquee-actions {
      gap: 0.5124rem;
    }
    .hs-marquee-actions :global(.ui-btn) {
      padding-inline: 1.0004rem;
      font-size: 0.9516rem;
    }
    .hs-marquee-actions :global(.ui-btn.hs-sim-cta[data-tone='primary']) {
      padding-inline: 1.403rem;
      font-size: 1.2992rem;
    }
    .hs-marquee-live {
      gap: 0.549rem;
      padding: 0.61rem 1.403rem 0.7076rem;
      font-size: 0.9398rem;
    }
    .hs-marquee-empty {
      gap: 0.793rem;
      padding: 1.647rem 1.464rem 1.708rem;
    }
  }
</style>
