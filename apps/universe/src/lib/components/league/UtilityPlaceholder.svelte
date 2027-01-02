<script lang="ts">
  import type { Snippet } from 'svelte';
  import { resolve } from '$app/paths';
  import ActionLink from '../ui/ActionLink.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import PageShell from '../ui/PageShell.svelte';
  import SectionHeading from '../ui/SectionHeading.svelte';

  let {
    title,
    description,
    emptyTitle,
    emptyMessage,
    children = undefined,
  }: { title: string; description: string; emptyTitle: string; emptyMessage: string; children?: Snippet | undefined } = $props();
</script>

<PageShell as="section" width="lg" padding="lg" aria-label={title}>
  <SectionHeading level={1} {title} {description} />
  <div class="mt-6">
    <EmptyState title={emptyTitle} message={emptyMessage}>
      {#snippet actions()}
        <ActionLink href={resolve('/')} tone="primary" size="sm">Open a mode</ActionLink>
        <ActionLink href={resolve('/saves')} tone="secondary" size="sm">View saves</ActionLink>
      {/snippet}
    </EmptyState>
  </div>
  {#if children !== undefined}
    <div class="mt-6">{@render children()}</div>
  {/if}
</PageShell>
