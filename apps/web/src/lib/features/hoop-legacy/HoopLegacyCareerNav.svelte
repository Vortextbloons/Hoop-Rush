<script lang="ts">
  import type {
    HoopLegacyCareerDestination,
    HoopLegacyCareerNavItemView,
  } from './hoop-legacy-view.js';

  let {
    destination,
    items,
    onselect,
  }: {
    readonly destination: HoopLegacyCareerDestination;
    readonly items: readonly HoopLegacyCareerNavItemView[];
    readonly onselect: (destination: HoopLegacyCareerDestination) => void;
  } = $props();
</script>

<nav class="hl-dest-nav" aria-label="Career sections">
  {#each items as item (item.id)}
    <button
      type="button"
      class="hl-dest-nav-tab"
      aria-current={destination === item.id ? 'page' : undefined}
      onclick={() => onselect(item.id)}
    >
      <span class="hl-dest-nav-label">{item.label}</span>
      <span class="hl-dest-nav-note">{item.note}</span>
    </button>
  {/each}
</nav>

<style>
  .hl-dest-nav {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: 0.4rem;
    margin-top: 1.25rem;
    padding-bottom: 0.4rem;
    border-bottom: 1px solid var(--hl-line);
  }

  .hl-dest-nav-tab {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: baseline;
    gap: 0.1rem 0.6rem;
    min-width: 0;
    min-height: 2.75rem;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.6rem;
    color: var(--hl-muted);
    background: color-mix(in srgb, var(--hl-panel) 80%, var(--hl-navy));
    cursor: pointer;
    text-align: left;
    touch-action: manipulation;
    box-shadow: inset 0 -2px 0 transparent;
    transition:
      border-color 140ms ease,
      color 140ms ease,
      box-shadow 140ms ease;
  }

  .hl-dest-nav-tab:hover {
    border-color: var(--hl-line-strong);
    color: var(--hl-paper);
  }

  .hl-dest-nav-tab:focus-visible {
    outline: 2px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-dest-nav-tab[aria-current='page'] {
    border-color: var(--hl-gold);
    color: var(--hl-paper);
    background: color-mix(in srgb, var(--hl-gold) 10%, var(--hl-panel));
    box-shadow: inset 0 -3px 0 var(--hl-gold);
  }

  .hl-dest-nav-label {
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hl-dest-nav-note {
    min-width: 0;
    overflow: hidden;
    color: var(--hl-muted);
    font-size: 0.62rem;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /*
   * Narrow screens wrap the destinations into a two-column grid so every tab
   * stays visible at 320–390px without horizontal swiping. A third tab spans
   * the row, while a full postseason set lands as a compact 2x2.
   */
  @media (max-width: 560px) {
    .hl-dest-nav {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.5rem;
      padding-bottom: 0;
    }

    .hl-dest-nav-tab {
      grid-template-columns: minmax(0, 1fr);
      align-content: center;
      align-items: center;
      gap: 0.15rem;
      min-width: 0;
      min-height: 2.75rem;
      padding: 0.5rem 0.65rem;
    }

    .hl-dest-nav-tab:last-child:nth-child(odd) {
      grid-column: 1 / -1;
    }

    .hl-dest-nav-label {
      font-size: 0.88rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-dest-nav-tab {
      transition: none;
    }
  }
</style>
