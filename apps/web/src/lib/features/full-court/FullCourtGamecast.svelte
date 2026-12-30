<script lang="ts">
  import {
    unitNameForPlayerIds,
    type FullCourtCatalogIndex,
    type FullCourtGameHealthOutcome,
    type FullCourtGameResult,
  } from '@hoop-rush/engine';
  import type { FullCourtDraftState } from '@hoop-rush/data-contracts';
  import GamecastLiveLayout from '#lib/gamecast/GamecastLiveLayout.svelte';
  import GamecastLivePanels, {
    type GamecastLivePanelRow,
    type GamecastLivePanelSide,
  } from '#lib/gamecast/GamecastLivePanels.svelte';
  import GamecastPlaybackControls from '#lib/gamecast/GamecastPlaybackControls.svelte';
  import GamecastRecap from '#lib/gamecast/GamecastRecap.svelte';
  import GamecastScoreboardHeader from '#lib/gamecast/GamecastScoreboardHeader.svelte';
  import { gamecastPeriodLabel } from '#lib/gamecast/gamecast-broadcast-view.js';
  import { gamecastLiveScore } from '#lib/gamecast/gamecast-live-score.js';
  import { LocalGamecastPlayback } from '#lib/gamecast/local-gamecast-playback.svelte.js';
  import { onMount, untrack } from 'svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { formatClock } from '#lib/format.js';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import FullCourtPlayerScoutSheet from './FullCourtPlayerScoutSheet.svelte';
  import { fullCourtGameProfileStats } from './full-court-scout-profile.ts';
  import type { FullCourtArt } from './full-court-art.ts';
  import {
    fullCourtGamecastFold,
    fullCourtPossessionCursor,
    fullCourtRecapGame,
    type FullCourtLiveLine,
  } from './full-court-gamecast.ts';

  let {
    game,
    userTeamId,
    label,
    note = null,
    art = null,
    draft = null,
    index = null,
    onclose,
  }: {
    game: Extract<FullCourtGameHealthOutcome, { kind: 'played' }>;
    userTeamId: string;
    label: string;
    note?: string | null;
    art?: FullCourtArt | null;
    draft?: FullCourtDraftState | null;
    index?: FullCourtCatalogIndex | null;
    onclose: () => void;
  } = $props();

  let scoutPlayerId = $state<string | null>(null);
  const canOpenProfile = $derived(index !== null);
  const scoutStats = $derived.by(() => {
    if (scoutPlayerId === null) return null;
    const line = [...game.result.home.players, ...game.result.away.players].find(
      (player) => player.playerId === scoutPlayerId,
    );
    return line === undefined ? null : fullCourtGameProfileStats(line);
  });

  const homeIsUser = $derived(game.result.home.teamId === userTeamId);
  const userSide = $derived(homeIsUser ? ('home' as const) : ('away' as const));
  const userSideIndex = $derived(homeIsUser ? 0 : 1);
  const userTeam = $derived(game.result[userSide]);
  const opponentSide = $derived(homeIsUser ? ('away' as const) : ('home' as const));
  const opponentTeam = $derived(game.result[opponentSide]);
  const total = $derived(game.tape?.length ?? 0);
  const totalFrames = $derived(Math.max(1, total));
  const replayKey = $derived(`${game.result.seed}:${String(game.result.gameNumber)}`);
  // Shared local playback cadence: the 100ms tick reveals 4% per step.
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

  // Reading a profile should not advance the tape underneath the dialog.
  let resumePlayback = $state<boolean | null>(null);
  $effect(() => {
    if (scoutPlayerId !== null) {
      if (resumePlayback === null) {
        resumePlayback = !playback.paused;
        playback.pause();
      }
      return;
    }
    if (resumePlayback === true) playback.resume();
    resumePlayback = null;
  });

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

  interface FullCourtPanelRow extends GamecastLivePanelRow {
    readonly playerId: string;
  }

  const positionByPlayerId = $derived.by(() => {
    const positions = new Map<string, string>();
    for (const pick of draft?.picks ?? []) {
      if (pick.player.positions.length > 0) {
        positions.set(pick.player.playerId, pick.player.positions.join('/'));
      }
    }
    for (const [playerId, versions] of index?.byPlayerId ?? []) {
      const ids = versions[0]?.positions ?? [];
      if (!positions.has(playerId) && ids.length > 0) positions.set(playerId, ids.join('/'));
    }
    return positions;
  });

  function unitNameFor(
    team: FullCourtGameResult['home'],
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
    team: FullCourtGameResult['home'],
    onCourtIds: readonly string[],
  ): string {
    const role =
      (onCourtIds.includes(line.playerId) ? unitNameFor(team, onCourtIds) : null) ??
      (line.startedGame ? 'Starter' : 'Bench');
    const position = positionByPlayerId.get(line.playerId);
    return position === undefined ? role : `${position} · ${role}`;
  }

  const sides = $derived.by((): GamecastLivePanelSide<FullCourtPanelRow>[] => {
    const select = canOpenProfile
      ? (row: FullCourtPanelRow) => {
          scoutPlayerId = row.playerId;
        }
      : null;
    const buildSide = (
      panelSide: 'home' | 'away',
      team: FullCourtGameResult['home'],
      teamSide: 'home' | 'away',
      box: readonly FullCourtLiveLine[],
      score: number,
    ): GamecastLivePanelSide<FullCourtPanelRow> => ({
      side: panelSide,
      label: panelSide === 'home' ? 'You' : 'Opponent',
      score,
      rows: box.map((line) => ({
        ...line,
        key: line.playerId,
        detail: rowDetail(line, team, teamSide === 'home' ? frame.homeUnit : frame.awayUnit),
      })),
      onselect: select,
    });
    return [
      buildSide('home', userTeam, userSide, userBox, userScore),
      buildSide('away', opponentTeam, opponentSide, opponentBox, opponentScore),
    ];
  });

  const recap = $derived(fullCourtRecapGame(game, userTeamId));

  function step(direction: -1 | 1): void {
    playback.pause();
    playback.seek(fullCourtPossessionCursor(game.tape ?? [], cursor, direction));
  }
  function seek(value: number): void {
    playback.scrub(value);
  }
  function clockLabel(secondsRemaining: number): string {
    return formatClock(Math.max(0, Math.floor(secondsRemaining)));
  }
</script>

<div class="broadcast">
  <GamecastLiveLayout label="Full Court gamecast" progress={finished ? 1 : progress}>
    {#snippet scoreboard()}
      <GamecastScoreboardHeader
        teams={[
          { key: 'local', label: 'You', score: userScore, side: userSide },
          { key: 'opponent', label: 'Opponent', score: opponentScore, side: opponentSide },
        ]}
        {leader}
        complete={finished}
        {paused}
        clockText={`${gamecastPeriodLabel(frame.period + 1)} · ${clockLabel(frame.clockSeconds)}`}
        note={finished ? null : (possession ?? 'Tip-off soon')}
        quarterPips={{ count: 4, current: frame.period + 1 }}
        label={`${label} score`}
      >
        {#snippet actions()}
          {#if finished}
            <Button size="sm" tone="secondary" onclick={() => playback.replay()}>Replay</Button>
          {/if}
        {/snippet}
        {#snippet teamIdentity(side, entry)}
          {entry.label} &middot; {side ?? ''}
        {/snippet}
        {#snippet teamDetail(_side, entry)}
          {@const team = entry.key === 'local' ? userTeam : opponentTeam}
          {@const identity = art === null ? null : art.teamFor(team.teamId)}
          <span class="simcast-team-name">
            {#if identity !== null && art !== null}
              <TeamLogo
                manifest={art.manifest}
                franchiseId={identity.franchiseId}
                teamExternalId={identity.teamExternalId}
                alt=""
                className="h-6 w-6"
              />
            {/if}
            {team.displayName}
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
        <p class="min-w-0 text-xs text-muted-foreground">
          <span class="ui-label" data-tone="muted">{label}</span>
          {#if note !== null}
            <span class="ml-2 font-semibold">{note}</span>
          {/if}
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
            <FullCourtPortrait
              player={{ playerId: row.playerId, displayName: row.displayName }}
              {art}
              size="sm"
              eager
            />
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

  {#if finished}
    <GamecastRecap
      output={recap.output}
      localParticipantId="p1"
      verification={null}
      showSeries={false}
      readyCountdownMs={null}
      localReady={false}
      onready={() => {}}
      players={recap.players}
    />
  {/if}
</div>

{#if canOpenProfile && index !== null}
  <FullCourtPlayerScoutSheet
    {draft}
    {index}
    {art}
    playerId={scoutPlayerId}
    stats={scoutStats}
    onOpenChange={(open) => {
      if (!open) scoutPlayerId = null;
    }}
  />
{/if}

<style>
  .simcast-team-name {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-muted-foreground);
  }
</style>
