<script lang="ts">
  import AchievementReveal from '#lib/features/profile/AchievementReveal.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import RoomShell from '#lib/features/multiplayer/RoomShell.svelte';
  import RoomNav from '#lib/features/multiplayer/RoomNav.svelte';
  import RoomStages from '#lib/features/multiplayer/RoomStages.svelte';
  import RoomSeatList from '#lib/features/multiplayer/RoomSeatList.svelte';
  import RoomManageActions from '#lib/features/multiplayer/RoomManageActions.svelte';
  import RoomNotices from '#lib/features/multiplayer/RoomNotices.svelte';
  import RoomReadyHint from '#lib/features/multiplayer/RoomReadyHint.svelte';
  import RoomGateState from '#lib/features/multiplayer/RoomGateState.svelte';
  import { getLobbyCoordinator } from '#lib/features/multiplayer/lobby-context.svelte.js';
  import { onDestroy, onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { ArrowRight, Clock, LockKeyhole, Scale, Shuffle, Sparkles, Users } from '@lucide/svelte';
  import MultiplayerLobbyLink from '#lib/features/multiplayer/MultiplayerLobbyLink.svelte';
  import type { DraftDuelCard, DraftDuelOfferedPick } from '@hoop-rush/data-contracts';
  import { DraftDuelPresenter } from '#lib/features/draft-duel/draft-duel-presenter.svelte.js';
  import DraftBoard from '#lib/features/draft-duel/DraftBoard.svelte';
  import DraftSlotDialog from '#lib/features/draft-duel/DraftSlotDialog.svelte';
  import RosterRail from '#lib/features/draft-duel/RosterRail.svelte';
  import GamecastSeriesTracker from '#lib/gamecast/GamecastSeriesTracker.svelte';
  import GamecastLocalReplay from '#lib/gamecast/GamecastLocalReplay.svelte';
  import { LocalGamecastPlayback } from '#lib/gamecast/local-gamecast-playback.svelte.js';
  import GamecastRecap from '#lib/gamecast/GamecastRecap.svelte';
  import { draftDuelGamecastPlayers } from '#lib/features/draft-duel/draft-duel-card-view.js';
  import ChampionshipView from '#lib/features/draft-duel/ChampionshipView.svelte';
  import { loadLobbyId } from '#lib/features/multiplayer/multiplayer-lobby.js';
  import { RoomLobbyAutoStart } from '#lib/features/multiplayer/lobby-auto-start.svelte.js';
  import { SLOT_LABELS } from '#lib/player-positions.js';
  import { gameVerificationOf } from '#lib/features/multiplayer/room-presenter-plumbing.js';

  let { roomId }: { roomId: string } = $props();
  const controller = new DraftDuelPresenter();
  const lobbyCoordinator = getLobbyCoordinator();
  let lobbyId = $state<string | null>(null);
  let pendingSelection = $state<{ pick: DraftDuelOfferedPick; ordinal: number } | null>(null);
  const pendingPick = $derived(
    pendingSelection?.ordinal === controller.draft?.pickOrdinal && controller.activeTurn
      ? (pendingSelection?.pick ?? null)
      : null,
  );
  let movingCard = $state<DraftDuelCard | null>(null);
  const activeMoveCard = $derived(
    movingCard && controller.draft?.status === 'drafting' ? movingCard : null,
  );

  const moveSlots = $derived(
    activeMoveCard ? controller.repositionSlots(activeMoveCard) : ([] as number[]),
  );

  const moveLabels = $derived.by(() => {
    const card = activeMoveCard;
    if (!card) return {} as Record<number, string>;
    const labels: Record<number, string> = {};
    for (const slot of moveSlots) {
      const moves = controller.repositionMoves(card, slot);
      labels[slot] =
        moves.length > 0
          ? `Moves ${moves.length} player${moves.length === 1 ? '' : 's'}: ${moves
              .map((move) => `${move.displayName} → ${SLOT_LABELS[move.toSlot]}`)
              .join(', ')}`
          : 'Move';
    }
    return labels;
  });
  let followingRematch = false;

  onMount(() => {
    lobbyId = loadLobbyId(roomId);
    void controller.attach(roomId);
  });
  onDestroy(() => {
    controller.dispose();
  });

  const rivalMember = $derived(
    controller.snapshot?.members.find(
      (member) => member.participantId !== controller.participantId,
    ) ?? null,
  );
  const isHost = $derived(controller.participantId === 'p1');
  const onlineCount = $derived(
    controller.snapshot?.members.filter((member) => member.online).length ?? 0,
  );
  const bothOnline = $derived(
    controller.snapshot?.members.length === 2 &&
      controller.snapshot.members.every((member) => member.online),
  );
  const localPicking = $derived(controller.currentPicker === controller.participantId);
  const settingsName = $derived(
    `${
      controller.snapshot?.settings.presentation === 'ball-knowledge' ? 'Ball Knowledge' : 'Ratings'
    } · ${controller.snapshot?.settings.fairness === 'unfair' ? 'Unfair' : 'Fair'}`,
  );
  const stageIndex = $derived(
    controller.phase === 'lobby'
      ? 0
      : controller.phase === 'drafting' || controller.phase === 'lineup-showdown'
        ? 1
        : controller.phase === 'championship'
          ? 3
          : 2,
  );
  const phaseLabel = $derived(
    controller.phase === 'lobby'
      ? 'Lobby'
      : controller.phase === 'drafting'
        ? 'Draft'
        : controller.phase === 'lineup-showdown'
          ? 'Lineups'
          : controller.phase === 'preparing-game'
            ? 'Ready check'
            : controller.phase === 'broadcasting'
              ? 'Broadcast'
              : controller.phase === 'game-results'
                ? 'Game results'
                : controller.phase === 'championship'
                  ? 'Champion'
                  : controller.phase === 'expired'
                    ? 'Room expired'
                    : 'Result mismatch',
  );
  const pickSecondsLeft = $derived(
    controller.deadlineMsLeft === null ? null : Math.ceil(controller.deadlineMsLeft / 1000),
  );
  const rosterCards = $derived.by<(DraftDuelCard | null)[]>(() => {
    const cards: (DraftDuelCard | null)[] = [null, null, null, null, null];
    for (const slot of controller.localRoster?.slots ?? []) {
      if (slot.slotIndex >= 0 && slot.slotIndex <= 4) cards[slot.slotIndex] = slot.card;
    }
    return cards;
  });
  const playerCards = $derived.by<Record<string, DraftDuelCard>>(() => {
    const map: Record<string, DraftDuelCard> = {};
    for (const slot of controller.localRoster?.slots ?? []) map[slot.card.playerId] = slot.card;
    for (const slot of controller.rivalRoster?.slots ?? []) map[slot.card.playerId] = slot.card;
    return map;
  });
  const gamecastPlayers = $derived(draftDuelGamecastPlayers(playerCards));

  const lastPlayedGame = $derived(controller.series?.games.at(-1) ?? null);
  const lastOutput = $derived(
    lastPlayedGame ? (controller.outputs[lastPlayedGame.gameNumber] ?? null) : null,
  );
  const resultVerification = $derived(
    gameVerificationOf(controller.verification, controller.currentOutput?.gameNumber),
  );

  // Independent local playback: the tape reveals on this screen only, after
  // both simulations verify (or on the legacy synced broadcast while one is
  // active). Finishing it locally uncovers the recap; the single Continue /
  // Ready action there advances the room exactly once.
  const localReplay = new LocalGamecastPlayback();
  let finishedReplayGame = $state<number | null>(null);
  let continuedGame = $state<number | null>(null);
  // The broadcast record spans the legacy synced window (both phases), so
  // this also covers the current app; once it lands pre-playback
  // verification, `verified` alone opens the gate.
  const canPlayReplay = $derived(
    controller.currentOutput !== null &&
      resultVerification !== 'mismatch' &&
      (resultVerification === 'verified' || controller.currentBroadcast !== null),
  );
  const replayFinished = $derived(
    controller.currentOutput !== null && finishedReplayGame === controller.currentOutput.gameNumber,
  );
  const showRecap = $derived(canPlayReplay && replayFinished);

  function advanceAfterGame(): void {
    const gameNumber = controller.currentOutput?.gameNumber;
    if (gameNumber === undefined || continuedGame === gameNumber) return;
    continuedGame = gameNumber;
    controller.continueAfterGame();
  }

  function watchReplayAgain(): void {
    localReplay.replay();
    finishedReplayGame = null;
  }
  const championshipGames = $derived.by(() => {
    const series = controller.series;
    if (!series) return [];
    return series.games
      .map((game) => controller.outputs[game.gameNumber])
      .filter((output): output is NonNullable<typeof output> => output !== undefined);
  });

  const lobbyRules = $derived([
    {
      icon: controller.snapshot?.settings.fairness === 'unfair' ? Shuffle : Scale,
      label: 'Fairness',
      value: controller.snapshot?.settings.fairness === 'unfair' ? 'Unfair' : 'Fair',
    },
    {
      icon: Sparkles,
      label: 'Player ratings',
      value: controller.snapshot?.settings.presentation === 'ball-knowledge' ? 'Hidden' : 'Visible',
    },
    { icon: Clock, label: 'Pick timer', value: '60 seconds' },
    { icon: LockKeyhole, label: 'Room access', value: 'Invite only' },
  ]);

  $effect(() => {
    const successor = controller.successorRoomId;
    if (lobbyId || !successor || successor === roomId || followingRematch) return;
    followingRematch = true;
    void controller.followRematch().then((next) => {
      if (next) {
        void goto(resolve('/draft-duel/room/[roomId]', { roomId: next }));
      } else {
        followingRematch = false;
      }
    });
  });

  // Shared-lobby matches start once both seats are present, so the host does
  // not repeat the start they already made in the lobby. Direct invites keep
  // the explicit Start draft button, and a failed automatic start offers one.
  const autoStart = new RoomLobbyAutoStart(
    () =>
      lobbyId
        ? {
            sharedLobby: true,
            isHost: controller.participantId === 'p1',
            bothOnline,
            phase: controller.phase,
            roomKey: roomId,
          }
        : null,
    () => controller.startDraft(),
  );

  async function leaveRoom(): Promise<void> {
    await controller.leaveRoom();
    await goto(resolve('draft-duel/'));
  }
  async function removeOpponent(): Promise<void> {
    if (!lobbyId) {
      await controller.removeGuest();
      return;
    }
    try {
      await lobbyCoordinator.session.removeOpponent();
    } catch (error) {
      controller.error = error instanceof Error ? error.message : 'Could not remove opponent.';
    }
  }
</script>

<svelte:window onfocus={() => controller.refresh()} ononline={() => controller.refresh()} />

<svelte:head>
  <title>Draft Duel room · Hoop Rush</title>
</svelte:head>

{#snippet stageHead(eyebrow: string, title: string)}
  <div>
    <span class="stage-eyebrow">{eyebrow}</span>
    <SectionHeading {title} level={2} size="md" />
  </div>
{/snippet}

<section class="room-page">
  <RoomNav target="draft-duel/" label="Draft Duel" />

  {#if !controller.snapshot && !controller.error}
    <RoomGateState
      loading
      eyebrow="Draft Duel room"
      title="Opening your room"
      description="Loading the player pool and match settings…"
    />
  {:else if !controller.snapshot}
    <RoomGateState
      eyebrow="Draft Duel room"
      title="Couldn’t open this room"
      error={controller.error}
      onretry={() => void controller.retryAttach()}
      backHref={resolve('draft-duel/')}
      backLabel="Back to Draft Duel"
    />
  {:else}
    <RoomShell
      profileKind="draft-duel"
      {roomId}
      title="Draft Duel"
      phase={phaseLabel}
      summary={`${settingsName} · Best of 7`}
      code={controller.snapshot.code}
      participantId={controller.participantId}
      members={controller.snapshot.members}
      connection={controller.connection}
      error={controller.error}
    />

    <RoomStages labels={['Lobby', 'Draft your five', 'Series', 'Champion']} current={stageIndex} />

    {#if controller.phase === 'championship'}
      <MultiplayerLobbyLink {roomId} completed />
    {/if}

    <RoomNotices
      notice={controller.notice}
      rivalOffline={!!rivalMember && !rivalMember.online && controller.phase !== 'lobby'}
      integrityFailed={controller.integrityFailed}
    />

    {#if controller.phase === 'lobby'}
      <div class="lobby-layout">
        <div class="invite-panel">
          <div class="lobby-photo">
            <img src="/images/multiplayer/draft-duel.png" alt="" width="1536" height="1024" /><span
              class="photo-caption"
            >
              Draft Duel · Head to head
            </span>
          </div>
          <div class="invite-body">
            <p class="room-eyebrow">{isHost ? 'Bring your opponent' : 'You’re in'}</p>
            <h2>{isHost ? 'Your table. Your invite.' : 'The matchup is set.'}</h2>
            <p class="max-w-105 text-xs leading-[1.7] text-muted-foreground">
              {isHost
                ? 'Share the room code or invite link from the header. Start the draft once your opponent joins.'
                : 'Stay in this room. The draft opens for both players when the host starts it.'}
            </p>
          </div>
        </div>
        <div class="lobby-settings">
          <div class="lobby-panel-heading">
            <h2>Your matchup</h2>
            <span><Users size={14} aria-hidden="true" /> {onlineCount}/2 online</span>
          </div>
          <RoomSeatList
            members={controller.snapshot.members}
            localParticipantId={controller.participantId}
            nameOf={(member) => member.participantId.toUpperCase()}
            class="mb-6"
          />
          <dl class="lobby-rules">
            {#each lobbyRules as rule (rule.label)}
              <div>
                <dt><rule.icon size={14} aria-hidden="true" /> {rule.label}</dt>
                <dd>{rule.value}</dd>
              </div>
            {/each}
          </dl>
          <div class="lobby-ready" role="status">
            <span class:joined={rivalMember?.online}></span>
            <p>
              {isHost
                ? bothOnline
                  ? 'Your opponent is here. Start the draft.'
                  : 'Waiting for your opponent to join.'
                : 'Waiting for the host to start the draft.'}
            </p>
          </div>
          {#if isHost}
            {#if lobbyId && !autoStart.failed}
              <p class="m-0 text-sm text-muted-foreground" role="status">
                {bothOnline
                  ? 'Starting the draft for both players…'
                  : 'The draft starts automatically once your opponent is online.'}
              </p>
            {:else}
              <Button
                class="mb-2.5 w-full"
                onclick={() => {
                  void autoStart.retry(roomId);
                }}
                disabled={controller.busy || !bothOnline}
              >
                {controller.busy
                  ? 'Starting draft…'
                  : autoStart.failed
                    ? 'Retry start'
                    : 'Start draft'}
                <ArrowRight size={18} aria-hidden="true" />
              </Button>
            {/if}
          {/if}
          <RoomManageActions
            showRemove={isHost && !!rivalMember}
            busy={controller.busy}
            onremove={removeOpponent}
            onleave={leaveRoom}
            class="mt-3"
          />
        </div>
      </div>
    {:else if controller.phase === 'drafting'}
      <Panel
        as="section"
        padding="none"
        class="relative grid min-w-0 gap-3.5 p-4 max-[640px]:gap-2.5 max-[640px]:p-3"
        aria-label="Draft stage"
      >
        <header
          class="flex items-center justify-between gap-4 max-[640px]:sticky max-[640px]:top-0 max-[640px]:z-30 max-[640px]:-mx-3 max-[640px]:-mt-3 max-[640px]:rounded-t-[11px] max-[640px]:border-b max-[640px]:border-line-soft max-[640px]:bg-card/90 max-[640px]:px-3 max-[640px]:py-2.5 max-[640px]:backdrop-blur-md"
        >
          {@render stageHead(
            `Round ${(controller.roundIndex ?? 0) + 1} of 5`,
            localPicking ? 'Your pick' : 'Opponent picking',
          )}
          <div
            class="min-w-16 rounded-[10px] border border-line-strong px-3 py-1.5 text-center font-mono text-2xl tabular-nums max-[640px]:min-w-15.5 max-[640px]:text-xl"
            class:border-red-700={pickSecondsLeft !== null && pickSecondsLeft <= 10}
            class:text-red-300={pickSecondsLeft !== null && pickSecondsLeft <= 10}
            class:motion-safe:animate-pulse={pickSecondsLeft !== null && pickSecondsLeft <= 10}
            aria-label="Pick timer"
          >
            {pickSecondsLeft === null ? '—' : `${pickSecondsLeft}s`}
          </div>
        </header>
        <div class="grid min-w-0 gap-4 max-[640px]:gap-2.5">
          <div class="min-w-0">
            <h3
              class="mt-0 mb-2 text-sm tracking-widest text-muted-foreground uppercase max-[640px]:mb-1.5 max-[640px]:text-xs"
            >
              {localPicking ? 'Your offers' : 'Opponent offers'}
            </h3>
            <DraftBoard
              offers={controller.visiblePicks}
              active={controller.activeTurn}
              round={(controller.roundIndex ?? 0) + 1}
              presentation={controller.snapshot.settings.presentation}
              manifest={controller.assets?.manifest ?? null}
              selectedSlot={pendingPick?.slot ?? null}
              disabled={controller.busy}
              onchoose={(pick) => {
                if (controller.draft)
                  pendingSelection = { pick, ordinal: controller.draft.pickOrdinal };
              }}
            />
            {#if controller.localRoster}
              <RosterRail
                roster={controller.localRoster}
                presentation={controller.snapshot.settings.presentation}
                manifest={controller.assets?.manifest ?? null}
                active
                onmove={controller.allowDisplacement ? (card) => (movingCard = card) : null}
              />
            {/if}
          </div>
        </div>
        <DraftSlotDialog
          card={pendingPick?.card ?? activeMoveCard}
          manifest={controller.assets?.manifest ?? null}
          roster={rosterCards}
          legalSlots={pendingPick ? (pendingPick.legalSlots ?? []) : moveSlots}
          moving={pendingPick === null && activeMoveCard !== null}
          moveLabels={pendingPick === null ? moveLabels : {}}
          onplace={(slotIndex) => {
            if (pendingPick) {
              const pick = pendingPick;
              pendingSelection = null;
              void controller.pickOffer(pick, slotIndex);
              return;
            }
            const card = activeMoveCard;
            movingCard = null;
            if (card) void controller.repositionCard(card, slotIndex);
          }}
          onclose={() => {
            pendingSelection = null;
            movingCard = null;
          }}
        />
      </Panel>
    {:else if controller.phase === 'lineup-showdown'}
      <Panel
        as="section"
        padding="none"
        class="grid min-w-0 gap-3.5 p-4 max-[640px]:gap-2.5 max-[640px]:p-3"
        aria-label="Lineup showdown"
      >
        <SectionHeading title="Lineup showdown" level={2} size="md" />
        <div class="grid gap-4 min-[900px]:grid-cols-[1.4fr_1fr] min-[900px]:items-start">
          <div class="min-w-0">
            <h3 class="mt-0 mb-2 text-sm tracking-widest text-muted-foreground uppercase">
              Your five
            </h3>
            {#if controller.localRoster}
              <RosterRail
                roster={controller.localRoster}
                presentation={controller.snapshot.settings.presentation}
                manifest={controller.assets?.manifest ?? null}
                active
              />
            {/if}
          </div>
          <div class="min-w-0 opacity-90">
            <h3 class="mt-0 mb-2 text-sm tracking-widest text-muted-foreground uppercase">
              Opponent five
            </h3>
            {#if controller.rivalRoster}
              <RosterRail
                roster={controller.rivalRoster}
                presentation={controller.snapshot.settings.presentation}
                manifest={controller.assets?.manifest ?? null}
              />
            {/if}
          </div>
        </div>
        <div class="flex flex-wrap gap-3">
          <Button
            class="max-[640px]:min-h-12 max-[640px]:flex-1 max-[640px]:basis-full"
            disabled={controller.localReady || controller.busy}
            onclick={() => controller.readyForNextGame()}
          >
            {controller.localReady ? 'Ready' : 'Ready for Game 1'}
          </Button>
        </div>
        <RoomReadyHint
          localReady={controller.localReady}
          opponentReady={controller.opponentReady}
          bothReady="Both players are ready. Starting Game 1…"
          opponentReadyText="Your opponent is ready. Ready up to start Game 1."
          localReadyText="You're ready. Waiting for your opponent."
          neitherText="Review your five, then ready up. Both players start together."
        />
      </Panel>
    {:else if controller.phase === 'preparing-game'}
      <Panel
        as="section"
        padding="none"
        class="grid min-w-0 gap-3.5 p-4 max-[640px]:gap-2.5 max-[640px]:p-3"
        aria-label="Preparing game"
      >
        {#if controller.series}
          <GamecastSeriesTracker
            series={controller.series}
            localParticipantId={controller.participantId ?? 'p1'}
            homeFormat="best-of-2-2-1-1-1"
          />
        {/if}
        <SectionHeading
          title={`Game ${controller.currentGameNumber ?? 1} ready check`}
          level={2}
          size="md"
        />
        <RoomReadyHint
          localReady={controller.localReady}
          opponentReady={controller.opponentReady}
          bothReady="Both players are ready. Starting the broadcast…"
          opponentReadyText="Opponent is ready."
          localReadyText="Waiting for your opponent. The game starts automatically after 60 seconds."
          neitherText="Both players ready up to start the broadcast."
        />
        {#if controller.readyCountdownMs !== null}
          <p class="m-0 font-mono" role="status">
            Auto-start in {Math.ceil(controller.readyCountdownMs / 1000)}s
          </p>
        {/if}
        {#if lastOutput}
          <p class="m-0 text-sm text-muted-foreground">
            Last result: Game {lastOutput.gameNumber} · {lastOutput.result.winner === 'home'
              ? lastOutput.homeParticipantId
              : lastOutput.awayParticipantId} won
          </p>
        {/if}
        <div class="flex flex-wrap gap-3">
          <Button
            class="max-[640px]:min-h-12 max-[640px]:flex-1 max-[640px]:basis-full"
            disabled={controller.localReady}
            onclick={() => controller.readyForNextGame()}
          >
            {controller.localReady ? 'Ready' : 'Ready for this game'}
          </Button>
        </div>
      </Panel>
    {:else if showRecap && controller.series && controller.currentOutput}
      <Panel
        as="section"
        padding="none"
        class="grid min-w-0 gap-3.5 p-4 max-[640px]:p-3"
        aria-label="Game results"
      >
        <GamecastRecap
          output={controller.currentOutput}
          series={controller.series}
          localParticipantId={controller.participantId ?? 'p1'}
          verification={resultVerification}
          readyCountdownMs={controller.readyCountdownMs}
          localReady={controller.localReady}
          opponentReady={controller.opponentReady}
          onready={() => controller.readyForNextGame()}
          awaitingContinue={controller.awaitingContinue}
          oncontinue={advanceAfterGame}
          onreplay={watchReplayAgain}
          players={gamecastPlayers}
          manifest={controller.assets?.manifest ?? null}
        />
      </Panel>
    {:else if canPlayReplay && controller.currentOutput}
      <Panel
        as="section"
        padding="none"
        class="grid min-w-0 gap-3.5 p-4 max-[640px]:p-3"
        aria-label="Broadcast"
      >
        <GamecastLocalReplay
          output={controller.currentOutput}
          localParticipantId={controller.participantId ?? 'p1'}
          players={gamecastPlayers}
          manifest={controller.assets?.manifest ?? null}
          playback={localReplay}
          onfinished={() => {
            const gameNumber = controller.currentOutput?.gameNumber;
            if (gameNumber !== undefined) finishedReplayGame = gameNumber;
          }}
        />
      </Panel>
    {:else if controller.phase === 'broadcasting'}
      <Panel
        as="section"
        padding="none"
        class="grid min-w-0 gap-3.5 p-4 max-[640px]:p-3"
        aria-label="Broadcast loading"
      >
        <SectionHeading
          title={`Preparing Game ${controller.currentBroadcast?.gameNumber ?? controller.currentGameNumber ?? '—'}`}
          level={2}
          size="md"
        />
        <p class="m-0 text-sm text-muted-foreground" role="status">
          Both players simulate the game locally. The tape plays once both results match.
        </p>
        <RoomNotices error={controller.error} onretry={() => void controller.refresh()} />
      </Panel>
    {:else if controller.phase === 'game-results' && controller.series}
      <Panel
        as="section"
        padding="none"
        class="grid min-w-0 gap-3.5 p-4 max-[640px]:p-3"
        aria-label="Game results loading"
      >
        <SectionHeading
          title={`Preparing Game ${controller.currentGameNumber ?? '—'} results`}
          level={2}
          size="md"
        />
        <p class="m-0 text-sm text-muted-foreground" role="status">
          {#if resultVerification === 'mismatch'}
            The two simulations disagreed, so this result cannot be played or accepted.
          {:else}
            Rebuilding this game and waiting for your opponent's matching result before the tape
            plays.
          {/if}
        </p>
        <RoomNotices error={controller.error} onretry={() => void controller.refresh()} />
      </Panel>
    {:else if controller.phase === 'championship' && controller.series}
      <AchievementReveal bindingId={`draft-duel:${roomId}`} />
      <Panel
        as="section"
        padding="none"
        class="grid min-w-0 gap-3.5 p-4 max-[640px]:p-3"
        aria-label="Championship"
      >
        <ChampionshipView
          series={controller.series}
          mvp={controller.seriesMvp}
          standouts={controller.seriesStandouts}
          localParticipantId={controller.participantId ?? 'p1'}
          games={championshipGames}
          cards={playerCards}
          manifest={controller.assets?.manifest ?? null}
          rematchRequested={controller.rivalRematchRequested}
          localRematchRequested={controller.myRematchRequested}
          rematchBusy={controller.busy}
          rematchConfirmed={controller.successorRoomId !== null}
          onrematch={() => controller.requestRematch()}
          onconfirmrematch={() => controller.confirmRematch()}
          showRematch={!lobbyId}
        />
      </Panel>
    {:else if controller.phase === 'expired'}
      <RoomGateState
        eyebrow="Draft Duel room"
        title="Room expired"
        description="Your local saves are kept. Create a new room to play again."
        backHref={resolve('draft-duel/')}
        backLabel="New Draft Duel"
      />
    {:else if controller.phase === 'integrity-failed'}
      <RoomGateState
        eyebrow="Draft Duel room"
        title="Results could not be verified"
        description="The two simulations disagreed. Neither result has been accepted."
        backHref={resolve('draft-duel/')}
        backLabel="New Draft Duel"
      />
    {/if}

    {#if controller.phase !== 'lobby'}
      <RoomManageActions footer busy={controller.busy} onleave={leaveRoom} />
    {/if}
  {/if}
</section>

<style>
  .stage-eyebrow {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--color-primary);
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }
</style>
