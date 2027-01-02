<script lang="ts">
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';

  const status = $derived(page.status);
  const message = $derived(
    status === 404
      ? 'That page does not exist in the Universe edition. It may have moved, or the link came from the legacy edition — routes here are its own.'
      : 'Something went wrong loading this page. Your saves in both editions are unchanged.',
  );
</script>

<PageShell as="section" width="md" padding="xl" aria-label="Error">
  <EmptyState kind="error" focusOnError={false} title={status === 404 ? 'Page not found' : 'This page hit a snag'} {message}>
    {#snippet actions()}
      <ActionLink href={resolve('/')} tone="primary" size="sm">Back to all modes</ActionLink>
      <ActionLink href={resolve('/saves')} tone="secondary" size="sm">View saves</ActionLink>
    {/snippet}
  </EmptyState>
</PageShell>
