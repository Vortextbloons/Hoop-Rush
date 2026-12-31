<script lang="ts">
  import { ArrowLeftRight, Lock } from '@lucide/svelte';

  let {
    round = 1,
    draftYear = null,
    kind = 'pick',
    size = 'md',
    topText = null,
    bottomText = null,
    selected = false,
    frozen = false,
    accent = null,
    class: className = '',
  }: {
    round?: 1 | 2 | number | null;
    draftYear?: number | null;
    kind?: 'pick' | 'swap' | 'live-pick';
    size?: 'xs' | 'sm' | 'md' | 'lg';
    topText?: string | null;
    bottomText?: string | null;
    selected?: boolean;
    frozen?: boolean;
    accent?: string | null;
    class?: string;
  } = $props();

  const resolvedRound = $derived(round === 2 ? 2 : 1);
  const yearShort = $derived(
    draftYear !== null && Number.isFinite(draftYear)
      ? `'${String(Math.abs(Math.round(draftYear)) % 100).padStart(2, '0')}`
      : null,
  );
  const topLabel = $derived(
    topText ??
      (kind === 'swap'
        ? 'SWP'
        : kind === 'live-pick'
          ? 'LIVE'
          : resolvedRound === 2
            ? '2ND'
            : '1ST'),
  );
  const bottomLabel = $derived(bottomText ?? yearShort ?? (resolvedRound === 2 ? 'R2' : 'R1'));
  const styleVars = $derived(accent ? `--pick-accent:${accent};` : undefined);
</script>

<span
  class={['pick-icon', className]}
  data-kind={kind}
  data-round={resolvedRound}
  data-size={size}
  data-selected={selected ? 'true' : undefined}
  data-frozen={frozen ? 'true' : undefined}
  style={styleVars}
  aria-hidden="true"
>
  <span class="pick-icon-band">
    {#if kind === 'swap' && size !== 'xs'}
      <ArrowLeftRight size={size === 'lg' ? 11 : 8} strokeWidth={2.8} />
    {:else if frozen && size !== 'xs'}
      <Lock size={size === 'lg' ? 11 : 8} strokeWidth={2.8} />
    {/if}
    <span>{topLabel}</span>
  </span>
  <span class="pick-icon-main">{bottomLabel}</span>
</span>

<style>
  .pick-icon {
    --pick-tone: var(--trade-gold, #ffda46);
    --pick-bg-top: #2f2610;
    --pick-bg-bot: #14110a;
    --pick-band-bg: rgb(255 218 70 / 0.2);
    --pick-band-fg: #ffec9e;
    --pick-border: rgb(255 218 70 / 0.52);

    position: relative;
    display: inline-grid;
    flex: none;
    grid-template-rows: auto minmax(0, 1fr);
    align-items: stretch;
    justify-items: stretch;
    width: 2.2rem;
    height: 2.2rem;
    overflow: hidden;
    border: 1px solid var(--pick-border);
    border-radius: 0.42rem;
    background:
      radial-gradient(
        110% 80% at 50% 100%,
        color-mix(in oklab, var(--pick-accent, var(--pick-tone)) 30%, transparent),
        transparent 72%
      ),
      linear-gradient(180deg, var(--pick-bg-top) 0%, var(--pick-bg-bot) 100%);
    color: var(--pick-tone);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.14),
      0 6px 14px -10px rgb(0 0 0 / 0.92);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-variant-numeric: tabular-nums;
    line-height: 1;
    text-align: center;
    user-select: none;
  }

  /* Subtle ticket notch accents on left and right edges */
  .pick-icon::before,
  .pick-icon::after {
    content: '';
    position: absolute;
    top: 38%;
    width: 0.24rem;
    height: 0.24rem;
    border-radius: 999px;
    background: #0b0e14;
    border: 1px solid var(--pick-border);
    transform: translateY(-50%);
    pointer-events: none;
  }

  .pick-icon::before {
    left: -0.15rem;
  }

  .pick-icon::after {
    right: -0.15rem;
  }

  /* 2nd Round: crisp steel/slate so it never looks identical to a 1st-rounder */
  .pick-icon[data-round='2']:not([data-kind='swap']) {
    --pick-tone: #cbd5e1;
    --pick-bg-top: #1e2633;
    --pick-bg-bot: #0e131b;
    --pick-band-bg: rgb(148 163 184 / 0.22);
    --pick-band-fg: #e2e8f0;
    --pick-border: rgb(148 163 184 / 0.48);
  }

  /* Pick Swap: distinct cyan/teal accent */
  .pick-icon[data-kind='swap'] {
    --pick-tone: #67e8f9;
    --pick-bg-top: #112a33;
    --pick-bg-bot: #0a1419;
    --pick-band-bg: rgb(56 189 248 / 0.2);
    --pick-band-fg: #cffafe;
    --pick-border: rgb(56 189 248 / 0.5);
  }

  /* Frozen (2nd apron penalty) */
  .pick-icon[data-frozen='true'] {
    --pick-tone: #93c5fd;
    --pick-bg-top: #152236;
    --pick-bg-bot: #0b111c;
    --pick-band-bg: rgb(96 165 250 / 0.22);
    --pick-band-fg: #dbeafe;
    --pick-border: rgb(96 165 250 / 0.54);
  }

  /* Live draft-night pick */
  .pick-icon[data-kind='live-pick'] {
    --pick-tone: #ffda46;
    --pick-bg-top: #3a260c;
    --pick-bg-bot: #161008;
    --pick-band-bg: rgb(255 184 56 / 0.28);
    --pick-band-fg: #fff1b8;
    --pick-border: rgb(255 204 72 / 0.72);
  }

  /* Selected inside a bright gold row: flip to dark obsidian for crisp contrast */
  .pick-icon[data-selected='true'] {
    --pick-tone: #ffda46;
    --pick-bg-top: #1c180a;
    --pick-bg-bot: #0b0904;
    --pick-band-bg: rgb(255 218 70 / 0.24);
    --pick-band-fg: #ffec9e;
    --pick-border: rgb(17 14 4 / 0.72);
    box-shadow: inset 0 1px 0 rgb(255 218 70 / 0.16);
  }

  .pick-icon[data-selected='true']::before,
  .pick-icon[data-selected='true']::after {
    background: var(--trade-gold, #ffda46);
    border-color: rgb(17 14 4 / 0.55);
  }

  .pick-icon-band {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.12rem;
    padding: 0.14rem 0.1rem 0.1rem;
    border-bottom: 1px solid color-mix(in oklab, var(--pick-border) 62%, transparent);
    background: var(--pick-band-bg);
    color: var(--pick-band-fg);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .pick-icon-main {
    display: grid;
    place-items: center;
    font-size: 0.88rem;
    font-weight: 800;
    letter-spacing: -0.02em;
  }

  /* Sizes */
  .pick-icon[data-size='xs'] {
    width: auto;
    min-width: 1.45rem;
    height: 1.15rem;
    grid-template-rows: minmax(0, 1fr);
    border-radius: 0.25rem;
  }

  .pick-icon[data-size='xs']::before,
  .pick-icon[data-size='xs']::after {
    display: none;
  }

  .pick-icon[data-size='xs'] .pick-icon-band {
    display: none;
  }

  .pick-icon[data-size='xs'] .pick-icon-main {
    padding-inline: 0.24rem;
    font-size: 0.62rem;
    letter-spacing: 0.02em;
  }

  .pick-icon[data-size='sm'] {
    width: 1.9rem;
    height: 1.9rem;
    border-radius: 0.36rem;
  }

  .pick-icon[data-size='sm'] .pick-icon-band {
    padding: 0.1rem 0.06rem 0.08rem;
    font-size: 0.44rem;
  }

  .pick-icon[data-size='sm'] .pick-icon-main {
    font-size: 0.78rem;
  }

  .pick-icon[data-size='lg'] {
    width: 3.4rem;
    height: 3.4rem;
    border-radius: 0.55rem;
  }

  .pick-icon[data-size='lg']::before,
  .pick-icon[data-size='lg']::after {
    width: 0.34rem;
    height: 0.34rem;
    left: -0.2rem;
  }

  .pick-icon[data-size='lg']::after {
    left: auto;
    right: -0.2rem;
  }

  .pick-icon[data-size='lg'] .pick-icon-band {
    padding: 0.22rem 0.16rem 0.16rem;
    font-size: 0.68rem;
  }

  .pick-icon[data-size='lg'] .pick-icon-main {
    font-size: 1.38rem;
  }

  @media (min-width: 1024px) {
    .pick-icon[data-size='md'] {
      width: 2.66rem;
      height: 2.66rem;
      border-radius: 0.48rem;
    }

    .pick-icon[data-size='md'] .pick-icon-band {
      padding: 0.18rem 0.1rem 0.14rem;
      font-size: 0.58rem;
    }

    .pick-icon[data-size='md'] .pick-icon-main {
      font-size: 1.06rem;
    }

    .pick-icon[data-size='sm'] {
      width: 2.28rem;
      height: 2.28rem;
      border-radius: 0.42rem;
    }

    .pick-icon[data-size='sm'] .pick-icon-band {
      font-size: 0.5rem;
    }

    .pick-icon[data-size='sm'] .pick-icon-main {
      font-size: 0.94rem;
    }
  }
</style>
