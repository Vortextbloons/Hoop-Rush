<script lang="ts">
  import RatingBadge from '#lib/components/RatingBadge.svelte';

  let {
    value,
    size = 'sm',
    layout = 'inline',
    align = 'right',
    variant = 'plain',
    class: className = '',
  }: {
    value: number;
    size?: 'sm' | 'md';
    layout?: 'inline' | 'stacked';
    align?: 'left' | 'right';
    variant?: 'plain' | 'framed';
    class?: string;
  } = $props();
</script>

<RatingBadge {value} {size} {layout} {align} {variant} class={className} />
