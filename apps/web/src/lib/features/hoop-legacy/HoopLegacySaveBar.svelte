<script lang="ts">
  import { ChevronLeft, RotateCcw } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import type { HoopLegacySaveBarViewProps } from './hoop-legacy-library-view.js';
  import './hoop-legacy-theme.css';

  let { name, metaLabel, archived, busy, onOpenLibrary, onResume }: HoopLegacySaveBarViewProps =
    $props();
</script>

<div class="hl-world" style="min-height:0;background:none">
  <PageShell width="full" padding="none">
    <div
      class="mx-auto flex w-full max-w-[90rem] flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[var(--hl-line)] px-3 py-2 sm:px-6"
      role="group"
      aria-label="Current save"
    >
      <div class="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span
          class="font-display text-[0.98rem] font-extrabold uppercase leading-[1.05] tracking-wide {name ===
          null
            ? 'text-[var(--hl-muted)]'
            : 'text-[var(--hl-paper)]'}"
          data-missing={name === null}>{name ?? 'New universe'}</span
        >
        <span class="font-mono text-[0.69rem] text-[var(--hl-muted)]">{metaLabel}</span>
        {#if archived}
          <Badge tone="neutral">Archived</Badge>
        {/if}
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        {#if archived}
          <Button tone="secondary" size="sm" disabled={busy} onclick={() => void onResume()}>
            <RotateCcw size={14} aria-hidden="true" />
            Resume
          </Button>
        {/if}
        <Button tone="ghost" size="sm" disabled={busy} onclick={() => void onOpenLibrary()}>
          <ChevronLeft size={14} aria-hidden="true" />
          All saves
        </Button>
      </div>
    </div>
  </PageShell>
</div>
