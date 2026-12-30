<script lang="ts">
  import type { FixedFiveRoomMode, FixedFiveWorkerResultEntry } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import SeasonSimSurface from '#lib/components/basketball/SeasonSimSurface.svelte';
  import { buildFixedFiveCalendar } from './fixed-five-calendar.js';
  let {
    mode,
    progress = null,
    entries = [],
    selfId = 'p1',
    h2hPendingGame = null,
    h2hError = null,
    h2hSimulatingGame = null,
    onContinueH2H,
    onRetryH2H,
  }: {
    mode: FixedFiveRoomMode;
    progress?: {
      completed: number;
      total: number;
    } | null;
    entries?: FixedFiveWorkerResultEntry[];
    selfId?: 'p1' | 'p2';
    h2hPendingGame?: number | null;
    h2hError?: string | null;
    h2hSimulatingGame?: number | null;
    onContinueH2H?: () => void;
    onRetryH2H?: () => void;
  } = $props();
  const isDuel = $derived(mode === 'duel');
  const total = $derived(progress?.total ?? (isDuel ? 7 : 161));
  const visible = $derived(entries);
  const completed = $derived(visible.length);
  const simulating = $derived(completed < total);
  const calendar = $derived(buildFixedFiveCalendar({ entries: visible, selfId, totalGames: 82 }));
  const selfWins = $derived(calendar.games.filter((game) => game.result === 'win').length);
  const selfLosses = $derived(calendar.games.filter((game) => game.result === 'loss').length);
  const latestResult = $derived(
    calendar.latestGame === null
      ? null
      : {
          won: calendar.latestGame.result === 'win',
          label: calendar.latestGame.opponentDisplayName,
          scoreLabel: calendar.latestGame.scoreLabel,
        },
  );
  const streak = $derived.by((): { side: 'you' | 'opp' | null; count: number } => {
    let side: 'you' | 'opp' | null = null;
    let count = 0;
    for (let i = visible.length - 1; i >= 0; i--) {
      const entry = visible[i];
      if (!entry) continue;
      const g = entry.game;
      let won: boolean | null = null;
      if (entry.tag === 'h2h') won = selfId === 'p1' ? g.winner === 'home' : g.winner === 'away';
      else if (entry.tag === selfId) won = g.winner === 'home';
      else if (entry.tag === 'duel') {
        const homeIsSelf = g.home.teamId === selfId;
        won = homeIsSelf ? g.winner === 'home' : g.winner === 'away';
      } else continue;
      const s = won ? 'you' : 'opp';
      if (side === null) {
        side = s;
        count = 1;
      } else if (side === s) count += 1;
      else break;
    }
    return { side, count };
  });
  const bottomLine = $derived.by(() =>
    visible.map((entry) => {
      const g = entry.game;
      return `${entry.tag === 'h2h' ? 'H2H' : entry.tag.toUpperCase()} G${g.gameNumber} ${g.home.box.points}-${g.away.box.points}${g.winner === 'home' ? ' H' : ' A'}`;
    }),
  );
  interface DuelDot {
    winner: 'p1' | 'p2' | null;
  }
  const duelDots = $derived.by((): DuelDot[] => {
    const dots: DuelDot[] = Array.from({ length: 7 }, () => ({ winner: null }));
    visible.forEach((entry, i) => {
      if (entry.tag !== 'duel' || i >= 7) return;
      const game = entry.game;
      const homeIsP1 = game.home.teamId === 'p1';
      const p1Won = (game.winner === 'home') === homeIsP1;
      dots[i] = { winner: p1Won ? 'p1' : 'p2' };
    });
    return dots;
  });
  const duelScore = $derived.by(() => {
    let p1 = 0;
    let p2 = 0;
    for (const d of duelDots) {
      if (d.winner === 'p1') p1 += 1;
      if (d.winner === 'p2') p2 += 1;
    }
    return { p1, p2 };
  });
  const sharedLive = $derived.by(() => {
    let p1Wins = 0;
    let p2Wins = 0;
    let p1Diff = 0;
    let p2Diff = 0;
    let h2hP1 = 0;
    let h2hP2 = 0;
    for (const entry of visible) {
      const g = entry.game;
      const diff = g.home.box.points - g.away.box.points;
      if (entry.tag === 'p1') {
        if (g.winner === 'home') p1Wins += 1;
        p1Diff += diff;
      } else if (entry.tag === 'p2') {
        if (g.winner === 'home') p2Wins += 1;
        p2Diff += diff;
      } else if (entry.tag === 'h2h') {
        if (g.winner === 'home') {
          p1Wins += 1;
          h2hP1 += 1;
        } else {
          p2Wins += 1;
          h2hP2 += 1;
        }
        p1Diff += diff;
        p2Diff -= diff;
      }
    }
    return { p1Wins, p2Wins, p1Diff, p2Diff, h2hP1, h2hP2 };
  });
  const selfDiffLabel = $derived.by(() => {
    const diff = selfId === 'p1' ? sharedLive.p1Diff : sharedLive.p2Diff;
    return `${diff >= 0 ? '+' : ''}${String(diff)}`;
  });
  const ticker = $derived.by(() => {
    return [...visible]
      .slice(-3)
      .reverse()
      .map((entry) => {
        const g = entry.game;
        const home = g.home.box.points;
        const away = g.away.box.points;
        let youWon: boolean | null = null;
        let label = '';
        if (entry.tag === 'h2h') {
          youWon = selfId === 'p1' ? g.winner === 'home' : g.winner === 'away';
          label = `H2H G${g.gameNumber}`;
        } else if (entry.tag === 'p1' || entry.tag === 'p2') {
          const mine = entry.tag === selfId;
          youWon = mine ? g.winner === 'home' : null;
          label = mine ? `G${g.gameNumber}` : `OPP G${g.gameNumber}`;
        } else {
          youWon = null;
          label = `G${g.gameNumber}`;
        }
        const opponent = entry.tag === 'h2h' ? 'H2H' : (g.away.displayName ?? 'OPP');
        return {
          label,
          score: `${home}–${away}`,
          youWon,
          opponent,
          key: `${entry.tag}-${g.gameNumber}`,
        };
      });
  });
  function laneName(id: 'p1' | 'p2'): string {
    return id === selfId ? 'YOU' : 'OPP';
  }
</script>

{#snippet h2hControls()}
  {#if h2hPendingGame !== null}
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-y border-primary/30 bg-primary/5 px-4 py-3"
    >
      <p class="text-sm text-muted-foreground" role="status">
        Head-to-head game {h2hPendingGame} is next. Continue when you're ready.
      </p>
      {#if onContinueH2H}
        <Button size="sm" class="min-h-11" onclick={onContinueH2H}>
          Continue to head-to-head game
        </Button>
      {/if}
    </div>
  {:else if h2hError || h2hSimulatingGame !== null}
    <div
      class={`flex flex-wrap items-center justify-between gap-3 border-y px-4 py-3 ${
        h2hError ? 'border-destructive/30 bg-destructive/5' : 'border-line-soft bg-surface-1'
      }`}
    >
      {#if h2hError}
        <Alert tone="danger">{h2hError}</Alert>
      {:else}
        <p class="text-sm text-muted-foreground" role="status">
          Preparing head-to-head game {h2hSimulatingGame}…
        </p>
      {/if}
      {#if onRetryH2H}
        <Button tone="secondary" size="sm" class="min-h-11" onclick={onRetryH2H}>
          Retry head-to-head game
        </Button>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet latestGames()}
  {#if ticker.length > 0}
    <ul class="grid gap-2 sm:grid-cols-3" aria-label="Latest games">
      {#each ticker as t (t.key)}
        <li
          class="ticker-card {t.youWon === null
            ? ''
            : t.youWon
              ? 'ticker-card--win'
              : 'ticker-card--loss'}"
        >
          <span class="font-mono text-xs tracking-[0.12em] text-muted-foreground uppercase">
            {t.label}
          </span>
          <span class="font-display text-lg font-extrabold tabular-nums">{t.score}</span>
          <span class="max-w-full truncate font-mono text-xs text-muted-foreground">
            {t.opponent}
          </span>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="text-sm text-muted-foreground" role="status">Preparing your games…</p>
  {/if}
{/snippet}

{#snippet gameLog()}
  {#if bottomLine.length > 0}
    <Disclosure summary={`Game log · ${completed} games`} class="mt-3">
      <ol class="grid max-h-56 gap-1.5 overflow-auto font-mono text-xs text-muted-foreground">
        {#each bottomLine as line, i (i)}<li>{line}</li>{/each}
      </ol>
    </Disclosure>
  {/if}
{/snippet}

<div class="broadcast overflow-hidden border border-line-strong bg-card">
  <div class="scorebug">
    <span class="scorebug-team scorebug-team--you">
      <span class="scorebug-abbr">YOU</span>
      <span class="scorebug-num">
        {isDuel
          ? selfId === 'p1'
            ? duelScore.p1
            : duelScore.p2
          : selfId === 'p1'
            ? sharedLive.p1Wins
            : sharedLive.p2Wins}
      </span>
    </span>
    <span class="scorebug-mid">
      <span class="live-pill" role="status" data-live={simulating}>
        <span class="live-dot" aria-hidden="true"></span>
        {completed}/{total}
      </span>
      {#if streak.side && streak.count >= 2}
        <span class="streak" role="status">
          {streak.side === 'you' ? 'W' : 'L'}{streak.count} streak
        </span>
      {/if}
    </span>
    <span class="scorebug-team scorebug-team--opp">
      <span class="scorebug-num">
        {isDuel
          ? selfId === 'p1'
            ? duelScore.p2
            : duelScore.p1
          : selfId === 'p1'
            ? sharedLive.p2Wins
            : sharedLive.p1Wins}
      </span>
      <span class="scorebug-abbr">OPP</span>
    </span>
  </div>

  {#if isDuel}
    <div class="px-4 py-4 sm:px-5">
      <p class="font-display text-sm font-extrabold tracking-widest uppercase">Duel · Best of 7</p>
      <div class="showdown-duel">
        <div class="duel-lane">
          <p class="ui-label text-muted-foreground">{laneName('p1')}</p>
          <p
            class="font-display text-5xl font-extrabold tabular-nums sm:text-6xl"
            aria-live="polite"
          >
            {duelScore.p1}
          </p>
        </div>
        <div class="vs-puck" aria-hidden="true"><span>VS</span></div>
        <div class="duel-lane">
          <p class="ui-label text-muted-foreground">{laneName('p2')}</p>
          <p
            class="font-display text-5xl font-extrabold tabular-nums sm:text-6xl"
            aria-live="polite"
          >
            {duelScore.p2}
          </p>
        </div>
      </div>
      <ol class="mt-2 flex items-center justify-center gap-2" aria-label="Duel series progress">
        {#each duelDots as dot, i (i)}
          <li
            class="duel-dot {dot.winner === null
              ? ''
              : dot.winner === selfId
                ? 'duel-dot--win'
                : 'duel-dot--loss'}"
            title={dot.winner === null
              ? `Game ${i + 1} pending`
              : `Game ${i + 1}: ${dot.winner === selfId ? 'you' : 'opp'}`}
          >
            {#if dot.winner !== null}{dot.winner === selfId ? 'W' : 'L'}{:else}{i + 1}{/if}
          </li>
        {/each}
      </ol>
      <p class="mt-2 text-center text-xs text-muted-foreground" role="status">
        First to four wins the series.
      </p>
      <div class="mt-4">{@render h2hControls()}</div>
      <div class="mt-4">{@render latestGames()}</div>
      {@render gameLog()}
    </div>
  {:else}
    <div class="px-4 py-4 sm:px-5">
      <SeasonSimSurface
        eyebrow="Season · 82 games"
        title="Your season, game by game"
        metrics={[
          { label: 'Your record', value: `${String(selfWins)}–${String(selfLosses)}` },
          {
            label: 'Differential',
            value: selfDiffLabel,
          },
          {
            label: 'Head-to-head',
            value: `${selfId === 'p1' ? sharedLive.h2hP1 : sharedLive.h2hP2} wins`,
          },
        ]}
        statusLabel={calendar.nextGame === null
          ? 'Season complete'
          : `Game ${String(calendar.nextGame.gameNumber)} of 82`}
        months={calendar.months}
        games={calendar.games}
        label="Your 82-game schedule"
        {simulating}
        {latestResult}
      >
        {@render h2hControls()}
        <div class="mt-3">{@render latestGames()}</div>
        {@render gameLog()}
        <p class="mt-3 text-xs text-muted-foreground">
          Results appear as your games finish. The head-to-head games count toward both records.
        </p>
      </SeasonSimSurface>
    </div>
  {/if}
</div>

<style>
  .scorebug {
    display: flex;
    background: var(--color-surface-2);
    border-bottom: 1px solid var(--color-line-soft);
  }
  .scorebug-team {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 20px 12px;
    min-width: 0;
  }
  .scorebug-abbr {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--color-muted-foreground);
    letter-spacing: 0.1em;
  }
  .scorebug-num {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 38px;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .scorebug-team--you .scorebug-num {
    color: var(--color-primary);
  }
  .scorebug-mid {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 14px;
  }
  .live-pill {
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--color-muted-foreground);
    white-space: nowrap;
  }
  .live-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--color-primary);
    flex: none;
  }
  .live-pill[data-live='true'] .live-dot {
    animation: live-dot-pulse 1.4s ease-in-out infinite;
  }
  @keyframes live-dot-pulse {
    0%,
    100% {
      opacity: 1;
      transform: scale(1);
    }
    50% {
      opacity: 0.45;
      transform: scale(0.8);
    }
  }
  .streak {
    font-size: 10px;
    color: var(--color-accent);
    white-space: nowrap;
  }
  .showdown-duel {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 20px;
    padding: 20px 0;
  }
  .duel-lane {
    flex: 1;
    max-width: 220px;
    text-align: center;
    min-width: 0;
  }
  .vs-puck {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--color-muted-foreground);
    flex: none;
  }
  .duel-dot {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 6px;
    background: var(--color-surface-2);
    border: 1px solid var(--color-line-soft);
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 11px;
  }
  .duel-dot--win {
    color: var(--color-positive);
    border-color: var(--color-positive);
  }
  .duel-dot--loss {
    color: var(--color-destructive);
    border-color: var(--color-destructive);
  }
  .ticker-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 14px;
    border: 1px solid var(--color-line-soft);
    border-radius: 8px;
    background: var(--color-surface-1);
    min-width: 0;
  }
  .ticker-card--win {
    border-left: 3px solid var(--color-positive);
  }
  .ticker-card--loss {
    border-left: 3px solid var(--color-destructive);
  }
  @media (max-width: 640px) {
    .scorebug-team {
      gap: 7px;
      padding: 16px 8px;
    }
    .scorebug-mid {
      padding: 8px;
    }
    .scorebug-num {
      font-size: 30px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .live-pill[data-live='true'] .live-dot {
      animation: none;
    }
  }
</style>
