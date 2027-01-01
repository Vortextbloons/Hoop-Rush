<script lang="ts">
  import { CheckCircle2, TriangleAlert, X } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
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
  <div class="hs-notice-wrap">
    <Alert tone={notice.tone === 'negative' ? 'danger' : 'success'}>
      {#snippet icon()}
        {#if notice.tone === 'negative'}
          <TriangleAlert size={16} aria-hidden="true" />
        {:else}
          <CheckCircle2 size={16} aria-hidden="true" />
        {/if}
      {/snippet}
      {notice.text}
      {#snippet actions()}
        {#if onDismiss !== undefined}
          <IconButton label="Dismiss notification" size="md" onclick={onDismiss}>
            <X size={14} aria-hidden="true" />
          </IconButton>
        {/if}
      {/snippet}
    </Alert>
  </div>
{/if}

<style>
  /* Fixed toast: appearing/expiring never shifts panel content. The
     entrance keyframe carries the centering transform so the fill mode
     can't override it afterwards. Tone/icon styling is shared Alert's. */
  .hs-notice-wrap {
    position: fixed;
    left: 50%;
    bottom: max(1rem, env(safe-area-inset-bottom, 0px));
    z-index: var(--hs-z-toast, 70);
    width: min(30rem, calc(100vw - 1.5rem));
    max-height: 40dvh;
    overflow-y: auto;
    animation: hs-notice-in 260ms ease-out both;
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
    .hs-notice-wrap {
      /* Sit above the sticky offseason progress bar on narrow screens. */
      bottom: 5.75rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-notice-wrap {
      animation: none;
    }
  }
</style>
