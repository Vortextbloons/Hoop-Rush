<script lang="ts">
  import type { HotSeatGamePlayback, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { unitNameForPlayerIds } from '@hoop-rush/engine';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import GamecastLiveLayout from '#lib/gamecast/GamecastLiveLayout.svelte';
  import GamecastLivePanels, {
    type GamecastLivePanelRow,
    type GamecastLivePanelSide,
  } from '#lib/gamecast/GamecastLivePanels.svelte';
  import GamecastPlaybackControls from '#lib/gamecast/GamecastPlaybackControls.svelte';
  import GamecastScoreboardHeader from '#lib/gamecast/GamecastScoreboardHeader.svelte';
  import { gamecastPeriodLabel } from '#lib/gamecast/gamecast-broadcast-view.js';
  import { gamecastLiveScore } from '#lib/gamecast/gamecast-live-score.js';
  import { LocalGamecastPlayback } from '#lib/gamecast/local-gamecast-playback.svelte.js';
  import {
    fullCourtGamecastFold,
    fullCourtPossessionCursor,
    type FullCourtLiveLine,
  } from '#lib/features/full-court/full-court-gamecast.js';
  import { formatClock } from '#lib/format.js';
  import { onMount, untrack } from 'svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import { isDarkLogoTeam, teamIdentityOf } from './hot-seat-presentation.js';

  // Read-only GameCast replay of a just-simmed Hot Seat game. The game is
  // already played, saved, and in the books; this only walks its possession
  // tape through the shared Gamecast playback UI.
  let {
    game,
    userTeamId,
    label,
    seasonKey,
    homeTeam = null,
    awayTeam = null,
    onclose,
  }: {
    game: HotSeatGamePlayback;
    userTeamId: string;
    label: string;
    seasonKey: string;
    homeTeam?: HotSeatTeam | null;
    awayTeam?: HotSeatTeam | null;
    onclose: () => void;
  } = $props();

  const homeIsUser = $derived(game.result.home.teamId === userTeamId);
  const userSide = $derived(homeIsUser ? ('home' as const) : ('away' as const));
  const userSideIndex = $derived(homeIsUser ? 0 : 1);
  const total = $derived(game.tape.length);
  const totalFrames = $derived(Math.max(1, total));
  const replayKey = $derived(`${game.result.seed}:${String(game.result.gameNumber)}`);
  const playback = new LocalGamecastPlayback();

  $effect(() => {
    const key = replayKey;
    const count = total;
    untrack(() => playback.sync(key, count));
  });
  onMount(() => {
    untrack(() => playback.sync(replayKey, total));
    return playback.start();
  });

  const cursor = $derived(playback.cursor);
  const paused = $derived(playback.paused);
  const finished = $derived(total === 0 || cursor >= total);
  const progress = $derived(total === 0 ? 1 : Math.min(1, cursor / total));

  const fold = $derived(fullCourtGamecastFold(game));
  const view = $derived(fold.viewAt(cursor));
  const frame = $derived(view.frame);
  const userBox = $derived(homeIsUser ? view.box.home : view.box.away);
  const opponentBox = $derived(homeIsUser ? view.box.away : view.box.home);
  const liveScore = $derived(gamecastLiveScore(game.result, userSide, frame, finished));
  const { userScore, opponentScore, leader } = $derived(liveScore);
  const possession = $derived(
    frame.kind === 'trip' && frame.side !== null
      ? frame.side === userSideIndex
        ? 'Your ball'
        : 'Opponent ball'
      : null,
  );

  interface HotSeatPanelRow extends GamecastLivePanelRow {
    readonly playerId: string;
  }

  function unitNameFor(
    team: HotSeatGamePlayback['result']['home'],
    playerIds: readonly string[],
  ): string | null {
    return unitNameForPlayerIds(
      team.units,
      team.players.map((player) => player.playerId),
      playerIds,
    );
  }

  function rowDetail(
    line: FullCourtLiveLine,
    team: HotSeatGamePlayback['result']['home'],
    onCourtIds: readonly string[],
  ): string {
    return (
      (onCourtIds.includes(line.playerId) ? unitNameFor(team, onCourtIds) : null) ??
      (line.startedGame ? 'Starter' : 'Bench')
    );
  }

  const sides = $derived.by((): GamecastLivePanelSide<HotSeatPanelRow>[] => {
    const buildSide = (
      panelSide: 'home' | 'away',
      team: HotSeatGamePlayback['result']['home'],
      teamSide: 'home' | 'away',
      box: readonly FullCourtLiveLine[],
      score: number,
    ): GamecastLivePanelSide<HotSeatPanelRow> => ({
      side: panelSide,
      label: panelSide === 'home' ? 'You' : 'Opponent',
      score,
      rows: box.map((line) => ({
        ...line,
        key: line.playerId,
        detail: rowDetail(line, team, teamSide === 'home' ? frame.homeUnit : frame.awayUnit),
      })),
      onselect: null,
    });
    return [
      buildSide('home', game.result[userSide], userSide, userBox, userScore),
      buildSide(
        'away',
        game.result[userSide === 'home' ? 'away' : 'home'],
        userSide === 'home' ? 'away' : 'home',
        opponentBox,
        opponentScore,
      ),
    ];
  });

  const teamForSide = (side: 'home' | 'away' | undefined): HotSeatTeam | null =>
    side === 'home' ? homeTeam : side === 'away' ? awayTeam : null;

  const teamNameForSide = (side: 'home' | 'away' | undefined): string =>
    side === 'home'
      ? game.result.home.displayName
      : side === 'away'
        ? game.result.away.displayName
        : '';

  function step(direction: -1 | 1): void {
    playback.pause();
    playback.seek(fullCourtPossessionCursor(game.tape, cursor, direction));
  }

  function seek(value: number): void {
    playback.scrub(value);
  }

  function clockLabel(secondsRemaining: number): string {
    return formatClock(Math.max(0, Math.floor(secondsRemaining)));
  }
</script>

<div class="broadcast hs-gc">
  <GamecastLiveLayout label="Hot Seat gamecast" progress={finished ? 1 : progress}>
    {#snippet scoreboard()}
      <GamecastScoreboardHeader
        teams={[
          { key: 'local', label: 'You', score: userScore, side: userSide },
          {
            key: 'opponent',
            label: 'Opponent',
            score: opponentScore,
            side: userSide === 'home' ? 'away' : 'home',
          },
        ]}
        {leader}
        complete={finished}
        {paused}
        clockText={`${gamecastPeriodLabel(frame.period + 1)} · ${clockLabel(frame.clockSeconds)}`}
        note={finished ? null : (possession ?? 'Tip-off soon')}
        quarterPips={{ count: 4, current: frame.period + 1 }}
        label={`${label} score`}
      >
        {#snippet teamIdentity(side, entry)}
          {entry.label} &middot; {side ?? ''}
        {/snippet}
        {#snippet teamDetail(side, _entry)}
          {@const team = teamForSide(side)}
          <span class="hs-gc-team">
            {#if team !== null}
              <span class={['shrink-0', isDarkLogoTeam(team.teamId) && 'hs-logo-plate']}>
                <TeamLogo team={teamIdentityOf(team)} {seasonKey} size="sm" eager />
              </span>
            {/if}
            {teamNameForSide(side)}
          </span>
        {/snippet}
      </GamecastScoreboardHeader>
    {/snippet}

    {#snippet content()}
      <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
        <GamecastPlaybackControls
          {paused}
          complete={finished}
          ontoggle={() => playback.toggle()}
          onskip={() => playback.skip()}
          oncontinue={finished ? onclose : null}
          continueLabel="Continue"
          speed={playback.speed}
          onspeedchange={(next) => playback.setSpeed(next)}
          size="md"
        />
        {#if finished}
          <Button size="sm" tone="secondary" onclick={() => playback.replay()}>Replay</Button>
        {/if}
        <p class="min-w-0 text-xs text-muted-foreground">
          <span class="ui-label" data-tone="muted">{label}</span>
          <span> · Read-only replay — the result is already saved.</span>
        </p>
      </div>
      {#if !finished}
        <label class="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
          <span class="shrink-0">Game timeline</span>
          <input
            class="ui-range w-full min-w-0"
            type="range"
            min="0"
            max={totalFrames}
            value={cursor}
            style={`--ui-range-progress: ${String(progress * 100)}%`}
            aria-label="Game timeline"
            oninput={(event) => seek(event.currentTarget.valueAsNumber)}
          />
        </label>
      {/if}

      <div class="mt-3">
        <GamecastLivePanels {sides}>
          {#snippet avatar(row)}
            <span class="hs-gc-avatar">
              <HotSeatPortrait
                playerId={row.playerId}
                displayName={row.displayName}
                variant="circle"
                frame="thumb"
                eager
              />
            </span>
          {/snippet}
        </GamecastLivePanels>
      </div>
    {/snippet}
  </GamecastLiveLayout>

  {#if !finished}
    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm" tone="secondary" disabled={cursor === 0} onclick={() => step(-1)}>
        Previous possession
      </Button>
      <Button size="sm" tone="secondary" onclick={() => step(1)}>Next possession</Button>
      <Button class="ml-auto" tone="secondary" onclick={onclose}>Skip and continue</Button>
    </div>
  {/if}
</div>

<style>
  .hs-gc-team {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-muted-foreground);
  }

  /* Fixed-size avatar well: HotSeatPortrait fills its wrapper, and the
     broadcast row's flex identity cell would otherwise stretch it. */
  .hs-gc-avatar {
    display: inline-flex;
    width: 2.75rem;
    height: 2.75rem;
    flex: 0 0 auto;
    overflow: hidden;
    border-radius: 999px;
  }

  .hs-gc-avatar :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }

  .hs-gc :global(.bc-name) {
    font-size: 15px;
  }

  .hs-gc :global(.bc-ident) {
    gap: 8px;
  }
</style>
