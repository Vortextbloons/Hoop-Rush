<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label,
    class: className = '',
    labelClass = 'ui-micro',
    srOnly = false,
    children,
  }: {
    label: string;
    class?: string;
    labelClass?: string;
    srOnly?: boolean;
    children: Snippet;
  } = $props();
</script>

<label class={['grid min-w-0 gap-1', className]}>
  <span class={srOnly ? 'sr-only' : labelClass}>{label}</span>
  {@render children()}
</label>
