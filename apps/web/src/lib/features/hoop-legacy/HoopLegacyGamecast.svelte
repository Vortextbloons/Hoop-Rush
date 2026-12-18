<script lang="ts">
  import { onMount } from 'svelte';
  import { ChevronRight, Radio, RotateCcw } from '@lucide/svelte';
  import type { FullCourtTeamHealth } from '@hoop-rush/data-contracts';
  import { FULL_COURT_HEALTH_VERSION, franchiseAbbreviation } from '@hoop-rush/data-contracts';
  import GamecastLiveLayout from '#lib/gamecast/GamecastLiveLayout.svelte';
  import GamecastLivePanels, {
    type GamecastLivePanelRow,
    type GamecastLivePanelSide,
  } from '#lib/gamecast/GamecastLivePanels.svelte';
  import GamecastPlaybackControls from '#lib/gamecast/GamecastPlaybackControls.svelte';
  import { GamecastPlaybackLifecycle } from '#lib/gamecast/gamecast-playback-lifecycle.svelte.js';
  import { gamecastLiveScore } from '#lib/gamecast/gamecast-live-score.js';
  import { gamecastPeriodLabel } from '#lib/gamecast/gamecast-broadcast-view.js';
  import type { BroadcastFeedRow } from '#lib/gamecast/GamecastFeed.svelte';
  import type { GamecastPlayer } from '#lib/gamecast/gamecast-types.js';
  import GameScoreboard from '#lib/components/GameScoreboard.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import { arenaBuzzer } from '#lib/arena-sound.js';
  import { formatClock } from '#lib/format.js';
  import { initialsOf } from '#lib/branding.js';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import {
    fullCourtGamecastFrames,
    fullCourtLiveBoxFold,
  } from '../full-court/full-court-gamecast.js';
  import HoopLegacyTeamMark from './HoopLegacyTeamMark.svelte';
  import type { HoopLegacyFixturePlayback } from './hoop-legacy-worker-protocol.js';
  import type { HoopLegacyFixtureView, HoopLegacyTeamView } from './hoop-legacy-view.js';

  let {
    playback,
    fixture = null,
    assignedOpponentPlayerId = null,
    onOpenSavedBox = null,
    players,
    manifest,
    userFranchiseId,
    onclose,
  }: {
    playback: HoopLegacyFixturePlayback;
    /** Era-correct team views for both marks; logos fall back to abbreviations. */
    fixture?: HoopLegacyFixtureView | null;
    /** The opponent the applied approach matched up with, when the engine recorded one. */
    assignedOpponentPlayerId?: string | null;
    /** Opens the saved Season box for this game; null for playoffs and forfeits. */
    onOpenSavedBox?: (() => void) | null;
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
  const liveScore = $derived(gamecastLiveScore(result, userSide, frame, finished));
  const userScore = $derived(liveScore.userScore);
  const opponentScore = $derived(liveScore.opponentScore);
  const leader = $derived(liveScore.leader);
  const possession = $derived.by(() => {
    if (frame === undefined || frame.kind !== 'trip' || frame.side === null) return null;
    return frame.side === userSideIndex ? 'Your possession' : 'Opponent possession';
  });

  const homeTeamView = $derived<HoopLegacyTeamView>(
    fixture?.home ?? {
      id: result.home.teamId,
      label: result.home.displayName,
      abbreviation: franchiseAbbreviation(result.home.teamId),
    },
  );
  const awayTeamView = $derived<HoopLegacyTeamView>(
    fixture?.away ?? {
      id: result.away.teamId,
      label: result.away.displayName,
      abbreviation: franchiseAbbreviation(result.away.teamId),
    },
  );
  const opponentTeamView = $derived(homeIsUser ? awayTeamView : homeTeamView);

  /**
   * The opponent face the broadcast spotlights: the matchup the applied
   * approach actually produced when one was recorded, otherwise the
   * opponent's leading scorer in the live box. Nobody is featured at 0–0
   * on a guess; the panel rows still carry every face.
   */
  const spotlight = $derived.by(() => {
    const assigned =
      assignedOpponentPlayerId === null
        ? null
        : (opponentBox.find((line) => line.playerId === assignedOpponentPlayerId) ?? null);
    if (assigned !== null) return { line: assigned, caption: 'Your matchup' };
    let best: (typeof opponentBox)[number] | null = null;
    for (const line of opponentBox) {
      if (line.points <= 0) continue;
      if (
        best === null ||
        line.points > best.points ||
        (line.points === best.points && line.rebounds + line.assists > best.rebounds + best.assists)
      ) {
        best = line;
      }
    }
    return best === null ? null : { line: best, caption: 'Featured opponent' };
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

  onMount(() => clock.start());

  let sawActiveTape = false;
  let finalBuzzerPlayed = false;
  $effect(() => {
    if (!finished) {
      sawActiveTape = true;
      finalBuzzerPlayed = false;
      return;
    }
    if (!sawActiveTape || finalBuzzerPlayed) return;
    finalBuzzerPlayed = true;
    arenaBuzzer();
  });
</script>

{#snippet teamMark(team: HoopLegacyTeamView, size = 'h-6 w-6')}
  <HoopLegacyTeamMark {team} {manifest} className={size} variant="gamecast" />
{/snippet}

{#snippet finalSide(team: HoopLegacyTeamView, points: number, winner: boolean)}
  <div class="hl-final-side" data-winner={winner}>
    {@render teamMark(team, 'h-11 w-11')}
    <span class="hl-final-abbr">{team.abbreviation}</span>
    <strong>{points}</strong>
  </div>
{/snippet}

<Panel as="section" padding="lg" aria-label="Watched game broadcast">
  <header class="hl-head gap-3">
    <div>
      <p class="hl-kick">Hoop Legacy · Watched game</p>
      <h2 class="hl-title hl-title--sm">
        {result.away.displayName} at {result.home.displayName}
      </h2>
      <p class="hl-note">
        Game {playback.gameNumber} · {homeIsUser ? 'You are home' : 'You are on the road'} · The result
        is already saved. The tape is only a replay.
      </p>
      <div class="mt-2 flex items-center gap-2" aria-label="Matchup teams">
        {@render teamMark(awayTeamView)}
        <span class="font-display text-lg font-extrabold">{awayTeamView.abbreviation}</span>
        <span class="hl-muted font-mono text-xs uppercase" aria-hidden="true">at</span>
        <span class="font-display text-lg font-extrabold">{homeTeamView.abbreviation}</span>
        {@render teamMark(homeTeamView)}
      </div>
    </div>
    <span
      class="inline-flex items-center gap-1.5 rounded-full border border-[var(--hl-line-strong)] px-3 py-1.5 font-mono text-xs font-bold uppercase {finished
        ? 'text-[var(--hl-gold)]'
        : 'text-[var(--hl-positive)]'}"
      data-complete={finished}
    >
      <Radio size={14} aria-hidden="true" />
      {finished ? 'Final' : clock.paused ? 'Paused' : 'Live'}
    </span>
  </header>

  {#if spotlight !== null}
    {@const spotPlayer = players[spotlight.line.playerId] ?? null}
    <div
      class="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--hl-line)] bg-[var(--hl-card-bg)] p-3"
    >
      {#if manifest && spotPlayer?.playerExternalId}
        <PlayerFace
          player={{
            playerId: spotPlayer.playerId,
            playerExternalId: spotPlayer.playerExternalId,
          }}
          {manifest}
          size="md"
          fallbackInitials={initialsOf(spotlight.line.displayName)}
        />
      {:else}
        <span class="hl-face-fb h-12 w-12" aria-hidden="true"
          >{initialsOf(spotlight.line.displayName)}</span
        >
      {/if}
      <div class="grid min-w-0 gap-0.5">
        <span class="hl-kick">{spotlight.caption} · {opponentTeamView.abbreviation}</span>
        <strong class="truncate">{spotlight.line.displayName}</strong>
      </div>
      {@render teamMark(opponentTeamView, 'h-9 w-9')}
      <dl
        class="hl-facts ml-auto grid-cols-3"
        aria-label={`${spotlight.line.displayName} line so far`}
      >
        <div>
          <dt>PTS</dt>
          <dd class="font-display text-xl font-black">{spotlight.line.points}</dd>
        </div>
        <div>
          <dt>REB</dt>
          <dd class="font-display text-xl font-black">{spotlight.line.rebounds}</dd>
        </div>
        <div>
          <dt>AST</dt>
          <dd class="font-display text-xl font-black">{spotlight.line.assists}</dd>
        </div>
      </dl>
    </div>
  {/if}

  <div class="mt-4 flex flex-wrap items-center gap-3">
    <GamecastPlaybackControls
      paused={clock.paused}
      complete={finished}
      ontoggle={() => clock.toggle()}
      onskip={() => clock.skip()}
      onreplay={() => clock.replay()}
      size="md"
    >
      {#snippet trailing()}
        <span class="hl-muted font-mono text-xs font-bold">{clock.speed}× speed</span>
      {/snippet}
    </GamecastPlaybackControls>
    {#if finished && onOpenSavedBox !== null}
      <Button tone="secondary" onclick={() => onOpenSavedBox?.()}>
        View saved box
        <ChevronRight size={15} aria-hidden="true" />
      </Button>
    {/if}
    {#if finished}
      <Button tone="primary" onclick={onclose}>
        <RotateCcw size={15} aria-hidden="true" />
        Back to career
      </Button>
    {:else}
      <Button tone="secondary" onclick={onclose}>Back to career</Button>
    {/if}
  </div>

  {#if finished}
    <div
      class="hl-final"
      role="group"
      aria-label={`Final score: ${awayTeamView.label} ${result.away.box.points}, ${homeTeamView.label} ${result.home.box.points}`}
    >
      {@render finalSide(
        awayTeamView,
        result.away.box.points,
        result.away.box.points > result.home.box.points,
      )}
      <div class="hl-final-center">
        <span class="hl-final-label">Final</span>
        {#if result.away.box.points !== result.home.box.points}
          <span class="hl-final-note">
            {result.away.box.points > result.home.box.points
              ? awayTeamView.abbreviation
              : homeTeamView.abbreviation} by {Math.abs(
              result.away.box.points - result.home.box.points,
            )}
          </span>
        {/if}
      </div>
      {@render finalSide(
        homeTeamView,
        result.home.box.points,
        result.home.box.points > result.away.box.points,
      )}
    </div>
  {/if}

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
            <span class="flex items-center gap-2">
              {@render teamMark(
                entry.key === 'local'
                  ? homeIsUser
                    ? homeTeamView
                    : awayTeamView
                  : homeIsUser
                    ? awayTeamView
                    : homeTeamView,
                'h-8 w-8',
              )}
              {team.displayName}
            </span>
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
          {:else}
            <span class="hl-face-fb h-9 w-9" aria-hidden="true">{initialsOf(row.displayName)}</span>
          {/if}
        {/snippet}
      </GamecastLivePanels>
    {/snippet}
  </GamecastLiveLayout>
</Panel>
