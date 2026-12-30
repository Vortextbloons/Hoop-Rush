<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let {
    won,
    vsLabel,
    opponentAbbreviation,
    gameTag = null,
    gameTagTone = 'gold',
    userPoints,
    opponentPoints,
    margin,
    recordLabel = null,
    logo = null,
    star = null,
    class: className = '',
    ...rest
  }: {
    won: boolean;
    vsLabel: string;
    opponentAbbreviation: string;
    gameTag?: string | null;
    gameTagTone?: 'gold' | 'muted';
    userPoints: number;
    opponentPoints: number;
    margin: string;
    recordLabel?: string | null;
    logo?: Snippet | null;
    star?: Snippet | null;
  } & Omit<HTMLAttributes<HTMLDivElement>, 'children'> = $props();
</script>

<div {...rest} class={['bcast-recap-row', className]} data-won={won ? 'true' : 'false'}>
  <span class="bcast-recap-wl" data-won={won ? 'true' : 'false'}>{won ? 'W' : 'L'}</span>

  <div class="bcast-recap-opp">
    {#if logo !== null}{@render logo()}{/if}
    <div class="bcast-recap-opp-copy">
      <span class="bcast-recap-vs">{vsLabel}</span>
      <strong>{opponentAbbreviation}</strong>
      {#if gameTag !== null}
        <em class="bcast-recap-game-tag" data-tone={gameTagTone}>{gameTag}</em>
      {/if}
    </div>
  </div>

  <div class="bcast-recap-score">
    <strong class:bcast-recap-dim={!won}>{userPoints}</strong>
    <span>–</span>
    <b class:bcast-recap-dim={won}>{opponentPoints}</b>
    <em class="bcast-recap-margin" data-won={won ? 'true' : 'false'}>{margin}</em>
  </div>

  <div class="bcast-recap-star">
    {#if star !== null}{@render star()}{/if}
  </div>

  {#if recordLabel !== null}
    <span class="bcast-recap-run-rec">{recordLabel}</span>
  {/if}
</div>

<style>
  .bcast-recap-row {
    display: grid;
    grid-template-columns:
      1.75rem minmax(7.8rem, 8.6rem) minmax(8.2rem, 9.2rem) minmax(0, 1fr)
      3.4rem;
    align-items: center;
    gap: 0.7rem;
    padding: 0.5rem 0.72rem;
    border-bottom: 1px solid rgb(255 255 255 / 0.07);
    border-left: 3px solid transparent;
    background: #161820;
  }

  .bcast-recap-row:nth-child(even) {
    background: #12141b;
  }

  .bcast-recap-row:last-child {
    border-bottom: 0;
  }

  .bcast-recap-row[data-won='true'] {
    border-left-color: #22c55e;
  }

  .bcast-recap-row[data-won='false'] {
    border-left-color: #dc2626;
  }

  @media (max-width: 640px) {
    .bcast-recap-row {
      grid-template-columns: 1.6rem minmax(0, 1fr) auto auto;
      gap: 0.45rem;
    }

    .bcast-recap-star {
      grid-column: 2 / -1;
      grid-row: 2;
      padding-top: 0.15rem;
    }

    .bcast-recap-star:empty {
      display: none;
    }

    .bcast-recap-run-rec {
      grid-column: 4;
      grid-row: 1;
    }
  }

  .bcast-recap-wl {
    display: grid;
    place-items: center;
    width: 1.55rem;
    height: 1.55rem;
    border-radius: 0.16rem;
    font-family: var(--font-display);
    font-size: 0.96rem;
    font-weight: 800;
  }

  .bcast-recap-wl[data-won='true'] {
    background: #16a34a;
    color: #ffffff;
  }

  .bcast-recap-wl[data-won='false'] {
    background: #b91c1c;
    color: #ffffff;
  }

  .bcast-recap-opp {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }

  .bcast-recap-opp-copy {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-width: 0;
    white-space: nowrap;
  }

  .bcast-recap-vs {
    color: #6e7584;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
  }

  .bcast-recap-opp-copy strong {
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.03em;
  }

  .bcast-recap-game-tag {
    padding: 0.08rem 0.28rem;
    border-radius: 0.12rem;
    background: rgb(245 184 46 / 0.18);
    color: #fde047;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-style: normal;
    font-weight: 800;
  }

  .bcast-recap-game-tag[data-tone='muted'] {
    background: rgb(255 255 255 / 0.08);
    color: #9ca3b0;
  }

  .bcast-recap-score {
    display: flex;
    align-items: baseline;
    gap: 0.18rem;
    font-family: var(--font-display);
    font-size: 1.22rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .bcast-recap-score span {
    color: #6e7584;
    font-size: 0.8em;
  }

  .bcast-recap-dim {
    color: #7c8494 !important;
  }

  .bcast-recap-margin {
    margin-left: 0.32rem;
    padding: 0.08rem 0.26rem;
    border-radius: 0.12rem;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-style: normal;
    font-weight: 800;
  }

  .bcast-recap-margin[data-won='true'] {
    background: rgb(34 197 94 / 0.16);
    color: #4ade80;
  }

  .bcast-recap-margin[data-won='false'] {
    background: rgb(239 68 68 / 0.16);
    color: #f87171;
  }

  .bcast-recap-star {
    display: flex;
    align-items: center;
    gap: 0.42rem;
    min-width: 0;
  }

  .bcast-recap-star :global(span) {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.15rem 0.42rem;
    min-width: 0;
    font-size: 0.72rem;
  }

  .bcast-recap-star :global(strong) {
    color: #f1f3f7;
    font-weight: 700;
  }

  .bcast-recap-star :global(em) {
    color: #8c93a5;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-style: normal;
  }

  .bcast-recap-run-rec {
    color: #9ca3b0;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
</style>
