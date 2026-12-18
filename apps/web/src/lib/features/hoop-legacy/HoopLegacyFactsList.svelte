<script lang="ts">
  let {
    items,
    variant,
  }: {
    readonly items: readonly { readonly label: string; readonly value: string }[];
    readonly variant: 'readout' | 'audition' | 'rail' | 'summary';
  } = $props();
</script>

<dl class={`hl-facts hl-facts--${variant}`}>
  {#each items as item (item.label)}
    <div>
      <dt>{item.label}</dt>
      <dd>{item.value}</dd>
    </div>
  {/each}
</dl>

<style>
  .hl-facts--readout,
  .hl-facts--audition {
    display: grid;
    gap: 0.45rem;
  }

  .hl-facts--readout {
    margin: 0;
  }

  .hl-facts--audition {
    margin: 0.9rem 0 0;
  }

  .hl-facts--readout div,
  .hl-facts--audition div {
    display: grid;
    gap: 0.1rem;
  }

  .hl-facts--rail {
    display: grid;
    gap: 0.5rem;
    margin: 0.85rem 0 0;
    padding-top: 0.7rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-facts--rail > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hl-facts--summary {
    display: grid;
    gap: 0.35rem;
    margin: 0.15rem 0 0;
  }

  .hl-facts--summary > div {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    padding-top: 0.35rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-facts--summary > div:first-child {
    padding-top: 0;
    border-top: 0;
  }

  .hl-facts dt {
    color: var(--hl-muted);
    text-transform: uppercase;
  }

  .hl-facts--readout dt,
  .hl-facts--audition dt,
  .hl-facts--rail dt {
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.08em;
  }

  .hl-facts--summary dt {
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.06em;
  }

  .hl-facts dd {
    margin: 0;
  }

  .hl-facts--readout dd,
  .hl-facts--audition dd {
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .hl-facts--rail dd {
    color: var(--hl-paper);
    font-size: 0.76rem;
    font-weight: 600;
    text-align: right;
  }

  .hl-facts--summary dd {
    color: var(--hl-paper);
    font-size: 0.78rem;
    font-weight: 600;
    text-align: right;
  }
</style>
