<script lang="ts">
  import { onMount } from 'svelte';
  import GamecastLiveLayout from '#lib/gamecast/GamecastLiveLayout.svelte';
  import GamecastScoreboardHeader from '#lib/gamecast/GamecastScoreboardHeader.svelte';
  import GamecastFeed, { type BroadcastFeedRow } from '#lib/gamecast/GamecastFeed.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { initialsOf } from '#lib/branding.js';
  import { ratioPct } from '#lib/format.js';
  import type { HavocBattleEvent } from '@hoop-rush/data-contracts';
  import type { CapRushArt } from './cap-rush-art.js';
  import { capRushPlaybackItems } from './cap-rush-playback.js';
  import type { CapRushSeasonController } from './cap-rush-season-state.svelte.js';
  import { GamecastPlaybackLifecycle } from '#lib/gamecast/gamecast-playback-lifecycle.svelte.js';
  import {
    gamecastBattlePlaybackFold,
    type GamecastBattlePlaybackItem,
  } from '#lib/gamecast/gamecast-battle-playback.js';
  import {
    gamecastBattleLiveBoxFold,
    gamecastBattleFinalBoxes,
  } from '#lib/gamecast/gamecast-battle-view.js';
  import GamecastBattleBox from '#lib/gamecast/GamecastBattleBox.svelte';
  import GamecastLivePanels, {
    type GamecastLivePanelRow,
    type GamecastLivePanelSide,
  } from '#lib/gamecast/GamecastLivePanels.svelte';
  import GamecastPlaybackControls from '#lib/gamecast/GamecastPlaybackControls.svelte';
  import {
    formatHavocClock,
    havocPeriodLabel,
    havocEventTextOf,
  } from '#lib/features/havoc/havoc-presentation.js';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';

  let { controller, art = null }: { controller: CapRushSeasonController; art?: CapRushArt | null } =
    $props();
  let boxOpen = $state(false);
  const playback = $derived(controller.playback);
  let itemsTape: unknown = null;
  let cachedItems: GamecastBattlePlaybackItem[] = [];
  const items = $derived.by(() => {
    const tape = playback?.evidence.tape ?? null;
    if (tape === null) {
      itemsTape = null;
      cachedItems = [];
      return cachedItems;
    }
    if (tape !== itemsTape) {
      itemsTape = tape;
      cachedItems = capRushPlaybackItems(tape);
    }
    return cachedItems;
  });
  const cursor = $derived(playback?.evidence.cursor ?? 0);
  const playbackClock = new GamecastPlaybackLifecycle(
    () => ({
      total: items.length,
      maxCursor: items.length,
      cursor,
      seek: (next) => controller.seekPlayback(next),
    }),
    () => controller.error === null,
  );
  const paused = $derived(playbackClock.paused);
  const finished = $derived(playbackClock.finished);
  let foldItems: GamecastBattlePlaybackItem[] | null = null;
  let foldCursor = gamecastBattlePlaybackFold([]);
  const visible = $derived.by(() => {
    if (foldItems !== items) {
      foldItems = items;
      foldCursor = gamecastBattlePlaybackFold(items);
    }
    return foldCursor.visibleAt(cursor);
  });
  let boxResult: object | null = null;
  let boxFold: ReturnType<typeof gamecastBattleLiveBoxFold> | null = null;
  const boxes = $derived.by(() => {
    if (playback === null) return [];
    if (finished) return gamecastBattleFinalBoxes(playback.result);
    if (boxResult !== playback.result || boxFold === null) {
      boxResult = playback.result;
      boxFold = gamecastBattleLiveBoxFold(playback.result);
    }
    return boxFold.boxesAt(visible);
  });
  const names = $derived(
    new Map(
      playback === null
        ? []
        : [...playback.result.home.participants, ...playback.result.away.participants].map(
            (line) => [line.instanceId, line.displayName],
          ),
    ),
  );
  const context = $derived({
    playerName: (id: string) => names.get(id) ?? 'Player',
    homeName: playback?.result.home.displayName ?? 'Home',
    awayName: playback?.result.away.displayName ?? 'Away',
    humanSide: playback?.result.humanSide ?? ('home' as const),
  });
  const localSide = $derived(playback?.result.humanSide ?? 'home');
  const localBox = $derived(boxes.find((box) => box.side === localSide));
  const opponentBox = $derived(boxes.find((box) => box.side !== localSide));
  interface CapRushPanelRow extends GamecastLivePanelRow {
    readonly sourcePlayerId?: string;
  }

  const sides = $derived.by((): GamecastLivePanelSide<CapRushPanelRow>[] => {
    if (localBox === undefined || opponentBox === undefined) return [];
    return [localBox, opponentBox].map((box) => ({
      side: box.side,
      label: box.side === localSide ? 'You' : 'Opponent',
      score: box.score,
      bonusPoints: box.bonusPoints,
      rows: box.lines.map((line) => ({
        key: line.instanceId,
        displayName: line.displayName,
        // Carried so the avatar snippet can look up a face.
        sourcePlayerId: line.sourcePlayerId,
        points: line.points,
        rebounds: line.rebounds,
        assists: line.assists,
        turnovers: line.turnovers,
        fieldGoalsMade: line.fieldGoalsMade,
        fieldGoalsAttempted: line.fieldGoalsAttempted,
        freeThrowsMade: line.freeThrowsMade,
        freeThrowsAttempted: line.freeThrowsAttempted,
        detail: `${line.slot} · ${line.kind}`,
      })),
    }));
  });
  const leader = $derived(
    localBox?.score === opponentBox?.score
      ? null
      : (localBox?.score ?? 0) > (opponentBox?.score ?? 0)
        ? 'local'
        : 'opponent',
  );

  const FEED_TAIL = 18;
  let windowItems: readonly GamecastBattlePlaybackItem[] | null = null;
  let windowCursor = 0;
  let windowTail: GamecastBattlePlaybackItem[] = [];
  let windowPossessions = { home: 0, away: 0 };
  let windowPossession: HavocBattleEvent | null = null;
  // Playback only moves forward, so each tick appends the newly revealed items
  // and drops the ones that scrolled out of the feed tail.
  const playbackWindow = $derived.by(() => {
    if (windowItems !== items) {
      windowItems = items;
      windowCursor = 0;
      windowTail = [];
      windowPossessions = { home: 0, away: 0 };
      windowPossession = null;
    }
    const count = Math.min(items.length, cursor);
    if (count < windowCursor) {
      windowCursor = 0;
      windowTail = [];
      windowPossessions = { home: 0, away: 0 };
      windowPossession = null;
    }
    for (let index = windowCursor; index < count; index += 1) {
      const item = items[index];
      if (item === undefined) continue;
      windowTail.push(item);
      const event = item.event;
      if (event !== null && event.kind === 'possession-start') {
        windowPossessions[event.offenseSide] += 1;
        windowPossession = event;
      }
    }
    if (windowTail.length > FEED_TAIL) windowTail.splice(0, windowTail.length - FEED_TAIL);
    windowCursor = count;
    return {
      feed: windowTail.slice().reverse(),
      possessions: { ...windowPossessions },
      possession: windowPossession,
    };
  });
  const possession = $derived(playbackWindow.possession);
  const possessionTotal = $derived(
    playbackWindow.possessions.home + playbackWindow.possessions.away,
  );
  const feed = $derived(playbackWindow.feed);
  const feedRows = $derived.by((): BroadcastFeedRow[] =>
    feed.map((item) => {
      const side =
        item.scoring?.side ??
        (item.event !== null && 'side' in item.event
          ? item.event.side
          : item.event?.kind === 'possession-start'
            ? item.event.offenseSide
            : null);
      return {
        key: item.key,
        period: item.period,
        clockSeconds: item.clockSeconds,
        side: side === localSide ? ('local' as const) : ('opponent' as const),
        team: side === null ? 'Game' : side === localSide ? 'You' : 'Opp',
        tag:
          item.scoring?.kind === 'adjustment'
            ? 'ADJ'
            : item.scoring?.kind === 'bonus'
              ? 'BONUS'
              : item.event?.kind === 'possession-start'
                ? 'POSS'
                : item.scoring !== null
                  ? 'PTS'
                  : 'PLAY',
        summary:
          item.event !== null
            ? havocEventTextOf(item.event, context)
            : item.scoring !== null
              ? `${context.playerName(item.scoring.actorInstanceId)} ${item.scoring.kind}`
              : '',
        points: item.scoring?.points ?? 0,
      };
    }),
  );

  const apronFacts = $derived.by(() => {
    if (playback === null) return [];
    const counts = playbackWindow.possessions;
    return playback.evidence.facts.filter((fact) => {
      const offense = fact.kind === 'strike' ? (fact.side === 'home' ? 'away' : 'home') : fact.side;
      return finished || counts[offense] > fact.possessionOrdinal;
    });
  });

  onMount(() => playbackClock.start());
</script>

<GamecastLiveLayout
  label="Cap Rush Simcast"
  progress={playbackClock.progress}
  feedCountLabel={`${possessionTotal} possessions`}
>
  {#snippet scoreboard()}
    <GamecastScoreboardHeader
      teams={[
        {
          key: 'local',
          label: 'You',
          score: localBox?.score ?? 0,
          side: localBox?.side,
        },
        {
          key: 'opponent',
          label: 'Opponent',
          score: opponentBox?.score ?? 0,
          side: opponentBox?.side,
        },
      ]}
      {leader}
      complete={finished}
      {paused}
      clockText={`${havocPeriodLabel(visible.period)} · ${formatHavocClock(visible.clockSeconds)}`}
      note={finished
        ? null
        : possession?.kind === 'possession-start'
          ? `${possession.offenseSide === localSide ? 'Your' : 'Opponent'} possession`
          : 'Tip-off soon'}
      quarterPips={{ count: 4, current: visible.period }}
      label="Cap Rush game score"
    >
      {#snippet teamIdentity(side, entry)}
        {entry.label} &middot; {side ?? ''}
      {/snippet}
      {#snippet teamDetail(_side, entry)}
        {@const box = entry.key === 'local' ? localBox : opponentBox}
        {@const teamId =
          playback === null || box === undefined ? '' : playback.result[box.side].teamId}
        {@const identity = art?.teamFor(teamId)}
        <span class="simcast-team-name">
          {#if identity && art}<TeamLogo
              manifest={art.manifest}
              franchiseId={identity.franchiseId}
              teamExternalId={identity.teamExternalId}
              alt=""
              className="h-6 w-6"
            />{/if}
          {box?.displayName ?? ''}
        </span>
      {/snippet}
    </GamecastScoreboardHeader>
  {/snippet}

  {#snippet content()}
    <div class="mt-3 flex flex-wrap items-center gap-3">
      <GamecastPlaybackControls
        {paused}
        complete={finished}
        ontoggle={() => playbackClock.toggle()}
        onskip={() => playbackClock.skip()}
        speed={playbackClock.speed}
        onspeedchange={(next) => playbackClock.setSpeed(next)}
        skipDisabled={controller.playbackSaving}
        size="md"
      />
      {#if finished}
        <button
          class="min-h-11 rounded-xl border border-primary px-4 font-bold text-primary"
          disabled={controller.playbackSaving || controller.busy}
          onclick={() => void controller.finishPlayback()}>Continue</button
        >
      {/if}
    </div>
    {#if controller.error !== null}
      <Alert tone="danger">
        <p>{controller.error}</p>
        <button
          class="mt-2 min-h-11 underline"
          onclick={() => {
            controller.error = null;
            playbackClock.resume();
          }}>Retry playback</button
        >
      </Alert>
    {/if}
    <GamecastLivePanels {sides}>
      {#snippet avatar(row)}
        {@const face =
          row.sourcePlayerId === undefined ? null : art?.faceForPlayerId(row.sourcePlayerId)}
        {#if face && art}<PlayerFace
            manifest={art.manifest}
            player={face}
            size="sm"
            fallbackInitials={initialsOf(row.displayName)}
          />{:else}<span class="bc-face">{initialsOf(row.displayName)}</span>{/if}
      {/snippet}
    </GamecastLivePanels>
    {#if playback !== null}
      <details class="ui-panel p-4" data-padding="none" bind:open={boxOpen}>
        <summary class="cursor-pointer text-sm font-bold"
          >Full {finished ? 'final' : 'live'} box score</summary
        >
        {#if boxOpen}
          <div class="mt-3"><GamecastBattleBox {boxes} {localSide} /></div>
        {/if}
      </details>
    {/if}
    {#if apronFacts.length > 0}
      <Panel as="section" padding="none" class="p-4" aria-label="Apron facts">
        <h2 class="font-display text-lg font-bold">Apron effects</h2>
        <ol class="mt-3 space-y-2 text-sm">
          {#each apronFacts as fact, index (index)}
            <li>
              {fact.side === 'home' ? context.homeName : context.awayName} &middot; Possession {fact.possessionOrdinal}:
              {fact.kind === 'isolation'
                ? `${fact.reason}: ${context.playerName(fact.targetInstanceId)}`
                : fact.kind === 'strike'
                  ? `${context.playerName(fact.targetInstanceId)} strike`
                  : 'Pass interception'}
            </li>
          {/each}
        </ol>
      </Panel>
    {/if}
    <GamecastFeed
      rows={feedRows}
      countLabel={`${possessionTotal} possessions`}
      emptyMessage="Waiting for the first possession…"
      fixedHeight="236px"
      periodLabel={havocPeriodLabel}
      clockLabel={formatHavocClock}
    />
  {/snippet}
</GamecastLiveLayout>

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
