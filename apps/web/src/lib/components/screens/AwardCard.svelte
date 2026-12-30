<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { Trophy } from '@lucide/svelte';

  let {
    title,
    subtitle = null,
    sealLabel,
    sealPending = false,
    sealIcon = true,
    animated = true,
    decided = false,
    userHighlight = false,
    index = 0,
    pendingCopy = null,
    children = null,
    class: className = '',
    ...rest
  }: {
    title: string;
    subtitle?: string | null;
    sealLabel: string;
    sealPending?: boolean;
    sealIcon?: boolean;
    animated?: boolean;
    decided?: boolean;
    userHighlight?: boolean;
    index?: number;
    pendingCopy?: string | null;
    children?: Snippet | null;
  } & Omit<HTMLAttributes<HTMLElement>, 'title' | 'children'> = $props();
</script>

<article
  {...rest}
  class={['bcast-award-card', className]}
  data-decided={decided ? 'true' : undefined}
  data-user={userHighlight ? 'true' : undefined}
  data-animated={animated ? 'true' : undefined}
  style={`--bcast-award-index: ${index}`}
>
  <div class="bcast-award-head">
    <div>
      <h3 class="bcast-award-title">{title}</h3>
      {#if subtitle !== null}
        <p class="bcast-award-subtitle">{subtitle}</p>
      {/if}
    </div>
    <span class="bcast-award-seal" data-pending={sealPending ? 'true' : undefined}>
      {#if sealIcon && !sealPending}<Trophy size={13} aria-hidden="true" />{/if}{sealLabel}
    </span>
  </div>
  {#if children !== null}
    {@render children()}
  {:else if pendingCopy !== null}
    <p class="bcast-award-pending">{pendingCopy}</p>
  {/if}
</article>

<style>
  .bcast-award-card {
    min-width: 0;
    padding: 0.9rem 0.95rem;
    border: 1px solid rgb(255 255 255 / 0.11);
    border-radius: 0.25rem;
    background: linear-gradient(160deg, #191b23 0%, #111218 80%);
  }

  .bcast-award-card[data-animated='true'] {
    animation: bcast-award-in 420ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)) both;
    animation-delay: calc(var(--bcast-award-index, 0) * 40ms);
  }

  @media (prefers-reduced-motion: reduce) {
    .bcast-award-card[data-animated='true'] {
      animation: none;
    }
  }

  @keyframes bcast-award-in {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .bcast-award-card[data-decided='true'] {
    border-color: color-mix(in oklab, #f5b82e 38%, rgb(255 255 255 / 0.11));
    background:
      radial-gradient(100% 100% at 100% 0%, rgb(245 184 46 / 0.09) 0%, transparent 52%),
      linear-gradient(160deg, #191b23 0%, #111218 80%);
  }

  .bcast-award-card[data-user='true'] {
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--rw-accent, #1968b8) 45%, transparent);
  }

  .bcast-award-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
    min-width: 0;
  }

  .bcast-award-title {
    margin: 0;
    color: #f8f9fb;
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 800;
    letter-spacing: 0.025em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .bcast-award-subtitle {
    margin: 0.22rem 0 0;
    color: #8c93a1;
    font-size: 0.71rem;
    line-height: 1.4;
  }

  .bcast-award-seal {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.25rem;
    padding: 0.2rem 0.45rem;
    border: 1px solid rgb(245 184 46 / 0.45);
    border-radius: 999px;
    background: rgb(245 184 46 / 0.08);
    color: #fde047;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .bcast-award-seal[data-pending='true'] {
    border-color: rgb(255 255 255 / 0.16);
    background: transparent;
    color: #7c8494;
  }

  .bcast-award-pending {
    margin: 0.75rem 0 0;
    color: #7c8494;
    font-size: 0.76rem;
    line-height: 1.5;
  }
</style>
