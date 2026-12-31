<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import {
    progressionRecapOf,
    progressionWatchlistOf,
    type ProgressionRecapRow,
  } from './hot-seat-progression.js';

  /**
   * The progression desk's two faces: the pre-run watchlist (who may
   * decline, break out, or retire) and the post-run recap (who actually
   * did). Renders nothing outside those two windows so callers can mount
   * it unconditionally next to the Run / Roll buttons.
   */
  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const watchlist = $derived(progressionWatchlistOf(run));
  const recap = $derived(progressionRecapOf(run));
  const showWatchlist = $derived(run.phase === 'progression-and-retirements' && !recap.completed);
  const showRecap = $derived(recap.completed && run.phase === 'next-season-setup');
  const retiredCount = $derived(recap.userRetirements.length + recap.leagueRetirements.length);

  function deltaLabel(delta: number): string {
    return delta > 0 ? `+${String(delta)}` : String(delta);
  }
</script>

{#snippet moverRow(row: ProgressionRecapRow)}
  <li class="hs-prog-row">
    <span class="min-w-0 flex-1">
      <strong class="block truncate text-xs font-bold text-[var(--hs-ink)]">
        {row.displayName}
        {#if row.userTeam === false}
          <span class="hs-mono-num font-semibold text-[var(--hs-muted)]">
            · {row.teamAbbreviation}
          </span>
        {/if}
      </strong>
      <span class="hs-mono-num block text-[0.6875rem] text-[var(--hs-muted)]">
        {row.overall} OVR · OFF {deltaLabel(row.offenseDelta)} · DEF {deltaLabel(row.defenseDelta)}
      </span>
    </span>
    <span
      class="hs-prog-delta"
      data-tone={row.delta > 0 ? 'positive' : row.delta < 0 ? 'negative' : undefined}
    >
      {deltaLabel(row.delta)}
    </span>
  </li>
{/snippet}

{#if showWatchlist}
  <Panel
    as="section"
    padding="md"
    class="hs-glass grid min-w-0 gap-3"
    aria-label="Progression watchlist"
  >
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p class="hs-kicker">Before you run it</p>
        <h3 class="m-0 font-display text-xl leading-none font-extrabold uppercase">
          Progression watchlist
        </h3>
        <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
          Who is most likely to decline, break out, or hang them up when progression runs.
        </p>
      </div>
      <Badge tone={watchlist.length > 0 ? 'accent' : 'neutral'}>
        {watchlist.length} flagged
      </Badge>
    </div>
    {#if watchlist.length === 0}
      <p class="m-0 text-xs text-[var(--hs-muted)]">
        No obvious risks — no career-ending injuries, aging veterans, or breakout candidates with
        real headroom.
      </p>
    {:else}
      <ul
        class="m-0 grid list-none gap-1.5 p-0"
        aria-label="Players at risk of decline or retirement, and breakout candidates"
      >
        {#each watchlist as entry (entry.playerId)}
          <li class="hs-prog-row" data-user={entry.userTeam ? 'true' : undefined}>
            <span class="min-w-0 flex-1">
              <strong class="block truncate text-xs font-bold text-[var(--hs-ink)]">
                {entry.displayName}
                {#if entry.userTeam === false}
                  <span class="hs-mono-num font-semibold text-[var(--hs-muted)]">
                    · {entry.teamAbbreviation}
                  </span>
                {/if}
              </strong>
              <span class="block text-[0.6875rem] text-[var(--hs-muted)]">{entry.reason}</span>
            </span>
            <span class="hs-mono-num text-[0.6875rem] font-bold text-[var(--hs-muted)]">
              {entry.overall} OVR · Age {entry.age}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </Panel>
{:else if showRecap}
  <Panel
    as="section"
    padding="md"
    class="hs-glass grid min-w-0 gap-3"
    aria-label="Progression recap"
  >
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p class="hs-kicker">What just happened</p>
        <h3 class="m-0 font-display text-xl leading-none font-extrabold uppercase">
          Progression recap
        </h3>
        <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
          Overall movement from this offseason — training, minutes, mentorship, and aging wrote
          these numbers.
        </p>
      </div>
      <Badge tone={retiredCount > 0 ? 'accent' : 'neutral'}>
        {retiredCount} retirement{retiredCount === 1 ? '' : 's'}
      </Badge>
    </div>

    {#if recap.userRetirements.length > 0 || recap.leagueRetirements.length > 0}
      <div class="grid gap-1.5" aria-label="Retirements">
        <p class="hs-kicker">Retired</p>
        <p class="m-0 text-xs leading-snug text-[var(--hs-muted)]">
          {#each recap.userRetirements as record (record.playerId)}
            <strong class="text-[var(--hs-ink)]">{record.displayName}</strong> ({record.age})
            {#if record.reason !== undefined}
              — {record.reason}
            {/if}
            <span aria-hidden="true"> · </span>
          {/each}
          {#each recap.leagueRetirements as record (record.playerId)}
            {record.displayName} ({record.age})
            <span aria-hidden="true"> · </span>
          {/each}
        </p>
      </div>
    {/if}

    <div class="hs-prog-cols">
      <div class="grid content-start gap-1.5">
        <p class="hs-kicker">Your risers</p>
        {#if recap.gainers.length === 0}
          <p class="m-0 text-xs text-[var(--hs-muted)]">No gains on your roster this offseason.</p>
        {:else}
          <ul class="m-0 grid list-none gap-1.5 p-0" aria-label="Your players who gained overall">
            {#each recap.gainers as row (row.playerId)}
              {@render moverRow(row)}
            {/each}
          </ul>
        {/if}
      </div>
      <div class="grid content-start gap-1.5">
        <p class="hs-kicker">Your fallers</p>
        {#if recap.losers.length === 0}
          <p class="m-0 text-xs text-[var(--hs-muted)]">Nobody on your roster lost overall.</p>
        {:else}
          <ul class="m-0 grid list-none gap-1.5 p-0" aria-label="Your players who lost overall">
            {#each recap.losers as row (row.playerId)}
              {@render moverRow(row)}
            {/each}
          </ul>
        {/if}
      </div>
    </div>

    {#if recap.leagueMovers.length > 0}
      <div class="grid gap-1.5">
        <p class="hs-kicker">League movers</p>
        <ul class="m-0 grid list-none gap-1.5 p-0" aria-label="Notable league-wide rating swings">
          {#each recap.leagueMovers as row (row.playerId)}
            {@render moverRow(row)}
          {/each}
        </ul>
      </div>
    {/if}
  </Panel>
{/if}

<style>
  .hs-prog-row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
    padding: 0.45rem 0.6rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.3rem;
    background: rgb(8 10 14 / 0.5);
  }
  .hs-prog-row[data-user='true'] {
    border-left: 3px solid var(--hs-rim);
  }
  .hs-prog-delta {
    flex: none;
    min-width: 2.4rem;
    padding: 0.18rem 0.45rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    text-align: center;
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 800;
    color: var(--hs-muted);
  }
  .hs-prog-delta[data-tone='positive'] {
    border-color: rgb(46 201 113 / 0.45);
    background: rgb(46 201 113 / 0.12);
    color: #7ee2a8;
  }
  .hs-prog-delta[data-tone='negative'] {
    border-color: rgb(239 77 77 / 0.5);
    background: rgb(239 77 77 / 0.12);
    color: #fca5a5;
  }
  .hs-prog-cols {
    display: grid;
    gap: 0.9rem;
    min-width: 0;
  }
  @media (min-width: 720px) {
    .hs-prog-cols {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
