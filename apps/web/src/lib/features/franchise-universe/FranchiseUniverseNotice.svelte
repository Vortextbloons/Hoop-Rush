<script lang="ts">
  import { CheckCircle2, TriangleAlert, X } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import IconButton from '#lib/components/ui/IconButton.svelte';
  import type { UniverseNotice } from './universe-controller-storage.js';

  /**
   * The one notice renderer for Franchise Universe dispatch feedback.
   * Three levels: quiet successes render as a compact pill, actionable
   * feedback as a standard toast, and decision notices as a persistent
   * banner with an optional primary action (e.g. Review offers) plus
   * sim resume. The outer wrapper owns centering and bottom-chrome
   * clearance permanently — the entrance animation only moves the
   * inner element, so reduced-motion users (no animation) stay centered
   * and the toast never covers the measured bottom navigation.
   */
  let {
    notice,
    onDismiss = undefined,
    primaryActionLabel = undefined,
    onPrimaryAction = undefined,
    resumeLabel = undefined,
    onResumeSim = undefined,
    onHoldChange = undefined,
  }: {
    notice: UniverseNotice | null;
    onDismiss?: (() => void) | undefined;
    primaryActionLabel?: string | undefined;
    onPrimaryAction?: (() => void) | undefined;
    resumeLabel?: string | undefined;
    onResumeSim?: (() => void) | undefined;
    onHoldChange?: ((held: boolean) => void) | undefined;
  } = $props();

  const level = $derived(notice?.level ?? (notice?.tone === 'negative' ? 'action' : 'quiet'));
</script>

{#if notice !== null}
  <div
    class="hs-notice-wrap"
    data-level={level}
    onmouseenter={() => onHoldChange?.(true)}
    onmouseleave={() => onHoldChange?.(false)}
    onfocusin={() => onHoldChange?.(true)}
    onfocusout={() => onHoldChange?.(false)}
  >
    <div class="hs-notice-inner">
      {#if level === 'quiet'}
        <div class="hs-notice-pill" role="status">
          {#if notice.tone === 'negative'}
            <TriangleAlert size={14} aria-hidden="true" />
          {:else}
            <CheckCircle2 size={14} aria-hidden="true" />
          {/if}
          <span>{notice.text}</span>
          {#if onDismiss !== undefined}
            <IconButton label="Dismiss notification" size="sm" onclick={onDismiss}>
              <X size={12} aria-hidden="true" />
            </IconButton>
          {/if}
        </div>
      {:else}
        <Alert tone={notice.tone === 'negative' ? 'danger' : level === 'decision' ? 'warning' : 'success'}>
          {#snippet icon()}
            {#if notice.tone === 'negative'}
              <TriangleAlert size={16} aria-hidden="true" />
            {:else}
              <CheckCircle2 size={16} aria-hidden="true" />
            {/if}
          {/snippet}
          {notice.text}
          {#snippet actions()}
            {#if primaryActionLabel !== undefined && onPrimaryAction !== undefined}
              <Button size="sm" tone="primary" onclick={onPrimaryAction}>{primaryActionLabel}</Button>
            {/if}
            {#if resumeLabel !== undefined && onResumeSim !== undefined}
              <Button size="sm" tone="secondary" onclick={onResumeSim}>{resumeLabel}</Button>
            {/if}
            {#if onDismiss !== undefined}
              <IconButton label="Dismiss notification" size="md" onclick={onDismiss}>
                <X size={14} aria-hidden="true" />
              </IconButton>
            {/if}
          {/snippet}
        </Alert>
      {/if}
    </div>
  </div>
{/if}

<style>
  /* Permanent centering + clearance on the outer wrapper: transform is
     never animation-dependent, and bottom offset always includes the
     measured bottom chrome (mobile nav / dock) plus the safe area, at
     every width. The inner element carries the entrance motion. */
  .hs-notice-wrap {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    /* max() avoids double-counting the safe area (the measured chrome
       extent already includes it when a nav is tracked); the sticky
       term is the measured height of an active save/deal bar, so space
       is reserved only while one is actually on screen. */
    bottom: calc(max(var(--bottom-chrome-height, 0px), env(safe-area-inset-bottom, 0px)) + var(--sticky-control-height, 0px) + 0.75rem);
    z-index: var(--hs-z-toast, 70);
    width: min(30rem, calc(100vw - 1.5rem));
    max-height: 40dvh;
    overflow-y: auto;
  }
  .hs-notice-inner {
    animation: hs-notice-in 260ms ease-out both;
  }
  .hs-notice-pill {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    width: fit-content;
    max-width: 100%;
    margin-inline: auto;
    padding: 0.4rem 0.55rem 0.4rem 0.8rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface-2);
    box-shadow: var(--hs-shadow-panel);
    color: var(--hs-ink);
    font-size: 0.82rem;
    font-weight: 600;
    line-height: 1.3;
  }
  .hs-notice-wrap[data-level='decision'] {
    width: min(34rem, calc(100vw - 1.5rem));
  }
  @keyframes hs-notice-in {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-notice-inner {
      animation: none;
    }
  }
</style>
