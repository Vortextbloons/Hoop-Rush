<script lang="ts">
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';

  let {
    notice = null,
    rivalOffline = false,
    integrityFailed = false,
    error = null,
    onretry = undefined,
    class: className = '',
  }: {
    notice?: string | null;
    rivalOffline?: boolean;
    integrityFailed?: boolean;
    error?: string | null;
    onretry?: () => void;
    class?: string;
  } = $props();
</script>

<div class={className}>
  {#if notice}
    <p class="notice" role="status">{notice}</p>
  {/if}
  {#if rivalOffline}
    <p class="notice" role="status">Your opponent is offline. Their place in the room is kept.</p>
  {/if}
  {#if integrityFailed}
    <Alert tone="danger">The two simulations disagreed. This room can no longer advance.</Alert>
  {/if}
  {#if error}
    <Alert tone="danger">{error}</Alert>
    <div class="mt-3 flex flex-wrap gap-3">
      <Button tone="secondary" onclick={onretry}>Retry simulation</Button>
    </div>
  {/if}
</div>

<style>
  .notice {
    margin: 12px 0;
    font-size: 12px;
    color: var(--color-muted-foreground);
  }
</style>
