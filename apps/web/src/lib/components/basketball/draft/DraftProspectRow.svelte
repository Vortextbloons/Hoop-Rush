<script lang="ts">
  import type { Snippet } from 'svelte';
  import Button from '../../ui/Button.svelte';

  let {
    title,
    titleClass = '',
    onclick = null,
    active = false,
    picked = false,
    disabled = false,
    'aria-label': ariaLabel = undefined,
    'aria-pressed': ariaPressed = undefined,
    style = undefined,
    leading = null,
    badges = null,
    meta = null,
    trailing = null,
    class: className = '',
  }: {
    title: string;
    titleClass?: string;
    /** When set the row is an interactive `Button variant="surface"`; otherwise a static row. */
    onclick?: (() => void) | null;
    active?: boolean;
    picked?: boolean;
    disabled?: boolean;
    'aria-label'?: string;
    'aria-pressed'?: boolean;
    style?: string;
    leading?: Snippet | null;
    badges?: Snippet | null;
    meta?: Snippet | null;
    trailing?: Snippet | null;
    class?: string;
  } = $props();
</script>

{#snippet body()}
  {#if leading !== null}
    <span class="ui-draft-prospect-leading">{@render leading()}</span>
  {/if}
  <span class="ui-draft-prospect-copy">
    <span class="ui-draft-prospect-title">
      <strong class={['ui-draft-prospect-name', titleClass]}>{title}</strong>
      {#if badges !== null}
        {@render badges()}
      {/if}
    </span>
    {#if meta !== null}
      <span class="ui-draft-prospect-meta">{@render meta()}</span>
    {/if}
  </span>
  {#if trailing !== null}
    <span class="ui-draft-prospect-trailing">{@render trailing()}</span>
  {/if}
{/snippet}

{#if onclick !== null}
  <Button
    variant="surface"
    class={['ui-draft-prospect-row', className]}
    data-active={active ? 'true' : undefined}
    data-picked={picked ? 'true' : undefined}
    {disabled}
    {style}
    aria-label={ariaLabel}
    aria-pressed={ariaPressed}
    {onclick}
  >
    {@render body()}
  </Button>
{:else}
  <div
    class={['ui-draft-prospect-row', className]}
    data-active={active ? 'true' : undefined}
    data-picked={picked ? 'true' : undefined}
    {style}
    aria-label={ariaLabel}
  >
    {@render body()}
  </div>
{/if}

<style>
  :global(.ui-draft-prospect-row) {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.7rem;
    padding: 0.55rem 0.75rem;
    border: 1px solid var(--hs-line-soft, var(--color-border));
    border-radius: 0.45rem;
    background: var(--hs-surface-1, var(--color-card));
    color: var(--hs-ink, var(--color-foreground));
    font: inherit;
    text-align: left;
    transition:
      border-color 150ms ease,
      background-color 150ms ease,
      box-shadow 150ms ease;
  }
  :global(button.ui-draft-prospect-row) {
    cursor: pointer;
  }
  :global(.ui-draft-prospect-row:hover:not(:disabled)) {
    border-color: var(--hs-line-strong, var(--color-border));
    background: var(--hs-surface-2, var(--color-surface-2));
  }
  :global(.ui-draft-prospect-row[data-active='true']),
  :global(.ui-draft-prospect-row[data-picked='true']) {
    border-color: var(--hs-select, var(--color-primary));
    background: color-mix(in oklab, var(--hs-select, var(--color-primary)) 9%, transparent);
    box-shadow: inset 3px 0 0 var(--hs-select, var(--color-primary));
  }
  :global(.ui-draft-prospect-row:disabled) {
    cursor: not-allowed;
    opacity: 0.45;
  }
  .ui-draft-prospect-leading {
    display: grid;
    flex: none;
    place-items: center;
  }
  .ui-draft-prospect-copy {
    display: grid;
    flex: 1;
    gap: 0.15rem;
    min-width: 0;
  }
  .ui-draft-prospect-title {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }
  .ui-draft-prospect-name {
    overflow: hidden;
    font-size: var(--ui-text-body, 1rem);
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ui-draft-prospect-meta {
    overflow: hidden;
    color: var(--hs-muted, var(--color-muted-foreground));
    font-family: var(--hs-font-mono, var(--font-mono));
    font-size: var(--ui-text-label, 0.8rem);
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ui-draft-prospect-trailing {
    display: flex;
    flex: none;
    align-items: center;
    gap: 0.35rem;
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.ui-draft-prospect-row) {
      transition: none;
    }
  }
</style>
