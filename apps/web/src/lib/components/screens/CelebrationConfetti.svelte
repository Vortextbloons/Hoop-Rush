<script lang="ts">
  export interface CelebrationConfettiPiece {
    readonly x: string;
    readonly delay: string;
    readonly dur: string;
    readonly rot: string;
    readonly drift: string;
    readonly tone: string;
    readonly shape?: string;
    readonly w?: string;
    readonly h?: string;
  }

  let {
    pieces,
    rich = false,
    fall = '18rem',
    class: className = '',
  }: { pieces: readonly CelebrationConfettiPiece[]; rich?: boolean; fall?: string; class?: string } = $props();
</script>

<div
  class={['ui-celebration-confetti', className]}
  data-rich={rich ? 'true' : undefined}
  style={`--celebration-fall:${fall};`}
  aria-hidden="true"
>
  {#each pieces as piece, index (index)}
    <i
      data-tone={piece.tone}
      data-shape={piece.shape}
      style={`--confetti-x:${piece.x};--confetti-delay:${piece.delay};--confetti-dur:${piece.dur};--confetti-rot:${piece.rot};--confetti-drift:${piece.drift};${piece.w !== undefined ? `--confetti-w:${piece.w};` : ''}${piece.h !== undefined ? `--confetti-h:${piece.h};` : ''}`}
    ></i>
  {/each}
</div>

<style>
  .ui-celebration-confetti {
    position: absolute;
    inset: 0;
    z-index: 5;
    overflow: hidden;
    pointer-events: none;
  }

  .ui-celebration-confetti i {
    position: absolute;
    top: -1.2rem;
    left: var(--confetti-x, 50%);
    width: var(--confetti-w, 0.4rem);
    height: var(--confetti-h, 0.84rem);
    border-radius: 1px;
    background: var(--hs-gold-bright, #f7d989);
    opacity: 0;
    animation: ui-celebration-confetti-fall var(--confetti-dur, 2000ms) cubic-bezier(0.2, 0.55, 0.35, 1)
      calc(180ms + var(--confetti-delay, 0ms)) both;
  }

  .ui-celebration-confetti i[data-tone='gold'] {
    background: var(--hs-gold-bright, #f7d989);
  }

  .ui-celebration-confetti i[data-tone='team'] {
    background: var(--celebration-team, var(--aw-color, var(--pick-primary, var(--hs-rim))));
  }

  .ui-celebration-confetti i[data-tone='ink'] {
    background: var(--hs-ink, #f3f1eb);
  }

  .ui-celebration-confetti i[data-tone='white'] {
    background: #fff6dd;
  }

  .ui-celebration-confetti i[data-tone='secondary'] {
    background: var(--celebration-secondary, var(--pick-secondary, var(--hs-rim-2)));
  }

  .ui-celebration-confetti i[data-shape='dot'] {
    width: var(--confetti-w, 0.48rem);
    height: var(--confetti-h, 0.48rem);
    border-radius: 999px;
  }

  .ui-celebration-confetti i[data-shape='streamer'] {
    width: var(--confetti-w, 0.24rem);
    height: var(--confetti-h, 1.35rem);
    border-radius: 999px;
  }

  .ui-celebration-confetti i[data-shape='shard'] {
    width: var(--confetti-w, 0.5rem);
    height: var(--confetti-h, 0.68rem);
    clip-path: polygon(50% 0, 100% 100%, 0 100%);
  }

  .ui-celebration-confetti i[data-shape='rect'] {
    width: var(--confetti-w, 0.44rem);
    height: var(--confetti-h, 0.76rem);
  }

  .ui-celebration-confetti i[data-tone='gold'][data-shape='streamer'],
  .ui-celebration-confetti i[data-tone='white'][data-shape='streamer'] {
    box-shadow: 0 0 8px rgb(247 217 137 / 0.5);
  }

  .ui-celebration-confetti[data-rich='true'] i[data-tone='gold'] {
    box-shadow: 0 0 10px rgb(247 217 137 / 0.62);
  }

  @keyframes ui-celebration-confetti-fall {
    0% {
      opacity: 0;
      transform: translate3d(0, -0.5rem, 0) rotate(0deg) scale(0.6);
    }
    8% {
      opacity: 1;
      transform: translate3d(0, 0, 0) rotate(0deg) scale(1);
    }
    82% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      transform: translate3d(calc(var(--confetti-drift, 0px) * var(--fx, 1)), calc(var(--celebration-fall, 18rem) * var(--fy, 1)), 0)
        rotate(var(--confetti-rot, 360deg)) scale(0.9);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ui-celebration-confetti {
      display: none;
    }
  }
</style>
