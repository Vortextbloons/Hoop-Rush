<script lang="ts">
  import Button from '../../components/ui/Button.svelte';
  import Alert from '../../components/ui/Alert.svelte';
  import type { ArcadeController } from './arcade-controller.svelte.ts';

  let { controller }: { controller: ArcadeController } = $props();
  const pre = $derived(controller.snapshot?.precompute);
  const pct = $derived(pre && pre.total > 0 ? Math.round((pre.completed / pre.total) * 100) : 0);
</script>

{#if pre && pre.status === 'running'}
  <div class="banner" role="status" aria-label="Precomputing the CPU season">
    <p>
      Precomputing the CPU season… {pre.completed} of {pre.total} games ({pct}%). You can keep drafting; locking picks this save right away
      and completes any remaining CPU results if needed.
    </p>
    <div class="track" role="progressbar" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100" aria-label="CPU precompute progress">
      <div class="fill" style="width: {pct}%"></div>
    </div>
    <Button tone="ghost" size="sm" onclick={() => controller.cancelPrecompute()}>Cancel precompute</Button>
  </div>
{:else if pre && pre.status === 'error'}
  <Alert tone="warning" title="CPU precompute failed">
    {pre.message ?? 'The background season failed to precompute.'} Locking will compute it inline, or retry now.
    <Button tone="secondary" size="sm" onclick={() => controller.attempt(() => controller.startPrecompute())}>Retry precompute</Button>
  </Alert>
{:else if pre && pre.status === 'cancelled'}
  <Alert tone="warning" title="CPU precompute cancelled">
    Locking will compute the CPU season inline, or restart it now.
    <Button tone="secondary" size="sm" onclick={() => controller.attempt(() => controller.startPrecompute())}>Restart precompute</Button>
  </Alert>
{/if}

<style>
  .banner {
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius);
    padding: 0.75rem 1rem;
    background: var(--color-surface-1);
    margin-bottom: 1rem;
  }
  .banner p {
    margin: 0 0 0.5rem;
  }
  .track {
    height: 0.4375rem;
    border-radius: 999px;
    background: var(--color-surface-3);
    overflow: hidden;
    margin-bottom: 0.5rem;
  }
  .fill {
    height: 100%;
    background: var(--mode-accent, var(--color-primary));
    transition: width 200ms ease;
  }
</style>
