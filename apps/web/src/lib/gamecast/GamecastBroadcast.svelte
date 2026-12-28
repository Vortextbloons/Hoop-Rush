<script lang="ts">
  import './gamecast-broadcast.css';
  import type { GameTapeStatLine, HoopRushManifest } from '@hoop-rush/data-contracts';
  import type { GamecastVisibleState } from './gamecast-playback';
  import type {
    GamecastParticipantId,
    GamecastPlayer,
    GamecastRecordedGame,
  } from './gamecast-types';
  import GamecastLiveLayout from './GamecastLiveLayout.svelte';
  import GamecastLivePanels, {
    type GamecastLivePanelRow,
    type GamecastLivePanelSide,
  } from './GamecastLivePanels.svelte';
  import type { BroadcastFeedRow } from './GamecastFeed.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import GameScoreboard from '#lib/components/GameScoreboard.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { SLOT_LABELS } from '#lib/player-positions.js';
  import { formatClock } from '#lib/format.js';
  import { initialsOf } from '#lib/branding.js';
  import {
    TAPE_STAT_INDEXES,
    gamecastPeriodLabel,
    type GamecastFeedLine,
  } from './gamecast-broadcast-view';

  let {
    output,
    visible,
    progress,
    localParticipantId,
    feed,
    players = {},
    manifest = null,
  }: {
    output: GamecastRecordedGame;
    visible: GamecastVisibleState;
    progress: number;
    localParticipantId: GamecastParticipantId;
    feed: GamecastFeedLine[];
    players?: Record<string, GamecastPlayer>;
    manifest?: HoopRushManifest | null;
  } = $props();

  const {
    points: POINTS,
    fieldGoalMakes: FIELD_GOAL_MAKES,
    fieldGoalAttempts: FIELD_GOAL_ATTEMPTS,
    threeMakes: THREE_MAKES,
    threeAttempts: THREE_ATTEMPTS,
    freeThrowMakes: FREE_THROW_MAKES,
    freeThrowAttempts: FREE_THROW_ATTEMPTS,
    offensiveRebounds: OFFENSIVE_REBOUNDS,
    defensiveRebounds: DEFENSIVE_REBOUNDS,
    assists: ASSISTS,
    turnovers: TURNOVERS,
  } = TAPE_STAT_INDEXES;

  interface BroadcastPanelRow extends GamecastLivePanelRow {
    player: GamecastPlayer | null;
  }

  function playerOf(playerId: string | undefined): GamecastPlayer | null {
    return playerId ? (players[playerId] ?? null) : null;
  }

  function nameOf(playerId: string | undefined, slot: number): string {
    const player = playerOf(playerId);
    if (player) return player.displayName;
    if (playerId) return playerId.replace(/^p-/, '#').slice(0, 7);
    return `Slot ${String(slot + 1)}`;
  }

  const playerIds = $derived(Object.keys(players));

  function displaySummary(summary: string): string {
    let text = summary;
    for (const playerId of playerIds) {
      const player = players[playerId];
      if (player && text.includes(playerId)) text = text.split(playerId).join(player.displayName);
    }
    return text;
  }

  function playerRowsOf(
    lines: readonly GameTapeStatLine[],
    ids: readonly string[],
  ): BroadcastPanelRow[] {
    return lines.map((line, slot) => {
      const playerId = ids[slot] ?? null;
      return {
        key: playerId ?? `slot-${String(slot + 1)}`,
        displayName: nameOf(playerId ?? undefined, slot),
        detail: SLOT_LABELS[slot] ?? '',
        player: playerOf(playerId ?? undefined),
        points: line[POINTS] ?? 0,
        rebounds: (line[OFFENSIVE_REBOUNDS] ?? 0) + (line[DEFENSIVE_REBOUNDS] ?? 0),
        assists: line[ASSISTS] ?? 0,
        turnovers: line[TURNOVERS] ?? 0,
        fieldGoalsMade: line[FIELD_GOAL_MAKES] ?? 0,
        fieldGoalsAttempted: line[FIELD_GOAL_ATTEMPTS] ?? 0,
        freeThrowsMade: line[FREE_THROW_MAKES] ?? 0,
        freeThrowsAttempted: line[FREE_THROW_ATTEMPTS] ?? 0,
        threesMade: line[THREE_MAKES] ?? 0,
        threesAttempted: line[THREE_ATTEMPTS] ?? 0,
      };
    });
  }

  const localSide = $derived(output.homeParticipantId === localParticipantId ? 'home' : 'away');
  const localScore = $derived(localSide === 'home' ? visible.homeScore : visible.awayScore);
  const opponentScore = $derived(localSide === 'home' ? visible.awayScore : visible.homeScore);
  const leader = $derived(
    localScore === opponentScore ? null : localScore > opponentScore ? 'local' : 'opponent',
  );
  const lastTrip = $derived(feed.length > 0 ? (feed[feed.length - 1] ?? null) : null);
  const periodLabel = $derived(
    gamecastPeriodLabel(lastTrip?.period ?? visible.periods.at(-1)?.period ?? 1),
  );
  const clockLabel = $derived(
    lastTrip === null ? '—' : formatClock(Math.max(0, Math.floor(lastTrip.clockSeconds))),
  );
  const complete = $derived(progress >= 1);
  const recentFeed = $derived([...feed].slice(-10).reverse());
  const feedRows = $derived.by((): BroadcastFeedRow[] =>
    recentFeed.map((line) => ({
      ...line,
      side: line.offense === localParticipantId ? 'local' : 'opponent',
      team: line.offense === localParticipantId ? 'You' : 'Opp',
      tag: feedTag(line),
      summary: displaySummary(line.summary),
    })),
  );
  const possession = $derived(
    lastTrip === null
      ? null
      : lastTrip.offense === localParticipantId
        ? 'Your ball'
        : 'Opponent ball',
  );

  const sides = $derived.by((): GamecastLivePanelSide<BroadcastPanelRow>[] => {
    const order: readonly ('home' | 'away')[] =
      localSide === 'home' ? ['home', 'away'] : ['away', 'home'];
    return order.map((side) => {
      const lines = side === 'home' ? visible.homePlayerLines : visible.awayPlayerLines;
      const ids = (side === 'home' ? output.result.home : output.result.away).players.map(
        (player) => player.playerId,
      );
      return {
        side,
        label: side === localSide ? 'You' : 'Opponent',
        score: side === 'home' ? visible.homeScore : visible.awayScore,
        rows: playerRowsOf(lines, ids),
      };
    });
  });

  function feedTag(line: GamecastFeedLine): string {
    if (line.points >= 3) return '3PT';
    if (line.points === 2) return 'BUCKET';
    if (line.points === 1) return 'FT';
    if (line.summary.includes('Turnover')) return 'TO';
    if (line.summary.includes('Rebound')) return 'REB';
    return '—';
  }

  function teamLogoSlot(player: GamecastPlayer | null) {
    if (!player?.franchiseId || !manifest) return null;
    return (
      manifest.modernFranchiseSlots.find((slot) => slot.franchiseId === player.franchiseId) ?? null
    );
  }
</script>

<GamecastLiveLayout
  label={`Game ${String(output.gameNumber)} broadcast`}
  {progress}
  feed={feedRows}
  feedCountLabel={`${feed.length} ${feed.length === 1 ? 'possession' : 'possessions'}`}
>
  {#snippet scoreboard()}
    <GameScoreboard
      teams={[
        { key: 'local', label: 'You', score: localScore },
        { key: 'opponent', label: 'Opponent', score: opponentScore },
      ]}
      label={`Game ${String(output.gameNumber)} score`}
      class="bc-board"
    >
      {#snippet team(entry)}
        <div
          class={entry.key === 'local' ? 'bc-team you' : 'bc-team opp'}
          data-leading={entry.key === leader}
        >
          <span class="bc-team-label">{entry.label}</span>
          {#if entry.key === leader}<span class="bc-leader">{complete ? 'Winner' : 'Leading'}</span
            >{/if}
          {#key entry.score}
            <span class="bc-score" data-score={entry.key === 'local' ? 'local' : 'opponent'}>
              {entry.score}
            </span>
          {/key}
        </div>
      {/snippet}
      {#snippet status()}
        <div class="bc-center">
          <span class="bc-live" data-tone={complete ? 'final' : 'live'}>
            <span class="bc-live-dot" aria-hidden="true"></span>
            {complete ? 'Final' : 'Live'}
          </span>
          <span class="bc-clock" aria-live="polite">{periodLabel} · {clockLabel}</span>
          {#if !complete}
            <span class="bc-possession">{possession ?? 'Tip-off soon'}</span>
          {/if}
          <span class="bc-quarters" aria-hidden="true">
            {#each [1, 2, 3, 4] as quarter (quarter)}
              <span
                class="bc-quarter"
                class:done={quarter < (lastTrip?.period ?? 1)}
                class:now={quarter === (lastTrip?.period ?? 1)}
              ></span>
            {/each}
          </span>
        </div>
      {/snippet}
    </GameScoreboard>
  {/snippet}

  {#snippet content()}
    <GamecastLivePanels {sides} secondaryStat="threes">
      {#snippet avatar(row)}
        {#if manifest && row.player?.playerExternalId}
          <PlayerFace
            player={{
              playerId: row.player.playerId,
              playerExternalId: row.player.playerExternalId,
              altIds: row.player.altIds,
            }}
            {manifest}
            size="sm"
            fallbackInitials={initialsOf(row.displayName)}
          />
        {:else}
          <span class="bc-face">{initialsOf(row.displayName)}</span>
        {/if}
      {/snippet}
      {#snippet detailExtra(row)}
        {#if manifest && row.player && teamLogoSlot(row.player)}
          <TeamLogo
            {manifest}
            franchiseId={row.player.franchiseId ?? ''}
            teamExternalId={teamLogoSlot(row.player)?.teamExternalId ?? ''}
            logoCandidates={[]}
            className="h-3 w-3"
          />
        {/if}
      {/snippet}
    </GamecastLivePanels>
  {/snippet}
</GamecastLiveLayout>
