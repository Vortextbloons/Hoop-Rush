<script lang="ts">
  let {
    overall,
    variant,
    ariaLabel = undefined,
  }: {
    readonly overall: number | string;
    readonly variant: 'draft' | 'athlete' | 'fa' | 'player' | 'action';
    readonly ariaLabel?: string;
  } = $props();

  const chipClass = $derived(
    `hl-ovr${['draft', 'athlete', 'player'].includes(variant) ? ' hl-ovr--abs' : ''}${
      variant === 'action' ? ' hl-ovr--sm' : ''
    }`,
  );
</script>

<span class={chipClass} aria-label={ariaLabel}>
  <strong>{overall}</strong>
  <span>OVR</span>
</span>
