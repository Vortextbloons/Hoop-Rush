<script lang="ts">
  import { LogOut, UserMinus } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';

  let {
    showRemove = false,
    busy = false,
    footer = false,
    onremove = undefined,
    onleave,
    class: className = '',
  }: {
    showRemove?: boolean;
    busy?: boolean;
    footer?: boolean;
    onremove?: () => void;
    onleave: () => void;
    class?: string;
  } = $props();
</script>

{#if footer}
  <div class={className || 'mt-8 border-t border-line-soft pt-5'}>
    <Button tone="secondary" onclick={onleave} disabled={busy}>
      <LogOut size={14} aria-hidden="true" />{busy ? 'Leaving…' : 'Leave room'}
    </Button>
  </div>
{:else}
  <div class={['room-manage', className]}>
    {#if showRemove}
      <Button tone="default" disabled={busy} onclick={onremove}>
        <UserMinus size={14} aria-hidden="true" /> Remove opponent
      </Button>
    {/if}
    <Button tone="default" disabled={busy} onclick={onleave}>
      <LogOut size={14} aria-hidden="true" /> Leave room
    </Button>
  </div>
{/if}

<style>
  .room-manage {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 12px;
  }
  .room-manage button {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
    gap: 6px;
    padding: 10px 12px;
    border-radius: 8px;
    color: var(--color-muted-foreground);
    font-size: 12px;
    cursor: pointer;
  }
  .room-manage button:hover:not(:disabled) {
    color: var(--color-foreground);
  }
  .room-manage button:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: 2px;
  }
  .room-manage button:disabled {
    cursor: default;
  }
  @media (min-width: 768px) {
    .room-manage button {
      min-height: 36px;
      padding: 6px 8px;
    }
  }
</style>
