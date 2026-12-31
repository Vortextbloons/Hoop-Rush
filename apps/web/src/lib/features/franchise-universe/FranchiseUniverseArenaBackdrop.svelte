<script lang="ts">
  let {
    mode = 'hub',
  }: {
    mode?: 'entry' | 'hub';
  } = $props();
</script>

<div class="hs-arena" data-mode={mode} aria-hidden="true">
  <div class="hs-arena-wash"></div>
  <div class="hs-arena-court">
    <svg viewBox="0 0 1200 420" preserveAspectRatio="xMidYMin slice" fill="none">
      <line x1="600" y1="0" x2="600" y2="420" stroke="currentColor" stroke-width="1.25" />
      <circle cx="600" cy="18" r="145" stroke="currentColor" stroke-width="1.25" />
      <circle cx="600" cy="18" r="52" stroke="currentColor" stroke-width="1.1" />
      <path d="M 160 0 Q 600 390 1040 0" stroke="currentColor" stroke-width="1.25" />
    </svg>
  </div>
  <div class="hs-arena-grain"></div>
</div>

<style>
  .hs-arena {
    position: fixed;
    inset: 0;
    z-index: -1;
    overflow: hidden;
    pointer-events: none;
    background: var(--hs-bg, #090b0f);
  }

  .hs-arena-wash {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(
        68% 46% at 14% -4%,
        color-mix(in oklab, var(--hs-rim, #007ac1) 20%, transparent) 0%,
        transparent 68%
      ),
      radial-gradient(
        52% 40% at 92% 2%,
        color-mix(in oklab, var(--hs-rim-2, #ef3b24) 11%, transparent) 0%,
        transparent 64%
      ),
      radial-gradient(90% 55% at 50% 100%, rgb(15 19 28 / 0.55) 0%, transparent 72%);
    transition: background 280ms ease;
  }

  .hs-arena[data-mode='entry'] .hs-arena-wash {
    background:
      radial-gradient(
        72% 52% at 72% 6%,
        color-mix(in oklab, var(--hs-rim, #007ac1) 24%, transparent) 0%,
        transparent 66%
      ),
      radial-gradient(
        48% 36% at 10% 14%,
        color-mix(in oklab, var(--hs-rim-2, #ef3b24) 12%, transparent) 0%,
        transparent 66%
      ),
      linear-gradient(180deg, #0b0e14 0%, #080a0e 100%);
  }

  .hs-arena-court {
    position: absolute;
    inset: 0 0 auto 0;
    height: min(26rem, 48vh);
    color: rgb(243 241 235 / 0.032);
    mask-image: linear-gradient(180deg, black 0%, transparent 100%);
    -webkit-mask-image: linear-gradient(180deg, black 0%, transparent 100%);
  }

  .hs-arena-court svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  .hs-arena-grain {
    position: absolute;
    inset: 0;
    background-image: repeating-linear-gradient(
      -32deg,
      rgb(243 241 235 / 0.014) 0 1px,
      transparent 1px 14px
    );
    mask-image: radial-gradient(ellipse 85% 65% at 50% 15%, black 0%, transparent 80%);
    -webkit-mask-image: radial-gradient(ellipse 85% 65% at 50% 15%, black 0%, transparent 80%);
  }

  :global([data-lite]) .hs-arena-court,
  :global([data-lite]) .hs-arena-grain {
    display: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-arena-wash {
      transition: none;
    }
  }
</style>
