<script lang="ts">
  import type { Snippet } from 'svelte';
  import { formatHavocClock, havocPeriodLabel } from '#lib/features/havoc/havoc-presentation.js';
  import type {
    GamecastBattleAbilityLine,
    GamecastBattleFeedLine,
    GamecastBattleVisibleState,
  } from '#lib/gamecast/gamecast-battle-playback.js';
  import { gamecastBattleLiveBoxFold } from '#lib/gamecast/gamecast-battle-view.js';
  import GamecastBattleBox from '#lib/gamecast/GamecastBattleBox.svelte';
  import { gamecastBattleAbilityLines } from '#lib/gamecast/gamecast-battle-playback.js';
  import type { GamecastBattlePlaybackFrame } from '#lib/gamecast/gamecast-battle-stream.js';
  import GamecastLiveLayout from './GamecastLiveLayout.svelte';
  import GameScoreboard from '#lib/components/GameScoreboard.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';

  let {
    result,
    gameNumber = undefined,
    localSide,
    frame = null,
    visible: suppliedVisible = null,
    feed: suppliedFeed = [],
    abilities: suppliedAbilities = undefined,
    abilityCount: suppliedAbilityCount = undefined,
    progress,
    minimal = false,
    theme = 'havoc',
    teamIdentity,
  }: {
    result: import('@hoop-rush/data-contracts').HavocBattleResult;
    gameNumber?: number;
    localSide: 'home' | 'away';
    /** Precomputed append-only playback frame. When absent the shared component folds `visible`. */
    frame?: GamecastBattlePlaybackFrame | null;
    visible?: GamecastBattleVisibleState | null;
    feed?: readonly GamecastBattleFeedLine[];
    /** Precomputed ability feed. When absent the shared component derives it from `visible.events`. */
    abilities?: readonly GamecastBattleAbilityLine[] | undefined;
    /** Total activations shown for a supplied ability feed. */
    abilityCount?: number | undefined;
    progress: number;
    minimal?: boolean;
    theme?: 'havoc' | 'duel';
    teamIdentity?: Snippet<['home' | 'away']>;
  } = $props();

  const emptyVisible: GamecastBattleVisibleState = {
    homeScore: 0,
    awayScore: 0,
    period: 1,
    clockSeconds: 720,
    events: [],
    scoring: [],
  };
  const visible = $derived(frame?.visible ?? suppliedVisible ?? emptyVisible);
  const feed = $derived(frame?.feed ?? suppliedFeed);
  // The stream hands over precomputed boxes; otherwise fold the revealed window
  // incrementally so each frame only processes newly revealed items.
  let boxResult: import('@hoop-rush/data-contracts').HavocBattleResult | null = null;
  let boxFold: ReturnType<typeof gamecastBattleLiveBoxFold> | null = null;
  const foldedBoxes = $derived.by(() => {
    if (boxResult !== result || boxFold === null) {
      boxResult = result;
      boxFold = gamecastBattleLiveBoxFold(result);
    }
    return boxFold.boxesAt(visible);
  });
  const boxes = $derived(frame?.boxes ?? foldedBoxes);
  const localBox = $derived(boxes.find((box) => box.side === localSide));
  const opponentBox = $derived(boxes.find((box) => box.side !== localSide));
  const complete = $derived(progress >= 1);
  const leader = $derived(
    localBox?.score === opponentBox?.score
      ? null
      : (localBox?.score ?? 0) > (opponentBox?.score ?? 0)
        ? 'local'
        : 'opponent',
  );
  const abilities = $derived(
    frame?.abilities ?? suppliedAbilities ?? gamecastBattleAbilityLines(result, visible.events),
  );
  const abilityCount = $derived(frame?.abilityCount ?? suppliedAbilityCount ?? abilities.length);
  const recentFeed = $derived([...feed].slice(minimal ? -6 : -14).reverse());
  const lastFeed = $derived(feed.at(-1) ?? null);
  const periodLabel = $derived(havocPeriodLabel(lastFeed?.period ?? visible.period));
  const clockLabel = $derived(formatHavocClock(lastFeed?.clockSeconds ?? visible.clockSeconds));
  const feedRows = $derived(
    recentFeed.map((line) => ({
      ...line,
      side: line.side === localSide ? ('local' as const) : ('opponent' as const),
      team: line.side === localSide ? 'You' : 'Opp',
    })),
  );

  function feedPoints(points: number): string {
    return points > 0 ? `+${points}` : String(points);
  }
</script>

<section data-gamecast-battle-broadcast={gameNumber} data-minimal={minimal} data-theme={theme}>
  <GamecastLiveLayout
    label={gameNumber === undefined ? 'Game broadcast' : `Game ${gameNumber} broadcast`}
    class={`broadcast${theme === 'havoc' ? ' bc-theme-havoc' : ''}${minimal ? ' bc-minimal' : ''}`}
    {progress}
    feed={feedRows}
    feedTitle="Scoring feed"
    feedLabel="Scoring feed"
    feedEmptyMessage="Waiting for the first bucket."
    feedShowTags={false}
    feedCountLabel={`${feed.length} scoring plays`}
    feedPeriodLabel={havocPeriodLabel}
    feedClockLabel={formatHavocClock}
  >
    {#snippet scoreboard()}
      <GameScoreboard
        teams={[
          { key: 'local', label: 'You', score: localBox?.score ?? 0 },
          { key: 'opponent', label: 'Opponent', score: opponentBox?.score ?? 0 },
        ]}
        label={gameNumber === undefined ? 'Game score' : `Game ${gameNumber} score`}
        class="bc-board"
      >
        {#snippet team(entry)}
          {@const box = entry.key === 'local' ? localBox : opponentBox}
          {@const homeAway =
            entry.key === 'local' ? localSide : localSide === 'home' ? 'away' : 'home'}
          <div
            class={entry.key === 'local' ? 'bc-team you' : 'bc-team opp'}
            data-leading={entry.key === leader}
          >
            <span class="bc-team-label" data-side={entry.key}
              >{#if teamIdentity}{@render teamIdentity(homeAway)}{:else}{entry.label}{/if}</span
            >
            {#if entry.key === leader}<span class="bc-leader"
                >{complete ? 'Winner' : 'Leading'}</span
              >{/if}
            {#key box?.score}
              <span class="bc-score" data-negative={(box?.score ?? 0) < 0}>{box?.score ?? 0}</span>
            {/key}
            {#if box && box.bonusPoints !== 0}
              <span class="bc-team-bonus">Bonus {feedPoints(box.bonusPoints)}</span>
            {/if}
          </div>
        {/snippet}
        {#snippet status()}
          <div class="bc-center">
            <span class="bc-live" data-tone={complete ? 'final' : 'live'}>
              <span class="bc-live-dot" aria-hidden="true"></span>
              {complete ? 'Final' : 'Live'}
            </span>
            <span class="bc-clock" aria-live="polite">{periodLabel} · {clockLabel}</span>
            <span class="bc-plays"
              >{visible.events.length + visible.scoring.length} plays shown</span
            >
          </div>
        {/snippet}
      </GameScoreboard>
    {/snippet}

    {#snippet content()}
      {#if !minimal}
        <GamecastBattleBox {teamIdentity} {boxes} {localSide} {theme} />
      {/if}

      <section class="bc-feed" aria-label="Ability activations">
        <header class="bc-feed-head">
          <h3>Ability activations</h3>
          <span class="bc-feed-count">{abilityCount} events</span>
        </header>
        {#if abilities.length === 0}
          <EmptyState title="No ability activations yet" surface="none" />
        {:else}
          <ol class="bc-feed-list" aria-live="polite">
            {#each [...abilities].reverse() as line (line.key)}
              {@const side =
                line.side === null ? null : line.side === localSide ? 'local' : 'opponent'}
              <li class="bc-feed-line bc-ability-line" data-offense={side} data-side={side}>
                <span class="bc-feed-clock"
                  >{havocPeriodLabel(line.period)} {formatHavocClock(line.clockSeconds)}</span
                >
                <span class="bc-feed-team" data-side={side}
                  >{side === null ? 'Game' : side === 'local' ? 'You' : 'Opp'}</span
                >
                <div class="bc-ability-detail">
                  <strong>{line.ability}</strong><span>{line.summary}</span>
                </div>
              </li>
            {/each}
          </ol>
        {/if}
      </section>
    {/snippet}
  </GamecastLiveLayout>
</section>
