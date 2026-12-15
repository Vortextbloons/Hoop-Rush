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
  import { gamecastPeriodLabel } from '#lib/gamecast/gamecast-broadcast-view.js';
  import type { BroadcastFeedRow } from '#lib/gamecast/GamecastFeed.svelte';
  import type { GamecastPlayer } from '#lib/gamecast/gamecast-types.js';
  import GameScoreboard from '#lib/components/GameScoreboard.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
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

  function health(): void {
    return;
  }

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

{#snippet teamMark(team: HoopLegacyTeamView, className: string)}
  {#if manifest && team.teamExternalId && !team.neutral}
    <TeamLogo
      {manifest}
      franchiseId={team.id}
      teamExternalId={team.teamExternalId}
      logoCandidates={[...(team.logoCandidates ?? [])]}
      {className}
      eager
    />
  {:else}
    <span class="hl-gc-team-fallback {className}" aria-hidden="true">{team.abbreviation}</span>
  {/if}
{/snippet}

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
      <div class="hl-gc-head-marks" aria-label="Matchup teams">
        {@render teamMark(awayTeamView, 'hl-gc-head-logo')}
        <span class="hl-gc-head-abbr">{awayTeamView.abbreviation}</span>
        <span class="hl-gc-head-at" aria-hidden="true">at</span>
        <span class="hl-gc-head-abbr">{homeTeamView.abbreviation}</span>
        {@render teamMark(homeTeamView, 'hl-gc-head-logo')}
      </div>
    </div>
    <span class="hl-gamecast-live" data-complete={finished}>
      <Radio size={14} aria-hidden="true" />
      {finished ? 'Final' : clock.paused ? 'Paused' : 'Live'}
    </span>
  </header>

  {#if spotlight !== null}
    {@const spotPlayer = players[spotlight.line.playerId] ?? null}
    <div class="hl-gc-spotlight">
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
        <span class="hl-gamecast-face" aria-hidden="true"
          >{initialsOf(spotlight.line.displayName)}</span
        >
      {/if}
      <div class="hl-gc-spotlight-copy">
        <span class="hl-gc-spotlight-caption"
          >{spotlight.caption} · {opponentTeamView.abbreviation}</span
        >
        <strong>{spotlight.line.displayName}</strong>
      </div>
      {@render teamMark(opponentTeamView, 'hl-gc-spot-logo')}
      <dl class="hl-gc-spotlight-stats" aria-label={`${spotlight.line.displayName} line so far`}>
        <div>
          <dt>PTS</dt>
          <dd>{spotlight.line.points}</dd>
        </div>
        <div>
          <dt>REB</dt>
          <dd>{spotlight.line.rebounds}</dd>
        </div>
        <div>
          <dt>AST</dt>
          <dd>{spotlight.line.assists}</dd>
        </div>
      </dl>
    </div>
  {/if}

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
      class="hl-gc-final"
      role="group"
      aria-label={`Final score: ${awayTeamView.label} ${result.away.box.points}, ${homeTeamView.label} ${result.home.box.points}`}
    >
      <div class="hl-gc-final-side" data-winner={result.away.box.points > result.home.box.points}>
        {@render teamMark(awayTeamView, 'hl-gc-final-logo')}
        <span class="hl-gc-final-abbr">{awayTeamView.abbreviation}</span>
        <strong>{result.away.box.points}</strong>
      </div>
      <div class="hl-gc-final-center">
        <span class="hl-gc-final-label">Final</span>
        {#if result.away.box.points !== result.home.box.points}
          <span class="hl-gc-final-note">
            {result.away.box.points > result.home.box.points
              ? awayTeamView.abbreviation
              : homeTeamView.abbreviation} by {Math.abs(
              result.away.box.points - result.home.box.points,
            )}
          </span>
        {/if}
      </div>
      <div class="hl-gc-final-side" data-winner={result.home.box.points > result.away.box.points}>
        {@render teamMark(homeTeamView, 'hl-gc-final-logo')}
        <span class="hl-gc-final-abbr">{homeTeamView.abbreviation}</span>
        <strong>{result.home.box.points}</strong>
      </div>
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
            <span class="simcast-team-name">
              {@render teamMark(
                entry.key === 'local'
                  ? homeIsUser
                    ? homeTeamView
                    : awayTeamView
                  : homeIsUser
                    ? awayTeamView
                    : homeTeamView,
                'hl-gc-board-logo',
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

  .hl-gamecast-controls :global(.ui-btn) {
    min-height: 2.75rem;
    touch-action: manipulation;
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
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.45rem;
    background: var(--hl-panel-raised);
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: 0.72rem;
    font-weight: 800;
  }

  :global(.hl-gamecast) {
    animation: hl-gc-reveal 220ms ease-out both;
  }

  @keyframes hl-gc-reveal {
    from {
      opacity: 0;
      transform: translateY(6px);
    }

    to {
      opacity: 1;
      transform: none;
    }
  }

  .hl-gc-team-fallback {
    display: inline-grid;
    flex: 0 0 auto;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 65%, transparent);
    border-radius: 0.3rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
  }

  :global(.hl-gc-head-logo) {
    width: 2rem;
    height: 2rem;
  }

  :global(.hl-gc-board-logo) {
    width: 1.75rem;
    height: 1.75rem;
  }

  :global(.hl-gc-spot-logo) {
    width: 2.25rem;
    height: 2.25rem;
  }

  :global(.hl-gc-final-logo) {
    width: 2.75rem;
    height: 2.75rem;
  }

  .hl-gc-head-marks {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    margin-top: 0.65rem;
  }

  .hl-gc-head-abbr {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 900;
    letter-spacing: 0.04em;
  }

  .hl-gc-head-at {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 900;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-gc-spotlight {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem;
    margin: 1rem 0 0;
    padding: 0.65rem 0.75rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 35%, var(--hl-line));
    border-radius: 0.8rem;
    background: color-mix(in srgb, var(--hl-gold) 6%, transparent);
  }

  .hl-gc-spotlight-copy {
    display: grid;
    min-width: 0;
    flex: 1 1 10rem;
    gap: 0.08rem;
  }

  .hl-gc-spotlight-caption {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-gc-spotlight-copy strong {
    color: var(--hl-paper);
    font-size: 0.95rem;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  .hl-gc-spotlight-stats {
    display: flex;
    gap: 0.85rem;
    margin: 0;
  }

  .hl-gc-spotlight-stats div {
    display: grid;
    justify-items: center;
    gap: 0.05rem;
  }

  .hl-gc-spotlight-stats dt {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.08em;
  }

  .hl-gc-spotlight-stats dd {
    margin: 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 900;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hl-gc-final {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: stretch;
    gap: 0.65rem;
    margin-bottom: 1rem;
  }

  .hl-gc-final-side {
    display: flex;
    min-width: 0;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.15rem;
    padding: 0.7rem 0.5rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--hl-blue) 6%, transparent);
    text-align: center;
  }

  .hl-gc-final-side[data-winner='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    border-top: 3px solid var(--hl-gold);
  }

  .hl-gc-final-abbr {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.1em;
  }

  .hl-gc-final-side strong {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 2.2rem;
    font-weight: 900;
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }

  .hl-gc-final-side[data-winner='true'] strong {
    color: var(--hl-gold);
  }

  .hl-gc-final-center {
    display: grid;
    min-width: 4.5rem;
    align-content: center;
    justify-items: center;
    gap: 0.3rem;
    text-align: center;
  }

  .hl-gc-final-label {
    padding: 0.25rem 0.6rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    border-radius: 999px;
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hl-gc-final-note {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .simcast-team-name {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  @media (max-width: 560px) {
    .hl-gamecast-controls {
      align-items: stretch;
      flex-direction: column;
    }

    .hl-gamecast-controls :global(.ui-btn) {
      width: 100%;
      min-height: 2.75rem;
    }

    .hl-gc-spotlight-copy {
      flex-basis: 8rem;
    }
  }

  @media (max-width: 380px) {
    .hl-gc-final {
      gap: 0.45rem;
    }

    :global(.hl-gc-final-logo) {
      width: 2.2rem;
      height: 2.2rem;
    }

    .hl-gc-final-side strong {
      font-size: 1.8rem;
    }

    .hl-gc-final-center {
      min-width: 3.4rem;
    }

    .hl-gc-spotlight-stats {
      gap: 0.6rem;
    }

    .hl-gc-head-abbr {
      font-size: 0.95rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.hl-gamecast) {
      animation: none;
    }
  }
</style>
