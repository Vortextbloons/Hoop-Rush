<script lang="ts">
  import type { Snippet } from 'svelte';
  import TeamLogo from '../TeamLogo.svelte';
  import {
    SEASON_WEEKDAYS,
    seasonGameAriaLabel,
    type SeasonCalendarCell,
    type SeasonCalendarGame,
    type SeasonCalendarMonth,
    type SeasonCalendarOffCell,
  } from './season-calendar.ts';

  let {
    cells,
    months = null,
    activeMonthKey = null,
    onMonthSelect = undefined,
    label = 'Season schedule',
    onSelectGame = undefined,
    offDay = null,
  }: {
    /** Cells from `buildSeasonMonthCells` (same-day games grouped per day). */
    cells: readonly SeasonCalendarCell[];
    months?: readonly SeasonCalendarMonth[] | null;
    activeMonthKey?: string | null;
    onMonthSelect?: ((monthKey: string) => void) | undefined;
    /** Accessible name for the calendar, e.g. "October 2024 schedule". */
    label?: string;
    onSelectGame?: ((key: string) => void) | undefined;
    /** Owner rendering for non-game days (practice/rest icons, wide layout). */
    offDay?: Snippet<[SeasonCalendarOffCell]> | null;
  } = $props();
</script>

{#snippet gameButton(game: SeasonCalendarGame)}
  <button
    type="button"
    class="game"
    data-venue={game.isHome ? 'home' : 'away'}
    data-next={game.isNext ? 'true' : undefined}
    data-result={game.result ?? undefined}
    data-selected={game.selected ? 'true' : undefined}
    data-preview={game.inPreview ? 'true' : undefined}
    data-pop={game.justPlayed ? 'true' : undefined}
    disabled={game.disabled === true}
    aria-pressed={game.selected === true}
    aria-label={seasonGameAriaLabel(game)}
    onclick={() => onSelectGame?.(game.key)}
  >
    <span class="g-date">
      <strong>{game.dateLabel}</strong>
      {#if game.slotLabel}<em>{game.slotLabel}</em>{/if}
    </span>
    <span class="g-venue">{game.isHome ? 'HOME' : 'AWAY'}</span>
    <span class="g-logo">
      {#if game.opponentTeam}
        <TeamLogo
          team={game.opponentTeam}
          seasonKey={game.seasonKey ?? undefined}
          size="lg"
          className="g-logo-el"
        />
      {/if}
    </span>
    <span class="g-opp">
      <strong class="abbr">{game.opponentTeam?.abbreviation ?? ''}</strong>
      <strong class="name">{game.isHome ? 'vs' : '@'} {game.opponentDisplayName}</strong>
      {#if game.detailLabel}<em class="detail">{game.detailLabel}</em>{/if}
      {#if game.scoreLabel ?? game.slotLabel}
        <em class="sub">{game.scoreLabel ?? game.slotLabel}</em>
      {/if}
    </span>
    <span class="g-status">
      {#if game.isNext}
        <b class="next">NEXT</b>
      {:else if game.result}
        <b class="wl" data-won={game.result === 'win' ? 'true' : 'false'}>
          {game.result === 'win' ? 'W' : 'L'}{#if game.scoreLabel}<em> {game.scoreLabel}</em>{/if}
        </b>
      {:else}
        <span class="vs">{game.isHome ? 'VS' : '@'}</span>
        {#if game.slotLabel}<span class="up">{game.slotLabel}</span>{/if}
      {/if}
    </span>
  </button>
{/snippet}

<div class="cal" aria-label={label}>
  {#if months !== null && months.length > 0}
    <div class="cal-months" role="tablist" aria-label="Schedule months">
      {#each months as month (month.key)}
        {@const active = month.key === activeMonthKey}
        <button
          type="button"
          role="tab"
          aria-selected={active}
          class="cal-month-btn"
          data-active={active ? 'true' : undefined}
          onclick={() => onMonthSelect?.(month.key)}
        >
          <span class="cal-month-name">{month.shortLabel}</span>
          {#if month.meta}
            <span class="cal-month-meta">{month.meta}</span>
          {/if}
        </button>
      {/each}
    </div>
  {/if}

  <div class="cal-weekdays" aria-hidden="true">
    {#each SEASON_WEEKDAYS as weekday (weekday)}
      <span>{weekday}</span>
    {/each}
  </div>

  <div class="cal-body">
    {#each cells as cell (cell.key)}
      {#if cell.kind === 'empty'}
        <div class="cell cell-empty" aria-hidden="true"></div>
      {:else if cell.kind === 'off'}
        <div class="cell cell-off" title={cell.title ?? undefined}>
          <span class="cell-date">{cell.dateLabel}</span>
          {#if offDay !== null}
            <div class="off-slot" aria-hidden="true">{@render offDay(cell)}</div>
          {/if}
        </div>
      {:else}
        <div class="cell-game">
          {#each cell.games as game (game.key)}
            {@render gameButton(game)}
          {/each}
        </div>
      {/if}
    {/each}
  </div>
</div>

<style>
  .cal {
    --cal-line-soft: var(--rw-line-soft, rgb(255 255 255 / 0.06));
    --cal-lime: var(--rw-lime, #d4f536);
    display: grid;
    gap: 0.65rem;
    color: var(--rw-ink, #f8f9fb);
  }

  /* Month tabs */
  .cal-months {
    display: flex;
    gap: 0.25rem;
    overflow-x: auto;
    padding-bottom: 0.1rem;
  }

  .cal-month-btn {
    display: inline-flex;
    flex: none;
    align-items: baseline;
    gap: 0.38rem;
    padding: 0.4rem 0.78rem;
    border: 1px solid var(--rw-line, rgb(255 255 255 / 0.11));
    border-radius: 0.2rem;
    background: var(--rw-bg-elev, #16171d);
    color: var(--rw-muted, #9ca3b0);
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease;
  }

  .cal-month-btn:hover {
    background: var(--rw-bg-hover, #242731);
    color: var(--rw-ink, #f8f9fb);
  }

  .cal-month-btn:focus-visible {
    outline: 2px solid var(--cal-lime);
    outline-offset: 1px;
  }

  .cal-month-btn[data-active='true'] {
    border-color: #ffffff;
    background: #ffffff;
    color: #0b0d10;
  }

  .cal-month-name {
    font-family: var(--font-display);
    font-size: 0.92rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .cal-month-meta {
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    opacity: 0.78;
  }

  .cal-weekdays,
  .cell-empty,
  .cell-off {
    display: none;
  }

  /* Narrow layout: one game row per fixture (same-day games included). */
  .cal-body {
    display: grid;
    gap: 0.32rem;
  }

  .cell-game {
    display: grid;
    gap: 0.32rem;
  }

  .game {
    display: grid;
    grid-template-areas: 'date venue logo opp status';
    grid-template-columns: 3.5rem 2.9rem 1.85rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.45rem;
    padding: 0.58rem 0.62rem;
    border: 1px solid var(--cal-line-soft);
    border-left-width: 4px;
    border-radius: 0.22rem;
    background: var(--rw-bg-elev, #16171d);
    color: var(--rw-ink, #f8f9fb);
    text-align: left;
    cursor: pointer;
  }

  .game[data-venue='home'] {
    border-left-color: var(--rw-home-bright, #1562b6);
  }
  .game[data-venue='away'] {
    border-left-color: var(--rw-away-bright, #a11435);
  }
  .game[data-next='true'] {
    border-left-color: var(--cal-lime);
    background: linear-gradient(90deg, rgb(212 245 54 / 0.12), #181a21 60%);
  }
  .game[data-selected='true'] {
    outline: 2px solid #ffffff;
    outline-offset: -2px;
  }
  .game[data-preview='true'] {
    box-shadow: inset 0 0 0 2px rgb(212 245 54 / 0.72);
  }
  .game:hover:not(:disabled) {
    filter: brightness(1.14);
  }
  .game:focus-visible {
    outline: 2px solid var(--cal-lime);
    outline-offset: 1px;
  }
  .game:disabled {
    cursor: wait;
    opacity: 0.75;
  }

  .g-date {
    grid-area: date;
    display: grid;
    line-height: 1.1;
  }
  .g-date strong {
    font-size: 0.72rem;
  }
  .g-date em,
  .g-venue,
  .detail,
  .up {
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-style: normal;
    font-weight: 800;
  }
  .g-date em,
  .detail {
    color: var(--rw-dim, #6e7584);
  }
  .g-venue {
    grid-area: venue;
    color: var(--rw-muted, #9ca3b0);
  }

  .g-logo {
    grid-area: logo;
    display: grid;
    place-items: center;
    width: 1.85rem;
    height: 1.85rem;
  }
  .g-logo :global(.team-logo[data-size='lg']) {
    width: 1.85rem;
    height: 1.85rem;
  }

  .g-opp {
    grid-area: opp;
    display: grid;
    min-width: 0;
    line-height: 1.15;
  }
  .g-opp .name {
    font-family: var(--font-display);
    font-size: 0.96rem;
    font-weight: 800;
    text-transform: uppercase;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .abbr,
  .sub,
  .vs {
    display: none;
  }

  .g-status {
    grid-area: status;
    display: inline-flex;
    align-items: center;
  }
  .up {
    color: var(--rw-dim, #6e7584);
    font-weight: 700;
  }
  .next,
  .wl {
    display: inline-flex;
    align-items: center;
    padding: 0.06rem 0.28rem;
    border-radius: 0.14rem;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
  }
  .next {
    padding-inline: 0.3rem;
    background: var(--cal-lime);
    color: #0b0d10;
    letter-spacing: 0.06em;
  }
  .wl em {
    font-style: normal;
  }
  .wl[data-won='true'] {
    background: #22c55e;
    color: #07140b;
  }
  .wl[data-won='false'] {
    background: #ef4444;
    color: #ffffff;
  }

  /* Wide layout: month grid tiles; off days (with owner icons) return. */
  @media (min-width: 760px) {
    .cal-weekdays {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 2px;
      padding: 0.18rem 0;
    }
    .cal-weekdays span {
      color: var(--rw-dim, #6e7584);
      font-family: var(--font-mono);
      font-size: 0.56rem;
      font-weight: 800;
      letter-spacing: 0.1em;
      text-align: center;
    }
    .cal-body {
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 2px;
      padding: 2px;
      background: #07080b;
      border: 1px solid rgb(255 255 255 / 0.15);
      border-radius: 0.2rem;
    }
    .cell {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 6.15rem;
      padding: 0.45rem 0.52rem;
      border-radius: 0.08rem;
      text-align: left;
    }
    .cell-empty {
      display: block;
      background: #131419;
    }
    .cell-off {
      display: flex;
      background: #22242b;
      box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.04);
    }
    .cell-date {
      color: rgb(255 255 255 / 0.62);
      font-family: var(--font-sans);
      font-size: 0.66rem;
      font-weight: 700;
    }
    .off-slot {
      align-self: flex-end;
    }
    /* One grid cell per day; same-day games stack as selectable buttons. */
    .cell-game {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-height: 6.15rem;
    }
    .game {
      grid-template-areas:
        'date status'
        'opp logo';
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-rows: auto 1fr;
      flex: 1 1 auto;
      align-items: start;
      min-height: 0;
      padding: 0.45rem 0.52rem;
      border: 0;
      border-radius: 0.08rem;
      color: #f8f9fb;
    }
    .cell-game:has(> .game:nth-child(2)) .game {
      padding: 0.35rem 0.45rem;
    }
    .cell-game:has(> .game:nth-child(2)) .g-logo {
      width: 1.9rem;
      height: 1.9rem;
    }
    .cell-game:has(> .game:nth-child(2)) .g-logo :global(.team-logo[data-size='lg']) {
      width: 1.9rem;
      height: 1.9rem;
    }
    .cell-game:has(> .game:nth-child(2)) .abbr {
      font-size: 0.95rem;
    }
    .game[data-venue='home'] {
      background: var(--rw-home, #0a4482);
    }
    .game[data-venue='away'] {
      background: var(--rw-away, #7f0d2b);
    }
    .game[data-next='true'] {
      background: var(--rw-home-bright, #1562b6);
      box-shadow: inset 0 0 0 2px var(--cal-lime);
    }
    .game[data-venue='away'][data-next='true'] {
      background: var(--rw-away-bright, #c8143b);
    }
    .game[data-result='win'] {
      box-shadow: inset 0 -3px 0 #22c55e;
    }
    .game[data-result='loss'] {
      filter: saturate(0.75) brightness(0.88);
      box-shadow: inset 0 -3px 0 #ef4444;
    }
    .game:focus-visible {
      outline-offset: -2px;
    }
    .g-date strong {
      color: rgb(255 255 255 / 0.9);
      font-family: var(--font-sans);
      font-size: 0.66rem;
      font-weight: 700;
    }
    .g-date em,
    .g-venue,
    .detail,
    .up,
    .wl em,
    .g-opp .name {
      display: none;
    }
    .abbr,
    .sub,
    .vs {
      display: block;
    }
    .g-logo {
      align-self: end;
      width: 3.15rem;
      height: 3.15rem;
    }
    .g-logo :global(.team-logo[data-size='lg']) {
      width: 3.15rem;
      height: 3.15rem;
    }
    .vs {
      color: rgb(255 255 255 / 0.68);
      font-family: var(--font-mono);
      font-size: 0.56rem;
      font-weight: 800;
    }
    .g-opp {
      align-self: end;
      line-height: 1.05;
    }
    .abbr {
      font-family: var(--font-display);
      font-size: 1.2rem;
      font-weight: 800;
      letter-spacing: 0.03em;
    }
    .sub {
      color: rgb(255 255 255 / 0.88);
      font-family: var(--font-mono);
      font-size: 0.58rem;
      font-style: normal;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
  }

  @media (min-width: 760px) and (prefers-reduced-motion: no-preference) {
    .game[data-pop='true'] {
      animation: season-tile-pop 340ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    @keyframes season-tile-pop {
      0% {
        transform: scale(1.06);
        filter: brightness(1.45);
      }
      100% {
        transform: scale(1);
        filter: brightness(1);
      }
    }
  }
</style>
