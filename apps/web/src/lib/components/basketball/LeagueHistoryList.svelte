<script lang="ts">
  import type { Snippet } from 'svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';

  let {
    eyebrow,
    title,
    description,
    ariaLabel = undefined,
    homeHref,
    homeLabel,
    loading,
    loadingMessage,
    error,
    hasEntries,
    emptyTitle,
    emptyMessage,
    emptyActionLabel,
    shellAttributes = {},
    children,
  }: {
    eyebrow: string;
    title: string;
    description?: string | null;
    ariaLabel?: string;
    homeHref: string;
    homeLabel: string;
    loading: boolean;
    loadingMessage: string;
    error: string | null;
    hasEntries: boolean;
    emptyTitle: string;
    emptyMessage?: string | null;
    emptyActionLabel: string;
    shellAttributes?: Record<string, unknown>;
    children: Snippet;
  } = $props();
</script>

<PageShell as="section" width="lg" padding="md" aria-label={ariaLabel} {...shellAttributes}>
  <PageHeader {eyebrow} {title} {description}>
    {#snippet actions()}
      <ActionLink href={homeHref} tone="secondary">{homeLabel}</ActionLink>
    {/snippet}
  </PageHeader>

  <div class="mt-6">
    {#if loading}
      <EmptyState kind="loading" title="Loading history" message={loadingMessage} />
    {:else if error !== null && !hasEntries}
      <EmptyState kind="error" title="History unavailable" message={error} />
    {:else if !hasEntries}
      <EmptyState kind="empty" title={emptyTitle} message={emptyMessage ?? null}>
        {#snippet actions()}
          <ActionLink href={homeHref}>{emptyActionLabel}</ActionLink>
        {/snippet}
      </EmptyState>
    {:else}
      {@render children()}
    {/if}
  </div>
</PageShell>
