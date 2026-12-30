<script lang="ts">
  import { Check } from '@lucide/svelte';

  export interface StepItem {
    readonly id: string;
    readonly label: string;
    readonly state: 'complete' | 'current' | 'upcoming';
  }

  let {
    steps,
    ariaLabel = 'Progress',
    variant = 'horizontal',
    class: className = '',
  }: {
    steps: readonly StepItem[];
    ariaLabel?: string;
    variant?: 'horizontal' | 'chips';
    class?: string;
  } = $props();
</script>

<ol class={['ui-steps', className]} data-variant={variant} aria-label={ariaLabel}>
  {#each steps as step, index (step.id)}
    <li
      class="ui-step"
      data-state={step.state}
      aria-current={step.state === 'current' ? 'step' : undefined}
    >
      <span class="ui-step-dot" aria-hidden="true">
        {#if step.state === 'complete'}
          <Check size={12} />
        {:else}
          {index + 1}
        {/if}
      </span>
      <span class="ui-step-label">{step.label}</span>
    </li>
  {/each}
</ol>

<style>
  .ui-steps {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .ui-steps[data-variant='chips'] {
    gap: 0.45rem;
  }

  .ui-step {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 500;
  }

  .ui-steps[data-variant='chips'] .ui-step {
    padding: 0.3rem 0.65rem;
    border: 1px solid var(--color-line-soft);
    border-radius: 999px;
    background: var(--color-surface-1);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .ui-step-dot {
    display: grid;
    width: 1.375rem;
    height: 1.375rem;
    flex: none;
    place-items: center;
    border: 1px solid var(--color-line-strong);
    border-radius: 999px;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    transition:
      background-color var(--duration-fast, 150ms) var(--ease-standard, ease),
      border-color var(--duration-fast, 150ms) var(--ease-standard, ease),
      color var(--duration-fast, 150ms) var(--ease-standard, ease);
  }

  .ui-step[data-state='current'] {
    color: var(--color-foreground);
    font-weight: 700;
  }

  .ui-step[data-state='current'] .ui-step-dot {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: var(--color-primary-foreground);
  }

  .ui-steps[data-variant='chips'] .ui-step[data-state='current'] {
    border-color: var(--color-primary);
    background: color-mix(in oklab, var(--color-primary) 12%, var(--color-surface-1));
  }

  .ui-step[data-state='complete'] .ui-step-dot {
    border-color: var(--color-positive);
    color: var(--color-positive);
  }

  .ui-steps[data-variant='chips'] .ui-step[data-state='complete'] {
    border-color: color-mix(in oklab, var(--color-positive) 45%, transparent);
    color: var(--color-positive);
  }
</style>
