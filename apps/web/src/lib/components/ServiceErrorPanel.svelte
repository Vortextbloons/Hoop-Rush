<script lang="ts">
  import { resolve } from '$app/paths';
  import Alert from '#lib/components/ui/Alert.svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';

  let {
    title,
    message,
    tone = 'negative',
    homeLink = false,
  }: {
    title: string;
    message: string;
    tone?: 'negative' | 'destructive';
    homeLink?: boolean;
  } = $props();
</script>

<Alert tone="danger" data-error-tone={tone}>
  <h1 class="font-display text-xl font-extrabold tracking-tight text-foreground uppercase">
    {title}
  </h1>
  <p class="mt-2 text-sm">{message}</p>
  {#snippet actions()}
    {#if homeLink}
      <ActionLink href={resolve('/')} tone="secondary" size="sm">Back to home</ActionLink>
    {/if}
  {/snippet}
</Alert>
