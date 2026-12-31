<script module lang="ts">
  import type { Snippet } from 'svelte';
  import type { ButtonTone } from '../ui/types.ts';

  export interface SimPrimaryAction {
    readonly label: string;
    readonly onclick: () => void | Promise<void>;
    readonly icon?: Snippet;
    readonly tone?: ButtonTone;
    readonly disabled?: boolean;
    readonly loading?: boolean;
    readonly testId?: string;
    readonly ariaLabel?: string;
  }
</script>

<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import Button from '../ui/Button.svelte';

  let {
    primary = null,
    reservePrimary = false,
    primaryPlaceholder = 'Simulate',
    primaryDisabled = false,
    utilities = null,
    leading = null,
    class: className = '',
    ...rest
  }: {
    /** Structured primary action rendered in the fixed primary slot. */
    primary?: SimPrimaryAction | null;
    /** Reserve the primary slot (disabled placeholder) when `primary` is null. */
    reservePrimary?: boolean;
    primaryPlaceholder?: string;
    primaryDisabled?: boolean;
    /** Secondary/utility controls (speed, stop, mode actions) grouped before the primary slot. */
    utilities?: Snippet | null;
    leading?: Snippet | null;
  } & HTMLAttributes<HTMLDivElement> = $props();
</script>

<div {...rest} class={['ui-sim-action-cluster', className]}>
  {#if leading !== null}
    <div class="ui-sim-action-cluster-leading">{@render leading()}</div>
  {/if}
  {#if utilities !== null}
    <div class="ui-sim-action-cluster-utilities">{@render utilities()}</div>
  {/if}
  {#if primary !== null}
    <div
      class="ui-sim-action-cluster-primary"
      data-state={primaryDisabled || primary.disabled === true ? 'disabled' : 'ready'}
    >
      <Button
        tone={primary.tone ?? 'primary'}
        size="sm"
        class="ui-sim-action-primary"
        loading={primary.loading ?? false}
        disabled={primaryDisabled || (primary.disabled ?? false)}
        data-testid={primary.testId ?? undefined}
        aria-label={primary.ariaLabel}
        onclick={() => void primary.onclick()}
      >
        {#if primary.icon !== undefined}
          {@render primary.icon()}
        {/if}
        {primary.label}
      </Button>
    </div>
  {:else if reservePrimary}
    <div class="ui-sim-action-cluster-primary" data-state="inapplicable" aria-hidden="true">
      <button
        type="button"
        class="ui-btn ui-sim-action-primary"
        data-tone="primary"
        data-size="sm"
        disabled
        tabindex="-1"
      >
        {primaryPlaceholder}
      </button>
    </div>
  {/if}
</div>

<style>
  .ui-sim-action-cluster {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.375rem;
    min-width: 0;
  }

  .ui-sim-action-cluster-leading,
  .ui-sim-action-cluster-utilities {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem;
    min-width: 0;
  }

  .ui-sim-action-cluster-primary {
    display: grid;
    flex: 0 0 auto;
    width: var(--sim-action-primary-width, 12.5rem);
    max-width: 100%;
    min-height: var(--sim-action-primary-height, 2.2rem);
  }

  .ui-sim-action-cluster-primary :global(.ui-btn) {
    width: 100%;
    min-height: var(--sim-action-primary-height, 2.2rem);
    white-space: nowrap;
  }

  .ui-sim-action-cluster :global(.ui-btn) {
    min-height: 2.2rem;
  }

  @media (max-width: 759px) {
    .ui-sim-action-cluster {
      justify-content: flex-start;
    }

    .ui-sim-action-cluster-primary {
      width: min(100%, var(--sim-action-primary-width, 12.5rem));
      min-height: 2.75rem;
    }

    .ui-sim-action-cluster :global(.ui-btn) {
      min-height: 2.75rem;
    }
  }
</style>
