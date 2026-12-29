<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ArrowRight, Users } from '@lucide/svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';

  let {
    eyebrow,
    title,
    description = undefined,
    loading = false,
    error = null,
    onretry = undefined,
    backHref = undefined,
    backLabel = undefined,
    children = undefined,
    class: className = '',
  }: {
    eyebrow: string;
    title: string;
    description?: string;
    loading?: boolean;
    error?: string | null;
    onretry?: () => void;
    backHref?: string;
    backLabel?: string;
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
  {#if error}
    <Alert tone="danger">{error}</Alert>
  {/if}
  {#if onretry || backHref}
    <div class="flex flex-wrap items-center gap-3">
      {#if onretry}
        <Button tone="secondary" onclick={onretry}>Try again</Button>
      {/if}
      {#if backHref}
        <ActionLink href={backHref}>
          {backLabel}<ArrowRight size={16} aria-hidden="true" />
        </ActionLink>
      {/if}
    </div>
  {/if}
  {@render children?.()}
</div>
