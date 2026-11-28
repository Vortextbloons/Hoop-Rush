<script lang="ts">
  import { FastForward, Play, ShieldAlert, SkipForward, Trophy } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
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
  } = $props();

  const regular = $derived(phase === 'regular');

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
    <SimulationStatus
      class={regular ? '' : 'w-full'}
      label={regular ? 'Season simulation progress' : 'Postseason simulation progress'}
      progress={simProgress}
      stopping={stopRequested}
      onStop={onStopAfterGame}
    />
  {:else if regular}
    <div class="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:gap-3">
      <div class="flex shrink-0 flex-wrap items-center gap-2">
        {@render primary()}
      </div>
      {#if controls.secondary.length > 0}
        <div class="flex flex-wrap items-center gap-1.5">
          {@render secondary()}
        </div>
      {/if}
    </div>
  {:else}
    {@render primary()}
    {#if !pendingForfeit}
      {@render secondary()}
    {/if}
  {/if}
</div>

{#if controls.status}
  <p class="mt-2 text-[11px] text-muted-foreground" role="status">{controls.status}</p>
{/if}

{#if notice !== null && !busy && (regular || !pendingForfeit)}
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
