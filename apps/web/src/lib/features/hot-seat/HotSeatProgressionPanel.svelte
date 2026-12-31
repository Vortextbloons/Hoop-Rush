<script lang="ts">
  import type { HotSeatState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { AlertTriangle, Flag, TrendingDown, TrendingUp, Trophy } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';

  const teamById = $derived(new Map<string, HotSeatTeam>(run.teams.map((t) => [t.teamId, t])));

  function identityFor(teamId: string) {
    const team = teamById.get(teamId);
    if (team !== undefined) return teamIdentityOf(team);
    return {
      teamId: teamId as HotSeatTeam['teamId'],
      abbreviation: teamId.slice(0, 3).toUpperCase(),
      colors: teamColorsOf(teamId),
    };
  }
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

  type WatchKind = 'retire' | 'breakout' | 'veteran' | 'decline';

  function watchKindOf(entry: {
    readonly reason: string;
    readonly careerEnding: boolean;
  }): WatchKind {
    if (entry.careerEnding) return 'retire';
    if (entry.reason.startsWith('Breakout')) return 'breakout';
    if (entry.reason.includes('veteran star')) return 'veteran';
    return 'decline';
  }
</script>

{#snippet moverRow(row: ProgressionRecapRow)}
  <li class="hs-prog-row">
    <span class="hs-prog-face" aria-hidden="true">
      <PlayerPortrait playerId={row.playerId} displayName={row.displayName} variant="circle" />
    </span>
    <span class="min-w-0 flex-1">
      <strong class="hs-prog-name">
        {row.displayName}
        {#if row.userTeam === false}
          <TeamLogo team={identityFor(row.teamId)} seasonKey={run.seasonKey} size="xs" />
          <span class="hs-mono-num font-semibold text-[var(--hs-muted)]">
            · {row.teamAbbreviation}
          </span>
        {/if}
      </strong>
      <span class="hs-prog-sub">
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
        <h3 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
          Progression watchlist
        </h3>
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
        class="m-0 grid list-none gap-0 p-0"
        aria-label="Players at risk of decline or retirement, and breakout candidates"
      >
        {#each watchlist as entry (entry.playerId)}
          {@const kind = watchKindOf(entry)}
          <li class="hs-prog-row" data-user={entry.userTeam ? 'true' : undefined} data-kind={kind}>
            <span class="hs-prog-face" aria-hidden="true">
              <PlayerPortrait
                playerId={entry.playerId}
                displayName={entry.displayName}
                variant="circle"
              />
            </span>
            <span class="min-w-0 flex-1">
              <strong class="hs-prog-name">
                {entry.displayName}
                {#if entry.userTeam === false}
                  <TeamLogo team={identityFor(entry.teamId)} seasonKey={run.seasonKey} size="xs" />
                  <span class="hs-mono-num font-semibold text-[var(--hs-muted)]">
                    · {entry.teamAbbreviation}
                  </span>
                {/if}
              </strong>
              <span class="hs-prog-sub">{entry.reason}</span>
            </span>
            <span class="hs-prog-kind" data-kind={kind} aria-hidden="true">
              {#if kind === 'breakout'}
                <TrendingUp size={15} />
              {:else if kind === 'retire'}
                <AlertTriangle size={15} />
              {:else if kind === 'veteran'}
                <Trophy size={15} />
              {:else}
                <TrendingDown size={15} />
              {/if}
            </span>
            <span class="hs-prog-ovr">
              <strong>{entry.overall} OVR</strong>
              <span>Age {entry.age}</span>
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
        <h3 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
          Progression recap
        </h3>
      </div>
      <Badge tone={retiredCount > 0 ? 'accent' : 'neutral'}>
        {retiredCount} retirement{retiredCount === 1 ? '' : 's'}
      </Badge>
    </div>

    {#if recap.userRetirements.length > 0 || recap.leagueRetirements.length > 0}
      <div class="grid gap-2" aria-label="Retirements">
        <p class="hs-kicker">Retired</p>
        <ul class="hs-retired-grid">
          {#each [
            ...recap.userRetirements.map((record) => ({ record, user: true })),
            ...recap.leagueRetirements.map((record) => ({ record, user: false })),
          ] as item (item.record.playerId)}
            {@const record = item.record}
            <li class="hs-retired-row" data-user={item.user ? 'true' : undefined}>
              <span class="hs-prog-face hs-prog-face-retired" aria-hidden="true">
                <PlayerPortrait
                  playerId={record.playerId}
                  displayName={record.displayName}
                  variant="circle"
                />
              </span>
              <span class="min-w-0 flex-1">
                <strong class="hs-prog-name">
                  {record.displayName}
                  {#if record.teamId !== null}
                    <TeamLogo
                      team={identityFor(record.teamId)}
                      seasonKey={run.seasonKey}
                      size="xs"
                    />
                  {/if}
                </strong>
                <span class="hs-prog-sub">
                  Age {record.age} · {record.overall} OVR{#if record.reason !== undefined}
                    · {record.reason}
                  {/if}
                </span>
              </span>
              <Flag size={14} class="hs-retired-flag" aria-hidden="true" />
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    <div
      class="hs-prog-cols"
      data-single={recap.gainers.length === 0 || recap.losers.length === 0 ? 'true' : undefined}
    >
      <div class="grid content-start gap-1.5">
        <p class="hs-kicker">Your risers</p>
        {#if recap.gainers.length === 0}
          <p class="m-0 text-xs text-[var(--hs-muted)]">No gains on your roster this offseason.</p>
        {:else}
          <ul class="m-0 grid list-none gap-0 p-0" aria-label="Your players who gained overall">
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
          <ul class="m-0 grid list-none gap-0 p-0" aria-label="Your players who lost overall">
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
        <ul
          class="hs-prog-movers m-0 grid list-none gap-0 p-0"
          aria-label="Notable league-wide rating swings"
        >
          {#each recap.leagueMovers as row (row.playerId)}
            {@render moverRow(row)}
          {/each}
        </ul>
      </div>
    {/if}
  </Panel>
{/if}

<style>
  /* Borderless rows divided by hairlines (no boxed wells). */
  .hs-prog-row {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    min-width: 0;
    padding: 0.65rem 0.2rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-prog-row[data-user='true'] {
    box-shadow: inset 3px 0 0 var(--hs-rim);
  }
  .hs-prog-face {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2.9rem;
    height: 2.9rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-prog-name {
    display: block;
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.95rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-prog-sub {
    display: block;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-prog-kind {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.05);
    color: var(--hs-muted);
  }
  .hs-prog-kind[data-kind='breakout'] {
    border-color: rgb(46 201 113 / 0.45);
    background: rgb(46 201 113 / 0.12);
    color: #7ee2a8;
  }
  .hs-prog-kind[data-kind='decline'],
  .hs-prog-kind[data-kind='retire'] {
    border-color: rgb(239 77 77 / 0.45);
    background: rgb(239 77 77 / 0.12);
    color: #fca5a5;
  }
  .hs-prog-kind[data-kind='veteran'] {
    border-color: color-mix(in oklab, var(--hs-gold) 50%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 12%, transparent);
    color: var(--hs-gold-bright);
  }
  .hs-prog-ovr {
    display: grid;
    flex: none;
    justify-items: end;
    gap: 0.05rem;
    line-height: 1;
  }
  .hs-prog-ovr strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-prog-ovr span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    white-space: nowrap;
  }
  @media (max-width: 480px) {
    .hs-prog-kind {
      display: none;
    }
    .hs-prog-face {
      width: 2.5rem;
      height: 2.5rem;
    }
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
