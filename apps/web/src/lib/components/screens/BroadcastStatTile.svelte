<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    label,
    value = null,
    note = null,
    valueTone = 'default',
    children = null,
    class: className = '',
    ...rest
  }: {
    label: string;
    value?: string | number | null;
    note?: Snippet | null;
    valueTone?: 'default' | 'met' | 'open';
    children?: Snippet | null;
  } & Omit<HTMLAttributes<HTMLDivElement>, 'children'> = $props();
</script>

<div {...rest} class={['bcast-stat-tile', className]}>
  <span class="bcast-stat-label">{label}</span>
  <strong class="bcast-stat-value" data-tone={valueTone}>
    {#if children !== null}
      {@render children()}
    {:else}
      {value}
    {/if}
  </strong>
  {#if note !== null}
    <span class="bcast-stat-note">{@render note()}</span>
  {/if}
</div>

<style>
  .bcast-stat-tile {
    display: grid;
    gap: 0.25rem;
    align-content: start;
    min-width: 0;
    padding: 0.85rem 0.9rem;
    border: 1px solid rgb(255 255 255 / 0.11);
    border-radius: 0.25rem;
    background: #16171d;
  }

  .bcast-stat-label {
    color: #858c9b;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  .bcast-stat-value {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: #f8f9fb;
    font-family: var(--font-display);
    font-size: clamp(1.45rem, 3vw, 2rem);
    font-weight: 800;
    letter-spacing: 0.008em;
    line-height: 1;
    text-transform: uppercase;
  }

  .bcast-stat-value[data-tone='met'] {
    color: #4ade80;
  }

  .bcast-stat-value[data-tone='open'] {
    color: #e1a29d;
  }

  .bcast-stat-note {
    color: #8c93a1;
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .bcast-stat-note :global(.bcast-real) {
    color: #f5b82e;
  }

  .bcast-stat-note :global(.bcast-sim) {
    color: #f8f9fb;
  }

  .bcast-stat-note :global(.bcast-revisionist) {
    color: #fde047;
  }
</style>
