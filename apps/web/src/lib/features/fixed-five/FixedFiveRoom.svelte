<script lang="ts">
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import RoomShell from '#lib/features/multiplayer/RoomShell.svelte';
  import RoomNav from '#lib/features/multiplayer/RoomNav.svelte';
  import RoomStages from '#lib/features/multiplayer/RoomStages.svelte';
  import RoomNotices from '#lib/features/multiplayer/RoomNotices.svelte';
  import RoomReadyHint from '#lib/features/multiplayer/RoomReadyHint.svelte';
  import RoomGateState from '#lib/features/multiplayer/RoomGateState.svelte';
  import { onMount, untrack } from 'svelte';
  import MultiplayerLobbyLink from '#lib/features/multiplayer/MultiplayerLobbyLink.svelte';
  import { resolve } from '$app/paths';
  import { staticAsset } from '#lib/asset-url.js';
  import { ArrowRight, Users, Clock, LockKeyhole, LogOut, ShieldCheck } from '@lucide/svelte';
  import FixedFiveScoreboard from '#lib/features/fixed-five/FixedFiveScoreboard.svelte';
  import FixedFiveDraftPanel from '#lib/features/fixed-five/FixedFiveDraftPanel.svelte';
  import FixedFiveSimShow from '#lib/features/fixed-five/FixedFiveSimShow.svelte';
  import FixedFiveResults from '#lib/features/fixed-five/FixedFiveResults.svelte';
  import FixedFiveCareer from '#lib/features/fixed-five/FixedFiveCareer.svelte';
  import GamecastBroadcast from '#lib/gamecast/GamecastBroadcast.svelte';
  import GamecastRecap from '#lib/gamecast/GamecastRecap.svelte';
  import GamecastSeriesTracker from '#lib/gamecast/GamecastSeriesTracker.svelte';
  import { gamecastFeedLines } from '#lib/gamecast/gamecast-broadcast-view.js';
  import {
    gamecastVisibleEventCount,
    gamecastVisibleState,
  } from '#lib/gamecast/gamecast-playback.js';
  import { FixedFiveRoomController } from '#lib/features/fixed-five/fixed-five-room-controller.svelte.js';
  import type { PublicProfile } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  let { roomId }: { roomId: string } = $props();
  let roomProfiles = $state<PublicProfile[]>([]);
  const controller = new FixedFiveRoomController({ roomId: untrack(() => roomId) });
  const snapshot = $derived(controller.roomSnapshot);
  const display = $derived(controller.display);
  const replay = $derived(controller.replay);
  const phase = $derived(controller.phase);
  const localResult = $derived(controller.localResult);
  const facts = $derived(controller.facts);
  const selfId = $derived(controller.selfId);
  const assets = $derived(controller.assets);
  const duelOutput = $derived(controller.currentDuelOutput);
  const duelVisibleCount = $derived(
    duelOutput ? gamecastVisibleEventCount(duelOutput.tape, controller.broadcastProgress) : 0,
  );
  const duelVisible = $derived(
    duelOutput ? gamecastVisibleState(duelOutput, duelVisibleCount) : null,
  );
  const duelFeed = $derived(duelOutput ? gamecastFeedLines(duelOutput, duelVisibleCount) : []);
  const showDuelRecap = $derived(
    controller.duelBroadcast &&
      (phase === 'game-results' ||
        (phase === 'awaiting-confirmation' &&
          controller.awaitingContinue &&
          controller.duelRecapGame !== null)),
  );
  const showShared82H2HRecap = $derived(
    controller.shared82Broadcast && phase === 'game-results' && controller.broadcastProgress >= 1,
  );
  const broadcastSimulationError = $derived(
    controller.shared82Broadcast ? controller.shared82H2HError : controller.duelSimError,
  );

  const lobbyRules = $derived([
    {
      icon: null,
      label: 'Draft source',
      value: snapshot?.settings.sourceMode === 'sandbox' ? 'Sandbox' : 'Classic',
    },
    {
      icon: null,
      label: 'Player ratings',
      value: snapshot?.settings.variant === 'ball-knowledge' ? 'Hidden' : 'Visible',
    },
    {
      icon: Clock,
      label: 'Pick timer',
      value: snapshot?.settings.mode === 'sandbox-shared-82' ? '5 minutes' : '90 seconds',
    },
    { icon: LockKeyhole, label: 'Room access', value: 'Invite only' },
  ]);
  const readyCountdownLabel = $derived.by((): string | null => {
    const ms = controller.readyCountdownMs;
    if (ms === null) return null;
    const total = Math.max(0, Math.ceil(ms / 1000));
    return `${String(Math.floor(total / 60))}:${String(total % 60).padStart(2, '0')}`;
  });
  onMount(() => {
    void controller.start();
    return () => controller.dispose();
  });
</script>

<svelte:head>
  <title>Room — Hoop Rush Multiplayer</title>
</svelte:head>

<section class="room-page">
  <RoomNav target="multiplayer/" label="Multiplayer" />
  {#if controller.loading}
    <RoomGateState
      loading
      eyebrow="Fixed Five room"
      title="Opening your room"
      description="Loading players and match settings…"
    />
  {:else if controller.error && !snapshot}
    <RoomGateState eyebrow="Fixed Five room" title="Couldn’t open this room">
      <Alert tone="danger">{controller.error}</Alert>
      <ActionLink href={resolve('multiplayer/')}>
        Back to multiplayer <ArrowRight size={16} aria-hidden="true" />
      </ActionLink>
    </RoomGateState>
  {:else if snapshot && display}
    <RoomShell
      profileKind="fixed-five"
      onProfilesChange={(players) => {
        roomProfiles = players;
      }}
      {roomId}
      title={controller.roomName}
      phase={controller.phaseLabel}
      code={snapshot.code}
      participantId={selfId}
      members={snapshot.members}
      connection={controller.reconnecting ? 'reconnecting' : 'connected'}
      summary={`${snapshot.settings.sourceMode === 'sandbox' ? 'Sandbox · Snake Draft' : 'Classic · Roll Draft'} · ${snapshot.settings.variant === 'ball-knowledge' ? 'Ball Knowledge' : 'Ratings'} · ${snapshot.settings.mode === 'duel' ? 'Best of 7' : '82 games'}`}
    >
      {#if controller.resultVerified}<span
          class="flex items-center gap-1.5 text-[11px] text-positive"
          ><ShieldCheck size={15} aria-hidden="true" />Result verified</span
        >{/if}
    </RoomShell>
    {#if phase !== 'expired' && phase !== 'integrity-failed'}
      {#if localResult && snapshot.phase === 'completed'}
        <FixedFiveCareer
          {roomId}
          participant={selfId}
          result={localResult.result}
          entries={controller.statsSource}
          verified={snapshot.phase === 'completed'}
        />
      {/if}
      <RoomStages
        labels={['Lobby', 'Draft your five', 'Play', 'Results']}
        current={controller.stageIndex}
      />
    {/if}

    {#if phase === 'completed'}
      <MultiplayerLobbyLink {roomId} completed />
    {/if}

    {#if controller.error}
      <Alert tone="danger">{controller.error}</Alert>
    {/if}

    <p
      class="my-3.5 min-h-6 text-xs leading-relaxed text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      {#if controller.reconnecting}
        Reconnecting to your room…
      {:else if controller.syncing}
        Updating your room…
      {/if}
    </p>

    <RoomNotices
      rivalOffline={!!controller.opponent &&
        !controller.opponent.online &&
        phase !== 'lobby' &&
        phase !== 'completed'}
    />

    {#if controller.notice || (replay && replay.skipped > 0)}
      <details
        class="my-4 text-[11px] leading-[1.7] text-muted-foreground [&>summary]:w-fit [&>summary]:cursor-pointer [&>p]:mt-2"
      >
        <summary>Room activity</summary>{#if controller.notice}<p>
            {controller.notice}
          </p>{/if}{#if replay && replay.skipped > 0}<p>
            {replay.skipped} draft update{replay.skipped === 1 ? ' was' : 's were'} skipped because it
            could not be applied.
          </p>{/if}
      </details>
    {/if}

    {#if phase !== 'lobby' && phase !== 'completed' && phase !== 'awaiting-confirmation' && phase !== 'integrity-failed' && phase !== 'expired'}
      <div class="mb-6">
        <FixedFiveScoreboard snapshot={display} {selfId} profiles={roomProfiles} />
      </div>
    {/if}

    {#if phase === 'lobby'}
      <div class="lobby-layout">
        <div class="invite-panel">
          <div class="lobby-photo">
            <img src={staticAsset(controller.roomImage)} alt="" width="1536" height="1024" /><span
              class="photo-caption">{controller.roomName} · Head to head</span
            >
          </div>
          <div class="invite-body">
            <p class="room-eyebrow">{selfId === 'p1' ? 'Bring your opponent' : 'You’re in'}</p>
            <h2>{selfId === 'p1' ? 'Your court. Your invite.' : 'The matchup is set.'}</h2>
            <p class="max-w-105 text-xs leading-[1.7] text-muted-foreground">
              {selfId === 'p1'
                ? 'Share the room code or invite link from the header. The draft begins when you start it.'
                : 'Stay in this room. The draft opens for both players when the host starts.'}
            </p>
          </div>
        </div>
        <div class="lobby-settings">
          <div class="lobby-panel-heading">
            <h2>Your matchup</h2>
            <span><Users size={14} aria-hidden="true" /> {display.members.length}/2</span>
          </div>
          <FixedFiveScoreboard snapshot={display} {selfId} profiles={roomProfiles} />
          <dl class="lobby-rules">
            {#each lobbyRules as rule (rule.label)}
              <div>
                <dt>
                  {#if rule.icon}<rule.icon size={14} aria-hidden="true" />{/if}
                  {rule.label}
                </dt>
                <dd>{rule.value}</dd>
              </div>
            {/each}
          </dl>
          {#if controller.assetsError}<Alert tone="danger">
              The player pool could not be loaded. Try again to reload it.
            </Alert>
            <Button tone="secondary" onclick={() => void controller.retryLoad()}>Try again</Button
            >{/if}
          <div class="lobby-ready" role="status">
            <span class:joined={controller.opponent?.online}></span>
            <p>
              {selfId === 'p1'
                ? controller.opponent?.online
                  ? 'Your opponent is here. Ready when you are.'
                  : 'Waiting for your opponent to join.'
                : 'Waiting for the host to start the draft.'}
            </p>
          </div>
          {#if selfId === 'p1'}<Button
              onclick={() => void controller.startDraft()}
              disabled={controller.busyAction !== null || !controller.opponent?.online || !assets}
              class="w-full p-3.5"
              >{controller.busyAction === 'start'
                ? 'Starting draft…'
                : !assets && !controller.assetsError
                  ? 'Loading players…'
                  : 'Start draft'}<ArrowRight size={18} aria-hidden="true" /></Button
            >{/if}
          <div class="mt-5.5 flex justify-between gap-3.5">
            {#if selfId === 'p1' && controller.opponent}<button
                type="button"
                class="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground disabled:cursor-default disabled:opacity-45"
                onclick={() => void controller.removeGuest()}
                disabled={controller.busyAction !== null}
                >{controller.busyAction === 'remove' ? 'Removing…' : 'Remove opponent'}</button
              >{/if}<button
              type="button"
              class="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground disabled:cursor-default disabled:opacity-45"
              onclick={() => void controller.leaveRoom()}
              disabled={controller.leaveBusy}
            >
              <LogOut size={14} aria-hidden="true" />
              {controller.leaveBusy ? 'Leaving…' : 'Leave room'}
            </button>
          </div>
        </div>
      </div>
    {:else if phase === 'drafting' && (!replay || !assets)}
      <div class="room-empty">
        <h2 class="font-display text-[32px] font-extrabold">Preparing your draft</h2>
        <p role="status">{controller.assetsError ?? 'Loading your player pool and lineup…'}</p>
        {#if controller.assetsError}<Button
            tone="secondary"
            onclick={() => void controller.retryLoad()}>Try again</Button
          >{/if}
      </div>
    {:else if phase === 'drafting' && replay && assets}
      <div class="min-w-0">
        {#if controller.assetsError}
          <Alert class="mt-2" tone="danger">{controller.assetsError}</Alert>
        {:else}
          <FixedFiveDraftPanel
            mode={snapshot.settings.mode}
            {selfId}
            {replay}
            {assets}
            presentation={controller.presentation}
            rollAxis={controller.rollAnimation.axis}
            rollNonce={controller.rollAnimation.nonce}
            disabled={controller.syncing}
            deadlineText={controller.clockText}
            lastAutopick={controller.lastAutopick}
            error={controller.draftError}
            onPick={(player, slot) => {
              void controller.pickPlayer(player, slot);
            }}
            onReroll={(axis) => {
              void controller.reroll(axis);
            }}
            onRemove={(slot) => {
              void controller.removeSlot(slot);
            }}
            onLock={() => {
              void controller.lockLineup();
            }}
          />
        {/if}
      </div>
    {:else if phase === 'simulating'}
      <div class="mt-6">
        {#if controller.simError}
          <div class="rounded-2xl bg-surface-1 p-6">
            <h2 class="font-display text-sm font-extrabold uppercase">Simulating locally</h2>
            <Alert class="mt-2" tone="danger">{controller.simError}</Alert>
            <Button tone="secondary" class="mt-3" onclick={() => controller.retrySimulation()}>
              Retry simulation
            </Button>
          </div>
        {:else if snapshot}
          <FixedFiveSimShow
            mode={snapshot.settings.mode}
            progress={controller.progress}
            entries={controller.revealedEntries}
            h2hPendingGame={controller.shared82H2HPendingGame}
            h2hError={controller.shared82H2HError}
            h2hSimulatingGame={controller.shared82H2HSimulatingGame}
            onContinueH2H={() => controller.continueShared82H2HGame()}
            onRetryH2H={() => controller.retryShared82H2HGame()}
            {selfId}
          />
        {/if}
      </div>
    {:else if phase === 'preparing-game'}
      {#if controller.duelSeries}
        <div class="mt-6 flex flex-col gap-4">
          <GamecastSeriesTracker
            series={controller.duelSeries}
            localParticipantId={selfId}
            homeFormat="alternating"
          />
          <div class="rounded-2xl bg-surface-1 p-6">
            <h2 class="font-display text-sm font-extrabold uppercase">
              Game {controller.duelCurrentGameNumber ?? 1} · Ready check
            </h2>
            <RoomReadyHint
              class="mt-2"
              localReady={controller.localReady}
              opponentReady={controller.opponentReady}
              bothReady="Both players are ready. Starting the broadcast…"
              localReadyText="You're ready. Waiting for your opponent…"
              opponentReadyText={`Your opponent is ready. Ready up to start Game ${controller.duelCurrentGameNumber ?? 1}.`}
              neitherText="Both players need to be ready before the broadcast starts."
            />
            {#if controller.duelSimError}
              <Alert class="mt-2" tone="danger">{controller.duelSimError}</Alert>
              <Button tone="secondary" class="mt-3" onclick={() => controller.retryDuelGame()}>
                Retry game
              </Button>
            {:else if controller.duelSimulatingGame !== null}
              <p class="mt-2 text-xs text-muted-foreground" role="status">
                Simulating this game locally…
              </p>
            {/if}
            <div class="mt-4 flex flex-wrap items-center gap-3">
              <Button
                disabled={controller.localReady || controller.busyAction !== null}
                onclick={() => void controller.readyForNextGame()}
              >
                {controller.localReady
                  ? 'Ready'
                  : `Ready for Game ${controller.duelCurrentGameNumber ?? 1}`}
              </Button>
              {#if readyCountdownLabel}
                <span class="text-xs text-muted-foreground">
                  Auto-start in {readyCountdownLabel}
                </span>
              {/if}
            </div>
          </div>
        </div>
      {/if}
    {:else if phase === 'broadcasting' || (phase === 'game-results' && controller.broadcastProgress < 1)}
      {#if duelOutput && duelVisible}
        <div class="mt-6">
          <GamecastBroadcast
            output={duelOutput}
            visible={duelVisible}
            progress={controller.broadcastProgress}
            localParticipantId={selfId}
            feed={duelFeed}
            players={controller.duelPlayers}
            manifest={assets?.manifest ?? null}
          />
        </div>
      {:else}
        <div class="room-empty">
          <h2 class="font-display text-[32px] font-extrabold">Preparing the broadcast</h2>
          <p role="status">{broadcastSimulationError ?? 'Simulating this game locally…'}</p>
          {#if broadcastSimulationError}
            <Button
              tone="secondary"
              onclick={() =>
                controller.shared82Broadcast
                  ? controller.retryShared82H2HGame()
                  : controller.retryDuelGame()}
            >
              Retry game
            </Button>
          {/if}
        </div>
      {/if}
    {:else if showDuelRecap}
      {#if duelOutput && controller.duelSeries}
        <div class="mt-6 flex flex-col gap-4">
          <GamecastSeriesTracker
            series={controller.duelSeries}
            localParticipantId={selfId}
            homeFormat="alternating"
          />
          <GamecastRecap
            output={duelOutput}
            series={controller.duelSeries}
            localParticipantId={selfId}
            verification={controller.duelVerification}
            readyCountdownMs={controller.readyCountdownMs}
            localReady={controller.localReady}
            opponentReady={controller.opponentReady}
            onready={() => void controller.readyForNextGame()}
            awaitingContinue={controller.awaitingContinue}
            oncontinue={() => controller.continueAfterGame()}
            players={controller.duelPlayers}
            manifest={assets?.manifest ?? null}
          />
        </div>
      {:else}
        <div class="room-empty">
          <h2 class="font-display text-[32px] font-extrabold">Preparing game results</h2>
          <p role="status">{controller.duelSimError ?? 'Rebuilding this game locally…'}</p>
          {#if controller.duelSimError}
            <Button tone="secondary" onclick={() => controller.retryDuelGame()}>Retry game</Button>
          {/if}
        </div>
      {/if}
    {:else if showShared82H2HRecap}
      {#if duelOutput}
        <div class="mt-6">
          <GamecastRecap
            output={duelOutput}
            seasonBroadcast
            localParticipantId={selfId}
            verification={controller.duelVerification}
            readyCountdownMs={null}
            localReady={false}
            onready={() => {}}
            awaitingContinue={false}
            oncontinue={() => {}}
            players={controller.duelPlayers}
            manifest={assets?.manifest ?? null}
          />
        </div>
      {:else}
        <div class="room-empty">
          <h2 class="font-display text-[32px] font-extrabold">Preparing head-to-head result</h2>
          <p role="status">{broadcastSimulationError ?? 'Rebuilding this game locally…'}</p>
          {#if broadcastSimulationError}
            <Button tone="secondary" onclick={() => controller.retryShared82H2HGame()}>
              Retry game
            </Button>
          {/if}
        </div>
      {/if}
    {:else if phase === 'awaiting-confirmation'}
      {@const rivalProposal = facts.proposals.find((p) => p.actor !== selfId) ?? null}
      {@const digestsMatch =
        localResult != null && rivalProposal != null
          ? rivalProposal.digest === localResult.digest
          : null}
      {@const youDigest = localResult?.digest ?? null}
      {@const foreignConfirmed =
        youDigest != null &&
        facts.confirms.some((c) => c.actor !== selfId && c.digest === youDigest && c.verified)}
      {@const receiptShort =
        controller.verificationReceipt != null
          ? `${controller.verificationReceipt.receiptDigest.slice(0, 6)}…${controller.verificationReceipt.receiptDigest.slice(-4)}`
          : null}
      <div class="mt-6 flex flex-col gap-4">
        <div
          class="flex items-center gap-3.5 rounded-[10px] border border-line-soft bg-card p-5"
          role="status"
        >
          <span
            class="size-[18px] shrink-0 rounded-full border-2 border-line-strong border-t-primary motion-safe:animate-spin"
            aria-hidden="true"
          ></span>
          <div class="min-w-0 flex-1">
            <h2 class="font-display text-sm font-extrabold uppercase">Checking the final result</h2>
            <p class="mt-1 text-xs text-muted-foreground">
              {#if !localResult}
                Rebuilding your match result…
              {:else if controller.receiptsUnsupported && rivalProposal == null}
                Your result is ready. Waiting for your opponent…
              {:else if controller.receiptsUnsupported && !digestsMatch}
                The results differ. Replaying the match to check them…
              {:else if controller.receiptsUnsupported}
                Both players have the same result. Finishing your match…
              {:else if controller.verificationError}
                The result could not be verified: {controller.verificationError}
              {:else if rivalProposal == null}
                Your result is ready. Sharing it with your opponent…
              {:else if !digestsMatch}
                The results differ. Replaying the match to check them…
              {:else if !foreignConfirmed}
                Waiting for your opponent to confirm the result…
              {:else if !controller.verificationReceipt}
                Both players agree. Checking the replay…
              {:else if controller.submittedReceipt !== controller.verificationReceipt.receiptDigest}
                Replay checked. Saving verification…
              {:else}
                Result verified. Finishing your match…
              {/if}
            </p>
            {#if controller.verificationError}
              <Button
                tone="secondary"
                size="sm"
                class="mt-2"
                onclick={() => controller.retryVerification()}
                disabled={controller.verificationInFlight}
              >
                {controller.verificationInFlight ? 'Verifying…' : 'Retry verification'}
              </Button>
            {/if}
            {#if controller.completeNotReady && localResult}
              <Button
                tone="secondary"
                size="sm"
                class="mt-2"
                onclick={() => void controller.retryFinishing()}
                disabled={controller.busyAction !== null}
              >
                {controller.busyAction === 'complete' ? 'Finishing…' : 'Retry finishing match'}
              </Button>
            {/if}
          </div>
        </div>
        {#if localResult && snapshot && assets}
          <FixedFiveResults
            mode={snapshot.settings.mode}
            result={localResult.result}
            {selfId}
            manifest={assets.manifest}
            p1Rows={controller.p1ResultRows}
            p2Rows={controller.p2ResultRows}
            presentation={controller.presentation}
            digest={localResult.digest}
            stats={controller.playerStats}
            statsState={controller.statsState}
            onRebuildStats={controller.requestStatsRebuild}
            entries={controller.statsSource}
            roomCode={snapshot.code}
            createdAt={snapshot.createdAt}
            verified={controller.resultVerified}
            modeDetail={controller.modeDetailLabel}
            receiptDigest={controller.verificationReceipt?.receiptDigest ?? null}
          />
        {/if}
        <details
          class="my-4 text-[11px] leading-[1.7] text-muted-foreground [&>summary]:w-fit [&>summary]:cursor-pointer [&>p]:mt-2"
        >
          <summary>Verification details</summary>
          <p>
            Receipt {receiptShort ?? 'pending'} · proposals {facts.proposals.length} · confirmations
            {facts.confirms.length}{controller.reranMismatch ? ' · mismatch rerun done' : ''}. Both
            clients replay every game from the accepted command log and store a verification
            receipt; the room locks only after the matching confirmations.
          </p>
        </details>
      </div>
    {:else if phase === 'completed' && localResult}
      <div class="mt-6 flex flex-col gap-4">
        {#if snapshot && assets}
          <FixedFiveResults
            mode={snapshot.settings.mode}
            result={localResult.result}
            {selfId}
            manifest={assets.manifest}
            p1Rows={controller.p1ResultRows}
            p2Rows={controller.p2ResultRows}
            presentation={controller.presentation}
            digest={localResult.digest}
            stats={controller.playerStats}
            statsState={controller.statsState}
            onRebuildStats={controller.requestStatsRebuild}
            entries={controller.statsSource}
            roomCode={snapshot.code}
            createdAt={snapshot.createdAt}
            verified={controller.resultVerified}
            modeDetail={controller.modeDetailLabel}
            receiptDigest={controller.verificationReceipt?.receiptDigest ?? null}
            onRematch={controller.lobbyId ? null : () => void controller.rematchAction()}
            rematchWaiting={controller.rematchWaiting}
            rematchLabel={controller.rematchLabel}
            rematchBusy={controller.rematchBusy}
          />
        {/if}
        {#if !controller.lobbyId && !controller.canRematch}
          <p class="text-xs text-muted-foreground">
            Both players need to agree to a rematch. This result stays saved.
          </p>
        {/if}
      </div>
    {:else if phase === 'completed'}
      <div class="mt-6 rounded-2xl bg-surface-1 p-6">
        <h2 class="font-display text-sm font-extrabold uppercase">Completed</h2>
        <p class="mt-1 text-xs text-muted-foreground">
          The room completed before this client finished simulating. Reload to rebuild the result
          from the accepted log.
        </p>
      </div>
    {:else if phase === 'integrity-failed'}
      <Alert class="mt-6" tone="danger" title="The results could not be verified">
        The match was replayed, but the two results still differ. Neither result has been accepted.
      </Alert>
    {:else if phase === 'expired'}
      <RoomGateState
        eyebrow="Fixed Five room"
        title="Room expired"
        description="Your local saves are kept. Create a new room to play again."
      >
        <ActionLink href={resolve('multiplayer/')}>
          Choose a match <ArrowRight size={16} aria-hidden="true" />
        </ActionLink>
      </RoomGateState>
    {/if}

    {#if phase !== 'lobby'}<div class="mt-8 border-t border-line-soft pt-5">
        <Button
          tone="secondary"
          onclick={() => void controller.leaveRoom()}
          disabled={controller.leaveBusy}>{controller.leaveBusy ? 'Leaving…' : 'Leave room'}</Button
        >
      </div>{/if}
  {/if}
</section>

<style>
  .lobby-settings :global(.player-seats) {
    grid-template-columns: 1fr;
  }
</style>
