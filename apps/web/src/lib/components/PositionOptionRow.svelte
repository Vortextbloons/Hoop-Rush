<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { Snippet } from 'svelte';
  let {
    slotLabel,
    ariaLabel,
    disabled = false,
    tone,
    incumbent = null,
    emptyLabel,
    onSelect,
    trailing,
  }: {
    slotLabel: string;
    ariaLabel: string;
    disabled?: boolean;
    tone: 'open' | 'move' | 'self' | 'muted';
    incumbent?: { name: string; meta: string } | null;
    emptyLabel: string;
    onSelect: () => void;
    trailing: Snippet;
  } = $props();
</script>

<Button
  variant="surface"
  aria-label={ariaLabel}
  {disabled}
  onclick={onSelect}
  class="ui-pos-option"
  data-tone={tone}
>
  <span class="ui-pos-badge">{slotLabel}</span>
  <span class="min-w-0 flex-1">
    {#if incumbent !== null}
      <span class="block truncate text-sm font-bold">{incumbent.name}</span>
      <span class="block font-mono text-[11px] text-muted-foreground">{incumbent.meta}</span>
    {:else}
      <span class="block truncate text-sm font-semibold">{emptyLabel}</span>
    {/if}
  </span>
  <span class="flex max-w-[55%] min-w-0 shrink-0 items-center justify-end gap-1.5 text-right">
    {@render trailing()}
  </span>
</Button>
