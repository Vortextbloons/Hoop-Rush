<script lang="ts">
  import Alert from '#lib/components/ui/Alert.svelte';

  let {
    notice = null,
    rivalOffline = false,
    integrityFailed = false,
    class: className = '',
  }: {
    notice?: string | null;
    rivalOffline?: boolean;
    integrityFailed?: boolean;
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
</div>

<style>
  .notice {
    margin: 12px 0;
    font-size: 12px;
    color: var(--color-muted-foreground);
  }
</style>
