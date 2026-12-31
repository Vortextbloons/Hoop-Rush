<script lang="ts">
  import type { Snippet } from 'svelte';
  import SimActionCluster, { type SimPrimaryAction } from '../SimActionCluster.svelte';

  let {
    primary = null,
    reservePrimary = true,
    primaryPlaceholder = 'Make a pick',
    utilities = null,
    leading = null,
    hint = null,
    align = 'end',
    primaryWidth = undefined,
    class: className = '',
  }: {
    /** Fixed-slot primary action (confirm / sim / auto-finish), via the shared sim cluster. */
    primary?: SimPrimaryAction | null;
    /** Keep the primary slot sized (disabled placeholder) while `primary` is null. */
    reservePrimary?: boolean;
    primaryPlaceholder?: string;
    utilities?: Snippet | null;
    leading?: Snippet | null;
    /** Why the primary slot is empty/disabled; announce it with `aria-live`. */
    hint?: string | null;
    align?: 'start' | 'end';
    primaryWidth?: string;
    class?: string;
  } = $props();
</script>

<div
  class={['ui-draft-action-bar', className]}
  data-align={align}
  style={primaryWidth !== undefined ? `--sim-action-primary-width:${primaryWidth}` : undefined}
>
  <SimActionCluster {primary} {reservePrimary} {primaryPlaceholder} {utilities} {leading} />
  {#if hint !== null && hint !== ''}
    <p class="ui-draft-action-bar-hint" aria-live="polite">{hint}</p>
  {/if}
</div>

<style>
  .ui-draft-action-bar {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
  }
  .ui-draft-action-bar[data-align='start'] :global(.ui-sim-action-cluster) {
    justify-content: flex-start;
  }
  .ui-draft-action-bar-hint {
    margin: 0;
    color: var(--hs-muted, var(--color-muted-foreground));
    font-size: 0.75rem;
    line-height: 1.45;
  }
</style>
