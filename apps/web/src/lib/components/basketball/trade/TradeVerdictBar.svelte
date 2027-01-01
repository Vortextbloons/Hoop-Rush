<script lang="ts">
  import type { Snippet } from 'svelte';
  import { CheckCircle2, CircleAlert, Lock, RefreshCw, Scale, XCircle } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import type { TradeVerdictView } from './trade-view.ts';

  let {
    verdict,
    reasons = [],
    busy = false,
    pending = false,
    actionLabel = null,
    actionDisabled = false,
    actionTitle = undefined,
    onAction = undefined,
    children = undefined,
  }: {
    verdict: TradeVerdictView;
    reasons?: readonly string[];
    busy?: boolean;
    pending?: boolean;
    actionLabel?: string | null;
    actionDisabled?: boolean;
    actionTitle?: string | undefined;
    onAction?: (() => void) | undefined;
    children?: Snippet | undefined;
  } = $props();

  const spinning = $derived(pending && verdict.tone === 'pending');
</script>

{#if verdict.tone !== 'empty'}
  <div class="trade-verdict-bar" data-tone={verdict.tone}>
    <span class="trade-verdict-icon" aria-hidden="true">
      {#if verdict.tone === 'approved'}
        <CheckCircle2 size={21} strokeWidth={2.3} />
      {:else if verdict.tone === 'declined'}
        <XCircle size={21} strokeWidth={2.3} />
      {:else if verdict.tone === 'illegal' || verdict.tone === 'error'}
        <CircleAlert size={21} strokeWidth={2.3} />
      {:else if verdict.tone === 'locked'}
        <Lock size={20} strokeWidth={2.3} />
      {:else if verdict.tone === 'pending'}
        <span class={['trade-spin-wrap', { 'trade-spin-wrap-active': spinning }]}>
          <RefreshCw size={20} strokeWidth={2.3} />
        </span>
      {:else if verdict.tone === 'empty'}
        <Scale size={20} strokeWidth={2.2} />
      {:else}
        <CircleAlert size={20} strokeWidth={2.2} />
      {/if}
    </span>
    <div class="trade-verdict-copy" role="status" aria-live="polite">
      <strong>{verdict.label}</strong>
      <p>{verdict.detail}</p>
      {#if reasons.length > 0}
        <ul class="trade-verdict-reasons">
          {#each reasons as reason (reason)}
            <li>{reason}</li>
          {/each}
        </ul>
      {/if}
      {@render children?.()}
    </div>
    {#if actionLabel !== null && onAction !== undefined}
      <Button
        tone="primary"
        class="trade-verdict-action"
        data-ready={verdict.canExecute ? 'true' : 'false'}
        disabled={actionDisabled || busy || !verdict.canExecute}
        title={actionTitle}
        loading={busy}
        onclick={onAction}
      >
        {actionLabel}
      </Button>
    {/if}
  </div>
{/if}

<style>
  .trade-verdict-bar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--trade-line, var(--hs-line, rgb(243 241 235 / 0.11)));
    border-left-width: 3px;
    border-radius: var(--trade-radius, 0.3rem);
    background: rgb(243 241 235 / 0.03);
    color: var(--trade-muted, var(--hs-muted, #a8b0be));
    font-size: 0.74rem;
    line-height: 1.45;
  }
  .trade-verdict-bar[data-tone='approved'] {
    border-color: rgb(46 201 113 / 0.4);
    background: rgb(46 201 113 / 0.09);
  }
  .trade-verdict-bar[data-tone='error'],
  .trade-verdict-bar[data-tone='declined'] {
    border-color: rgb(239 77 77 / 0.4);
    background: rgb(239 77 77 / 0.09);
  }
  .trade-verdict-bar[data-tone='incomplete'],
  .trade-verdict-bar[data-tone='pending'] {
    border-color: color-mix(in oklab, var(--hs-warn, #f59e0b) 40%, var(--trade-line, #374151));
  }
  .trade-verdict-icon {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.06);
  }
  .trade-verdict-bar[data-tone='approved'] .trade-verdict-icon {
    background: rgb(46 201 113 / 0.18);
    color: #86efac;
  }
  .trade-verdict-bar[data-tone='error'] .trade-verdict-icon,
  .trade-verdict-bar[data-tone='declined'] .trade-verdict-icon {
    background: rgb(239 77 77 / 0.18);
    color: #fca5a5;
  }
  .trade-verdict-bar[data-tone='incomplete'] .trade-verdict-icon,
  .trade-verdict-bar[data-tone='pending'] .trade-verdict-icon {
    color: #fcd34d;
  }
  .trade-verdict-copy {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
    flex: 1;
  }
  .trade-verdict-copy strong {
    color: var(--trade-ink, var(--hs-ink, #f3f1eb));
    font-size: 0.74rem;
  }
  .trade-verdict-copy p {
    margin: 0;
    color: var(--trade-muted, var(--hs-muted, #a8b0be));
    font-size: 0.64rem;
    line-height: 1.35;
  }
  .trade-verdict-bar[data-tone='approved'] .trade-verdict-copy strong {
    color: #86efac;
  }
  .trade-verdict-bar[data-tone='error'] .trade-verdict-copy strong,
  .trade-verdict-bar[data-tone='declined'] .trade-verdict-copy strong {
    color: #fca5a5;
  }
  .trade-verdict-reasons {
    margin: 0.25rem 0 0;
    padding-left: 1.1rem;
    color: var(--trade-muted, var(--hs-muted, #a8b0be));
    font-size: 0.64rem;
  }
  :global(.trade-verdict-action) {
    flex: none;
  }
  :global(.hs-root .trade-verdict-action[data-tone='primary'][data-ready='true']) {
    box-shadow: 0 0 0 2px color-mix(in oklab, var(--hs-select, #ffda46) 25%, transparent);
  }
  :global(.hs-root .trade-verdict-action[data-tone='primary'][data-ready='true']:hover:not(:disabled)) {
    filter: brightness(1.06);
  }
  :global(.hs-root .trade-verdict-action[data-tone='primary']:focus-visible) {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }
  .trade-spin-wrap {
    display: inline-grid;
    place-items: center;
  }
  .trade-spin-wrap-active {
    animation: trade-verdict-spin 0.9s linear infinite;
  }
  @keyframes trade-verdict-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .trade-spin-wrap-active {
      animation: none;
    }
  }
  @media (max-width: 560px) {
    .trade-verdict-bar {
      flex-wrap: wrap;
    }
    :global(.trade-verdict-action) {
      width: 100%;
    }
  }
</style>
