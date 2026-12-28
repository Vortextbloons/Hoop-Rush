<script lang="ts">
  let {
    percent,
    class: className = '',
    trackClass = 'h-2',
    fillClass = 'bg-primary',
    trackStyle = undefined,
    ariaLabel = undefined,
    ariaHidden = false,
  }: {
    /** Fill width as a percentage; clamped to 0–100. */
    percent: number;
    class?: string;
    trackClass?: string;
    fillClass?: string;
    trackStyle?: string;
    ariaLabel?: string;
    ariaHidden?: boolean;
  } = $props();

  const width = $derived(Math.min(100, Math.max(0, percent)));
</script>

<span
  class={['block overflow-hidden rounded-full bg-surface-3', trackClass, className]}
  style={trackStyle}
  role={ariaLabel === undefined ? undefined : 'img'}
  aria-label={ariaLabel}
  aria-hidden={ariaHidden ? 'true' : undefined}
>
  <span
    class={[
      'block h-full rounded-full transition-[width] duration-150 motion-reduce:transition-none',
      fillClass,
    ]}
    style:width={`${String(width)}%`}
  ></span>
</span>
