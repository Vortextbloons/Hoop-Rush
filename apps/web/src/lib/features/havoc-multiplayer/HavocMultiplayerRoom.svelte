<script lang="ts">
  import AchievementReveal from '#lib/features/profile/AchievementReveal.svelte';
  import RoomShell from '#lib/features/multiplayer/RoomShell.svelte';
  import RoomStages from '#lib/features/multiplayer/RoomStages.svelte';
  import RoomSeatList from '#lib/features/multiplayer/RoomSeatList.svelte';
  import RoomManageActions from '#lib/features/multiplayer/RoomManageActions.svelte';
  import RoomNotices from '#lib/features/multiplayer/RoomNotices.svelte';
  import RoomReadyHint from '#lib/features/multiplayer/RoomReadyHint.svelte';
  import RoomGateState from '#lib/features/multiplayer/RoomGateState.svelte';
  import { getLobbyCoordinator } from '#lib/features/multiplayer/lobby-context.svelte.js';
  import { onDestroy, onMount } from 'svelte';
  import MultiplayerLobbyLink from '#lib/features/multiplayer/MultiplayerLobbyLink.svelte';
  import { loadLobbyId } from '#lib/features/multiplayer/multiplayer-lobby.js';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { ArrowLeft, ArrowRight, Clock, LogOut, Shuffle } from '@lucide/svelte';
  import { HAVOC_MULTIPLAYER_SHOWDOWN_MS } from '@hoop-rush/data-contracts';
  import type { ReactionKey } from '@hoop-rush/application/havoc-multiplayer';
  import HavocLineupLock from '#lib/features/havoc/HavocLineupLock.svelte';
  import { HavocMultiplayerController } from '#lib/features/havoc-multiplayer/havoc-multiplayer-controller.svelte.js';
  import { RoomLobbyAutoStart } from '#lib/features/multiplayer/lobby-auto-start.svelte.js';
  import HavocMultiplayerBroadcast from '#lib/features/havoc-multiplayer/HavocMultiplayerBroadcast.svelte';
  import HavocMultiplayerChampionship from '#lib/features/havoc-multiplayer/HavocMultiplayerChampionship.svelte';
  import HavocMultiplayerDraftBoard from '#lib/features/havoc-multiplayer/HavocMultiplayerDraftBoard.svelte';
  import HavocMultiplayerGameResults from '#lib/features/havoc-multiplayer/HavocMultiplayerGameResults.svelte';
  import HavocMultiplayerLineupRail from '#lib/features/havoc-multiplayer/HavocMultiplayerLineupRail.svelte';
  import HavocMultiplayerSeriesTracker from '#lib/features/havoc-multiplayer/HavocMultiplayerSeriesTracker.svelte';
  import {
    HAVOC_MULTIPLAYER_STAGE_LABELS,
    havocMultiplayerLocalSide,
    havocMultiplayerPhaseLabel,
    havocMultiplayerSecondsLeft,
    havocMultiplayerStageIndex,
    havocMultiplayerVerificationOf,
  } from '#lib/features/havoc-multiplayer/havoc-multiplayer-room-view.js';
  import { havocLineupSlotsFromPicks } from '@hoop-rush/application/havoc';
  import Button from '#lib/components/ui/Button.svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import ActionRow from '#lib/components/ui/ActionRow.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';

  const REACTIONS: { key: ReactionKey; label: string; glyph: string }[] = [
    { key: 'hype', label: 'Hype', glyph: '🔥' },
    { key: 'clap', label: 'Clap', glyph: '👏' },
    { key: 'cold', label: 'Cold', glyph: '🥶' },
    { key: 'wow', label: 'Wow', glyph: '😮' },
  ];

  let { roomId }: { roomId: string } = $props();
  let lobbyId = $state<string | null>(null);
  const controller = new HavocMultiplayerController();
  const lobbyCoordinator = getLobbyCoordinator();
  let reducedMotion = $state(false);
  let wideLayout = $state(false);
  let showdownReady = $state(false);
  let showdownSecondsLeft = $state(0);
  let followingRematch = false;
  let mounted = false;

  onMount(() => {
    mounted = true;
    lobbyId = loadLobbyId(roomId);
    void controller.attach(roomId);
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion = motionQuery.matches;
    const onMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
    };
    motionQuery.addEventListener('change', onMotionChange);
    const widthQuery = window.matchMedia('(min-width: 1200px)');
    wideLayout = widthQuery.matches;
    const onWidthChange = (event: MediaQueryListEvent) => {
      wideLayout = event.matches;
    };
    widthQuery.addEventListener('change', onWidthChange);
    return () => {
      motionQuery.removeEventListener('change', onMotionChange);
      widthQuery.removeEventListener('change', onWidthChange);
    };
  });
  onDestroy(() => {
    mounted = false;
    controller.dispose();
  });

  const phase = $derived(controller.phase);
  const phaseLabel = $derived(havocMultiplayerPhaseLabel(phase));
  const variantLabel = $derived(controller.variant === 'curated' ? 'Curated' : 'Standard');
  const stageIndex = $derived(havocMultiplayerStageIndex(phase));
  const me = $derived(
    controller.members.find((member) => member.participantId === controller.participantId) ?? null,
  );
  const rival = $derived(
    controller.members.find((member) => member.participantId !== controller.participantId) ?? null,
  );
  const isHost = $derived(controller.participantId === 'p1');
  const onlineCount = $derived(controller.members.filter((member) => member.online).length);
  const bothOnline = $derived(
    controller.members.length === 2 && controller.members.every((member) => member.online),
  );
  const drafting = $derived(phase === 'drafting');
  const myPicks = $derived(
    controller.draft?.picks.filter((pick) => pick.participantId === controller.participantId) ?? [],
  );
  const rivalPicks = $derived(
    controller.draft?.picks.filter((pick) => pick.participantId !== controller.participantId) ?? [],
  );
  const myLineupSlots = $derived(havocLineupSlotsFromPicks(myPicks));
  const rivalLineupSlots = $derived(havocLineupSlotsFromPicks(rivalPicks));
  const offer = $derived(controller.offer);
  const pickSecondsLeft = $derived(havocMultiplayerSecondsLeft(controller.deadlineMsLeft));
  const urgentPick = $derived(pickSecondsLeft !== null && pickSecondsLeft <= 10);
  const rerollsUsed = $derived(
    controller.participantId === null
      ? 0
      : (controller.draft?.rerollsUsed[controller.participantId] ?? 0),
  );
  const canReroll = $derived(controller.activeTurn && rerollsUsed === 0);
  const lastGame = $derived(
    controller.series?.games.filter((game) => game.status === 'verified').at(-1) ?? null,
  );
  const lastOutput = $derived(lastGame ? (controller.outputs[lastGame.gameNumber] ?? null) : null);
  const lastLocalSide = $derived(
    lastGame
      ? havocMultiplayerLocalSide(
          controller.series,
          lastGame.gameNumber,
          controller.participantId ?? 'p1',
        )
      : 'home',
  );
  const resultVerification = $derived(
    havocMultiplayerVerificationOf(
      controller.verification,
      controller.currentOutput?.gameNumber ?? null,
    ),
  );

  $effect(() => {
    if (phase !== 'lineup-showdown') {
      showdownReady = false;
      return;
    }
    if (reducedMotion) {
      showdownReady = true;
      return;
    }
    showdownReady = false;
    showdownSecondsLeft = Math.ceil(HAVOC_MULTIPLAYER_SHOWDOWN_MS / 1000);
    const interval = setInterval(() => {
      showdownSecondsLeft = Math.max(0, showdownSecondsLeft - 1);
    }, 1000);
    const timer = setTimeout(() => {
      showdownReady = true;
      clearInterval(interval);
    }, HAVOC_MULTIPLAYER_SHOWDOWN_MS);
    return () => {
      clearInterval(interval);
      clearTimeout(timer);
    };
  });

  $effect(() => {
    const successor = controller.successorRoomId;
    if (lobbyId || !successor || successor === roomId || followingRematch) return;
    followingRematch = true;
    void controller.followRematch().then((next) => {
      if (!mounted) return;
      if (next) {
        void goto(resolve('/havoc/room/[roomId]', { roomId: next }));
      } else {
        followingRematch = false;
      }
    });
  });

  // Shared-lobby matches start once both seats are present; direct invites keep
  // the explicit Start draft button.
  const autoStart = new RoomLobbyAutoStart(
    () =>
      lobbyId
        ? {
            sharedLobby: true,
            isHost,
            bothOnline,
            phase,
            roomKey: roomId,
          }
        : null,
    () => controller.startDraft(),
  );

  async function leaveRoom(): Promise<void> {
    await controller.leaveRoom();
    await goto(resolve('/multiplayer'));
  }

  async function removeOpponent(): Promise<void> {
    if (lobbyId) {
      try {
        await lobbyCoordinator.session.removeOpponent();
      } catch (error) {
        controller.error = error instanceof Error ? error.message : 'Could not remove opponent.';
      }
      return;
    }
    await controller.removeGuest();
  }

  function reactionGlyph(key: ReactionKey): string {
    return REACTIONS.find((entry) => entry.key === key)?.glyph ?? '👀';
  }
</script>

<svelte:window onfocus={() => controller.refresh()} ononline={() => controller.refresh()} />

<svelte:head>
  <title>Havoc room · Hoop Rush</title>
</svelte:head>

{#snippet panelHead(eyebrow: string, title: string)}
  <div>
    <p class="ui-label">{eyebrow}</p>
    <SectionHeading {title} level={2} size="md" />
  </div>
{/snippet}

{#snippet simError()}
  {#if controller.error}
    <Alert tone="danger">{controller.error}</Alert>
    <Button type="button" onclick={() => void controller.refresh()}>Retry simulation</Button>
  {/if}
{/snippet}

<PageShell as="section" width="full" padding="lg" class="hm-room">
  <a
    href={resolve('/multiplayer')}
    class="mb-6 inline-flex items-center gap-2 text-[13px] text-muted-foreground hover:text-foreground"
  >
    <ArrowLeft size={15} aria-hidden="true" /> Multiplayer
  </a>

  {#if !controller.snapshot && !controller.error}
    <RoomGateState
      loading
      eyebrow="Havoc room"
      title="Opening your room"
      description="Loading the Havoc catalog and room settings…"
    />
  {:else if !controller.snapshot}
    <RoomGateState eyebrow="Havoc room" title="Couldn’t open this room">
      <Alert tone="danger">{controller.error}</Alert>
      <ActionRow>
        {#snippet primary()}
          <Button type="button" onclick={() => void controller.retryAttach()}>Try again</Button>
        {/snippet}
        {#snippet tertiary()}
          <ActionLink href={resolve('/multiplayer')} tone="secondary">
            Back to multiplayer <ArrowRight size={16} aria-hidden="true" />
          </ActionLink>
        {/snippet}
      </ActionRow>
    </RoomGateState>
  {:else}
    <RoomShell
      profileKind="havoc-multiplayer"
      {roomId}
      title="Havoc room"
      phase={phaseLabel}
      summary={`Best of seven · ${variantLabel}`}
      code={controller.snapshot.code}
      participantId={controller.participantId}
      members={controller.members}
      connection={controller.connection}
      error={controller.error}
    />
    {#if phase !== 'lobby' && phase !== 'expired' && phase !== 'integrity-failed'}
      <RoomStages labels={HAVOC_MULTIPLAYER_STAGE_LABELS} current={stageIndex} checkSize={12} />
    {/if}

    <MultiplayerLobbyLink {roomId} completed={phase === 'championship'} />

    <RoomNotices
      notice={controller.notice}
      rivalOffline={!!rival && !rival.online && phase !== 'lobby' && phase !== 'expired'}
      integrityFailed={controller.integrityFailed && phase !== 'integrity-failed'}
    />

    {#if phase === 'lobby'}
      <div
        class="mt-5 grid items-start gap-5 min-[900px]:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]"
      >
        <Panel padding="md" class="grid gap-3">
          <p class="ui-label">{isHost ? 'Bring your opponent' : 'You’re in'}</p>
          <SectionHeading
            title={isHost ? 'Your room. Your invite.' : 'The matchup is set.'}
            level={2}
            size="lg"
          />
          <p class="text-sm leading-relaxed text-muted-foreground">
            {isHost
              ? 'Share the room code or invite link from the header. Start the draft once your opponent is online.'
              : 'Stay in this room. The host starts the draft once both players are online.'}
          </p>
        </Panel>

        <Panel padding="md" class="grid gap-3.5">
          <div class="flex items-baseline justify-between gap-2.5">
            <SectionHeading title="Players" level={2} size="md" />
            <span class="ui-label" data-tone="muted">{onlineCount}/2 online</span>
          </div>
          <RoomSeatList
            members={controller.members}
            localParticipantId={controller.participantId}
            showReady
          />
          <div class="flex flex-wrap gap-2.5">
            <Button
              type="button"
              tone="secondary"
              class="flex-auto"
              disabled={controller.busy || me?.ready === true}
              onclick={() => void controller.setReady()}
            >
              {me?.ready === true ? 'Ready' : 'Ready up'}
            </Button>
            {#if isHost}
              {#if lobbyId && !autoStart.failed}
                <p class="m-0 text-[11px] text-muted-foreground" role="status">
                  {bothOnline
                    ? 'Starting the draft for both players…'
                    : 'The draft starts automatically once your opponent is online.'}
                </p>
              {:else}
                <Button
                  type="button"
                  class="flex-auto"
                  data-havoc-multiplayer-start
                  disabled={controller.busy || !bothOnline}
                  onclick={() => {
                    void autoStart.retry(roomId);
                  }}
                >
                  {controller.busy ? 'Starting…' : autoStart.failed ? 'Retry start' : 'Start draft'}
                  <ArrowRight size={16} aria-hidden="true" />
                </Button>
              {/if}
            {/if}
          </div>
          {#if isHost && !bothOnline}
            <p class="m-0 text-[11px] text-muted-foreground" role="status">
              Waiting for your opponent to come online.
            </p>
          {/if}
          <RoomManageActions
            showRemove={isHost && !!rival}
            busy={controller.busy}
            onremove={removeOpponent}
            onleave={leaveRoom}
          />
        </Panel>
      </div>
    {:else if phase === 'expired'}
      <RoomGateState
        eyebrow="Havoc room"
        title="Room expired"
        description="Your local saves are kept. Create a new room to play again."
      >
        <ActionLink href={resolve('/multiplayer')}>
          New Havoc room <ArrowRight size={16} aria-hidden="true" />
        </ActionLink>
      </RoomGateState>
    {:else if phase === 'integrity-failed'}
      <RoomGateState
        eyebrow="Havoc room"
        title="Results could not be verified"
        description="The two simulations disagreed. Neither result has been accepted."
      >
        <ActionLink href={resolve('/multiplayer')}>
          New Havoc room <ArrowRight size={16} aria-hidden="true" />
        </ActionLink>
      </RoomGateState>
    {:else}
      {#if controller.series}
        <div class="my-4.5">
          <HavocMultiplayerSeriesTracker
            series={controller.series}
            localParticipantId={controller.participantId ?? 'p1'}
          />
        </div>
      {/if}

      <div
        class="hm-arena grid items-start gap-4 grid-cols-1 min-[1200px]:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,15rem)]"
        data-phase={phase}
      >
        <div
          class="hm-rail-col order-2 min-w-0 min-[1200px]:order-1 min-[1200px]:sticky min-[1200px]:top-3"
        >
          <HavocMultiplayerLineupRail
            picks={myPicks}
            title="Your five"
            eyebrow={me?.displayName ?? 'You'}
            active={drafting && controller.draft?.activeParticipantId === controller.participantId}
            collapsible={!wideLayout}
            side="local"
            emptyLabel={drafting ? 'Your first pick is coming up.' : 'No lineup recorded.'}
          />
        </div>

        <div class="order-1 min-w-0 min-[1200px]:order-2">
          {#if phase === 'drafting'}
            <Panel as="section" padding="md" class="grid gap-3.5" aria-label="Draft stage">
              <header class="flex items-center justify-between gap-3">
                {@render panelHead(
                  `Round ${offer?.round ?? '—'} of 5 · ${offer?.slot ?? '—'}`,
                  controller.activeTurn ? 'Your pick' : 'Opponent picking',
                )}
                <div
                  class="min-w-18 rounded-xl border border-line-strong px-3 py-1.5 text-center font-mono text-[22px] tabular-nums"
                  class:border-pink-400={urgentPick}
                  class:text-pink-400={urgentPick}
                  class:motion-safe:animate-pulse={urgentPick}
                  aria-label="Pick timer"
                >
                  {pickSecondsLeft === null ? '—' : `${pickSecondsLeft}s`}
                </div>
              </header>

              {#if controller.consideration}
                <p class="m-0 text-xs text-pink-400" role="status">
                  Opponent is weighing {controller.consideration.displayName}…
                </p>
              {/if}
              {#if controller.reaction}
                <p class="m-0 text-xs text-pink-400" role="status">
                  Opponent reacted {reactionGlyph(controller.reaction.reaction)}
                </p>
              {/if}

              {#if offer}
                <HavocMultiplayerDraftBoard
                  cards={offer.cards}
                  offerId={offer.offerId}
                  revision={controller.draft?.revision ?? 0}
                  active={controller.activeTurn}
                  busy={controller.busy}
                  {reducedMotion}
                  lineupSide="local"
                  onpick={(card) => controller.pickCard(card)}
                />
                <p class="hm-keys m-0 text-xs text-muted-foreground">
                  Press <kbd>1</kbd>–<kbd>3</kbd> to choose a card, <kbd>Enter</kbd> to draft it.
                </p>
              {:else}
                <p class="text-sm text-muted-foreground">Preparing the next offer…</p>
              {/if}

              <div class="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  tone="secondary"
                  class="max-[899px]:min-h-11 max-[899px]:flex-1 max-[899px]:basis-full"
                  disabled={controller.busy || !canReroll}
                  onclick={() => void controller.rerollOffer()}
                >
                  <Shuffle size={16} aria-hidden="true" /> New choices
                </Button>
                <span class="text-xs text-muted-foreground"
                  >{rerollsUsed === 0 ? 1 : 0} of 1 reroll left</span
                >
              </div>

              <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Reactions">
                {#each REACTIONS as reaction (reaction.key)}
                  <button
                    type="button"
                    class="grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-xl border border-line-strong bg-surface-2 text-lg hover:border-primary disabled:cursor-default disabled:opacity-50"
                    disabled={controller.muted}
                    aria-label={reaction.label}
                    onclick={() => void controller.react(reaction.key)}
                  >
                    <span aria-hidden="true">{reaction.glyph}</span>
                  </button>
                {/each}
                <button
                  type="button"
                  class="grid min-h-11 cursor-pointer place-items-center rounded-xl border border-line-strong bg-surface-2 px-3 text-[11px] font-bold tracking-widest text-muted-foreground uppercase hover:border-primary disabled:cursor-default"
                  aria-pressed={controller.muted}
                  onclick={() => controller.setMuted(!controller.muted)}
                >
                  {controller.muted ? 'Unmute' : 'Mute'}
                </button>
              </div>
            </Panel>
          {:else if phase === 'lineup-showdown'}
            <Panel as="section" padding="md" class="grid gap-3.5" aria-label="Lineup showdown">
              <header class="flex items-center justify-between gap-3">
                {@render panelHead('Lineup showdown', 'The fives are locked')}
              </header>
              {#if !showdownReady}
                <p class="m-0 text-xs text-pink-400" role="status">
                  Revealing lineups… {showdownSecondsLeft}s
                </p>
              {/if}
              <div
                class="grid items-start gap-3.5 min-[760px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
              >
                <HavocLineupLock slots={myLineupSlots} title="Your five" compact />
                <div
                  class="self-center justify-self-center font-display text-4xl font-black text-primary"
                  aria-hidden="true"
                >
                  VS
                </div>
                <HavocLineupLock slots={rivalLineupSlots} title="Opponent five" compact />
              </div>
              <div class="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  disabled={!showdownReady || controller.busy || controller.localReady}
                  onclick={() => void controller.readyForNextGame()}
                >
                  {controller.localReady ? 'Ready' : 'Ready for Game 1'}
                </Button>
              </div>
            </Panel>
          {:else if phase === 'preparing-game'}
            <Panel as="section" padding="md" class="grid gap-3.5" aria-label="Preparing game">
              <header class="flex items-center justify-between gap-3">
                {@render panelHead(
                  `Game ${controller.currentGameNumber ?? '—'} ready check`,
                  controller.localReady && controller.opponentReady
                    ? 'Starting the broadcast'
                    : 'Ready up',
                )}
                {#if controller.readyCountdownMs !== null}
                  <div
                    class="min-w-18 rounded-xl border border-line-strong px-3 py-1.5 text-center font-mono text-[22px] tabular-nums"
                    aria-label="Auto-start countdown"
                  >
                    {havocMultiplayerSecondsLeft(controller.readyCountdownMs)}s
                  </div>
                {/if}
              </header>
              <RoomReadyHint
                localReady={controller.localReady}
                opponentReady={controller.opponentReady}
                bothReady={`Both players are ready. Starting Game ${controller.currentGameNumber ?? 1}…`}
                opponentReadyText="Opponent is ready."
                localReadyText="Waiting for your opponent. The game starts automatically after 60 seconds."
                neitherText="Both players ready up to start the broadcast."
              />
              {#if lastOutput && lastGame}
                <p class="m-0 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Clock size={13} aria-hidden="true" />
                  Last result: Game {lastGame.gameNumber} · {lastOutput.winner ===
                  controller.participantId
                    ? 'you won'
                    : 'opponent won'}
                  ({lastLocalSide === 'home'
                    ? lastOutput.result.home.points
                    : lastOutput.result.away.points}–{lastLocalSide === 'home'
                    ? lastOutput.result.away.points
                    : lastOutput.result.home.points})
                </p>
              {/if}
              <div class="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  disabled={controller.localReady || controller.busy}
                  onclick={() => void controller.readyForNextGame()}
                >
                  {controller.localReady ? 'Ready' : 'Ready for this game'}
                </Button>
              </div>
            </Panel>
          {:else if controller.showingBroadcast && controller.currentOutput && controller.visible}
            <HavocMultiplayerBroadcast
              output={controller.currentOutput}
              visible={controller.visible}
              feed={controller.feed}
              abilities={controller.abilities}
              abilityCount={controller.abilityCount}
              progress={controller.progress}
              localParticipantId={controller.participantId ?? 'p1'}
              series={controller.series}
              minimal={reducedMotion}
            />
          {:else if phase === 'broadcasting'}
            <Panel as="section" padding="md" class="grid gap-2.5" aria-label="Broadcast loading">
              <p class="ui-label">Broadcast</p>
              <SectionHeading
                title={`Simulating Game ${controller.currentBroadcast?.gameNumber ?? '—'}…`}
                level={2}
                size="md"
              />
              <p class="text-sm leading-relaxed text-muted-foreground" role="status">
                Both sides run the same game locally. The tape starts as soon as your simulation
                lands.
              </p>
              {@render simError()}
            </Panel>
          {:else if phase === 'game-results'}
            {#if controller.currentOutput && controller.series}
              <HavocMultiplayerGameResults
                output={controller.currentOutput}
                series={controller.series}
                localParticipantId={controller.participantId ?? 'p1'}
                verification={resultVerification}
                readyCountdownMs={controller.readyCountdownMs}
                localReady={controller.localReady}
                opponentReady={controller.opponentReady}
                awaitingContinue={controller.awaitingContinue}
                onready={() => void controller.readyForNextGame()}
                oncontinue={() => controller.continueAfterGame()}
              />
            {:else}
              <Panel
                as="section"
                padding="md"
                class="grid gap-2.5"
                aria-label="Game results loading"
              >
                <p class="text-sm text-muted-foreground" role="status">Loading the game result…</p>
                {@render simError()}
              </Panel>
            {/if}
          {:else if phase === 'championship'}
            <AchievementReveal bindingId={`havoc-multiplayer:${roomId}`} />
            {#if controller.series}
              <HavocMultiplayerChampionship
                series={controller.series}
                mvp={controller.mvp}
                picks={controller.draft?.picks ?? []}
                outputs={controller.outputs}
                localParticipantId={controller.participantId ?? 'p1'}
                myRematchRequested={controller.myRematchRequested}
                rivalRematchRequested={controller.rivalRematchRequested}
                rematchBusy={controller.busy}
                rematchReady={controller.successorRoomId !== null}
                onrematch={() => void controller.requestRematch()}
                onconfirmrematch={() => void controller.confirmRematch()}
                showRematch={!lobbyId}
              />
            {:else}
              <Panel
                as="section"
                padding="md"
                class="grid gap-2.5"
                aria-label="Championship loading"
              >
                <p class="text-sm text-muted-foreground" role="status">Loading the series…</p>
              </Panel>
            {/if}
          {/if}
        </div>

        <div class="hm-rail-col order-3 min-w-0 min-[1200px]:sticky min-[1200px]:top-3">
          <HavocMultiplayerLineupRail
            picks={rivalPicks}
            title="Opponent five"
            eyebrow={rival?.displayName ?? 'Opponent'}
            active={drafting && controller.draft?.activeParticipantId !== controller.participantId}
            collapsible={!wideLayout}
            side="rival"
            emptyLabel="Their picks show up here as they draft."
          />
        </div>
      </div>

      <footer class="mt-6 border-t border-line-soft pt-4.5">
        <Button type="button" tone="secondary" onclick={leaveRoom} disabled={controller.busy}>
          <LogOut size={14} aria-hidden="true" /> Leave room
        </Button>
      </footer>
    {/if}
  {/if}
</PageShell>

<style>
  :global(.hm-room) {
    width: 100%;
    max-width: none;
    min-width: 0;
  }
  .hm-keys kbd {
    padding: 2px 7px;
    border: 1px solid var(--color-line-strong);
    border-radius: 6px;
    background: var(--color-surface-1);
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--color-foreground);
  }
  @media (min-width: 1200px) {
    .hm-arena[data-phase='lineup-showdown'],
    .hm-arena[data-phase='championship'] {
      grid-template-columns: minmax(0, 1fr);
    }
    .hm-arena[data-phase='lineup-showdown'] > .hm-rail-col,
    .hm-arena[data-phase='championship'] > .hm-rail-col {
      display: none;
    }
  }
</style>
