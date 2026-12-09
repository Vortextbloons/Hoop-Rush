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

<div class="hl-world hl-savebar-world">
  <PageShell width="xl" padding="lg" class="hl-savebar-shell">
    <div class="hl-savebar" role="group" aria-label="Current save">
      <div class="hl-savebar-id">
        <span class="hl-savebar-name" data-missing={name === null}>{name ?? 'New universe'}</span>
        <span class="hl-savebar-meta">{metaLabel}</span>
        {#if archived}
          <Badge tone="neutral">Archived</Badge>
        {/if}
      </div>
      <div class="hl-savebar-actions">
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

<style>
  .hl-savebar-world {
    min-height: 0;
    background: none;
  }

  .hl-savebar-world :global(.hl-savebar-shell) {
    padding-block: 0;
  }

  .hl-savebar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding: 0.45rem 0.25rem 0.55rem;
    border-bottom: 1px solid var(--hl-line);
  }

  .hl-savebar-id {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.35rem 0.6rem;
  }

  .hl-savebar-name {
    overflow-wrap: anywhere;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 0.98rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .hl-savebar-name[data-missing='true'] {
    color: var(--hl-muted);
  }

  .hl-savebar-meta {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.69rem;
    letter-spacing: 0.03em;
    overflow-wrap: anywhere;
  }

  .hl-savebar-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  @media (max-width: 560px) {
    .hl-savebar {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0.45rem;
    }

    .hl-savebar-id {
      display: grid;
      justify-items: start;
    }

    .hl-savebar-actions {
      max-width: 8rem;
      justify-content: flex-end;
    }

    .hl-savebar-actions :global(button) {
      min-height: 2.75rem;
    }
  }
</style>
