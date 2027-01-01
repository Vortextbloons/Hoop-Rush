<script lang="ts">
  import { CheckCircle2, TriangleAlert, X } from '@lucide/svelte';
  import IconButton from '#lib/components/ui/IconButton.svelte';
  import type { UniverseNotice } from './universe-controller-storage.js';

  /**
   * The one notice renderer for Franchise Universe dispatch feedback.
   * Fixed bottom toast (never pushes panel content around); the
   * controller auto-expires it, dismiss is an early exit. Used by the
   * hub, the mode shell (report/entry), and Hot Seat entry so identical
   * feedback looks and behaves identically everywhere.
   */
  let { notice, onDismiss = undefined }: { notice: UniverseNotice | null; onDismiss?: (() => void) | undefined } = $props();
</script>

{#if notice !== null}
  <div role="status" class="hs-notice hs-type-ui" data-tone={notice.tone === 'negative' ? 'negative' : 'positive'}>
    {#if notice.tone === 'negative'}
      <TriangleAlert size={16} class="hs-notice-icon" aria-hidden="true" />
    {:else}
      <CheckCircle2 size={16} class="hs-notice-icon" aria-hidden="true" />
    {/if}
    <span class="hs-notice-text">{notice.text}</span>
    {#if onDismiss !== undefined}
      <IconButton label="Dismiss notification" size="md" onclick={onDismiss}>
        <X size={14} aria-hidden="true" />
      </IconButton>
    {/if}
  </div>
{/if}

<style>
  /* Fixed toast: appearing/expiring never shifts panel content. The
     entrance keyframe carries the centering transform so the fill mode
     can't override it afterwards. */
  .hs-notice {
    position: fixed;
    left: 50%;
    bottom: max(1rem, env(safe-area-inset-bottom, 0px));
    z-index: var(--hs-z-toast, 70);
    display: flex;
    align-items: center;
    gap: 0.55rem;
    width: min(30rem, calc(100vw - 1.5rem));
    max-height: 40dvh;
    overflow-y: auto;
    padding: 0.6rem 0.55rem 0.6rem 0.8rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 0.6rem;
    background: color-mix(in oklab, var(--hs-surface-2) 92%, #000 8%);
    color: var(--hs-ink);
    line-height: 1.35;
    box-shadow: 0 18px 44px -16px rgb(0 0 0 / 0.85);
    animation: hs-notice-in 260ms ease-out both;
  }
  .hs-notice[data-tone='negative'] {
    border-color: color-mix(in oklab, var(--hs-bad) 50%, transparent);
    background: color-mix(in oklab, #2a1416 88%, var(--hs-surface-2));
    color: var(--hs-bad-ink);
  }
  .hs-notice-icon {
    flex: none;
    color: var(--hs-good);
  }
  .hs-notice[data-tone='negative'] .hs-notice-icon {
    color: #f87171;
  }
  .hs-notice-text {
    flex: 1;
    min-width: 0;
  }
  @keyframes hs-notice-in {
    from {
      opacity: 0;
      transform: translate(-50%, 8px);
    }
    to {
      opacity: 1;
      transform: translate(-50%, 0);
    }
  }
  @media (max-width: 639px) {
    .hs-notice {
      /* Sit above the sticky offseason progress bar on narrow screens. */
      bottom: 5.75rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-notice {
      animation: none;
    }
  }
</style>
