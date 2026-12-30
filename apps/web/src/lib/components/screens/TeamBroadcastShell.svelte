<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    title,
    eyebrow = null,
    eyebrowBadge = null,
    subtitle = null,
    logo = null,
    meta = null,
    nav = null,
    status = null,
    footer = null,
    class: className = '',
    style = undefined,
    children = null,
    ...rest
  }: {
    title: string;
    eyebrow?: string | null;
    eyebrowBadge?: string | null;
    subtitle?: Snippet | null;
    logo?: Snippet | null;
    meta?: Snippet | null;
    nav?: Snippet | null;
    status?: Snippet | null;
    footer?: Snippet | null;
    children?: Snippet | null;
  } & Omit<HTMLAttributes<HTMLElement>, 'title' | 'children'> = $props();
</script>

<div {...rest} class={['tb-shell', className]} {style}>
  <header class="tb-header">
    <div class="tb-brand">
      {#if eyebrow !== null}
        <div class="tb-emblem">
          <em>{eyebrow}</em>
          {#if eyebrowBadge !== null}
            <span>{eyebrowBadge}</span>
          {/if}
        </div>
        <div class="tb-divider" aria-hidden="true"></div>
      {/if}
      {#if logo !== null}
        {@render logo()}
      {/if}
      <div class="tb-identity">
        <h1 class="tb-title">{title}</h1>
        {#if subtitle !== null}
          <p class="tb-sub">{@render subtitle()}</p>
        {/if}
      </div>
    </div>
    {#if meta !== null}
      <div class="tb-meta">{@render meta()}</div>
    {/if}
  </header>

  {#if nav !== null}
    <div class="tb-navstrip">
      {@render nav()}
      {#if status !== null}
        <div class="tb-status">{@render status()}</div>
      {/if}
    </div>
  {/if}

  {@render children?.()}

  {#if footer !== null}
    <footer class="tb-footer">{@render footer()}</footer>
  {/if}
</div>

<style>
  .tb-shell {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
    color: var(--bcast-ink, var(--rw-ink, var(--color-foreground)));
  }

  .tb-shell > :global(*) {
    min-width: 0;
  }

  /* Broadcast header */
  .tb-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1.25rem;
    padding: 0.65rem 0.9rem;
    border: 1px solid var(--rw-line, var(--color-border));
    border-radius: 0.3rem;
    background: linear-gradient(
      95deg,
      color-mix(
          in oklab,
          var(--bcast-accent, var(--rw-accent, var(--color-primary))) 22%,
          var(--bcast-bg-elev, #16171d)
        )
        0%,
      var(--bcast-bg-elev, #16171d) 42%,
      var(--bcast-bg-chrome, #101116) 100%
    );
  }

  .tb-brand {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    flex: 1 1 16rem;
  }

  .tb-emblem {
    display: none;
  }

  @media (min-width: 720px) {
    .tb-emblem {
      display: grid;
      justify-items: start;
      line-height: 0.85;
      flex: none;
    }

    .tb-divider {
      width: 1px;
      height: 2.35rem;
      background: var(--rw-line-strong, var(--color-border-strong));
      flex: none;
    }
  }

  .tb-emblem em {
    color: var(--bcast-bad, #ef4444);
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-style: italic;
    font-weight: 800;
  }

  .tb-emblem span {
    margin-top: 0.1rem;
    padding: 0.08rem 0.32rem;
    background: var(--bcast-home-bright, var(--rw-home-bright, #1968b8));
    color: var(--bcast-ink, #f8f9fb);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .tb-identity {
    min-width: 0;
  }

  .tb-title {
    margin: 0;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: clamp(1.35rem, 3vw, 2rem);
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 0.96;
    text-transform: uppercase;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .tb-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.15rem 0.35rem;
    margin: 0.18rem 0 0;
    color: var(--bcast-muted, var(--rw-muted, var(--color-muted-foreground)));
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .tb-sub :global(b) {
    color: var(--bcast-dim, var(--rw-dim, var(--color-muted-foreground)));
  }

  .tb-meta {
    display: flex;
    align-items: center;
    gap: 0.65rem;
  }

  /* Reusable KPI / exit composition for the `meta` snippet. */
  .tb-shell :global(.tb-kpi) {
    display: grid;
    justify-items: end;
    padding-right: 0.65rem;
    border-right: 1px solid var(--rw-line, var(--color-border));
    line-height: 1;
  }

  .tb-shell :global(.tb-kpi > span) {
    color: var(--bcast-dim, var(--rw-dim, var(--color-muted-foreground)));
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .tb-shell :global(.tb-kpi > strong) {
    margin-top: 0.12rem;
    color: var(--bcast-ink, #f8f9fb);
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  @media (max-width: 560px) {
    .tb-shell :global(.tb-kpi--hide-narrow) {
      display: none;
    }
  }

  .tb-shell :global(.tb-exit) {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 2.2rem;
    padding: 0.35rem 0.68rem;
    border: 1px solid var(--rw-line-strong, var(--color-border-strong));
    border-radius: 0.2rem;
    background: var(--bcast-bg-panel, #1c1e26);
    color: var(--bcast-ink, #f8f9fb);
    font-family: var(--font-display);
    font-size: 0.84rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      background-color 140ms ease,
      color 140ms ease;
  }

  .tb-shell :global(.tb-exit:hover) {
    background: var(--bcast-ink, #f8f9fb);
    color: var(--bcast-signal-ink, #0b0d10);
  }

  .tb-shell :global(.tb-exit:focus-visible) {
    outline: 2px solid var(--bcast-signal, var(--rw-lime, var(--color-ring)));
    outline-offset: 2px;
  }

  /* Solid-white active tab strip (nav snippet) + status chip */
  .tb-navstrip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    min-width: 0;
    padding: 0.28rem 0.4rem 0;
    border: 1px solid var(--rw-line, var(--color-border));
    border-bottom: 2px solid var(--bcast-ink, #f8f9fb);
    border-radius: 0.25rem 0.25rem 0 0;
    background: var(--bcast-bg-chrome, var(--rw-bg-chrome, #101116));
  }

  .tb-navstrip :global(.ui-tabs) {
    flex: 1 1 0;
    min-width: 0;
  }

  .tb-status {
    display: none;
  }

  @media (min-width: 820px) {
    .tb-status {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: 0.35rem;
      padding: 0 0.55rem 0.35rem;
      color: var(--rw-muted, var(--color-muted-foreground));
      font-family: var(--font-mono);
      font-size: 0.6875rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      white-space: nowrap;
    }
  }

  .tb-footer {
    min-width: 0;
  }
</style>
