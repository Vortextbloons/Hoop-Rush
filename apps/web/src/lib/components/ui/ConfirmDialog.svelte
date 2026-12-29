<script lang="ts">
  import { Dialog } from 'bits-ui';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Button from './Button.svelte';

  let {
    open,
    onOpenChange,
    title,
    description,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    tone = 'danger',
    busy = false,
    onConfirm,
    onCancel,
    zLayer = 'default',
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description: string;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: 'primary' | 'danger';
    busy?: boolean;
    onConfirm: () => void;
    onCancel?: () => void;
    zLayer?: 'default' | 'top';
  } = $props();

  function cancel() {
    onCancel?.();
    onOpenChange(false);
  }
</script>

<DialogShell
  {open}
  {onOpenChange}
  size="sm"
  layout="sheet"
  {zLayer}
  grabHandle
  closeLabel={cancelLabel}
>
  {#snippet header()}
    <Dialog.Title class="font-display text-2xl font-extrabold tracking-tight uppercase">
      {title}
    </Dialog.Title>
    <Dialog.Description class="mt-2 text-sm leading-relaxed text-muted-foreground">
      {description}
    </Dialog.Description>
  {/snippet}

  <div class="mt-5 flex flex-wrap justify-end gap-2">
    <Button tone="secondary" class="flex-1 sm:flex-initial" disabled={busy} onclick={cancel}>
      {cancelLabel}
    </Button>
    <Button
      {tone}
      class="flex-1 sm:flex-initial"
      loading={busy}
      onclick={() => {
        onConfirm();
      }}
    >
      {confirmLabel}
    </Button>
  </div>
</DialogShell>
