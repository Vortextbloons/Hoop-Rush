<script lang="ts">
  import type { UniverseRetirementRecord, UniverseState, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
  import { AlertTriangle, ArrowUpDown, Flag, TrendingDown, TrendingUp, Trophy } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { appearanceByPlayerIdOf } from './universe-presentation.js';
  import { identityForTeam } from './universe-presentation-teams.js';
  import {
    progressionRecapOf,
    progressionWatchlistOf,
    type ProgressionRecapRow,
    type ProgressionWatchEntry,
  } from './universe-progression.js';

  /**
   * The progression desk's two faces: the pre-run watchlist (who may
   * decline, break out, or retire) and the post-run recap (who actually
   * did). Renders nothing outside those two windows so callers can mount
   * it unconditionally next to the Run / Roll buttons.
   */
  let { run }: { run: UniverseState } = $props();

  const teamById = $derived(new Map<string, FranchiseUniverseTeam>(run.teams.map((team) => [team.teamId, team])));
  const appearanceByPlayerId = $derived(appearanceByPlayerIdOf(run));
  const watchlist = $derived(progressionWatchlistOf(run));
  const recap = $derived(progressionRecapOf(run));
  const showWatchlist = $derived(run.phase === 'progression-and-retirements' && !recap.completed);
  const showRecap = $derived(recap.completed && run.phase === 'next-season-setup');

  // Watchlist splits into three clean queues so a player's category lives in
  // the heading once, never repeated in every row.
  const riskEntries = $derived(watchlist.filter((entry) => entry.kind === 'retire' || entry.kind === 'decline'));
  const breakoutEntries = $derived(watchlist.filter((entry) => entry.kind === 'breakout'));
  const veteranEntries = $derived(watchlist.filter((entry) => entry.kind === 'veteran'));

  // One retirement list (your exits first, then league exits by overall) so
  // every retiree appears exactly once across the recap.
  const allRetirements = $derived.by(() => {
    const league = [...recap.leagueRetirements].sort(
      (left, right) => right.overall - left.overall || left.displayName.localeCompare(right.displayName),
    );
    return [...recap.userRetirements, ...league];
  });

  function deltaLabel(delta: number): string {
    return delta > 0 ? `+${String(delta)}` : String(delta);
  }

  function countLabel(shown: number, total: number): string {
    return total > shown ? `Top ${String(shown)} of ${String(total)}` : String(total);
  }
</script>

{#snippet teamTag(teamId: string, abbr: string)}
  <span class="hs-prog-team">
    <TeamLogo team={identityForTeam(teamId, teamById.get(teamId))} seasonKey={run.seasonKey} size="xs" />
    <span>{abbr}</span>
  </span>
{/snippet}

{#snippet watchRow(entry: ProgressionWatchEntry)}
  <li class="hs-prog-player" data-kind={entry.kind} data-user={entry.userTeam ? 'true' : undefined}>
    <span class="hs-prog-face" aria-hidden="true">
      <PlayerPortrait
        playerId={entry.playerId}
        displayName={entry.displayName}
        appearance={appearanceByPlayerId.get(entry.playerId)}
        variant="circle"
      />
    </span>
    <span class="hs-prog-player-copy">
      <span class="hs-prog-player-name">
        <strong>{entry.displayName}</strong>
        {#if entry.userTeam === false}
          {@render teamTag(entry.teamId, entry.teamAbbreviation)}
        {/if}
      </span>
      <span class="hs-prog-player-sub">
        {#if entry.kind === 'retire'}
          Career-ending {entry.injuryLabel ?? 'injury'} · Age {entry.age}
        {:else if entry.position !== ''}
          Age {entry.age} · {entry.position}
        {:else}
          Age {entry.age}
        {/if}
      </span>
    </span>
    {#if entry.kind === 'breakout' && entry.potentialOverall !== null}
      <span class="hs-prog-proj" aria-label={`${entry.overall} overall now, ${entry.potentialOverall} potential`}>
        <span class="hs-prog-proj-now">
          <strong>{entry.overall}</strong>
          <em>OVR</em>
        </span>
        <span class="hs-prog-proj-arrow" aria-hidden="true">→</span>
        <span class="hs-prog-proj-pot">
          <strong>{entry.potentialOverall}</strong>
          <em>POT</em>
        </span>
      </span>
    {:else}
      <span class="hs-prog-rating">
        <strong>{entry.overall}</strong>
        <em>OVR</em>
      </span>
    {/if}
  </li>
{/snippet}

{#snippet moverRow(row: ProgressionRecapRow, showTeam: boolean)}
  <li class="hs-prog-player" data-user={showTeam ? undefined : 'true'}>
    <span class="hs-prog-face" aria-hidden="true">
      <PlayerPortrait
        playerId={row.playerId}
        displayName={row.displayName}
        appearance={appearanceByPlayerId.get(row.playerId)}
        variant="circle"
      />
    </span>
    <span class="hs-prog-player-copy">
      <span class="hs-prog-player-name">
        <strong>{row.displayName}</strong>
        {#if showTeam}
          {@render teamTag(row.teamId, row.teamAbbreviation)}
        {/if}
      </span>
      <span class="hs-prog-player-sub">
        {row.overall} OVR · OFF {deltaLabel(row.offenseDelta)} · DEF {deltaLabel(row.defenseDelta)}
      </span>
    </span>
    <span
      class="hs-prog-delta"
      data-tone={row.delta > 0 ? 'good' : row.delta < 0 ? 'bad' : undefined}
      aria-label={`${deltaLabel(row.delta)} overall`}
    >
      {deltaLabel(row.delta)}
    </span>
  </li>
{/snippet}

{#snippet retiredRow(record: UniverseRetirementRecord)}
  {@const isUser = record.teamId === run.userTeamId}
  <li class="hs-prog-player" data-user={isUser ? 'true' : undefined}>
    <span class="hs-prog-face hs-prog-face-retired" aria-hidden="true">
      <PlayerPortrait
        playerId={record.playerId}
        displayName={record.displayName}
        appearance={appearanceByPlayerId.get(record.playerId)}
        variant="circle"
      />
    </span>
    <span class="hs-prog-player-copy">
      <span class="hs-prog-player-name">
        <strong>{record.displayName}</strong>
        {#if record.teamId !== null}
          {@render teamTag(record.teamId, teamById.get(record.teamId)?.abbreviation ?? record.teamId)}
        {/if}
      </span>
      <span class="hs-prog-player-sub">
        Age {record.age} · {record.overall} OVR{#if record.reason !== undefined}
          · {record.reason}
        {/if}
      </span>
    </span>
    <Flag size={15} class="hs-prog-retired-flag" aria-hidden="true" />
  </li>
{/snippet}

{#if showWatchlist}
  <section class="hs-prog-panel" aria-label="Progression watchlist">
    <header class="hs-prog-head">
      <div class="hs-prog-head-copy">
        <p class="hs-prog-kicker">Before you run it</p>
        <h3 class="hs-prog-title">Progression watchlist</h3>
      </div>
      <p class="hs-prog-lede">Who's trending up, who's at risk, and which veterans are nearing the end.</p>
    </header>

    {#if watchlist.length === 0}
      <p class="hs-prog-empty">No obvious risks — no career-ending injuries, aging veterans, or breakout candidates with real headroom.</p>
    {:else}
      <div
        class="hs-prog-watch-cols"
        data-cols={Number(riskEntries.length > 0) + Number(breakoutEntries.length > 0) + Number(veteranEntries.length > 0)}
      >
        {#if riskEntries.length > 0}
          <section class="hs-prog-group" data-tone="bad" aria-label="Decline and retirement risk">
            <header class="hs-prog-group-head">
              <AlertTriangle size={15} aria-hidden="true" />
              <h4>Decline &amp; retirement</h4>
              <span class="hs-prog-count">{riskEntries.length}</span>
            </header>
            <ul class="hs-prog-list">
              {#each riskEntries as entry (entry.playerId)}
                {@render watchRow(entry)}
              {/each}
            </ul>
          </section>
        {/if}

        {#if breakoutEntries.length > 0}
          <section class="hs-prog-group" data-tone="good" aria-label="Breakout watch">
            <header class="hs-prog-group-head">
              <TrendingUp size={15} aria-hidden="true" />
              <h4>Breakout watch</h4>
              <span class="hs-prog-count">{breakoutEntries.length}</span>
            </header>
            <ul class="hs-prog-list">
              {#each breakoutEntries as entry (entry.playerId)}
                {@render watchRow(entry)}
              {/each}
            </ul>
          </section>
        {/if}

        {#if veteranEntries.length > 0}
          <section class="hs-prog-group" data-tone="gold" aria-label="League veterans">
            <header class="hs-prog-group-head">
              <Trophy size={15} aria-hidden="true" />
              <h4>League veterans</h4>
              <span class="hs-prog-count">{veteranEntries.length}</span>
            </header>
            <ul class="hs-prog-list">
              {#each veteranEntries as entry (entry.playerId)}
                {@render watchRow(entry)}
              {/each}
            </ul>
          </section>
        {/if}
      </div>
    {/if}
  </section>
{:else if showRecap}
  <section class="hs-prog-panel" aria-label="Progression recap">
    <header class="hs-prog-head">
      <div class="hs-prog-head-copy">
        <p class="hs-prog-kicker">What just happened</p>
        <h3 class="hs-prog-title">Progression recap</h3>
      </div>
      <p class="hs-prog-lede">Every rating swing and retirement from this offseason, listed once.</p>
    </header>

    <div class="hs-prog-tiles">
      <section class="hs-prog-tile" data-tone="good" aria-label="Your risers">
        <header class="hs-prog-group-head">
          <TrendingUp size={15} aria-hidden="true" />
          <h4>Your risers</h4>
          <span class="hs-prog-count">{countLabel(recap.gainers.length, recap.gainerTotal)}</span>
        </header>
        {#if recap.gainers.length === 0}
          <p class="hs-prog-empty">No gains on your roster this offseason.</p>
        {:else}
          <ul class="hs-prog-list">
            {#each recap.gainers as row (row.playerId)}
              {@render moverRow(row, false)}
            {/each}
          </ul>
        {/if}
      </section>

      <section class="hs-prog-tile" data-tone="bad" aria-label="Your fallers">
        <header class="hs-prog-group-head">
          <TrendingDown size={15} aria-hidden="true" />
          <h4>Your fallers</h4>
          <span class="hs-prog-count">{countLabel(recap.losers.length, recap.loserTotal)}</span>
        </header>
        {#if recap.losers.length === 0}
          <p class="hs-prog-empty">Nobody on your roster lost overall.</p>
        {:else}
          <ul class="hs-prog-list">
            {#each recap.losers as row (row.playerId)}
              {@render moverRow(row, false)}
            {/each}
          </ul>
        {/if}
      </section>

      <section class="hs-prog-tile" data-tone="muted" aria-label="League movers">
        <header class="hs-prog-group-head">
          <ArrowUpDown size={15} aria-hidden="true" />
          <h4>League movers</h4>
          <span class="hs-prog-count">{countLabel(recap.leagueMovers.length, recap.leagueMoverTotal)}</span>
        </header>
        {#if recap.leagueMovers.length === 0}
          <p class="hs-prog-empty">No league-wide swings of 4+ rating points.</p>
        {:else}
          <ul class="hs-prog-list">
            {#each recap.leagueMovers as row (row.playerId)}
              {@render moverRow(row, true)}
            {/each}
          </ul>
        {/if}
      </section>

      <section class="hs-prog-tile" data-tone="neutral" aria-label="Retirements">
        <header class="hs-prog-group-head">
          <Flag size={15} aria-hidden="true" />
          <h4>Retirements</h4>
          <span class="hs-prog-count">{allRetirements.length}</span>
        </header>
        {#if allRetirements.length === 0}
          <p class="hs-prog-empty">Nobody retired this offseason.</p>
        {:else}
          <ul class="hs-prog-list hs-prog-retired-list">
            {#each allRetirements as record (record.playerId)}
              {@render retiredRow(record)}
            {/each}
          </ul>
        {/if}
      </section>
    </div>
  </section>
{/if}

<style>
  .hs-prog-panel {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }

  .hs-prog-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.3rem 1rem;
    min-width: 0;
  }

  .hs-prog-head-copy {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }

  .hs-prog-kicker {
    margin: 0;
    color: var(--hs-rim-text);
    font-family: var(--hs-font-body);
    font-size: var(--hs-text-label);
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .hs-prog-title {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.45rem, 2vw, 1.75rem);
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.95;
    text-transform: uppercase;
  }

  .hs-prog-lede {
    margin: 0;
    max-width: 54ch;
    color: var(--hs-muted);
    font-size: var(--hs-text-ui);
    line-height: 1.45;
  }

  .hs-prog-empty {
    margin: 0;
    padding: 0.55rem 0.15rem;
    color: var(--hs-muted);
    font-size: var(--hs-text-ui);
    line-height: 1.45;
  }

  /* Watchlist: three flat columns (one per queue) so category, age, rating,
     and ceiling each appear once per player. */
  .hs-prog-watch-cols {
    display: grid;
    gap: 0.85rem 1.15rem;
    align-items: start;
    min-width: 0;
  }

  @media (min-width: 960px) {
    .hs-prog-watch-cols {
      grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr));
    }
  }

  .hs-prog-group {
    display: grid;
    align-content: start;
    min-width: 0;
  }

  .hs-prog-group-head {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
    padding: 0.1rem 0.15rem 0.5rem;
    border-bottom: 1px solid var(--hs-line);
  }

  .hs-prog-group-head > :global(svg) {
    flex: none;
    color: var(--hs-muted);
  }

  .hs-prog-group[data-tone='bad'] .hs-prog-group-head > :global(svg),
  .hs-prog-tile[data-tone='bad'] .hs-prog-group-head > :global(svg) {
    color: var(--hs-bad);
  }

  .hs-prog-group[data-tone='good'] .hs-prog-group-head > :global(svg),
  .hs-prog-tile[data-tone='good'] .hs-prog-group-head > :global(svg) {
    color: var(--hs-good);
  }

  .hs-prog-group[data-tone='gold'] .hs-prog-group-head > :global(svg) {
    color: var(--hs-gold);
  }

  .hs-prog-tile[data-tone='muted'] .hs-prog-group-head > :global(svg),
  .hs-prog-tile[data-tone='neutral'] .hs-prog-group-head > :global(svg) {
    color: var(--hs-muted);
  }

  .hs-prog-group-head h4 {
    flex: 1 1 auto;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.02rem;
    font-weight: 800;
    letter-spacing: 0.045em;
    line-height: 1.1;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-prog-count {
    flex: none;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .hs-prog-list {
    display: grid;
    gap: 0;
    min-width: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-prog-player {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.55rem 0.15rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-prog-player:last-child {
    border-bottom: 0;
  }

  .hs-prog-player[data-user='true'] {
    padding-left: 0.55rem;
    box-shadow: inset 3px 0 0 var(--hs-rim);
  }

  .hs-prog-face {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.9rem;
    height: 2.9rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }

  .hs-prog-face :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }

  .hs-prog-face-retired {
    filter: grayscale(0.7);
    opacity: 0.72;
  }

  .hs-prog-player-copy {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
  }

  .hs-prog-player-name {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.2rem 0.4rem;
    min-width: 0;
  }

  .hs-prog-player-name strong {
    max-width: 100%;
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 1.05rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-prog-team {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 700;
    line-height: 1;
    white-space: nowrap;
  }

  .hs-prog-player-sub {
    color: var(--hs-muted);
    font-size: 0.8rem;
    line-height: 1.35;
    font-variant-numeric: tabular-nums;
  }

  .hs-prog-rating,
  .hs-prog-proj-now,
  .hs-prog-proj-pot {
    display: grid;
    flex: none;
    justify-items: end;
    line-height: 1;
  }

  .hs-prog-rating strong,
  .hs-prog-proj strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.55rem;
    font-weight: 800;
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }

  .hs-prog-rating em,
  .hs-prog-proj em {
    margin-top: 0.12rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-body);
    font-size: 0.62rem;
    font-style: normal;
    font-weight: 700;
    letter-spacing: 0.05em;
  }

  .hs-prog-proj {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.35rem;
  }

  .hs-prog-proj-now {
    justify-items: center;
  }

  .hs-prog-proj-pot {
    justify-items: center;
  }

  .hs-prog-proj-now strong {
    color: var(--hs-muted);
    font-size: 1.25rem;
  }

  .hs-prog-proj-arrow {
    color: var(--hs-dim);
    font-size: 0.95rem;
    line-height: 1;
  }

  .hs-prog-proj-pot strong,
  .hs-prog-proj-pot em {
    color: var(--hs-good);
  }

  .hs-prog-delta {
    display: grid;
    flex: none;
    place-items: center;
    min-width: 3rem;
    padding: 0.3rem 0.6rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.4rem;
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-prog-delta[data-tone='good'] {
    border-color: color-mix(in oklab, var(--hs-good) 45%, transparent);
    background: color-mix(in oklab, var(--hs-good) 12%, transparent);
    color: var(--hs-good);
  }

  .hs-prog-delta[data-tone='bad'] {
    border-color: color-mix(in oklab, var(--hs-bad) 45%, transparent);
    background: color-mix(in oklab, var(--hs-bad) 12%, transparent);
    color: var(--hs-bad);
  }

  :global(.hs-prog-retired-flag) {
    flex: none;
    color: var(--hs-dim);
  }

  /* Recap: a 2×2 grid of flat, square-ish data tiles separated by hairlines
     (no boxes nested inside boxes) so the same space carries bigger type. */
  .hs-prog-tiles {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    border-top: 1px solid var(--hs-line-soft);
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-prog-tile {
    display: grid;
    align-content: start;
    gap: 0.15rem;
    min-width: 0;
    padding: 0.7rem 0.15rem 0.8rem;
  }

  .hs-prog-tile + .hs-prog-tile {
    border-top: 1px solid var(--hs-line-soft);
  }

  @media (min-width: 760px) {
    .hs-prog-tiles {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .hs-prog-tile {
      padding: 0.8rem 1.15rem 0.9rem;
    }

    .hs-prog-tile:nth-child(odd) {
      padding-left: 0.15rem;
    }

    .hs-prog-tile:nth-child(even) {
      padding-right: 0.15rem;
      border-left: 1px solid var(--hs-line-soft);
    }

    .hs-prog-tile + .hs-prog-tile {
      border-top: 0;
    }

    .hs-prog-tile:nth-child(n + 3) {
      border-top: 1px solid var(--hs-line-soft);
    }
  }

  .hs-prog-retired-list {
    max-height: 19.5rem;
    overflow-y: auto;
    padding-right: 0.25rem;
    scrollbar-width: thin;
  }

  @media (max-width: 759px) {
    /* Stacked layout: the retired list flows with the page. */
    .hs-prog-retired-list {
      max-height: none;
      overflow: visible;
      padding-right: 0;
    }
  }

  @media (max-width: 400px) {
    .hs-prog-face {
      width: 2.45rem;
      height: 2.45rem;
    }

    .hs-prog-player-name strong {
      font-size: 0.98rem;
    }

    .hs-prog-proj {
      gap: 0.2rem;
    }
  }
</style>
