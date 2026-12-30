<script lang="ts">
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';

  const isNotFound = $derived(page.status === 404);
  const message = $derived(
    page.error?.message ??
      (isNotFound ? 'The page you requested does not exist.' : 'An unexpected error occurred.'),
  );
</script>

<svelte:head>
  <title>{page.status} · Hoop Rush</title>
</svelte:head>

<PageShell
  as="section"
  width="xl"
  padding="none"
  class="px-0 pt-3 pb-[calc(var(--bottom-chrome-height,0px)+1rem)] sm:px-5 sm:pt-5 md:pb-14"
>
  <EmptyState
    kind="error"
    title={isNotFound ? 'Page not found' : 'Something went wrong'}
    message={`${String(page.status)} — ${message}`}
  >
    {#snippet actions()}
      <ActionLink href={resolve('/')}>Back home</ActionLink>
    {/snippet}
  </EmptyState>
</PageShell>
