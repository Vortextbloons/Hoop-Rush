<script lang="ts">
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';

  let { error, impact, onRetry }: { error: string; impact: string; onRetry: () => void } = $props();
</script>

<Alert tone="warning" title="Player profile details unavailable" class="mb-4">
  {error} Heights and profile details are limited; {impact} is unaffected.
  {#snippet actions()}
    <Button size="sm" tone="secondary" class="mt-2 min-h-10 px-3 text-xs font-bold" onclick={onRetry}>
      Retry loading details
    </Button>
  {/snippet}
</Alert>
