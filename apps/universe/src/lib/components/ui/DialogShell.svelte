<script lang="ts">
  import type { Snippet } from 'svelte';
  import { X } from '@lucide/svelte';

  let {
    open = $bindable(false),
    onOpenChange = undefined,
    title = null,
    header = null,
    footer = null,
    size = 'md',
    closeLabel = 'Close dialog',
    showClose = true,
    children,
  }: {
    open?: boolean;
    onOpenChange?: ((open: boolean) => void) | undefined;
    title?: string | null;
    header?: Snippet | null;
    footer?: Snippet | null;
    size?: 'sm' | 'md' | 'lg' | 'xl';
    closeLabel?: string;
    showClose?: boolean;
    children?: Snippet;
  } = $props();

  const titleId = $props.id();

  let dialog = $state<HTMLDialogElement | undefined>(undefined);

  const hasHeading = $derived(header !== null || title !== null);

  const width = $derived(size === 'sm' ? '26rem' : size === 'lg' ? '44rem' : size === 'xl' ? '60rem' : '34rem');

  function setOpen(next: boolean): void {
    open = next;
    onOpenChange?.(next);
  }

  $effect(() => {
    const el = dialog;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  });
</script>

<dialog
  bind:this={dialog}
  class="ui-dialog"
  aria-labelledby={hasHeading ? titleId : undefined}
  aria-label={hasHeading ? undefined : closeLabel || 'Dialog'}
  style="width: min({width}, calc(100vw - 2rem))"
  onclose={() => {
    if (open) setOpen(false);
  }}
  onclick={(event) => {
    // Backdrop click: the dialog element itself is the click target only
    // when the padded area around the content box is hit.
    if (event.target === dialog) setOpen(false);
  }}
>
  {#if header !== null || title !== null || showClose}
    <div class="ui-dialog-header">
      <div class="min-w-0" id={hasHeading ? titleId : undefined}>
        {#if header !== null}
          {@render header()}
        {:else if title !== null}
          <h2 class="font-display text-2xl font-extrabold tracking-tight uppercase">{title}</h2>
        {/if}
      </div>
      {#if showClose}
        <button type="button" class="ui-dialog-close" aria-label={closeLabel} onclick={() => setOpen(false)}>
          <X size={18} aria-hidden="true" />
        </button>
      {/if}
    </div>
  {/if}
  <div class="ui-dialog-body">{@render children?.()}</div>
  {#if footer !== null}
    <div class="ui-dialog-footer">{@render footer()}</div>
  {/if}
</dialog>
