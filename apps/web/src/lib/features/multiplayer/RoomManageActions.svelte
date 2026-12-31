<script lang="ts">
  import { LogOut, UserMinus } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';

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

  let pending = $state<'remove' | 'leave' | null>(null);

  function confirmPending(): void {
    const action = pending;
    pending = null;
    if (action === 'remove') onremove?.();
    else onleave();
  }
</script>

{#if footer}
  <div class={className || 'mt-8 border-t border-line-soft pt-5'}>
    <Button tone="secondary" onclick={() => (pending = 'leave')} disabled={busy}>
      <LogOut size={14} aria-hidden="true" />{busy ? 'Leaving…' : 'Leave room'}
    </Button>
  </div>
{:else}
  <div class={['room-manage', className]}>
    {#if showRemove}
      <Button tone="default" disabled={busy} onclick={() => (pending = 'remove')}>
        <UserMinus size={14} aria-hidden="true" /> Remove opponent
      </Button>
    {/if}
    <Button tone="default" disabled={busy} onclick={() => (pending = 'leave')}>
      <LogOut size={14} aria-hidden="true" /> Leave room
    </Button>
  </div>
{/if}

<ConfirmDialog
  open={pending !== null}
  onOpenChange={(open) => {
    if (!open) pending = null;
  }}
  title={pending === 'remove' ? 'Remove opponent?' : 'Leave this room?'}
  description={pending === 'remove'
    ? 'The opponent will be removed from this room. This cannot be undone.'
    : 'You will leave this room and lose your spot in it. This cannot be undone.'}
  confirmLabel={pending === 'remove' ? 'Remove opponent' : 'Leave room'}
  cancelLabel="Stay"
  {busy}
  onConfirm={confirmPending}
/>

<style>
  .room-manage {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 12px;
  }
</style>
