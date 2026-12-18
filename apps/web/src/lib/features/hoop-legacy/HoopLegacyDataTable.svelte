<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    caption,
    headers,
    variant = 'playoff',
    children,
  }: {
    readonly caption: string;
    readonly headers: readonly string[];
    readonly variant?: 'playoff' | 'season' | 'player';
    readonly children: Snippet;
  } = $props();
</script>

<table class={`hl-data-table hl-data-table--${variant}`}>
  <caption class="sr-only">{caption}</caption>
  <thead>
    <tr>
      {#each headers as header (header)}
        <th scope="col">{header}</th>
      {/each}
    </tr>
  </thead>
  <tbody>
    {@render children()}
  </tbody>
</table>

<style>
  .hl-data-table {
    width: 100%;
    border-collapse: collapse;
    font-family: var(--font-mono);
    font-size: var(--hl-dt-font, 0.72rem);
    white-space: var(--hl-dt-wrap, normal);
  }

  .hl-data-table :global(th),
  .hl-data-table :global(td) {
    padding: var(--hl-dt-pad-y, 0.26rem) var(--hl-dt-pad-x, 0.3rem);
    text-align: right;
  }

  .hl-data-table :global(thead th) {
    border-bottom: 1px solid var(--hl-line);
    color: var(--hl-muted);
    font-size: var(--hl-dt-head, 0.56rem);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-data-table :global(tbody td) {
    color: var(--hl-paper);
    font-weight: 700;
  }

  .hl-data-table--season {
    --hl-dt-wrap: nowrap;
  }

  .hl-data-table--season :global(tbody th),
  .hl-data-table--player :global(tbody th) {
    color: var(--hl-muted);
    font-family: var(--font-sans);
    font-size: var(--hl-dt-th, 0.7rem);
    font-weight: 600;
    text-align: left;
  }

  .hl-data-table--season :global(tbody tr + tr),
  .hl-data-table--player :global(tbody tr + tr) {
    border-top: 1px solid color-mix(in srgb, var(--hl-line) 65%, transparent);
  }

  .hl-data-table--season :global(tbody th small) {
    display: block;
    color: var(--hl-gold);
    font-size: 0.58rem;
  }

  .hl-data-table--season :global(tr[data-user='true'] td),
  .hl-data-table--season :global(tr[data-user='true'] th) {
    color: var(--hl-gold);
  }

  .hl-data-table--player {
    --hl-dt-font: 0.74rem;
    --hl-dt-pad-y: 0.28rem;
    --hl-dt-pad-x: 0.35rem;
    --hl-dt-head: 0.58rem;
    --hl-dt-th: 0.72rem;
    --hl-dt-wrap: nowrap;
  }
</style>
