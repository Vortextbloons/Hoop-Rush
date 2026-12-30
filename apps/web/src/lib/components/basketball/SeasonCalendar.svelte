<script lang="ts">
  import type { Snippet } from 'svelte';
  import TeamLogo from '../TeamLogo.svelte';
  import {
    SEASON_WEEKDAYS,
    buildSeasonCalendarSections,
    seasonGameAriaLabel,
    seasonGameOpponentPrefix,
    seasonGameVenue,
    type SeasonCalendarGame,
    type SeasonCalendarMonth,
    type SeasonCalendarOffCell,
  } from './season-calendar.ts';

  let {
    games,
    months,
    label = 'Season schedule',
    onSelectGame = undefined,
    offDay = null,
    offDayTitle = undefined,
  }: {
    /** Every game across the season; bucketed into months by `monthKey`. */
    games: readonly SeasonCalendarGame[];
    /** Month headers in schedule order (from `buildSeasonMonths`). */
    months: readonly SeasonCalendarMonth[];
    /** Accessible name for the calendar, e.g. "2024-25 schedule". */
    label?: string;
    onSelectGame?: ((key: string) => void) | undefined;
    /** Owner rendering for non-game days (practice/rest icons). */
    offDay?: Snippet<[SeasonCalendarOffCell]> | null;
    /** Optional tooltip copy for non-game days, keyed by month + day. */
    offDayTitle?: (cell: {
      readonly monthKey: string;
      readonly day: number;
      readonly label: string;
    }) => string | null;
  } = $props();

  const sections = $derived(buildSeasonCalendarSections({ months, games, offDayTitle }));
  const nextGameKey = $derived(games.find((game) => game.isNext)?.key ?? null);
  const selectedGameKey = $derived(games.find((game) => game.selected)?.key ?? null);
  const lastPlayedKey = $derived(
    [...games].reverse().find((game) => game.result !== null)?.key ?? null,
  );

  let viewport = $state<HTMLDivElement | null>(null);
  let activeMonthKey = $state('');
  let didInitialScroll = false;
  let previousNextKey: string | null = null;

  function prefersReducedMotion(): boolean {
    return (
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function queryGame(container: HTMLElement, key: string): HTMLElement | null {
    return (
      [...container.querySelectorAll<HTMLElement>('[data-game-key]')].find(
        (element) => element.dataset.gameKey === key,
      ) ?? null
    );
  }

  function queryMonthHead(container: HTMLElement, monthKey: string): HTMLElement | null {
    return (
      [...container.querySelectorAll<HTMLElement>('[data-month-head]')].find(
        (element) => element.dataset.monthHead === monthKey,
      ) ?? null
    );
  }

  function scrollGameIntoView(
    container: HTMLElement,
    key: string,
    align: 'center' | 'nearest',
    behavior: ScrollBehavior,
  ): void {
    const target = queryGame(container, key);
    if (target === null) return;
    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    if (align === 'nearest') {
      const visible =
        targetRect.bottom > containerRect.top + 44 && targetRect.top < containerRect.bottom - 8;
      if (visible) return;
    }
    const offset =
      align === 'center'
        ? (container.clientHeight - targetRect.height) * 0.35
        : 0.5 * (container.clientHeight - targetRect.height);
    const top = container.scrollTop + (targetRect.top - containerRect.top) - Math.max(0, offset);
    container.scrollTo({ top: Math.max(0, top), behavior });
  }

  function syncActiveMonth(): void {
    const container = viewport;
    if (container === null) return;
    const containerTop = container.getBoundingClientRect().top;
    let current = '';
    for (const head of container.querySelectorAll<HTMLElement>('[data-month-head]')) {
      if (head.getBoundingClientRect().top <= containerTop + 44) {
        current = head.dataset.monthHead ?? current;
      } else {
        break;
      }
    }
    if (current !== '' && current !== activeMonthKey) activeMonthKey = current;
  }

  function jumpToMonth(monthKey: string): void {
    const container = viewport;
    if (container === null) return;
    const head = queryMonthHead(container, monthKey);
    if (head === null) return;
    const top =
      container.scrollTop +
      (head.getBoundingClientRect().top - container.getBoundingClientRect().top);
    container.scrollTo({
      top: Math.max(0, top),
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
    activeMonthKey = monthKey;
  }

  $effect(() => {
    const container = viewport;
    const key = nextGameKey;
    if (container === null) return;
    if (!didInitialScroll) {
      didInitialScroll = true;
      const initialKey = key ?? selectedGameKey ?? lastPlayedKey;
      if (initialKey !== null) {
        scrollGameIntoView(container, initialKey, 'center', 'auto');
        syncActiveMonth();
      }
      previousNextKey = key;
      return;
    }
    if (key !== null && key !== previousNextKey) {
      previousNextKey = key;
      scrollGameIntoView(container, key, 'nearest', prefersReducedMotion() ? 'auto' : 'smooth');
      syncActiveMonth();
    }
  });
</script>

{#snippet gameButton(game: SeasonCalendarGame)}
  {@const venue = seasonGameVenue(game)}
  {@const prefix = seasonGameOpponentPrefix(game)}
  <button
    type="button"
    class="game"
    data-game-key={game.key}
    data-venue={venue === 'neutral' ? undefined : venue}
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
      <strong class="name">{prefix ? `${prefix} ` : ''}{game.opponentDisplayName}</strong>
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
      {:else if prefix}
        <span class="vs">{prefix === 'vs' ? 'VS' : '@'}</span>
        {#if game.slotLabel}<span class="up">{game.slotLabel}</span>{/if}
      {/if}
    </span>
  </button>
{/snippet}

<div class="cal" data-has-offday={offDay !== null ? 'true' : 'false'} aria-label={label}>
  {#if months.length > 1}
    <div class="cal-jump" role="group" aria-label="Jump to month">
      {#each months as month (month.key)}
        {@const active = month.key === activeMonthKey}
        <button
          type="button"
          class="cal-jump-btn"
          data-active={active ? 'true' : undefined}
          aria-label={`Jump to ${month.label}`}
          onclick={() => jumpToMonth(month.key)}
        >
          <span class="cal-jump-name">{month.shortLabel}</span>
          {#if month.meta}
            <span class="cal-jump-meta">{month.meta}</span>
          {/if}
        </button>
      {/each}
    </div>
  {/if}

  <div class="cal-viewport" bind:this={viewport} onscroll={syncActiveMonth}>
    {#each sections as section (section.month.key)}
      <section class="cal-month" aria-label={section.month.label}>
        <header class="cal-month-head" data-month-head={section.month.key}>
          <h3 class="cal-month-title">{section.month.label}</h3>
          {#if section.month.meta}
            <span class="cal-month-meta">{section.month.meta}</span>
          {/if}
        </header>

        <div class="cal-weekdays" aria-hidden="true">
          {#each SEASON_WEEKDAYS as weekday (weekday)}
            <span>{weekday}</span>
          {/each}
        </div>

        <div class="cal-grid">
          {#each section.cells as cell (cell.key)}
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
      </section>
    {/each}
  </div>
</div>

<style>
  .cal {
    /* Semantic app theme first (orange default, Havoc navy/gold), then shared
       broadcast tokens, then Rewrite's --rw-* aliases, then literals. Inside
       .broadcast-root the --color-* vars are remapped to Rewrite lime/obsidian. */
    --cal-line: var(--color-border, var(--bcast-line, var(--rw-line, rgb(255 255 255 / 0.11))));
    --cal-line-soft: var(
      --color-line-soft,
      var(--bcast-line-soft, var(--rw-line-soft, rgb(255 255 255 / 0.06)))
    );
    --cal-line-strong: var(
      --color-border-strong,
      var(--bcast-line-strong, var(--rw-line-strong, rgb(255 255 255 / 0.2)))
    );
    --cal-bg-deep: var(--color-background, var(--bcast-bg, var(--rw-bg, #0c0d11)));
    --cal-bg-elev: var(--color-surface-1, var(--bcast-bg-elev, var(--rw-bg-elev, #16171d)));
    --cal-bg-panel: var(--color-surface-2, var(--bcast-bg-panel, var(--rw-bg-panel, #1c1e26)));
    --cal-bg-hover: var(--color-surface-3, var(--bcast-bg-hover, var(--rw-bg-hover, #242731)));
    --cal-ink: var(--color-foreground, var(--bcast-ink, var(--rw-ink, #f8f9fb)));
    --cal-muted: var(--color-muted-foreground, var(--bcast-muted, var(--rw-muted, #9ca3b0)));
    --cal-dim: var(--bcast-dim, var(--rw-dim, var(--color-muted-foreground, #6e7584)));
    --cal-lime: var(--color-primary, var(--bcast-accent, var(--rw-lime, #ff7a29)));
    --cal-lime-ink: var(--color-primary-foreground, var(--rw-lime-ink, #221102));
    /* Venue colors are the shared broadcast blue/crimson in every mode. */
    --cal-home: var(--bcast-home, #0d4b8c);
    --cal-home-bright: var(--bcast-home-bright, #1968b8);
    --cal-away: var(--bcast-away, #8c1631);
    --cal-away-bright: var(--bcast-away-bright, #d61f47);
    --cal-good: var(--color-positive, var(--bcast-good, var(--rw-good, #22c55e)));
    --cal-bad: var(--color-negative, var(--bcast-bad, var(--rw-bad, #ef4444)));
    display: grid;
    gap: 0.55rem;
    min-width: 0;
    color: var(--cal-ink);
  }

  /* Month jump chips scroll the one continuous calendar. */
  .cal-jump {
    display: flex;
    gap: 0.3rem;
    overflow-x: auto;
    padding-bottom: 0.1rem;
    scrollbar-width: thin;
  }

  .cal-jump-btn {
    display: inline-flex;
    flex: none;
    align-items: baseline;
    gap: 0.35rem;
    min-height: 2rem;
    padding: 0.28rem 0.62rem;
    border: 1px solid var(--cal-line);
    border-radius: 0.2rem;
    background: var(--cal-bg-elev);
    color: var(--cal-muted);
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease,
      border-color 120ms ease;
  }

  .cal-jump-btn:hover {
    background: var(--cal-bg-hover);
    color: var(--cal-ink);
  }

  .cal-jump-btn:focus-visible {
    outline: 2px solid var(--cal-lime);
    outline-offset: 1px;
  }

  .cal-jump-btn[data-active='true'] {
    border-color: color-mix(in oklab, var(--cal-lime) 58%, var(--cal-line));
    background: color-mix(in oklab, var(--cal-lime) 14%, var(--cal-bg-elev));
    color: var(--cal-ink);
  }

  .cal-jump-name {
    font-family: var(--font-display);
    font-size: 0.82rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .cal-jump-meta {
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 700;
    opacity: 0.82;
  }

  .cal-viewport {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    max-height: clamp(21rem, 58vh, 40rem);
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    padding-right: 2px;
  }

  .cal-month {
    display: grid;
    min-width: 0;
    scroll-margin-top: 0.25rem;
  }

  .cal-month-head {
    position: sticky;
    top: 0;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.5rem 0.7rem;
    border: 1px solid var(--cal-line-strong);
    border-radius: 0.24rem 0.24rem 0 0;
    background:
      linear-gradient(
        90deg,
        color-mix(in oklab, var(--cal-lime) 13%, var(--cal-bg-elev)),
        var(--cal-bg-elev) 58%
      ),
      var(--cal-bg-elev);
  }

  .cal-month-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    line-height: 1;
    text-transform: uppercase;
  }

  .cal-month-meta {
    flex: none;
    padding: 0.12rem 0.45rem;
    border: 1px solid var(--cal-line);
    border-radius: 0.14rem;
    background: var(--cal-bg-deep);
    color: var(--cal-ink);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    font-variant-numeric: tabular-nums;
  }

  .cal-weekdays,
  .cell-empty {
    display: none;
  }

  /*
   * Narrow layout: games are full-width rows; off days flow as compact
   * inline markers (date + owner icon) between them so practice/rest days
   * stay visible without a full row each. Modes without an off-day snippet
   * skip off-day cells so the mobile list stays focused on games.
   */
  .cal-grid {
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: 0.32rem;
    padding: 0.45rem;
    border: 1px solid var(--cal-line-strong);
    border-top: 0;
    border-radius: 0 0 0.24rem 0.24rem;
    background: var(--cal-bg-deep);
  }

  @media (max-width: 759px) {
    .cal[data-has-offday='false'] .cell-off {
      display: none;
    }
  }

  .cell-game {
    display: grid;
    flex: 1 1 100%;
    gap: 0.32rem;
  }

  .cell-off {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 2rem;
    padding: 0.2rem 0.45rem;
    border: 1px solid var(--cal-line-soft);
    border-radius: 0.22rem;
    background: var(--cal-bg-elev);
  }

  .cell-off .cell-date {
    color: var(--cal-muted);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    white-space: nowrap;
  }

  .off-slot {
    display: grid;
    place-items: center;
  }

  .off-slot > :global(*) {
    width: 1.7rem;
    height: 1.7rem;
  }

  .off-slot :global(svg) {
    width: 1rem;
    height: 1rem;
  }

  .game {
    display: grid;
    grid-template-areas: 'date logo opp status';
    grid-template-columns: 3.1rem 1.9rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.75rem;
    padding: 0.5rem 0.62rem;
    border: 1px solid var(--cal-line-soft);
    border-left-width: 4px;
    border-radius: 0.22rem;
    background: var(--cal-bg-elev);
    color: var(--cal-ink);
    text-align: left;
    cursor: pointer;
  }

  .game[data-venue='home'] {
    border-left-color: var(--cal-home-bright);
  }
  .game[data-venue='away'] {
    border-left-color: var(--cal-away-bright);
  }
  .game[data-next='true'] {
    border-left-color: var(--cal-lime);
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--cal-lime) 12%, transparent),
      var(--cal-bg-elev) 60%
    );
  }
  .game[data-selected='true'] {
    outline: 2px solid var(--cal-ink);
    outline-offset: -2px;
  }
  .game[data-preview='true'] {
    box-shadow: inset 0 0 0 2px color-mix(in oklab, var(--cal-lime) 72%, transparent);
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
  .detail,
  .up {
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-style: normal;
    font-weight: 800;
  }
  .g-date em,
  .detail {
    color: var(--cal-dim);
  }

  .g-logo {
    grid-area: logo;
    display: grid;
    place-items: center;
    width: 1.9rem;
    height: 1.9rem;
  }
  .g-logo :global(.team-logo[data-size='lg']) {
    width: 1.9rem;
    height: 1.9rem;
  }

  .g-opp {
    grid-area: opp;
    display: grid;
    min-width: 0;
    line-height: 1.15;
  }
  .g-opp .name {
    font-family: var(--font-display);
    font-size: 0.94rem;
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
    color: var(--cal-dim);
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
    color: var(--cal-lime-ink);
    letter-spacing: 0.06em;
  }
  .wl em {
    font-style: normal;
  }
  .wl[data-won='true'] {
    background: var(--cal-good);
    color: #07140b;
  }
  .wl[data-won='false'] {
    background: var(--cal-bad);
    color: #ffffff;
  }

  /* 44px touch targets for jump chips and game rows on narrow screens. */
  @media (max-width: 759px) {
    .cal-jump-btn {
      min-height: 2.4rem;
    }
    .game {
      min-height: 2.75rem;
    }
    .cal-viewport {
      max-height: min(58vh, 32rem);
    }
  }

  /* Wide layout: continuous month sections of 7-column week grids. */
  @media (min-width: 760px) {
    .cal-month-head {
      padding: 0.6rem 0.8rem;
    }
    .cal-month-title {
      font-size: 1.05rem;
    }
    .cal-weekdays {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 2px;
      padding: 0.28rem 0.3rem;
      border-inline: 1px solid var(--cal-line-strong);
      background: var(--cal-bg-elev);
    }
    .cal-weekdays span {
      color: var(--cal-dim);
      font-family: var(--font-mono);
      font-size: 0.56rem;
      font-weight: 800;
      letter-spacing: 0.1em;
      text-align: center;
    }
    .cal-grid {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 2px;
      padding: 2px;
      background: var(--cal-bg-deep);
    }
    .cell {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 6.15rem;
      padding: 0.45rem 0.52rem;
      border-radius: 0.08rem;
      border: 0;
      background: transparent;
      text-align: left;
    }
    .cell-empty {
      display: block;
      background: var(--cal-bg-elev);
    }
    .cell-off {
      display: flex;
      background: var(--cal-bg-panel);
      box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.04);
    }
    .cell-off .cell-date {
      color: rgb(255 255 255 / 0.62);
      font-family: var(--font-sans);
      font-size: 0.66rem;
      font-weight: 700;
      letter-spacing: 0;
      white-space: normal;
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
      background: var(--cal-bg-elev);
      color: var(--cal-ink);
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
      background: var(--cal-home);
    }
    .game[data-venue='away'] {
      background: var(--cal-away);
    }
    .game[data-next='true'] {
      background: var(--cal-home-bright);
      box-shadow: inset 0 0 0 2px var(--cal-lime);
    }
    .game[data-venue='away'][data-next='true'] {
      background: var(--cal-away-bright);
    }
    .game[data-venue]:not([data-venue='home']):not([data-venue='away'])[data-next='true'] {
      background: var(--cal-bg-elev);
    }
    .game:not([data-venue])[data-next='true'] {
      background: var(--cal-bg-elev);
    }
    .game[data-result='win'] {
      box-shadow: inset 0 -3px 0 var(--cal-good);
    }
    .game[data-result='loss'] {
      filter: saturate(0.75) brightness(0.88);
      box-shadow: inset 0 -3px 0 var(--cal-bad);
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

  @media (prefers-reduced-motion: no-preference) {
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
