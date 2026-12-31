<script lang="ts">
  import type {
    HotSeatDraftBoardView,
    HotSeatLotteryRevealView,
    HotSeatState,
  } from '@hoop-rush/data-contracts';
  import { ArrowRight, FastForward, Sparkles } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HotSeatDraftBoard from './HotSeatDraftBoard.svelte';
  import HotSeatLotteryStage from './HotSeatLotteryStage.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import { userTeamOf } from './hot-seat-presentation.js';

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  // Keep the last rendered lottery / board alive while the worker answers a new
  // revision so reveals animate in place instead of unmounting behind a skeleton.
  let retainedLottery = $state.raw<HotSeatLotteryRevealView | null>(null);
  let retainedDraftBoard = $state.raw<HotSeatDraftBoardView | null>(null);
  let revealPending = $state<'one' | 'all' | null>(null);
  let revealBaseline = 0;

  $effect(() => {
    const next = controller.lotteryView;
    if (next !== null) retainedLottery = next;
  });

  $effect(() => {
    const next = controller.draftBoard;
    if (next !== null) retainedDraftBoard = next;
  });

  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const userTeam = $derived(userTeamOf(run));
  const lottery = $derived(controller.lotteryView ?? retainedLottery);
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
  const lotteryComplete = $derived(lottery?.fullyRevealed === true);
  const showDraftBoard = $derived(
    lotteryComplete && draftBoard !== null && draftBoard.lotteryFullyRevealed,
  );

  const currentRound = $derived.by(() => {
    if (draftBoard === null || draftBoard.currentPickNumber === null) return null;
    return (
      draftBoard.order.find((slot) => slot.pickNumber === draftBoard.currentPickNumber)?.round ??
      null
    );
  });

  const title = $derived.by(() => {
    if (!lotteryComplete) return 'Lottery night';
    if (draftBoard?.completed) return 'Draft complete';
    if (draftBoard?.onClock) return "You're on the clock";
    return 'Draft board';
  });

  const subtitle = $derived.by(() => {
    if (!lotteryComplete) {
      if (lottery === null) return 'The envelopes are sealed. Open Pick 1 to begin the lottery.';
      if (lottery.revealCount === 0) return 'Fourteen teams. Four top picks. Reveal the order.';
      return `Reveal Pick #${lottery.revealCount + 1} of ${lottery.totalEntries} to set the rest of the order.`;
    }
    if (draftBoard === null) return 'Prospect board loading.';
    if (draftBoard.completed) {
      return `${draftBoard.draftYear} class is complete. Advance to the offseason when ready.`;
    }
    if (draftBoard.onClock) {
      return `Pick #${draftBoard.currentPickNumber} · Round ${currentRound ?? 1} · ${userTeam.displayName}`;
    }
    if (draftBoard.nextUserPickNumber !== null) {
      return `Pick #${draftBoard.currentPickNumber ?? '—'} is up next. Sim ahead to your pick at #${draftBoard.nextUserPickNumber}.`;
    }
    return `Pick #${draftBoard.currentPickNumber ?? '—'} · Draft in progress.`;
  });

  $effect(() => {
    if (revealPending === null) return;
    const error = controller.queryErrors['lotteryView'] ?? null;
    const current = lottery;
    if (error !== null) {
      revealPending = null;
      return;
    }
    if (current !== null && current.revealCount > revealBaseline) {
      revealPending = null;
    }
  });

  function continueToDraftBoard(): void {
    void controller.ensureDraftBoard(true);
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document
      .getElementById('hs-draft-board')
      ?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  async function revealLottery(mode: 'one' | 'all'): Promise<void> {
    if (revealPending !== null || controller.busy) return;
    const current = lottery;
    const before = current?.revealCount ?? 0;
    const total = current?.totalEntries ?? 14;
    const entries = mode === 'all' ? Math.max(1, total - before) : 1;
    revealPending = mode;
    revealBaseline = before;
    const ok = await controller.dispatch(
      { type: 'reveal-hot-seat-lottery', entries },
      {
        busyLabel: mode === 'all' ? 'Revealing full lottery…' : 'Revealing lottery card…',
      },
    );
    if (!ok) {
      revealPending = null;
      return;
    }
    if (current !== null && current.revealCount > before) revealPending = null;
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

  function autoDraftRest(): void {
    void controller.dispatch(
      { type: 'run-hot-seat-draft' },
      { busyLabel: 'Auto-completing the draft…' },
    );
  }

  function startOffseason(): void {
    void controller.dispatch(
      { type: 'run-hot-seat-draft' },
      { busyLabel: 'Opening the offseason…' },
    );
  }
</script>

<Panel as="section" padding="none" class="hs-draft-room hs-glass hs-glass-rim">
  <header class="hs-draft-room-head">
    <div class="min-w-0">
      <p class="hs-draft-room-eyebrow">{draftYear} NBA Draft</p>
      <h2 class="hs-draft-room-title">{title}</h2>
      <p class="hs-draft-room-sub">{subtitle}</p>
    </div>

    <div class="hs-draft-room-actions">
      {#if showDraftBoard && draftBoard !== null}
        {#if draftBoard.completed}
          <span class="hs-draft-room-chip" data-tone="positive">Draft complete</span>
          <Button size="sm" tone="primary" disabled={controller.busy} onclick={startOffseason}>
            Start offseason <ArrowRight size={14} aria-hidden="true" />
          </Button>
        {:else}
          <span class="hs-draft-room-chip">
            <Sparkles size={12} aria-hidden="true" />
            Workouts: <strong>{draftBoard.workoutsRemaining} / 3</strong>
          </span>
          {#if !draftBoard.onClock}
            <Button size="sm" tone="primary" disabled={controller.busy} onclick={simToNextPick}>
              <FastForward size={14} aria-hidden="true" />
              {draftBoard.nextUserPickNumber !== null
                ? `Sim to pick #${draftBoard.nextUserPickNumber}`
                : 'Finish draft'}
            </Button>
          {/if}
          <Button size="sm" tone="ghost" disabled={controller.busy} onclick={autoDraftRest}>
            Auto-draft rest
          </Button>
        {/if}
      {:else}
        <span class="hs-draft-room-chip">
          <span class="hs-draft-room-chip-dot" aria-hidden="true"></span>
          {lottery !== null
            ? `${lottery.revealCount} / ${lottery.totalEntries} picks revealed`
            : '14 picks sealed'}
        </span>
      {/if}
    </div>
  </header>

  {#if draftError !== null && lottery !== null && draftBoard !== null}
    <div class="hs-draft-room-alert">
      <Alert tone="warning" title="Draft room refresh failed">
        {draftError}
        {#snippet actions()}
          <Button
            size="sm"
            tone="secondary"
            onclick={() => {
              void controller.ensureLottery(true);
              void controller.ensureDraftBoard(true);
            }}
          >
            Retry
          </Button>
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
          <Button
            size="sm"
            tone="secondary"
            onclick={() => {
              void controller.ensureLottery(true);
              void controller.ensureDraftBoard(true);
            }}
          >
            Retry
          </Button>
        {/snippet}
      </Alert>
    </div>
  {:else}
    <div class="hs-draft-room-body">
      <HotSeatLotteryStage
        {lottery}
        {draftYear}
        {run}
        {teamById}
        {revealPending}
        onreveal={revealLottery}
        oncontinue={continueToDraftBoard}
      />

      {#if showDraftBoard && draftBoard !== null}
        <div class="hs-draft-room-bridge hs-enter" aria-hidden="true">
          <span>Draft board unlocked</span>
        </div>
        <div id="hs-draft-board" class="hs-enter min-w-0">
          <HotSeatDraftBoard {run} {draftBoard} />
        </div>
      {/if}
    </div>
  {/if}
</Panel>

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
    margin: 0;
    color: var(--hs-rim-text);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .hs-draft-room-title {
    margin: 0.22rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(2.1rem, 4.2vw, 3rem);
    font-weight: 800;
    line-height: 0.9;
    letter-spacing: -0.015em;
    text-transform: uppercase;
    text-wrap: balance;
  }

  .hs-draft-room-sub {
    margin: 0.42rem 0 0;
    max-width: 42rem;
    color: var(--hs-muted);
    font-size: 0.82rem;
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

  .hs-draft-room-chip[data-tone='positive'] {
    border-color: color-mix(in oklab, var(--hs-good) 48%, transparent);
    background: color-mix(in oklab, var(--hs-good) 14%, transparent);
    color: #a4efc1;
  }

  .hs-draft-room-chip-dot {
    width: 0.42rem;
    height: 0.42rem;
    border-radius: 999px;
    background: var(--hs-gold);
    box-shadow: 0 0 0 0 color-mix(in oklab, var(--hs-gold) 42%, transparent);
    animation: hs-draft-room-pulse 1.8s ease-out infinite;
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

  .hs-draft-room-bridge {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.055em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-draft-room-bridge::before,
  .hs-draft-room-bridge::after {
    content: '';
    flex: 1 1 auto;
    height: 1px;
    background: linear-gradient(90deg, transparent 0%, var(--hs-line) 100%);
  }

  .hs-draft-room-bridge::after {
    background: linear-gradient(90deg, var(--hs-line) 0%, transparent 100%);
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
    .hs-draft-room-body {
      gap: 1.22rem;
    }
    .hs-draft-room-alert {
      padding: 1.037rem 1.525rem 0;
    }
    .hs-draft-room-state {
      padding: 1.403rem 1.525rem 1.525rem;
    }
    .hs-draft-room-bridge {
      gap: 0.793rem;
      font-size: 0.8636rem;
    }
  }
</style>
