<script lang="ts">
  import { onMount } from 'svelte';
  import { Radio, RotateCcw } from '@lucide/svelte';
  import type { FullCourtTeamHealth } from '@hoop-rush/data-contracts';
  import { FULL_COURT_HEALTH_VERSION } from '@hoop-rush/data-contracts';
  import GamecastLiveLayout from '#lib/gamecast/GamecastLiveLayout.svelte';
  import GamecastLivePanels, {
    type GamecastLivePanelRow,
    type GamecastLivePanelSide,
  } from '#lib/gamecast/GamecastLivePanels.svelte';
  import GamecastPlaybackControls from '#lib/gamecast/GamecastPlaybackControls.svelte';
  import { GamecastPlaybackLifecycle } from '#lib/gamecast/gamecast-playback-lifecycle.svelte.js';
  import { gamecastPeriodLabel } from '#lib/gamecast/gamecast-broadcast-view.js';
  import type { BroadcastFeedRow } from '#lib/gamecast/GamecastFeed.svelte';
  import type { GamecastPlayer } from '#lib/gamecast/gamecast-types.js';
  import GameScoreboard from '#lib/components/GameScoreboard.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import { formatClock } from '#lib/format.js';
  import { initialsOf } from '#lib/branding.js';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import {
    fullCourtGamecastFrames,
    fullCourtLiveBoxFold,
  } from '../full-court/full-court-gamecast.js';
  import type { HoopLegacyFixturePlayback } from './hoop-legacy-worker-protocol.js';

  let {
    playback,
    players,
    manifest,
    userFranchiseId,
    onclose,
  }: {
    playback: HoopLegacyFixturePlayback;
    players: Readonly<Record<string, GamecastPlayer>>;
    manifest: HoopRushManifest | null;
    userFranchiseId: string;
    onclose: () => void;
  } = $props();

  interface LegacyPanelRow extends GamecastLivePanelRow {
    readonly sourcePlayerId?: string;
  }

  const result = $derived(playback.result);
  const homeIsUser = $derived(result.home.teamId === userFranchiseId);
  const userSide = $derived(homeIsUser ? 'home' : 'away');
  const userSideIndex = $derived(homeIsUser ? 0 : 1);
  const frames = $derived(fullCourtGamecastFrames(result, playback.tape));
  let cursor = $state(0);
  const clock = new GamecastPlaybackLifecycle(() => ({
    total: frames.length,
    maxCursor: Math.max(0, frames.length - 1),
    cursor,
    seek: (next) => {
      cursor = next;
    },
  }));

  const emptyHealth = (teamId: string): FullCourtTeamHealth => ({
    version: FULL_COURT_HEALTH_VERSION,
    teamId,
    throughDay: 0,
    players: {},
  });
  const fold = $derived(
    fullCourtLiveBoxFold({
      kind: 'played',
      result,
      tape: playback.tape,
      injuries: [],
      health: {
        home: emptyHealth(result.home.teamId),
        away: emptyHealth(result.away.teamId),
      },
    }),
  );
  const liveBox = $derived(fold.linesAt(cursor));
  const frame = $derived(frames[cursor]);
  const finished = $derived(clock.finished);
  const userBox = $derived(homeIsUser ? liveBox.home : liveBox.away);
  const opponentBox = $derived(homeIsUser ? liveBox.away : liveBox.home);
  const userScore = $derived(
    finished
      ? result[userSide].box.points
      : userSideIndex === 0
        ? (frame?.homeScore ?? 0)
        : (frame?.awayScore ?? 0),
  );
  const opponentScore = $derived(
    finished
      ? result[homeIsUser ? 'away' : 'home'].box.points
      : userSideIndex === 0
        ? (frame?.awayScore ?? 0)
        : (frame?.homeScore ?? 0),
  );
  const leader = $derived(
    userScore === opponentScore ? null : userScore > opponentScore ? 'local' : 'opponent',
  );
  const possession = $derived.by(() => {
    if (frame === undefined || frame.kind !== 'trip' || frame.side === null) return null;
    return frame.side === userSideIndex ? 'Your possession' : 'Opponent possession';
  });

  const feed = $derived.by((): BroadcastFeedRow[] => {
    const rows: BroadcastFeedRow[] = [];
    for (let position = cursor; position > 0 && rows.length < 14; position -= 1) {
      const item = frames[position];
      const previous = frames[position - 1];
      if (item === undefined || previous === undefined) continue;
      if (item.caption === null || item.side === null) continue;
      const local = item.side === userSideIndex;
      rows.push({
        key: position,
        period: item.period + 1,
        clockSeconds: item.clockSeconds,
        side: local ? 'local' : 'opponent',
        team: local ? 'You' : 'Opp',
        tag:
          item.kind === 'substitution'
            ? 'SUB'
            : item.kind === 'technical'
              ? 'TECH'
              : item.kind === 'trip' &&
                  (local
                    ? item.homeScore > previous.homeScore
                    : item.awayScore > previous.awayScore)
                ? 'PTS'
                : 'PLAY',
        summary: item.caption,
        points:
          item.kind === 'trip'
            ? Math.max(
                0,
                local ? item.homeScore - previous.homeScore : item.awayScore - previous.awayScore,
              )
            : 0,
      });
    }
    return rows;
  });

  const sides = $derived.by((): GamecastLivePanelSide<LegacyPanelRow>[] => {
    const panelOf = (
      side: 'home' | 'away',
      box: typeof userBox,
      label: string,
      score: number,
    ): GamecastLivePanelSide<LegacyPanelRow> => ({
      side,
      label,
      score,
      rows: box.map((line) => ({
        key: line.playerId,
        displayName: line.displayName,
        sourcePlayerId: line.playerId,
        points: line.points,
        rebounds: line.rebounds,
        assists: line.assists,
        turnovers: line.turnovers,
        fieldGoalsMade: line.fieldGoalsMade,
        fieldGoalsAttempted: line.fieldGoalsAttempted,
        freeThrowsMade: line.freeThrowsMade,
        freeThrowsAttempted: line.freeThrowsAttempted,
        detail: line.startedGame ? 'Starter' : 'Bench',
      })),
    });
    return [
      panelOf(userSide, userBox, 'You', userScore),
      panelOf(homeIsUser ? 'away' : 'home', opponentBox, 'Opponent', opponentScore),
    ];
  });

  function health(): void {
    return;
  }

  onMount(() => clock.start());
</script>

<Panel as="section" padding="lg" class="hl-gamecast" aria-label="Watched game broadcast">
  <header class="hl-gamecast-head">
    <div>
      <p class="hl-kicker">Hoop Legacy · Watched game</p>
      <h2 class="hl-gamecast-title">
        {result.away.displayName} at {result.home.displayName}
      </h2>
      <p class="hl-gamecast-note">
        Game {playback.gameNumber} · {homeIsUser ? 'You are home' : 'You are on the road'} · The result
        is already saved. The tape is only a replay.
      </p>
    </div>
    <span class="hl-gamecast-live" data-complete={finished}>
      <Radio size={14} aria-hidden="true" />
      {finished ? 'Final' : clock.paused ? 'Paused' : 'Live'}
    </span>
  </header>

  <div class="hl-gamecast-controls">
    <GamecastPlaybackControls
      paused={clock.paused}
      complete={finished}
      ontoggle={() => clock.toggle()}
      onskip={() => clock.skip()}
      onreplay={() => clock.replay()}
      size="md"
    >
      {#snippet trailing()}
        <span class="hl-gamecast-speed">{clock.speed}× speed</span>
      {/snippet}
    </GamecastPlaybackControls>
    {#if finished}
      <Button tone="primary" onclick={onclose}>
        <RotateCcw size={15} aria-hidden="true" />
        Back to career
      </Button>
    {:else}
      <Button tone="secondary" onclick={onclose}>Back to career</Button>
    {/if}
  </div>

  <GamecastLiveLayout
    label="Hoop Legacy watched game"
    progress={finished ? 1 : clock.progress}
    feedCountLabel={`${frame?.possession ?? 0} possessions`}
    {feed}
    feedTitle="Live feed"
    feedLabel="Play-by-play feed"
    feedEmptyMessage="Waiting for the first possession."
  >
    {#snippet scoreboard()}
      <GameScoreboard
        teams={[
          { key: 'local', label: 'You', score: userScore },
          { key: 'opponent', label: 'Opponent', score: opponentScore },
        ]}
        label="Hoop Legacy game score"
        class="bc-board"
      >
        {#snippet team(entry)}
          {@const team =
            entry.key === 'local' ? result[userSide] : result[homeIsUser ? 'away' : 'home']}
          <div
            class={entry.key === 'local' ? 'bc-team you' : 'bc-team opp'}
            data-leading={entry.key === leader}
          >
            <span class="bc-team-label"
              >{entry.key === 'local' ? 'You' : 'Opponent'} &middot; {entry.key === 'local'
                ? userSide
                : homeIsUser
                  ? 'away'
                  : 'home'}</span
            >
            <span class="simcast-team-name">{team.displayName}</span>
            {#if entry.key === leader}
              <span class="bc-leader">{finished ? 'Winner' : 'Leading'}</span>
            {:else}
              <span class="bc-leader invisible" aria-hidden="true">Leading</span>
            {/if}
            {#key entry.score}<span class="bc-score">{entry.score}</span>{/key}
          </div>
        {/snippet}
        {#snippet status()}
          <div class="bc-center">
            <span class="bc-live" data-tone={finished ? 'final' : 'live'}>
              <span class="bc-live-dot" aria-hidden="true"></span>
              {finished ? 'Final' : clock.paused ? 'Paused' : 'Live'}
            </span>
            <span class="bc-clock">
              {gamecastPeriodLabel((frame?.period ?? 0) + 1)}
              &middot;
              {formatClock(Math.max(0, Math.floor(frame?.clockSeconds ?? 720)))}
            </span>
            {#if !finished}
              <span class="bc-possession">{possession ?? 'Tip-off soon'}</span>
            {/if}
            <span class="bc-quarters" aria-hidden="true">
              {#each [1, 2, 3, 4] as quarter (quarter)}
                <span
                  class="bc-quarter"
                  class:done={quarter < (frame?.period ?? 0) + 1}
                  class:now={quarter === (frame?.period ?? 0) + 1}
                ></span>
              {/each}
            </span>
          </div>
        {/snippet}
      </GameScoreboard>
    {/snippet}

    {#snippet content()}
      <GamecastLivePanels {sides}>
        {#snippet avatar(row)}
          {@const player =
            row.sourcePlayerId === undefined ? null : (players[row.sourcePlayerId] ?? null)}
          {#if manifest && player?.playerExternalId}
            <PlayerFace
              player={{
                playerId: player.playerId,
                playerExternalId: player.playerExternalId,
              }}
              {manifest}
              size="sm"
              fallbackInitials={initialsOf(row.displayName)}
            />
          {:else if player}
            <span class="hl-gamecast-face" aria-hidden="true">{initialsOf(row.displayName)}</span>
          {:else}
            <span class="hl-gamecast-face" aria-hidden="true">{initialsOf(row.displayName)}</span>
          {/if}
        {/snippet}
      </GamecastLivePanels>
    {/snippet}
  </GamecastLiveLayout>
</Panel>

<style>
  :global(.hl-gamecast) {
    border-color: #2b4560;
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--hl-blue) 14%, transparent), transparent 48%),
      var(--hl-panel);
  }

  .hl-gamecast-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }

  .hl-gamecast-title {
    margin: 0.3rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: clamp(1.6rem, 4vw, 2.4rem);
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.98;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-gamecast-note {
    max-width: 44rem;
    margin: 0.5rem 0 0;
    color: var(--hl-muted);
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .hl-gamecast-live {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem 0.65rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    border-radius: 999px;
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .hl-gamecast-live[data-complete='true'] {
    border-color: var(--hl-line-strong);
    color: var(--hl-muted);
  }

  .hl-gamecast-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin: 1rem 0 1.15rem;
    padding: 0.75rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.8rem;
    background: color-mix(in srgb, var(--hl-navy) 55%, transparent);
  }

  .hl-gamecast-speed {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.66rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-gamecast-face {
    display: grid;
    width: 2.25rem;
    height: 2.25rem;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.45rem;
    background: var(--hl-panel-raised);
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: 0.72rem;
    font-weight: 800;
  }

  @media (max-width: 560px) {
    .hl-gamecast-controls {
      align-items: stretch;
      flex-direction: column;
    }

    .hl-gamecast-controls :global(.ui-btn) {
      width: 100%;
    }
  }
</style>
