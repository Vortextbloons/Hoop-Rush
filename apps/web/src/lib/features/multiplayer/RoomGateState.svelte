<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Users } from '@lucide/svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';

  let {
    eyebrow,
    title,
    description = undefined,
    loading = false,
    children = undefined,
    class: className = '',
  }: {
    eyebrow: string;
    title: string;
    description?: string;
    loading?: boolean;
    children?: Snippet;
    class?: string;
  } = $props();
</script>

<div
  class={['grid justify-items-start gap-3.5 py-12', className]}
  role={loading ? 'status' : undefined}
>
  {#if loading}
    <Users size={28} aria-hidden="true" />
  {/if}
  <PageHeader {eyebrow} {title} {description} />
  {@render children?.()}
</div>
