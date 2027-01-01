<script lang="ts">
  export interface CelebrationSpark {
    readonly sx: string;
    readonly sy: string;
    readonly rot: string;
    readonly delay: string;
    readonly dur: string;
    readonly tone: string;
    readonly shape?: string;
  }

  let {
    sparks,
    originX = '50%',
    originY = '46%',
    class: className = '',
  }: { sparks: readonly CelebrationSpark[]; originX?: string; originY?: string; class?: string } = $props();
</script>

<div class={['ui-celebration-sparks', className]} style={`--spark-origin-x:${originX};--spark-origin-y:${originY};`} aria-hidden="true">
  {#each sparks as spark, index (index)}
    <i
      data-tone={spark.tone}
      data-shape={spark.shape}
      style={`--spark-sx:${spark.sx};--spark-sy:${spark.sy};--spark-rot:${spark.rot};--spark-delay:${spark.delay};--spark-dur:${spark.dur};`}
    ></i>
  {/each}
</div>

<style>
  .ui-celebration-sparks {
    position: absolute;
    inset: 0;
    z-index: 4;
    overflow: hidden;
    pointer-events: none;
  }

  .ui-celebration-sparks i {
    position: absolute;
    left: var(--spark-origin-x, 50%);
    top: var(--spark-origin-y, 46%);
    width: 0.4rem;
    height: 0.8rem;
    border-radius: 1px;
    background: var(--hs-gold-bright, #f7d989);
    opacity: 0;
    box-shadow: 0 0 8px rgb(247 217 137 / 0.55);
    animation: ui-celebration-spark var(--spark-dur, 880ms) cubic-bezier(0.16, 1, 0.3, 1) calc(180ms + var(--spark-delay, 0ms)) both;
  }

  .ui-celebration-sparks i[data-tone='white'] {
    background: #fff6dd;
  }

  .ui-celebration-sparks i[data-tone='team'] {
    background: var(--celebration-team, var(--aw-color, var(--pick-primary, var(--hs-rim))));
  }

  .ui-celebration-sparks i[data-shape='dot'] {
    width: 0.42rem;
    height: 0.42rem;
    border-radius: 999px;
  }

  .ui-celebration-sparks i[data-shape='streamer'] {
    width: 0.26rem;
    height: 1.15rem;
    border-radius: 999px;
  }

  .ui-celebration-sparks i[data-shape='shard'] {
    width: 0.46rem;
    height: 0.68rem;
    clip-path: polygon(50% 0, 100% 100%, 0 100%);
  }

  .ui-celebration-sparks i[data-shape='star'] {
    width: 0.58rem;
    height: 0.58rem;
    clip-path: polygon(50% 0%, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0% 50%, 38% 38%);
  }

  @keyframes ui-celebration-spark {
    0% {
      opacity: 0;
      transform: translate(-50%, -50%) rotate(0deg) scale(0.3);
    }
    16% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      transform: translate(calc(-50% + var(--spark-sx, 0px)), calc(-50% + var(--spark-sy, 0px))) rotate(var(--spark-rot, 0deg)) scale(0.95);
    }
  }

  @media (max-width: 639px) {
    .ui-celebration-sparks i {
      width: 0.34rem;
      height: 0.7rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ui-celebration-sparks {
      display: none;
    }
  }
</style>
