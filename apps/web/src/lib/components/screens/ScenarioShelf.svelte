<script lang="ts" generics="Item">
  import { ChevronLeft, ChevronRight } from '@lucide/svelte';
  import type { Snippet } from 'svelte';

  let {
    items,
    selectedId,
    getId,
    onSelect,
    featured = null,
    featuredLabel = undefined,
    featuredGhost = undefined,
    featuredStyle = undefined,
    stripTitle,
    stripHint = '',
    stripLabel,
    headingId,
    itemStyle = null,
    card,
    children = null,
    class: className = '',
  }: {
    items: readonly Item[];
    selectedId: string | null;
    getId: (item: Item) => string;
    onSelect: (id: string) => void;
    featured?: Snippet<[Item]> | null;
    featuredLabel?: string;
    featuredGhost?: string;
    featuredStyle?: string;
    stripTitle: string;
    stripHint?: string;
    stripLabel: string;
    headingId: string;
    itemStyle?: ((item: Item) => string | undefined) | null;
    card: Snippet<[Item, boolean, number]>;
    children?: Snippet | null;
    class?: string;
  } = $props();

  const selectedIndex = $derived(
    Math.max(
      0,
      items.findIndex((item) => getId(item) === selectedId),
    ),
  );
  const featuredItem = $derived(items[selectedIndex] ?? null);

  let stripEl = $state<HTMLDivElement | null>(null);
  let firstScroll = true;
  $effect(() => {
    const id = selectedId;
    if (stripEl === null || id === null) return;
    if (firstScroll) {
      firstScroll = false;
      return;
    }
    const target = [...stripEl.querySelectorAll('[data-item-id]')].find(
      (entry) => entry.getAttribute('data-item-id') === id,
    );
    target?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  });

  function step(delta: -1 | 1): void {
    if (items.length === 0) return;
    const item = items[(selectedIndex + delta + items.length) % items.length];
    if (item) onSelect(getId(item));
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      step(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      step(-1);
    }
  }
</script>

<div class={['scenario-shelf', className]}>
  {#if featured !== null && featuredItem !== null}
    <section class="scenario-stage" style={featuredStyle} aria-label={featuredLabel}>
      <div class="scenario-stage-bg" aria-hidden="true">
        <span class="scenario-stage-mesh"></span>
        <span class="scenario-stage-glow"></span>
        {#if featuredGhost}
          <span class="scenario-stage-year-ghost">{featuredGhost}</span>
        {/if}
      </div>

      {@render featured(featuredItem)}

      <div class="scenario-stage-arrows">
        <button
          type="button"
          class="scenario-stage-arrow"
          tabindex="-1"
          aria-label="Previous era"
          onclick={() => step(-1)}
        >
          <ChevronLeft size={20} />
        </button>
        <button
          type="button"
          class="scenario-stage-arrow"
          tabindex="-1"
          aria-label="Next era"
          onclick={() => step(1)}
        >
          <ChevronRight size={20} />
        </button>
      </div>
    </section>
  {/if}

  <section aria-labelledby={headingId} class="scenario-strip-section">
    <div class="scenario-strip-head">
      <h2 id={headingId} class="scenario-strip-title">{stripTitle}</h2>
      {#if stripHint}
        <span class="scenario-strip-hint">{stripHint}</span>
      {/if}
    </div>

    <div
      class="scenario-strip"
      role="listbox"
      aria-label={stripLabel}
      tabindex="0"
      onkeydown={handleKeydown}
      bind:this={stripEl}
    >
      {#each items as item, index (getId(item))}
        {@const selected = getId(item) === selectedId}
        <button
          type="button"
          role="option"
          aria-selected={selected}
          class="scenario-card"
          data-selected={selected ? 'true' : undefined}
          data-item-id={getId(item)}
          style={itemStyle?.(item)}
          onclick={() => onSelect(getId(item))}
        >
          {@render card(item, selected, index)}
        </button>
      {/each}
    </div>
  </section>

  {@render children?.()}
</div>

<style>
  .scenario-shelf {
    display: grid;
    gap: var(--scenario-gap, 1.25rem);
  }

  /* Featured stage frame */
  .scenario-stage {
    position: relative;
    overflow: hidden;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-radius: 0.35rem;
    background: #10121c;
    box-shadow: 0 24px 60px -24px rgb(0 0 0 / 0.9);
  }

  .scenario-stage-bg {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
  }

  .scenario-stage-mesh {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(
        70% 110% at 78% 42%,
        color-mix(in oklab, var(--scenario-accent, var(--rw-accent, #d4f536)) 62%, transparent) 0%,
        color-mix(in oklab, var(--scenario-accent-2, var(--rw-accent-2, #f5b82e)) 28%, transparent)
          48%,
        transparent 80%
      ),
      linear-gradient(
        115deg,
        #0b0e1e 0%,
        #101630 42%,
        color-mix(in oklab, var(--scenario-accent, var(--rw-accent, #d4f536)) 28%, #0e1018) 100%
      );
  }

  .scenario-stage-glow {
    position: absolute;
    inset: -30% -10% auto auto;
    width: 65%;
    height: 160%;
    background: repeating-linear-gradient(
      -28deg,
      rgb(255 255 255 / 0.03) 0 18px,
      transparent 18px 46px
    );
    mask-image: radial-gradient(circle at 70% 50%, black 15%, transparent 72%);
    -webkit-mask-image: radial-gradient(circle at 70% 50%, black 15%, transparent 72%);
  }

  .scenario-stage-year-ghost {
    position: absolute;
    right: 2%;
    bottom: -0.22em;
    color: rgb(255 255 255 / 0.045);
    font-family: var(--font-display);
    font-size: clamp(8rem, 22vw, 17rem);
    font-weight: 800;
    line-height: 0.78;
    letter-spacing: -0.04em;
    user-select: none;
  }

  .scenario-stage-arrows {
    display: none;
  }

  @media (min-width: 860px) {
    /* Reserve edge gutters so the overlay arrows never cover stage copy or art. */
    .scenario-stage {
      padding-inline: 3.6rem;
    }

    .scenario-stage-arrows {
      position: absolute;
      inset: 50% 0.65rem auto 0.65rem;
      z-index: 3;
      display: flex;
      justify-content: space-between;
      transform: translateY(-50%);
      pointer-events: none;
    }
  }

  .scenario-stage-arrow {
    display: grid;
    place-items: center;
    width: 2.3rem;
    height: 2.3rem;
    border: 1px solid rgb(255 255 255 / 0.24);
    border-radius: 999px;
    background: rgb(11 13 18 / 0.65);
    color: #ffffff;
    cursor: pointer;
    pointer-events: auto;
    transition: background-color 140ms ease;
  }

  .scenario-stage-arrow:hover {
    background: #ffffff;
    color: #0b0d10;
  }

  /* Selector strip */
  .scenario-strip-section {
    display: grid;
    gap: 0.65rem;
  }

  .scenario-strip-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem 1rem;
  }

  .scenario-strip-title {
    margin: 0;
    color: var(--scenario-ink, var(--rw-ink, #f8f9fb));
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .scenario-strip-hint {
    color: var(--scenario-dim, var(--rw-dim, #6e7584));
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .scenario-strip {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(9.5rem, 1fr);
    gap: 0.6rem;
    overflow-x: auto;
    padding: 0.25rem 0.15rem 0.45rem;
    scroll-snap-type: x proximity;
    outline: none;
  }

  .scenario-strip:focus-visible {
    outline: 2px solid var(--scenario-lime, var(--rw-lime, #d4f536));
    outline-offset: 2px;
    border-radius: 0.25rem;
  }

  .scenario-card {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: 0;
    border: 2px solid rgb(255 255 255 / 0.12);
    border-radius: 0.22rem;
    background: #14151c;
    color: #9ca3b0;
    text-align: left;
    cursor: pointer;
    scroll-snap-align: start;
    filter: grayscale(0.92) brightness(0.72);
    transition:
      filter 180ms ease,
      border-color 180ms ease,
      transform 180ms ease;
  }

  .scenario-card:hover {
    filter: grayscale(0.25) brightness(0.95);
    border-color: rgb(255 255 255 / 0.45);
  }

  .scenario-card[data-selected='true'] {
    border: 3px solid #ffffff;
    color: #ffffff;
    filter: none;
    transform: translateY(-3px);
    box-shadow: 0 12px 24px -10px rgb(0 0 0 / 0.85);
  }
</style>
