<script lang="ts">
  import type {
    UniverseDraftBoardView,
    UniverseLotteryRevealView,
    UniverseState,
  } from '@hoop-rush/data-contracts';
  import { onDestroy, untrack } from 'svelte';
  import { ArrowRight, Check, FastForward, Lock, Sparkles } from '@lucide/svelte';
  import DraftActionBar from '#lib/components/basketball/draft/DraftActionBar.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { CeremonyDeck } from '#lib/ui/ceremony.svelte.js';
  import FranchiseUniverseDraftBoard from './FranchiseUniverseDraftBoard.svelte';
  import FranchiseUniverseDraftClassShowcase from './FranchiseUniverseDraftClassShowcase.svelte';
  import FranchiseUniverseLotteryResultsDialog from './FranchiseUniverseLotteryResultsDialog.svelte';
  import FranchiseUniverseLotteryStage from './FranchiseUniverseLotteryStage.svelte';
  import { useUniverseController } from './universe-context.js';
  import {
    UNIVERSE_DRAFT_STAGES,
    draftBoardHasStarted,
    universeDraftStageUnlocked,
    initialUniverseDraftStage,
    lotteryDrawDurationMs,
    lotteryRevealHoldMs,
    type UniverseDraftStage,
  } from './universe-draft-flow.js';
  import { userTeamOf } from './universe-presentation.js';
  import {
    isRecord,
    pickEnum,
    readViewPrefs,
    viewPrefKey,
    writeViewPrefs,
  } from './universe-view-prefs.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  // Keep the last rendered lottery / board alive while the worker answers a new
  // revision so reveals animate in place instead of unmounting behind a skeleton.
  let retainedLottery = $state.raw<UniverseLotteryRevealView | null>(null);
  let retainedDraftBoard = $state.raw<UniverseDraftBoardView | null>(null);

  // The lottery is choreographed: the worker result is held behind a short
  // envelope-draw beat and only then moved onto the stage and order board.
  let displayedLottery = $state.raw<UniverseLotteryRevealView | null>(null);
  let drawingPick = $state<number | null>(null);
  let autoRunning = $state(false);
  let skipPending = $state(false);
  let revealMode = $state<'initial' | 'single' | 'bulk'>('initial');
  let resultsOpen = $state(false);

  let chosenStage = $state<UniverseDraftStage | null>(null);
  // Only the landing tab (board vs trade builder) is a view pref. The
  // stage itself stays derived/unlock-gated so a restored preference can
  // never jump the lottery queue.
  const DRAFT_ROOM_PREFS_KEY = untrack(() => viewPrefKey('draft-room', run.runId));
  const draftRoomPrefs = readViewPrefs(
    DRAFT_ROOM_PREFS_KEY,
    { landingView: 'board' as 'board' | 'trades' },
    (raw) => {
      if (!isRecord(raw)) return null;
      return { landingView: pickEnum(raw.landingView, ['board', 'trades'] as const, 'board') };
    },
  );
  let draftLandingView = $state<'board' | 'trades'>(draftRoomPrefs.landingView);

  $effect(() => {
    writeViewPrefs(DRAFT_ROOM_PREFS_KEY, { landingView: draftLandingView });
  });
  let visitedDraft = $state(false);

  // Non-reactive choreography bookkeeping. The initial key matches the draft
  // class this season would create, so the first lottery view (which only
  // exists once the draft is initialized) attaches to the mounted room.
  let activeLotteryKey = untrack(() => `${run.runId}:${String(run.seasonYear + 1)}`);
  let revealBaseline = 0;
  let orchestrating = false;
  let suspenseDone = false;
  let pendingLottery: UniverseLotteryRevealView | null = null;
  let revealTimer: ReturnType<typeof setTimeout> | null = null;
  let autoTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingSkip = false;
  let skipDispatchInFlight = false;
  let lotteryAwaitingFinish = untrack(() => {
    const current = controller.lotteryView ?? retainedLottery;
    return current !== null && !current.fullyRevealed;
  });
  let destroyed = false;

  $effect(() => {
    const next = controller.lotteryView;
    if (next !== null) retainedLottery = next;
  });

  $effect(() => {
    const next = controller.draftBoard;
    if (next !== null) retainedDraftBoard = next;
  });

  $effect(() => {
    const next = controller.lotteryView;
    if (next === null) return;
    const key = `${run.runId}:${String(next.draftYear)}`;
    if (key !== activeLotteryKey) {
      stopLotteryChoreography();
      activeLotteryKey = key;
      displayedLottery = next;
      autoRunning = false;
      skipPending = false;
      pendingSkip = false;
      resultsOpen = false;
      lotteryAwaitingFinish = !next.fullyRevealed;
      revealMode = 'initial';
      chosenStage = null;
      draftLandingView = 'board';
      visitedDraft = false;
      return;
    }
    if (orchestrating) {
      if (next.revealCount > revealBaseline) {
        pendingLottery = next;
        finishSingleRevealIfReady();
      }
      return;
    }
    const previous = displayedLottery;
    if (previous === null) {
      revealMode = 'initial';
      lotteryAwaitingFinish = !next.fullyRevealed;
      displayedLottery = next;
      return;
    }
    if (next === previous) return;
    if (next.revealCount > previous.revealCount) {
      revealMode = next.revealCount - previous.revealCount > 1 ? 'bulk' : 'single';
    } else if (next.revealCount < previous.revealCount) {
      revealMode = 'initial';
    }
    displayedLottery = next;
    maybeOpenLotteryResults(next);
  });

  $effect(() => {
    const error = controller.queryErrors['lotteryView'] ?? null;
    if (error !== null && (drawingPick !== null || autoRunning || skipPending)) {
      stopLotteryChoreography();
      autoRunning = false;
      skipPending = false;
      pendingSkip = false;
    }
  });

  // A skip requested while a reveal command is already in flight waits for the
  // controller to go idle, then finishes the remaining envelopes in one shot.
  $effect(() => {
    const busy = controller.busy;
    if (busy || !pendingSkip) return;
    untrack(() => {
      void tryRunPendingSkip();
    });
  });

  onDestroy(() => {
    destroyed = true;
    clearLotteryTimers();
  });

  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const userTeam = $derived(userTeamOf(run));
  const liveLottery = $derived(controller.lotteryView ?? retainedLottery);
  const lottery = $derived(displayedLottery ?? liveLottery);
  const draftBoard = $derived(controller.draftBoard ?? retainedDraftBoard);
  const draftLoading = $derived(
    controller.queryLoading['draftBoard'] === true ||
      controller.queryLoading['lotteryView'] === true,
  );
  const draftError = $derived(
    controller.queryErrors['draftBoard'] ?? controller.queryErrors['lotteryView'] ?? null,
  );
  const initialLoading = $derived(draftLoading && lottery === null && draftBoard === null);
  const retryableError = $derived(draftError !== null && lottery === null && draftBoard === null);
  const draftYear = $derived(lottery?.draftYear ?? draftBoard?.draftYear ?? run.seasonYear + 1);
  const lotteryComplete = $derived(lottery?.fullyRevealed === true && drawingPick === null);
  const totalEntries = $derived(lottery?.totalEntries ?? 14);
  const initialStage = $derived(initialUniverseDraftStage(lottery, draftBoard));
  const stage = $derived<UniverseDraftStage>(chosenStage ?? initialStage);

  // Adapter so the shared CeremonyControls drive the worker-paced lottery
  // without changing engine commands or reveal choreography.
  const lotteryDeck = $derived.by((): CeremonyDeck => {
    const entries = Math.max(1, lottery?.totalEntries ?? totalEntries);
    const revealed = lottery?.revealCount ?? 0;
    const complete = lotteryComplete;
    const lastIndex = entries - 1;
    const index = complete ? lastIndex : Math.min(revealed, lastIndex);
    const steps = Array.from({ length: entries }, (_, step) => ({
      id: `lottery-pick-${String(step + 1)}`,
      label: `Pick #${String(step + 1)}`,
      holdMs: lotteryRevealHoldMs(step + 1, false),
    }));
    return {
      get index() {
        return index;
      },
      get steps() {
        return steps;
      },
      get total() {
        return entries;
      },
      get current() {
        return steps[index] ?? null;
      },
      get isFirst() {
        return true;
      },
      get isLast() {
        return complete;
      },
      get isFinished() {
        return complete;
      },
      get isPlaying() {
        return autoRunning && !complete && !prefersReducedMotion();
      },
      get reducedMotion() {
        return prefersReducedMotion();
      },
      start() {
        startLottery();
      },
      replay() {
        startLottery();
      },
      reset() {},
      next() {
        if (autoRunning) pauseLottery();
        revealOnePick();
      },
      prev() {},
      goTo(target) {
        revealToPick(target + 1);
      },
      play() {
        startLottery();
      },
      pause() {
        pauseLottery();
      },
      togglePlay() {
        if (autoRunning) pauseLottery();
        else startLottery();
      },
      skipToRecap() {
        skipLotteryToResults();
      },
      dispose() {},
      handleKeydown() {},
    };
  });

  const currentRound = $derived.by(() => {
    if (draftBoard === null || draftBoard.currentPickNumber === null) return null;
    return (
      draftBoard.order.find((slot) => slot.pickNumber === draftBoard.currentPickNumber)?.round ??
      null
    );
  });

  const eyebrow = $derived(
    stage === 'lottery'
      ? `${String(draftYear)} NBA Draft Lottery`
      : `${String(draftYear)} NBA Draft`,
  );

  const title = $derived.by(() => {
    if (stage === 'lottery') return 'Lottery night';
    if (stage === 'prospects') return 'First-round prospects';
    if (draftBoard?.completed) return 'Draft complete';
    if (draftBoard?.onClock) return "You're on the clock";
    return 'Draft board';
  });

  const subtitle = $derived.by(() => {
    if (stage === 'lottery') {
      if (drawingPick !== null) {
        return `The envelope is opening for Pick #${String(drawingPick)} of ${String(totalEntries)}.`;
      }
      if (lottery === null) {
        return 'The envelopes are sealed. Run the lottery to reveal the order pick by pick.';
      }
      if (lottery.fullyRevealed) {
        return 'The final order is locked. Meet the first-round prospects before the draft begins.';
      }
      if (autoRunning) {
        return `${String(lottery.revealCount)} of ${String(totalEntries)} picks are set — auto-draw is rolling through the envelopes.`;
      }
      if (lottery.revealCount === 0) {
        return `${String(totalEntries)} teams. Four top picks. Run the draw to reveal the order pick by pick.`;
      }
      return `${String(lottery.revealCount)} of ${String(totalEntries)} picks are set. Resume the lottery to finish the order.`;
    }
    if (stage === 'prospects') {
      return `The full first round of the ${String(draftYear)} big board before the picks begin.`;
    }
    if (draftBoard === null) {
      return draftLoading ? 'Loading the draft board.' : 'Draft board data is not available yet.';
    }
    if (draftBoard.completed) {
      return `${String(draftBoard.draftYear)} class is complete. Advance to the offseason when ready.`;
    }
    if (draftBoard.onClock) {
      return `Pick #${String(draftBoard.currentPickNumber)} · Round ${String(currentRound ?? 1)} · ${userTeam.displayName}`;
    }
    if (draftBoard.nextUserPickNumber !== null) {
      return `Pick #${String(draftBoard.currentPickNumber ?? '—')} is up next. Sim ahead to your pick at #${String(draftBoard.nextUserPickNumber)}.`;
    }
    return `Pick #${String(draftBoard.currentPickNumber ?? '—')} · Draft in progress.`;
  });

  const stageSteps = $derived.by(() => {
    const ready = lotteryComplete;
    const draftInProgress =
      draftBoard !== null && !draftBoard.completed && draftBoard.picks.length > 0;
    const reachedDraft = visitedDraft || stage === 'draft' || draftBoardHasStarted(draftBoard);
    return UNIVERSE_DRAFT_STAGES.map((id) => {
      let meta: string;
      if (id === 'lottery') {
        if (drawingPick !== null) meta = `Opening Pick #${String(drawingPick)}`;
        else if (lotteryComplete) meta = 'Order locked';
        else if (autoRunning && lottery !== null) {
          meta = `Auto-draw · ${String(lottery.revealCount)}/${String(lottery.totalEntries)}`;
        } else if (lottery !== null && lottery.revealCount > 0) {
          meta = `${String(lottery.revealCount)} of ${String(lottery.totalEntries)} revealed`;
        } else meta = `${String(totalEntries)} envelopes sealed`;
      } else if (id === 'prospects') {
        if (!ready) meta = 'After the lottery';
        else if (draftBoard !== null) {
          meta = `${String(Math.min(30, draftBoard.entries.length))} first-rounders`;
        } else meta = 'First-round board';
      } else if (!ready) {
        meta = 'After the lottery';
      } else if (draftBoard === null) {
        meta = draftLoading ? 'Loading board' : 'Board';
      } else if (draftBoard.completed) {
        meta = 'Draft complete';
      } else if (draftInProgress) {
        meta = `Pick #${String(draftBoard.currentPickNumber ?? '—')} on the clock`;
      } else {
        meta = 'Board unlocked';
      }
      return {
        id,
        label: id === 'lottery' ? 'Lottery' : id === 'prospects' ? 'First round' : 'Draft',
        meta,
        unlocked: universeDraftStageUnlocked(id, lottery),
        done:
          id === 'lottery'
            ? lotteryComplete
            : id === 'prospects'
              ? ready && reachedDraft
              : draftBoard?.completed === true,
        current: stage === id,
      };
    });
  });

  function prefersReducedMotion(): boolean {
    return (
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function clearLotteryTimers(): void {
    if (revealTimer !== null) {
      clearTimeout(revealTimer);
      revealTimer = null;
    }
    if (autoTimer !== null) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
  }

  function stopLotteryChoreography(): void {
    clearLotteryTimers();
    orchestrating = false;
    suspenseDone = false;
    pendingLottery = null;
    drawingPick = null;
  }

  function lotteryCounts(): { readonly count: number; readonly total: number } | null {
    const draft = run.draft;
    if (draft !== null) {
      return { count: draft.lotteryRevealCount, total: draft.lottery.reveal.length };
    }
    const view = liveLottery;
    return view === null ? null : { count: view.revealCount, total: view.totalEntries };
  }

  function maybeOpenLotteryResults(view: UniverseLotteryRevealView): void {
    if (!view.fullyRevealed || !lotteryAwaitingFinish) return;
    lotteryAwaitingFinish = false;
    resultsOpen = true;
  }

  function openLotteryResults(): void {
    const current = displayedLottery ?? liveLottery;
    if (current?.fullyRevealed === true) resultsOpen = true;
  }

  function continueFromLotteryResults(): void {
    resultsOpen = false;
    openProspects();
  }

  function finishSingleRevealIfReady(): void {
    if (!orchestrating || drawingPick === null || !suspenseDone || pendingLottery === null) {
      return;
    }
    if (pendingLottery.revealCount < drawingPick) return;
    const next = pendingLottery;
    pendingLottery = null;
    orchestrating = false;
    suspenseDone = false;
    drawingPick = null;
    revealMode = 'single';
    displayedLottery = next;
    maybeOpenLotteryResults(next);
    if (!autoRunning || destroyed) return;
    if (next.fullyRevealed) {
      autoRunning = false;
      return;
    }
    scheduleNextAutoReveal(next.revealCount);
  }

  function scheduleNextAutoReveal(revealedPick: number): void {
    if (autoTimer !== null) clearTimeout(autoTimer);
    const hold = lotteryRevealHoldMs(revealedPick, false);
    autoTimer = setTimeout(() => {
      autoTimer = null;
      if (!autoRunning || destroyed) return;
      beginNextReveal(true);
    }, hold);
  }

  function beginNextReveal(auto: boolean): void {
    if (destroyed || skipPending || orchestrating || drawingPick !== null) return;
    if (auto !== autoRunning) return;
    if (controller.busy) {
      if (!auto) return;
      if (autoTimer !== null) clearTimeout(autoTimer);
      autoTimer = setTimeout(() => {
        autoTimer = null;
        if (autoRunning && !destroyed) beginNextReveal(true);
      }, 160);
      return;
    }
    const counts = lotteryCounts();
    if (counts === null) return;
    if (counts.count >= counts.total) {
      if (auto) autoRunning = false;
      return;
    }
    const current = liveLottery;
    if (displayedLottery === null && current !== null) displayedLottery = current;
    const target = counts.count + 1;
    revealBaseline = counts.count;
    suspenseDone = false;
    pendingLottery = null;
    orchestrating = true;
    drawingPick = target;
    if (revealTimer !== null) clearTimeout(revealTimer);
    revealTimer = setTimeout(
      () => {
        revealTimer = null;
        suspenseDone = true;
        finishSingleRevealIfReady();
      },
      lotteryDrawDurationMs(target, false),
    );
    void controller
      .dispatch(
        { type: 'reveal-hot-seat-lottery', entries: 1 },
        {
          busyLabel:
            target === 1
              ? 'Opening the No. 1 envelope…'
              : `Opening the Pick #${String(target)} envelope…`,
        },
      )
      .then((ok) => {
        if (destroyed || ok) return;
        stopLotteryChoreography();
        if (auto) autoRunning = false;
      });
  }

  function startLottery(): void {
    if (autoRunning || drawingPick !== null || skipPending || controller.busy) return;
    const current = liveLottery;
    if (current === null || current.fullyRevealed) return;
    chosenStage = 'lottery';
    if (prefersReducedMotion()) {
      skipLotteryToResults();
      return;
    }
    autoRunning = true;
    beginNextReveal(true);
  }

  function revealOnePick(): void {
    if (autoRunning || drawingPick !== null || skipPending || controller.busy) return;
    const current = liveLottery;
    if (current === null || current.fullyRevealed) return;
    chosenStage = 'lottery';
    autoRunning = false;
    beginNextReveal(false);
  }

  async function tryRunPendingSkip(): Promise<void> {
    if (!pendingSkip || destroyed || controller.busy || skipDispatchInFlight) return;
    skipDispatchInFlight = true;
    try {
      await controller.ensureLottery();
      if (destroyed || !pendingSkip) return;
      if (controller.busy) return;
      const current = controller.lotteryView ?? retainedLottery;
      const counts =
        current === null
          ? lotteryCounts()
          : { count: current.revealCount, total: current.totalEntries };
      if (counts === null) return;
      if (counts.count >= counts.total) {
        pendingSkip = false;
        skipPending = false;
        return;
      }
      pendingSkip = false;
      const entries = Math.max(1, counts.total - counts.count);
      const ok = await controller.dispatch(
        { type: 'reveal-hot-seat-lottery', entries },
        { busyLabel: 'Skipping to the final order…' },
      );
      if (destroyed) return;
      skipPending = false;
      if (!ok) {
        // Keep the current board visible; the error notice explains the retry.
      }
    } finally {
      skipDispatchInFlight = false;
    }
  }

  function pauseLottery(): void {
    if (!autoRunning) return;
    autoRunning = false;
    if (autoTimer !== null) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
  }

  function revealToPick(targetPick: number): void {
    if (skipPending) return;
    const current = liveLottery;
    if (current === null || current.fullyRevealed) return;
    if (drawingPick !== null || controller.busy) {
      pauseLottery();
      return;
    }
    const entries = targetPick - current.revealCount;
    if (entries <= 0) return;
    chosenStage = 'lottery';
    pauseLottery();
    void controller.dispatch(
      { type: 'reveal-hot-seat-lottery', entries },
      { busyLabel: `Revealing through pick #${String(targetPick)}…` },
    );
  }

  function skipLotteryToResults(): void {
    if (skipPending) return;
    const current = liveLottery;
    if (current === null || current.fullyRevealed) return;
    chosenStage = 'lottery';
    autoRunning = false;
    skipPending = true;
    pendingSkip = true;
    clearLotteryTimers();
    orchestrating = false;
    suspenseDone = false;
    pendingLottery = null;
    drawingPick = null;
    void tryRunPendingSkip();
  }

  function selectStage(next: UniverseDraftStage): void {
    if (drawingPick !== null || (autoRunning && next !== 'lottery')) return;
    if (!universeDraftStageUnlocked(next, lottery)) return;
    if (next === 'draft') {
      visitedDraft = true;
      if (stage !== 'draft') draftLandingView = 'board';
    }
    if (next === 'lottery' && lotteryComplete) revealMode = 'initial';
    chosenStage = next;
  }

  function openProspects(): void {
    if (!lotteryComplete) return;
    draftLandingView = 'board';
    chosenStage = 'prospects';
  }

  function enterDraft(view: 'board' | 'trades'): void {
    if (!lotteryComplete) return;
    visitedDraft = true;
    draftLandingView = view;
    chosenStage = 'draft';
  }

  function simToNextPick(): void {
    const nextUserPick = draftBoard?.nextUserPickNumber ?? null;
    void controller.dispatch(
      { type: 'simulate-hot-seat-draft-picks' },
      {
        busyLabel:
          nextUserPick !== null ? `Simulating to pick #${nextUserPick}…` : 'Finishing the draft…',
      },
    );
  }

  // One path runs the remaining picks (and, once complete, opens the
  // offseason); only the busy label differs between the utility and primary.
  function runDraftToCompletion(busyLabel: string): void {
    void controller.dispatch({ type: 'run-hot-seat-draft' }, { busyLabel });
  }

  function retryDraftRoom(): void {
    void controller.ensureLottery(true);
    void controller.ensureDraftBoard(true);
  }
</script>

<Panel as="section" padding="none" class="hs-draft-room hs-glass hs-glass-rim">
  <header class="hs-draft-room-head">
    <div class="min-w-0">
      <p class="hs-draft-room-eyebrow m-0 hs-type-label font-bold uppercase">{eyebrow}</p>
      <h2 class="hs-draft-room-title text-[var(--hs-ink)] font-display font-extrabold uppercase">
        {title}
      </h2>
      <p class="hs-draft-room-sub text-[var(--hs-muted)] hs-type-ui">{subtitle}</p>
    </div>

    <div class="hs-draft-room-actions">
      {#if stage === 'draft'}
        {#if draftBoard !== null}
          {#snippet offseasonIcon()}
            <ArrowRight size={14} aria-hidden="true" />
          {/snippet}
          {#snippet simIcon()}
            <FastForward size={14} aria-hidden="true" />
          {/snippet}
          <DraftActionBar
            hint={draftBoard.onClock && !draftBoard.completed
              ? 'Your pick is made on the board below — select a prospect, then use its Draft button.'
              : null}
            primary={draftBoard.completed
              ? {
                  label: 'Start offseason',
                  icon: offseasonIcon,
                  disabled: controller.busy,
                  onclick: () => runDraftToCompletion('Opening the offseason…'),
                }
              : draftBoard.onClock
                ? null
                : {
                    label:
                      draftBoard.nextUserPickNumber !== null
                        ? `Sim to pick #${draftBoard.nextUserPickNumber}`
                        : 'Finish draft',
                    icon: simIcon,
                    disabled: controller.busy,
                    onclick: simToNextPick,
                  }}
          >
            {#snippet utilities()}
              {#if !draftBoard.completed}
                <Button
                  size="sm"
                  tone="ghost"
                  disabled={controller.busy}
                  onclick={() => runDraftToCompletion('Auto-completing the draft…')}
                >
                  Auto-draft rest
                </Button>
              {/if}
            {/snippet}
          </DraftActionBar>
        {:else}
          <span class="hs-draft-room-chip">
            <span class="hs-draft-room-chip-dot" aria-hidden="true"></span>
            Loading draft board…
          </span>
        {/if}
      {:else if stage === 'prospects'}
        <span class="hs-draft-room-chip">
          <Sparkles size={12} aria-hidden="true" />
          First round · <strong>{draftYear} class</strong>
        </span>
      {:else}
        <span class="hs-draft-room-chip">
          {#if drawingPick !== null}
            <span class="hs-draft-room-chip-dot" aria-hidden="true"></span>
            Opening Pick #{drawingPick}…
          {:else if autoRunning && lottery !== null}
            <span class="hs-draft-room-chip-dot" aria-hidden="true"></span>
            Auto-draw · {lottery.revealCount} / {lottery.totalEntries}
          {:else}
            <span class="hs-draft-room-chip-dot" aria-hidden="true"></span>
            {lottery !== null
              ? `${String(lottery.revealCount)} / ${String(lottery.totalEntries)} picks revealed`
              : '14 picks sealed'}
          {/if}
        </span>
      {/if}
    </div>
  </header>

  {#if draftError !== null && !retryableError && !initialLoading}
    <div class="hs-draft-room-alert">
      <Alert tone="warning" title="Draft room refresh failed">
        {draftError}
        {#snippet actions()}
          <Button size="sm" tone="secondary" onclick={retryDraftRoom}>Retry</Button>
        {/snippet}
      </Alert>
    </div>
  {/if}

  {#if initialLoading}
    <div class="hs-draft-room-state">
      <LoadingState variant="skeleton" lines={6} title="Loading draft room" />
    </div>
  {:else if retryableError}
    <div class="hs-draft-room-state">
      <Alert tone="danger" title="Draft room failed to load">
        {draftError}
        {#snippet actions()}
          <Button size="sm" tone="secondary" onclick={retryDraftRoom}>Retry</Button>
        {/snippet}
      </Alert>
    </div>
  {:else}
    <nav class="hs-draft-rundown" aria-label="Draft night stages">
      <ol class="hs-draft-rundown-list">
        {#each stageSteps as step, index (step.id)}
          <li class="hs-draft-rundown-item">
            <Button
              variant="surface"
              class="hs-draft-stage"
              data-current={step.current ? 'true' : undefined}
              data-done={step.done ? 'true' : undefined}
              data-locked={!step.unlocked ? 'true' : undefined}
              aria-current={step.current ? 'step' : undefined}
              disabled={!step.unlocked || drawingPick !== null}
              onclick={() => selectStage(step.id)}
            >
              <span
                class="hs-draft-stage-marker inline-grid flex-none place-items-center text-[var(--hs-muted)] font-display hs-type-body font-extrabold leading-none"
                aria-hidden="true"
              >
                {#if step.done}
                  <Check size={13} strokeWidth={3} />
                {:else if !step.unlocked}
                  <Lock size={12} />
                {:else}
                  {index + 1}
                {/if}
              </span>
              <span class="hs-draft-stage-copy">
                <strong>{step.label}</strong>
                <span class="hs-draft-stage-meta text-[var(--hs-muted)] hs-type-micro truncate"
                  >{step.meta}</span
                >
              </span>
            </Button>
          </li>
        {/each}
      </ol>
    </nav>

    <div class="hs-draft-room-body">
      {#key stage}
        <div class="hs-draft-page hs-enter min-w-0">
          {#if stage === 'lottery'}
            <FranchiseUniverseLotteryStage
              {lottery}
              {draftYear}
              {run}
              {teamById}
              {drawingPick}
              {revealMode}
              {autoRunning}
              skipping={skipPending}
              deck={lotteryDeck}
              onresults={openLotteryResults}
              oncontinue={openProspects}
            />
          {:else if stage === 'prospects'}
            {#if draftBoard !== null}
              <FranchiseUniverseDraftClassShowcase
                {run}
                {draftBoard}
                {draftYear}
                onback={() => selectStage('lottery')}
                oncontinue={() => enterDraft('board')}
                ontrade={() => enterDraft('trades')}
              />
            {:else if draftError !== null}
              <Alert tone="danger" title="Prospect class failed to load">
                {draftError}
                {#snippet actions()}
                  <Button size="sm" tone="secondary" onclick={retryDraftRoom}>Retry</Button>
                {/snippet}
              </Alert>
            {:else}
              <LoadingState
                variant="skeleton"
                lines={6}
                title="Loading the top prospects"
                message="Pulling the big board together."
              />
            {/if}
          {:else if draftBoard !== null}
            <FranchiseUniverseDraftBoard
              {run}
              {draftBoard}
              initialView={draftLandingView}
              onViewChange={(next) => (draftLandingView = next)}
            />
          {:else if draftError !== null}
            <Alert tone="danger" title="Draft board failed to load">
              {draftError}
              {#snippet actions()}
                <Button size="sm" tone="secondary" onclick={retryDraftRoom}>Retry</Button>
              {/snippet}
            </Alert>
          {:else}
            <LoadingState
              variant="skeleton"
              lines={6}
              title="Loading the draft board"
              message="Setting up the war room."
            />
          {/if}
        </div>
      {/key}
    </div>
  {/if}
</Panel>

<FranchiseUniverseLotteryResultsDialog
  open={resultsOpen}
  lottery={displayedLottery ?? liveLottery}
  {draftYear}
  {run}
  onOpenChange={(nextOpen) => {
    resultsOpen = nextOpen;
  }}
  oncontinue={continueFromLotteryResults}
/>

<style>
  :global(.hs-draft-room) {
    --draft-room-pad: 1.15rem 1.25rem;
    min-width: 0;
    overflow: hidden;
  }

  .hs-draft-room-head {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.85rem 1.1rem;
    padding: 1.1rem 1.25rem 1rem;
    border-bottom: 1px solid var(--hs-line-soft);
    background:
      radial-gradient(
        62% 160% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 18%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(180deg, rgb(18 22 30 / 0.5) 0%, transparent 100%);
  }

  .hs-draft-room-eyebrow {
    color: var(--hs-rim-text);
    letter-spacing: 0.05em;
    line-height: 1.2;
  }

  .hs-draft-room-title {
    margin: 0.22rem 0 0;
    font-size: clamp(2.1rem, 4.2vw, 3rem);
    letter-spacing: -0.015em;
    line-height: 0.9;
    text-wrap: balance;
  }

  .hs-draft-room-sub {
    margin: 0.42rem 0 0;
    max-width: 42rem;
    line-height: 1.45;
  }

  .hs-draft-room-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }

  .hs-draft-room-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.26rem 0.58rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.46);
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-weight: 600;
    line-height: 1.25;
    white-space: nowrap;
  }

  .hs-draft-room-chip strong {
    color: var(--hs-ink);
    font-weight: 700;
  }

  .hs-draft-room-chip-dot {
    width: 0.42rem;
    height: 0.42rem;
    border-radius: 999px;
    background: var(--hs-gold);
    box-shadow: 0 0 0 0 color-mix(in oklab, var(--hs-gold) 42%, transparent);
    animation: hs-draft-room-pulse 1.8s ease-out infinite;
  }

  /* Three-act rundown: Lottery → First round → Draft. */
  .hs-draft-rundown {
    padding: 0.62rem 1.25rem;
    border-bottom: 1px solid var(--hs-line-soft);
    background: rgb(7 9 13 / 0.36);
  }

  .hs-draft-rundown-list {
    display: flex;
    align-items: stretch;
    gap: 0.55rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-draft-rundown-item {
    position: relative;
    display: flex;
    flex: 1 1 0;
    min-width: 0;
  }

  .hs-draft-rundown-item:not(:last-child)::after {
    content: '';
    position: absolute;
    top: 50%;
    right: -0.55rem;
    width: 0.55rem;
    height: 1px;
    background: var(--hs-line-strong);
  }

  :global(.hs-draft-stage) {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    width: 100%;
    min-width: 0;
    padding: 0.4rem 0.58rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.38rem;
    background: rgb(8 10 15 / 0.46);
    color: var(--hs-muted);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 150ms ease,
      background-color 150ms ease,
      color 150ms ease;
  }

  :global(.hs-draft-stage:hover:not(:disabled)) {
    border-color: var(--hs-line-strong);
    background: rgb(243 241 235 / 0.045);
  }

  :global(.hs-draft-stage:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  :global(.hs-draft-stage[data-current='true']) {
    border-color: color-mix(in oklab, var(--hs-select) 56%, var(--hs-line));
    background:
      radial-gradient(
        90% 160% at 0% 0%,
        color-mix(in oklab, var(--hs-select) 14%, transparent) 0%,
        transparent 72%
      ),
      linear-gradient(180deg, rgb(17 20 27 / 0.96), rgb(8 10 14 / 0.96));
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.08);
    color: var(--hs-ink);
  }

  :global(.hs-draft-stage[data-done='true']:not([data-current='true'])) {
    border-color: color-mix(in oklab, var(--hs-good) 26%, var(--hs-line-soft));
  }

  :global(.hs-draft-stage[data-locked='true']) {
    border-style: dashed;
    opacity: 0.58;
    cursor: not-allowed;
  }

  .hs-draft-stage-marker {
    width: 1.65rem;
    height: 1.65rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.34rem;
    background: rgb(243 241 235 / 0.045);
  }

  :global(.hs-draft-stage[data-done='true']) .hs-draft-stage-marker {
    border-color: rgb(46 201 113 / 0.46);
    background: rgb(46 201 113 / 0.13);
    color: #86efac;
  }

  :global(.hs-draft-stage[data-current='true']) .hs-draft-stage-marker {
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }

  :global(.hs-draft-stage[data-current='true'][data-done='true']) .hs-draft-stage-marker {
    border-color: rgb(46 201 113 / 0.56);
    background: rgb(46 201 113 / 0.18);
    color: #86efac;
  }

  .hs-draft-stage-copy {
    display: grid;
    gap: 0.06rem;
    min-width: 0;
  }

  .hs-draft-stage-copy strong {
    color: inherit;
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.15;
  }

  .hs-draft-stage-meta {
    line-height: 1.25;
  }

  :global(.hs-draft-stage[data-current='true']) .hs-draft-stage-meta {
    color: color-mix(in oklab, var(--hs-ink) 76%, var(--hs-muted));
  }

  .hs-draft-room-body {
    display: grid;
    gap: 1rem;
    min-width: 0;
    padding: var(--draft-room-pad);
  }

  .hs-draft-room-alert {
    padding: 0.85rem 1.25rem 0;
  }

  .hs-draft-room-state {
    padding: 1.15rem 1.25rem 1.25rem;
  }

  @keyframes hs-draft-room-pulse {
    0% {
      box-shadow: 0 0 0 0 color-mix(in oklab, var(--hs-gold) 45%, transparent);
    }
    70% {
      box-shadow: 0 0 0 0.4rem color-mix(in oklab, var(--hs-gold) 0%, transparent);
    }
    100% {
      box-shadow: 0 0 0 0 color-mix(in oklab, var(--hs-gold) 0%, transparent);
    }
  }

  @media (max-width: 640px) {
    :global(.hs-draft-room) {
      --draft-room-pad: 0.9rem 0.85rem 1rem;
    }

    .hs-draft-room-head {
      padding: 0.95rem 0.9rem 0.9rem;
    }

    .hs-draft-rundown {
      padding: 0.55rem 0.85rem;
    }

    :global(.hs-draft-stage) {
      justify-content: center;
      padding: 0.38rem 0.4rem;
      gap: 0.38rem;
    }

    .hs-draft-stage-marker {
      width: 1.42rem;
      height: 1.42rem;
      font-size: 0.82rem;
    }

    .hs-draft-stage-copy strong {
      font-size: 0.72rem;
    }

    .hs-draft-stage-meta {
      display: none;
    }

    .hs-draft-room-alert,
    .hs-draft-room-state {
      padding: 0.85rem 0.85rem 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-draft-room-chip-dot {
      animation: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-draft-room-head {
      gap: 1.037rem 1.342rem;
      padding: 1.342rem 1.525rem 1.22rem;
    }
    .hs-draft-room-eyebrow {
      font-size: 0.889rem;
    }
    .hs-draft-room-sub {
      font-size: 1.0004rem;
    }
    .hs-draft-room-actions {
      gap: 0.549rem;
    }
    .hs-draft-room-chip {
      gap: 0.427rem;
      padding: 0.3172rem 0.7076rem;
      font-size: 0.889rem;
    }
    .hs-draft-rundown {
      padding: 0.756rem 1.525rem;
    }
    :global(.hs-draft-stage) {
      gap: 0.671rem;
      padding: 0.488rem 0.7076rem;
    }
    .hs-draft-stage-marker {
      width: 2.013rem;
      height: 2.013rem;
      font-size: 1.159rem;
    }
    .hs-draft-stage-copy strong {
      font-size: 0.9516rem;
    }
    .hs-draft-stage-meta {
      font-size: 0.7686rem;
    }
    .hs-draft-room-body {
      gap: 1.22rem;
    }
    .hs-draft-room-alert {
      padding: 1.037rem 1.525rem 0;
    }
    .hs-draft-room-state {
      padding: 1.403rem 1.525rem 1.525rem;
    }
  }
</style>
