<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    raised = true,
    year = '',
    eyebrow = 'World Champions',
    teamName = '',
    recordLine = null,
    logo = null,
    note = null,
    emptyTitle = '',
    emptyCopy = '',
    emptyIcon = null,
    class: className = '',
    ...rest
  }: {
    raised?: boolean;
    year?: string;
    eyebrow?: string;
    teamName?: string;
    recordLine?: string | null;
    logo?: Snippet | null;
    note?: Snippet | null;
    emptyTitle?: string;
    emptyCopy?: string;
    emptyIcon?: Snippet | null;
  } & Omit<HTMLAttributes<HTMLElement>, 'title' | 'children'> = $props();
</script>

{#if raised}
  <div {...rest} class={['bcast-banner', className]}>
    <div class="bcast-banner-ropes" aria-hidden="true"><span></span><span></span></div>
    <div class="bcast-banner-cloth">
      {#if logo !== null}{@render logo()}{/if}
      <span class="bcast-banner-year">{year}</span>
      <span class="bcast-banner-eyebrow">{eyebrow}</span>
      <strong class="bcast-banner-team">{teamName}</strong>
      <span class="bcast-banner-line"></span>
      {#if recordLine !== null}
        <span class="bcast-banner-record">{recordLine}</span>
      {/if}
    </div>
    {#if note !== null}
      {@render note()}
    {/if}
  </div>
{:else}
  <div {...rest} class={['bcast-no-banner', className]}>
    {#if emptyIcon !== null}
      {@render emptyIcon()}
    {/if}
    <div>
      <p class="bcast-no-banner-title">{emptyTitle}</p>
      <p class="bcast-no-banner-copy">{emptyCopy}</p>
    </div>
  </div>
{/if}

<style>
  .bcast-banner {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1rem 1.5rem;
    overflow: hidden;
    padding: 1.5rem 1.25rem 1.35rem;
    border: 1px solid color-mix(in oklab, #f5b82e 45%, rgb(255 255 255 / 0.11));
    border-radius: 0.3rem;
    background:
      radial-gradient(
        70% 120% at 20% 0%,
        color-mix(in oklab, var(--rw-accent, #1968b8) 34%, transparent) 0%,
        transparent 60%
      ),
      linear-gradient(140deg, #191b23 0%, #0d0e13 100%);
  }

  .bcast-banner-ropes {
    position: absolute;
    inset: 0 0 auto 0;
    display: flex;
    justify-content: space-around;
    height: 1rem;
    pointer-events: none;
  }

  .bcast-banner-ropes span {
    width: 1px;
    height: 100%;
    background: linear-gradient(#f5b82e, transparent);
    opacity: 0.45;
  }

  .bcast-banner-cloth {
    display: grid;
    flex: 1 1 17rem;
    justify-items: center;
    gap: 0.25rem;
    margin: 0.4rem auto 0;
    padding: 1rem 1.5rem 1.1rem;
    border: 1px solid color-mix(in oklab, #f5b82e 55%, #4e4228);
    border-radius: 0.2rem;
    background: linear-gradient(
      180deg,
      color-mix(in oklab, var(--rw-accent, #1968b8) 42%, #191b23) 0%,
      color-mix(in oklab, var(--rw-accent, #1968b8) 18%, #111218) 100%
    );
    box-shadow: 0 14px 28px -16px rgb(0 0 0 / 0.8);
    text-align: center;
    clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 92%, 0 100%);
  }

  .bcast-banner-year {
    color: #f8f9fb;
    font-family: var(--font-display);
    font-size: clamp(2.3rem, 5vw, 3.6rem);
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 0.9;
  }

  .bcast-banner-eyebrow {
    color: #fde047;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }

  .bcast-banner-team {
    color: #fff;
    font-family: var(--font-display);
    font-size: clamp(1.4rem, 3vw, 2.1rem);
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1;
    text-transform: uppercase;
  }

  .bcast-banner-line {
    width: 3rem;
    height: 2px;
    margin: 0.2rem 0 0.1rem;
    background: #f5b82e;
  }

  .bcast-banner-record {
    color: #d9e2ea;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
  }

  .bcast-no-banner {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
    padding: 0.95rem 1rem;
    border: 1px dashed rgb(255 255 255 / 0.2);
    border-radius: 0.26rem;
    background: #111218;
    color: #8c93a1;
  }

  .bcast-no-banner :global(svg) {
    flex: none;
    margin-top: 0.15rem;
    color: #6e7584;
  }

  .bcast-no-banner-title {
    margin: 0;
    color: #f1f3f7;
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1;
    text-transform: uppercase;
  }

  .bcast-no-banner-copy {
    margin: 0.3rem 0 0;
    color: #959ca9;
    font-size: 0.78rem;
    line-height: 1.5;
  }
</style>
