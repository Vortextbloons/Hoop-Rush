<script lang="ts">
  import { onMount } from 'svelte';
  import { FastForward, Play, ShieldAlert, SkipForward, Trophy } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import SimulationProgress from '#lib/components/screens/SimulationProgress.svelte';
  import SimulationStatus from '#lib/components/screens/SimulationStatus.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import type {
    FullCourtAdvanceOptions,
    FullCourtHomeAction,
    FullCourtHomeControls,
    FullCourtSimulationNotice,
  } from './full-court-season-presenter.js';
  import { fullCourtHomeActionOptions } from './full-court-season-presenter.js';

  let {
    phase,
    controls,
    busy,
    simulating,
    simProgress,
    stopRequested,
    pendingForfeit,
    notice,
    onAdvance,
    onStartPlayoffs,
    onStopAfterGame,
    onDismissNotice,
    extraAction,
    ticker,
  }: {
    phase: 'regular' | 'playoff';
    controls: FullCourtHomeControls;
    busy: boolean;
    simulating: boolean;
    simProgress: { readonly completed: number; readonly total: number } | null;
    stopRequested: boolean;
    pendingForfeit: boolean;
    notice: FullCourtSimulationNotice | null;
    onAdvance: (count: number, acceptForfeit?: boolean, options?: FullCourtAdvanceOptions) => void;
    onStartPlayoffs: () => void;
    onStopAfterGame?: () => void;
    onDismissNotice?: () => void;
    extraAction?: Snippet;
    /** Rendered where the sim buttons were, so results stay on the clicked screen. */
    ticker?: Snippet;
  } = $props();

  const regular = $derived(phase === 'regular');

  const preferenceKey = 'hoop-rush:full-court:sim-choice';
  let preferredLabel = $state('');
  const selectedAction = $derived(
    controls.secondary.find((action) => action.label === preferredLabel) ?? controls.secondary[0],
  );

  onMount(() => {
    if (!regular) return;
    try {
      preferredLabel = localStorage.getItem(preferenceKey) ?? '';
    } catch {
      // Storage can be unavailable in private or embedded sessions.
    }
  });

  function selectSimulation(label: string): void {
    preferredLabel = label;
    try {
      localStorage.setItem(preferenceKey, label);
    } catch {
      // The choice remains available for the current view.
    }
  }

  function runAction(action: FullCourtHomeAction): void {
    if (busy || pendingForfeit) return;
    if (action.kind === 'start-playoffs') {
      onStartPlayoffs();
    } else if (action.count > 0) {
      onAdvance(action.count, false, fullCourtHomeActionOptions(action));
    }
  }
</script>

{#snippet primary()}
  {#if controls.primary !== null}
    {@const action = controls.primary}
    <Button
      tone="primary"
      class={regular ? 'flex-1 whitespace-nowrap sm:flex-initial' : ''}
      disabled={busy}
      onclick={() => runAction(action)}
    >
      {#if action.kind === 'start-playoffs'}
        <Trophy size={15} aria-hidden="true" />
      {:else}
        <Play size={15} aria-hidden="true" />
      {/if}
      {action.label}
    </Button>
  {:else if !regular}
    <span
      class="inline-flex min-h-11 items-center gap-2 font-mono text-[10px] font-bold text-muted-foreground uppercase"
    >
      <Trophy size={14} aria-hidden="true" />
      Bracket complete
    </span>
  {/if}
  {@render extraAction?.()}
{/snippet}

{#snippet secondary()}
  {#each controls.secondary as action (action.label)}
    <Button size="sm" tone="secondary" disabled={busy} onclick={() => runAction(action)}>
      {#if action.count >= 5}
        <FastForward size={13} aria-hidden="true" />
      {:else}
        <SkipForward size={13} aria-hidden="true" />
      {/if}
      {action.label}
    </Button>
  {/each}
{/snippet}

<div
  class={regular ? 'mt-4 border-t border-line-soft pt-4' : 'flex flex-wrap items-center gap-2'}
  aria-busy={regular ? busy : undefined}
>
  {#if simulating}
    {#if ticker}
      {@render ticker()}
    {/if}
    {#if simProgress !== null && simProgress.total > 0}
      <SimulationProgress class="mb-2" progress={simProgress} label="Simulating games" />
    {/if}
    <SimulationStatus
      class={regular ? '' : 'w-full'}
      stopping={stopRequested}
      onStop={onStopAfterGame}
    />
  {:else if regular && !pendingForfeit}
    <div
      class="fixed inset-x-0 bottom-0 z-20 grid gap-2 border-t border-line-soft bg-surface-1 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:static sm:flex sm:flex-wrap sm:items-center sm:border-0 sm:bg-transparent sm:p-0"
    >
      <div class="flex min-w-0 gap-2 [&>button]:min-h-11">
        {@render primary()}
      </div>
      {#if selectedAction !== undefined}
        <div class="flex min-w-0 items-center gap-2">
          <select
            aria-label="Games to simulate"
            class="min-h-11 min-w-0 flex-1 rounded-lg border border-line-soft bg-surface-2 px-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:flex-initial"
            value={selectedAction.label}
            disabled={busy}
            onchange={(event) => selectSimulation(event.currentTarget.value)}
          >
            {#each controls.secondary as action (action.label)}
              <option value={action.label}>{action.label}</option>
            {/each}
          </select>
          <Button
            class="min-h-11 shrink-0"
            tone="secondary"
            disabled={busy}
            onclick={() => runAction(selectedAction)}
          >
            Sim
          </Button>
        </div>
      {/if}
    </div>
  {:else if !regular}
    {@render primary()}
    {#if !pendingForfeit}
      {@render secondary()}
    {/if}
  {/if}
</div>

{#if controls.status}
  <p class="mt-2 text-[11px] text-muted-foreground" role="status">{controls.status}</p>
{/if}

{#if notice !== null && !busy && (regular || !pendingForfeit) && (!regular || notice.stop.kind !== 'review')}
  {#if notice.stop.kind === 'injury'}
    <Alert class="mt-3" tone={notice.tone} title={notice.title}>
      <p>{notice.message}</p>
      {#snippet actions()}
        <Button size="sm" tone="secondary" onclick={() => onDismissNotice?.()}>Dismiss</Button>
      {/snippet}
    </Alert>
  {:else}
    <p class="mt-2 text-xs font-medium text-muted-foreground" role="status">
      <span class="font-semibold text-foreground">{notice.title}</span> · {notice.message}
    </p>
  {/if}
{/if}

{#if pendingForfeit}
  <Alert class="mt-3" tone="warning" title="Confirm the forfeit">
    <p>
      {regular
        ? 'The next Full Court game is a forfeit. Confirm it to record the result and continue the season.'
        : 'The next playoff game is a forfeit. Confirm it to record the result and keep the bracket moving.'}
    </p>
    {#snippet actions()}
      <Button tone="primary" disabled={busy} onclick={() => onAdvance(1, true)}>
        <ShieldAlert size={15} aria-hidden="true" />
        {busy ? 'Recording…' : 'Confirm forfeit'}
      </Button>
    {/snippet}
  </Alert>
{/if}
