<script lang="ts">
  import type { Snippet } from 'svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';

  let {
    open,
    onOpenChange,
    header,
    children,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    header: Snippet;
    children: Snippet;
  } = $props();
</script>

<DialogShell
  {open}
  {onOpenChange}
  {header}
  layout="sheet"
  size="lg"
  grabHandle={true}
  closeLabel="Close bid details"
>
  {@render children()}
</DialogShell>
