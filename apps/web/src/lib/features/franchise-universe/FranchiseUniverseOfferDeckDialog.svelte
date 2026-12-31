<script lang="ts" generics="T">
  import Button from '#lib/components/ui/Button.svelte';
  import type { Snippet } from 'svelte';
  import { Dialog } from 'bits-ui';
  import { ChevronLeft, ChevronRight } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import IconButton from '#lib/components/ui/IconButton.svelte';
  import { themeVarsForScenario } from './universe-presentation.js';

  let {
    open,
    onOpenChange,
    scenarioId,
    closeLabel,
    kicker,
    title,
    description,
    showBadge = false,
    viewState,
    items,
    itemKey,
    partnerLabel,
    dotsLabel,
    counterNote = null,
    cycleLocked = false,
    resetKey,
    card,
    after = null,
    loading = null,
    error = null,
    empty = null,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    scenarioId: string | null | undefined;
    closeLabel: string;
    kicker: string;
    title: string;
    description: string;
    showBadge?: boolean;
    viewState: 'loading' | 'error' | 'empty' | 'ready';
    items: readonly T[];
    itemKey: (item: T) => string;
    partnerLabel: (item: T) => string;
    dotsLabel: string;
    counterNote?: string | null;
    /** True while a confirm dialog sits on top — arrows must not cycle behind it. */
    cycleLocked?: boolean;
    /** Changing this token resets the deck to the first item. */
    resetKey: unknown;
    card: Snippet<[T]>;
    after?: Snippet | null;
    loading?: Snippet | null;
    error?: Snippet | null;
    empty?: Snippet | null;
  } = $props();

  let offerIndex = $state(0);
  let hasResetKey = false;
  let lastResetKey: unknown;
  $effect(() => {
    if (hasResetKey && resetKey === lastResetKey) return;
    hasResetKey = true;
    lastResetKey = resetKey;
    offerIndex = 0;
  });

  const currentIndex = $derived(items.length === 0 ? 0 : Math.min(offerIndex, items.length - 1));
  const currentItem = $derived(currentIndex >= 0 ? (items[currentIndex] ?? null) : null);

  function step(delta: number): void {
    if (cycleLocked || items.length < 2) return;
    offerIndex = Math.min(Math.max(currentIndex + delta, 0), items.length - 1);
  }

  $effect(() => {
    if (!open || cycleLocked) return;
    function onKeydown(event: KeyboardEvent): void {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'ArrowRight') step(1);
      else if (event.key === 'ArrowLeft') step(-1);
    }
    window.addEventListener('keydown', onKeydown);
    return () => window.removeEventListener('keydown', onKeydown);
  });
</script>

<DialogShell
  {open}
  {onOpenChange}
  size="fill"
  layout="center"
  maxWidth="min(56rem, calc(100vw - 1rem))"
  width="min(56rem, calc(100vw - 1rem))"
  {closeLabel}
  contentClass="hs-theme hs-dialog hs-offer-dialog"
  overlayClass="hs-dialog-overlay"
>
  {#snippet header()}
    <div class="offer-dialog-head">
      <div class="min-w-0">
        <p class="hs-kicker">{kicker}</p>
        <Dialog.Title
          ><span class="offer-dialog-title font-extrabold uppercase truncate">{title}</span
          ></Dialog.Title
        >
        <Dialog.Description class="sr-only">{description}</Dialog.Description>
      </div>
      {#if showBadge}
        <Badge tone="accent">Best value first</Badge>
      {/if}
    </div>
  {/snippet}

  <div
    class="offer-dialog-scope"
    data-scenario={scenarioId ?? undefined}
    style={themeVarsForScenario(scenarioId)}
  >
    {#if viewState === 'loading'}
      {@render loading?.()}
    {:else if viewState === 'error'}
      {@render error?.()}
    {:else if viewState === 'empty'}
      {@render empty?.()}
    {:else if currentItem !== null}
      <div class="offer-deck-card hs-enter-fast">
        {#key itemKey(currentItem)}
          {@render card(currentItem)}
        {/key}
      </div>

      {#if items.length > 1}
        <div class="offer-deck-controls">
          <IconButton
            label="Previous offer"
            disabled={currentIndex === 0 || cycleLocked}
            onclick={() => step(-1)}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </IconButton>
          <div class="offer-deck-dots" aria-label={dotsLabel}>
            {#each items as dotItem, dotIndex (itemKey(dotItem))}
              <Button
                variant="surface"
                class="offer-deck-dot"
                data-current={dotIndex === currentIndex ? 'true' : undefined}
                aria-current={dotIndex === currentIndex ? 'true' : undefined}
                aria-label={`Show offer ${dotIndex + 1} from ${partnerLabel(dotItem)}`}
                disabled={cycleLocked}
                onclick={() => (offerIndex = dotIndex)}
              ></Button>
            {/each}
          </div>
          <span
            class="offer-deck-counter flex-none hs-type-label font-bold tabular-nums whitespace-nowrap"
            aria-live="polite"
          >
            Offer {currentIndex + 1} of {items.length}{#if counterNote}{counterNote}{/if}
          </span>
          <IconButton
            label="Next offer"
            disabled={currentIndex >= items.length - 1 || cycleLocked}
            onclick={() => step(1)}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </IconButton>
        </div>
      {/if}

      {@render after?.()}
    {/if}
  </div>
</DialogShell>

<style>
  :global(.ui-dialog-center.hs-dialog.hs-offer-dialog) {
    --ui-dialog-pad-top: 1.05rem;
    --ui-dialog-pad-inline-start: 1.15rem;
    --ui-dialog-pad-inline-end: 1.15rem;
    --ui-dialog-pad-bottom: 1.2rem;
    max-height: 92dvh;
    overflow-x: hidden;
    overscroll-behavior: contain;
    border-color: color-mix(in oklab, var(--hs-rim, #007ac1) 38%, rgb(243 241 235 / 0.18));
    border-radius: 0.6rem;
    background:
      radial-gradient(
        60% 40% at 0% 0%,
        color-mix(in oklab, var(--hs-rim, #007ac1) 16%, transparent),
        transparent 70%
      ),
      #0b0f16;
    box-shadow:
      0 42px 110px -32px rgb(0 0 0 / 0.96),
      0 0 0 1px rgb(255 255 255 / 0.04);
  }

  .offer-dialog-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.45rem 0.9rem;
    min-width: 0;
    padding-right: 2.25rem;
  }

  .offer-dialog-title {
    display: block;
    margin: 0.1rem 0 0;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.45rem, 3vw, 1.9rem);
    letter-spacing: 0.01em;
    line-height: 0.95;
  }

  .offer-dialog-scope {
    min-width: 0;
    margin-top: 0.85rem;
  }

  .offer-deck-card {
    min-width: 0;
  }

  .offer-deck-controls {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    margin-top: 0.8rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.08));
  }

  .offer-deck-dots {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    min-width: 0;
  }

  :global(.offer-deck-dot) {
    flex: none;
    width: 0.55rem;
    height: 0.55rem;
    padding: 0;
    border: 1px solid rgb(255 218 70 / 0.45);
    border-radius: 999px;
    background: transparent;
    cursor: pointer;
  }

  :global(.offer-deck-dot:hover:not(:disabled)) {
    background: rgb(255 218 70 / 0.45);
  }

  :global(.offer-deck-dot[data-current='true']) {
    background: var(--trade-gold, #ffda46);
    box-shadow: 0 0 10px -2px rgb(255 218 70 / 0.8);
  }

  :global(.offer-deck-dot:focus-visible) {
    outline: 2px solid var(--trade-gold, #ffda46);
    outline-offset: 2px;
  }

  :global(.offer-deck-dot:disabled) {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .offer-deck-counter {
    color: var(--hs-muted, #a8b0be);
  }

  :global(.hs-offer-state) {
    display: grid;
    gap: 0.75rem;
  }

  :global(.hs-offer-state-copy) {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.88rem;
    line-height: 1.45;
  }

  :global(.hs-offer-state-copy strong) {
    color: var(--hs-ink, #f3f1eb);
  }

  :global(.hs-offer-state-actions) {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  :global(.hs-offer-passed-note) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    margin: 0.7rem 0 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.76rem;
  }

  :global(.hs-offer-undo) {
    padding: 0;
    border: 0;
    background: none;
    color: #ffec9e;
    font: inherit;
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  :global(.hs-offer-undo:hover) {
    color: var(--trade-gold, #ffda46);
  }

  @media (max-width: 639px) {
    :global(.ui-dialog-center.hs-dialog.hs-offer-dialog) {
      --ui-dialog-pad-top: 0.85rem;
      --ui-dialog-pad-inline-start: 0.8rem;
      --ui-dialog-pad-inline-end: 0.8rem;
      --ui-dialog-pad-bottom: 1rem;
      max-height: 94dvh;
      border-radius: 0.45rem;
    }

    .offer-dialog-title {
      white-space: normal;
    }
  }
</style>
