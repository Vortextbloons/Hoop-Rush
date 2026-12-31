<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { X } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  let {
    open,
    onOpenChange,
    header,
    children,
    footer = null,
    size = 'md',
    layout = 'sheet',
    padding = 'default',
    maxWidth = null,
    width = null,
    zLayer = 'default',
    grabHandle = false,
    showClose = true,
    closeLabel = 'Close',
    closeTestId = null,
    contentTestId = null,
    closeClass = '',
    contentClass = '',
    overlayClass = '',
    headerClass = '',
    footerClass = '',
    onOpenAutoFocus,
    onCloseAutoFocus = undefined,
    escapeKeydownBehavior = 'close',
    interactOutsideBehavior = 'close',
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    header: Snippet;
    children: Snippet;
    footer?: Snippet | null;
    size?: 'sm' | 'md' | 'lg' | 'xl' | 'fill';
    layout?: 'sheet' | 'center';
    padding?: 'default' | 'none' | 'sm' | 'md' | 'lg';
    /** Inline width override; wins over the `size` preset without !important. */
    maxWidth?: string | null;
    /** Inline width override; wins over the dialog layout default without !important. */
    width?: string | null;
    zLayer?: 'default' | 'top';
    grabHandle?: boolean;
    showClose?: boolean;
    closeLabel?: string;
    closeTestId?: string | null;
    contentTestId?: string | null;
    closeClass?: string;
    contentClass?: string;
    overlayClass?: string;
    headerClass?: string;
    footerClass?: string;
    onOpenAutoFocus?: (event: Event) => void;
    onCloseAutoFocus?: (event: Event) => void;
    escapeKeydownBehavior?: 'close' | 'ignore';
    interactOutsideBehavior?: 'close' | 'ignore';
  } = $props();
  const sizeClass = $derived(
    layout === 'center'
      ? {
          sm: 'max-w-md',
          md: 'max-w-lg',
          lg: 'max-w-2xl',
          xl: 'max-w-4xl',
          fill: 'max-w-none',
        }[size]
      : {
          sm: 'sm:max-w-md',
          md: 'sm:max-w-lg',
          lg: 'sm:max-w-2xl',
          xl: 'sm:max-w-4xl',
          fill: 'sm:max-w-none',
        }[size],
  );
  const contentStyle = $derived(
    [width !== null ? `width:${width}` : null, maxWidth !== null ? `max-width:${maxWidth}` : null]
      .filter((part): part is string => part !== null)
      .join(';') || undefined,
  );
</script>

<Dialog.Root {open} {onOpenChange}>
  <Dialog.Portal>
    <Dialog.Overlay
      data-layer={zLayer === 'top' ? 'top' : undefined}
      class={['ui-dialog-overlay', overlayClass]}
    />
    <Dialog.Content
      data-testid={contentTestId ?? undefined}
      data-layer={zLayer === 'top' ? 'top' : undefined}
      data-size={size}
      data-padding={padding}
      data-has-footer={footer !== null ? 'true' : undefined}
      style={contentStyle}
      class={[
        layout === 'center' ? 'ui-dialog-center' : 'ui-dialog-sheet',
        sizeClass,
        contentClass,
      ]}
      {onOpenAutoFocus}
      {onCloseAutoFocus}
      {escapeKeydownBehavior}
      {interactOutsideBehavior}
    >
      {#if grabHandle}
        <div
          class="mx-auto mb-3 h-1 w-10 shrink-0 rounded-full bg-border sm:hidden"
          aria-hidden="true"
        ></div>
      {/if}
      <div class={['flex items-start justify-between gap-3', headerClass]}>
        <div class="min-w-0 flex-1">
          {@render header()}
        </div>
        {#if showClose}
          <Dialog.Close
            aria-label={closeLabel}
            data-testid={closeTestId ?? undefined}
            class={['ui-icon-btn', closeClass]}
          >
            <X class="h-4 w-4" />
          </Dialog.Close>
        {/if}
      </div>
      {@render children()}
      {#if footer !== null}
        <div class={['ui-dialog-footer', footerClass]}>
          {@render footer()}
        </div>
      {/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
