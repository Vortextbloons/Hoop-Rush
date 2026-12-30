<script lang="ts">
  import type { Snippet } from 'svelte';
  import {
    formatGamecastClock,
    gamecastPeriodLabel,
  } from '#lib/gamecast/gamecast-broadcast-view.js';
  import GamecastBattleBox from '#lib/gamecast/GamecastBattleBox.svelte';
  import type { GamecastBattlePlaybackFrame } from '#lib/gamecast/gamecast-battle-stream.js';
  import GamecastLiveLayout from './GamecastLiveLayout.svelte';
  import GamecastScoreboardHeader from './GamecastScoreboardHeader.svelte';
  import GamecastFeed, { type BroadcastFeedRow } from './GamecastFeed.svelte';

  let {
    gameNumber = undefined,
    localSide,
    frame,
    progress,
    minimal = false,
    theme = 'havoc',
    teamIdentity: teamIdentitySnippet,
    actions = null,
  }: {
    gameNumber?: number;
    localSide: 'home' | 'away';
    /** Canonical append-only playback frame from `GamecastBattlePlaybackStream`. */
    frame: GamecastBattlePlaybackFrame;
    progress: number;
    minimal?: boolean;
    theme?: 'havoc' | 'duel';
    teamIdentity?: Snippet<['home' | 'away']>;
    /** Secondary controls pinned to the top-right of the scoreboard. */
    actions?: Snippet | null;
  } = $props();

  const visible = $derived(frame.visible);
  const feed = $derived(frame.feed);
  const boxes = $derived(frame.boxes);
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
  const abilities = $derived(frame.abilities);
  const abilityCount = $derived(frame.abilityCount);
  const recentFeed = $derived([...feed].slice(minimal ? -6 : -14).reverse());
  const lastFeed = $derived(feed.at(-1) ?? null);
  const periodLabel = $derived(gamecastPeriodLabel(lastFeed?.period ?? visible.period));
  const clockLabel = $derived(formatGamecastClock(lastFeed?.clockSeconds ?? visible.clockSeconds));
  const feedRows = $derived(
    recentFeed.map((line) => ({
      ...line,
      side: line.side === localSide ? ('local' as const) : ('opponent' as const),
      team: line.side === localSide ? 'You' : 'Opp',
    })),
  );

  const abilityRows = $derived.by((): BroadcastFeedRow[] =>
    [...abilities].reverse().map((line) => ({
      key: line.key,
      period: line.period,
      clockSeconds: line.clockSeconds,
      side:
        line.side === null
          ? null
          : line.side === localSide
            ? ('local' as const)
            : ('opponent' as const),
      team: line.side === null ? 'Game' : line.side === localSide ? 'You' : 'Opp',
      tag: line.ability,
      summary: line.summary,
      points: 0,
    })),
  );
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
    feedPeriodLabel={gamecastPeriodLabel}
    feedClockLabel={formatGamecastClock}
  >
    {#snippet scoreboard()}
      <GamecastScoreboardHeader
        teams={[
          {
            key: 'local',
            label: 'You',
            score: localBox?.score ?? 0,
            side: localSide,
            bonusPoints: localBox?.bonusPoints,
          },
          {
            key: 'opponent',
            label: 'Opponent',
            score: opponentBox?.score ?? 0,
            side: localSide === 'home' ? 'away' : 'home',
            bonusPoints: opponentBox?.bonusPoints,
          },
        ]}
        {leader}
        {complete}
        clockText={`${periodLabel} · ${clockLabel}`}
        clockAriaLive="polite"
        note={`${visible.events.length + visible.scoring.length} plays shown`}
        label={gameNumber === undefined ? 'Game score' : `Game ${gameNumber} score`}
        {actions}
      >
        {#snippet teamIdentity(side, entry)}
          {#if teamIdentitySnippet && side}{@render teamIdentitySnippet(
              side,
            )}{:else}{entry.label}{/if}
        {/snippet}
      </GamecastScoreboardHeader>
    {/snippet}

    {#snippet content()}
      {#if !minimal}
        <GamecastBattleBox teamIdentity={teamIdentitySnippet} {boxes} {localSide} {theme} />
      {/if}

      <GamecastFeed
        rows={abilityRows}
        title="Ability activations"
        label="Ability activations"
        countLabel={`${abilityCount} events`}
        emptyMessage="No ability activations yet"
        showTags={false}
        periodLabel={gamecastPeriodLabel}
        clockLabel={formatGamecastClock}
      >
        {#snippet item(line)}
          <div class="bc-ability-detail">
            <strong>{line.tag}</strong><span>{line.summary}</span>
          </div>
        {/snippet}
      </GamecastFeed>
    {/snippet}
  </GamecastLiveLayout>
</section>
