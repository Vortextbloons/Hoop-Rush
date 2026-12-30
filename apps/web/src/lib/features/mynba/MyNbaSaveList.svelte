<script lang="ts">
  import { ArrowRight, Pencil, Trash2 } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import { MYNBA_KIND_LABELS, slotMetaLabel } from './my-nba-setup.js';
  import type { MyNbaSaveSummary, MyNbaSlotController } from './my-nba-types.js';

  let { controller }: { controller: MyNbaSlotController } = $props();

  let editingRunId = $state<string | null>(null);
  let draftName = $state('');
  let pendingDelete = $state<MyNbaSaveSummary | null>(null);
  let actionError = $state<string | null>(null);

  const slots = $derived(controller.slots);
  const sorted = $derived([...slots].sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso)));

  function updatedLabel(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString();
  }

  function startRename(slot: MyNbaSaveSummary): void {
    editingRunId = slot.runId;
    draftName = slot.name;
    actionError = null;
  }

  function cancelRename(): void {
    editingRunId = null;
    draftName = '';
  }

  async function saveRename(slot: MyNbaSaveSummary): Promise<void> {
    const next = draftName.trim();
    if (next.length === 0) {
      actionError = 'Give the save a name first.';
      return;
    }
    actionError = null;
    const ok = await controller.renameSlot(slot.runId, next);
    if (ok) cancelRename();
    else actionError = controller.error ?? 'Rename failed. Your save was not changed.';
  }

  async function confirmDelete(): Promise<void> {
    const slot = pendingDelete;
    if (slot === null) return;
    actionError = null;
    const ok = await controller.deleteSlot(slot.runId);
    if (ok) {
      pendingDelete = null;
      if (editingRunId === slot.runId) cancelRename();
    } else {
      actionError = controller.error ?? 'Delete failed. Your save was not removed.';
      pendingDelete = null;
    }
  }

  async function continueSlot(slot: MyNbaSaveSummary): Promise<void> {
    actionError = null;
    const ok = await controller.selectSlot(slot.runId);
    if (!ok) actionError = controller.error ?? 'That save could not be opened.';
  }
</script>

<section aria-labelledby="mynba-saves-heading" class="grid gap-3">
  <div class="flex flex-wrap items-end justify-between gap-2">
    <div>
      <p class="hs-label m-0">Your saves</p>
      <h2 id="mynba-saves-heading" class="hs-heading mt-0.5 mb-0">Saved franchises</h2>
    </div>
    <span class="ui-micro">{sorted.length} {sorted.length === 1 ? 'save' : 'saves'}</span>
  </div>

  {#if actionError !== null}
    <p role="alert" class="hs-body m-0 text-[var(--hs-bad)]">{actionError}</p>
  {/if}

  {#if controller.slotsLoading && sorted.length === 0}
    <LoadingState variant="skeleton" lines={3} title="Loading saves" />
  {:else if sorted.length === 0}
    <EmptyState
      title="No saved franchises yet"
      message="Start a new run below — every save gets its own slot, so experimenting never overwrites a career."
      surface="none"
    />
  {:else}
    <ul class="grid gap-2.5" aria-label="MyNBA saves">
      {#each sorted as slot (slot.runId)}
        <li
          class="hs-glass flex flex-wrap items-center gap-3 px-4 py-3"
          data-active={slot.isActive ? 'true' : undefined}
        >
          <div class="min-w-0 flex-[1_1_12rem]">
            {#if editingRunId === slot.runId}
              <TextField
                label="Save name"
                hideLabel
                size="sm"
                bind:value={draftName}
                maxlength={48}
                disabled={controller.busy}
                onkeydown={(event: KeyboardEvent) => {
                  if (event.key === 'Enter') void saveRename(slot);
                  if (event.key === 'Escape') cancelRename();
                }}
              />
            {:else}
              <strong class="block truncate font-display text-lg leading-tight uppercase">
                {slot.name}
              </strong>
            {/if}
            <span class="hs-mono-num block text-[0.75rem] text-[var(--hs-muted)]">
              {slotMetaLabel(slot)} · updated {updatedLabel(slot.updatedAtIso)}
            </span>
          </div>

          <Badge tone={slot.isActive ? 'accent' : 'neutral'}>
            {slot.isActive ? 'Active' : MYNBA_KIND_LABELS[slot.kind]}
          </Badge>

          <div class="flex flex-wrap gap-2">
            {#if editingRunId === slot.runId}
              <Button
                tone="primary"
                size="sm"
                loading={controller.busy}
                onclick={() => void saveRename(slot)}
              >
                Save name
              </Button>
              <Button tone="secondary" size="sm" disabled={controller.busy} onclick={cancelRename}>
                Cancel
              </Button>
            {:else}
              <Button
                tone="primary"
                size="sm"
                loading={controller.busy && slot.isActive}
                disabled={controller.busy}
                onclick={() => void continueSlot(slot)}
              >
                {slot.isActive ? 'Continue' : 'Play'}
                <ArrowRight size={15} aria-hidden="true" />
              </Button>
              <Button
                tone="secondary"
                size="sm"
                disabled={controller.busy}
                aria-label={`Rename ${slot.name}`}
                onclick={() => startRename(slot)}
              >
                <Pencil size={14} aria-hidden="true" />
                Rename
              </Button>
              <Button
                tone="ghost"
                size="sm"
                disabled={controller.busy}
                aria-label={`Delete ${slot.name}`}
                onclick={() => (pendingDelete = slot)}
              >
                <Trash2 size={14} aria-hidden="true" />
                Delete
              </Button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<ConfirmDialog
  open={pendingDelete !== null}
  onOpenChange={(open) => {
    if (!open) pendingDelete = null;
  }}
  title={pendingDelete === null ? 'Delete save?' : `Delete “${pendingDelete.name}”?`}
  description={pendingDelete === null
    ? ''
    : pendingDelete.isActive
      ? 'This is your active save. Deleting it removes the franchise permanently — this cannot be undone. Other saves are untouched.'
      : 'This save will be permanently deleted. This cannot be undone. Your other saves are untouched.'}
  confirmLabel="Delete save"
  cancelLabel="Keep save"
  tone="danger"
  busy={controller.busy}
  onConfirm={() => void confirmDelete()}
/>
