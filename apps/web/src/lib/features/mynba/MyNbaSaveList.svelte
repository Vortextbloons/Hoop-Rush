<script lang="ts">
  import { Archive, ArrowRight, Check, Copy, Pencil, Trash2 } from '@lucide/svelte';
  import { franchiseAbbreviation } from '@hoop-rush/data-contracts';
  import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import { isDarkLogoTeam, phaseLabel } from '../hot-seat/hot-seat-presentation.js';
  import { franchiseTeamIdentity, franchiseTeamVars } from './franchise-team-style.js';
  import { MYNBA_KIND_LABELS, MYNBA_KINDS } from './my-nba-setup.js';
  import type { MyNbaKind, MyNbaSaveSummary, MyNbaSlotController } from './my-nba-types.js';

  let { controller }: { controller: MyNbaSlotController } = $props();

  let editingRunId = $state<string | null>(null);
  let draftName = $state('');
  let pendingDelete = $state<MyNbaSaveSummary | null>(null);
  let actionError = $state<string | null>(null);

  const slots = $derived(controller.slots);
  const sorted = $derived([...slots].sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso)));

  let kindFilter = $state<'all' | MyNbaKind>('all');
  const kindCounts = $derived.by(() => {
    const counts = new Map<MyNbaKind, number>();
    for (const slot of slots) counts.set(slot.kind, (counts.get(slot.kind) ?? 0) + 1);
    return counts;
  });
  const filtered = $derived(
    kindFilter === 'all' ? sorted : sorted.filter((slot) => slot.kind === kindFilter),
  );

  function statusLabel(status: MyNbaSaveSummary['status']): string | null {
    switch (status) {
      case 'completed':
        return 'Completed';
      case 'fired':
        return 'Fired';
      case 'continued':
        return 'Continued · ungraded';
      default:
        return null;
    }
  }

  async function branchSlot(slot: MyNbaSaveSummary): Promise<void> {
    actionError = null;
    const ok = await controller.branchSlot(slot.runId);
    if (!ok) actionError = controller.error ?? 'That save could not be branched.';
  }

  function updatedLabel(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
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

<section aria-labelledby="mynba-saves-heading" class="fu-saves grid gap-3">
  <div class="fu-saves-head">
    <div>
      <p class="hs-label m-0">Your archive</p>
      <h2 id="mynba-saves-heading" class="hs-heading mt-0.5 mb-0">Saved franchises</h2>
    </div>
    <span class="fu-save-count">
      <Archive size={14} aria-hidden="true" />
      {sorted.length}
      {sorted.length === 1 ? 'save' : 'saves'}
    </span>
  </div>

  {#if sorted.length > 0}
    <div class="fu-save-filters" role="group" aria-label="Filter saves by game style">
      <button
        type="button"
        class="fu-save-filter"
        data-selected={kindFilter === 'all' ? 'true' : undefined}
        aria-pressed={kindFilter === 'all'}
        onclick={() => (kindFilter = 'all')}
      >
        All · {sorted.length}
      </button>
      {#each MYNBA_KINDS as kind (kind)}
        {@const count = kindCounts.get(kind) ?? 0}
        <button
          type="button"
          class="fu-save-filter"
          data-selected={kindFilter === kind ? 'true' : undefined}
          aria-pressed={kindFilter === kind}
          disabled={count === 0}
          onclick={() => (kindFilter = kind)}
        >
          {MYNBA_KIND_LABELS[kind]} · {count}
        </button>
      {/each}
    </div>
  {/if}

  {#if actionError !== null}
    <p role="alert" class="hs-body m-0 text-[var(--hs-bad)]">{actionError}</p>
  {/if}

  {#if controller.slotsLoading && sorted.length === 0}
    <div class="fu-saves-state">
      <LoadingState variant="skeleton" lines={3} title="Loading saves" />
    </div>
  {:else if sorted.length === 0}
    <EmptyState
      title="No saved franchises yet"
      message="Pick a season and a team above. Every run opens its own slot, so you can chase a dozen timelines without overwriting a single one."
      class="fu-saves-empty"
    />
  {:else if filtered.length === 0}
    <EmptyState
      title={`No ${kindFilter === 'all' ? '' : `${MYNBA_KIND_LABELS[kindFilter]} `}saves`}
      message="No saved runs match this filter yet. Your other saves are untouched."
      class="fu-saves-empty"
    >
      {#snippet actions()}
        <Button size="sm" tone="secondary" onclick={() => (kindFilter = 'all')}>
          Show all saves
        </Button>
      {/snippet}
    </EmptyState>
  {:else}
    <ul class="fu-save-list" aria-label={`${FRANCHISE_UNIVERSE_NAME} saves`}>
      {#each filtered as slot (slot.runId)}
        {@const abbreviation = franchiseAbbreviation(slot.userTeamId)}
        <li
          class="fu-save-card"
          data-active={slot.isActive ? 'true' : undefined}
          style={franchiseTeamVars(slot.userTeamId)}
        >
          <span class="fu-save-watermark" aria-hidden="true">{abbreviation}</span>
          <div
            class="fu-save-logo"
            data-plate={isDarkLogoTeam(slot.userTeamId) ? 'true' : undefined}
            aria-hidden="true"
          >
            <TeamLogo
              franchiseId={slot.userTeamId}
              team={franchiseTeamIdentity(slot.userTeamId)}
              seasonKey={slot.seasonKey}
              size="lg"
            />
          </div>

          <div class="fu-save-main">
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
              <div class="fu-save-title-row">
                <strong class="fu-save-name">{slot.name}</strong>
                {#if slot.isActive}
                  <span class="fu-save-active">
                    <Check size={12} strokeWidth={3} aria-hidden="true" /> Active
                  </span>
                {/if}
              </div>
            {/if}
            <div class="fu-save-meta">
              <Badge tone="neutral">{MYNBA_KIND_LABELS[slot.kind]}</Badge>
              <span class="fu-save-meta-text">
                {abbreviation} · {slot.seasonKey} · Updated {updatedLabel(slot.updatedAtIso)}
              </span>
            </div>
            {#if slot.phase !== undefined || slot.wins !== undefined || slot.seed !== undefined || slot.seasonIndex !== undefined || statusLabel(slot.status) !== null}
              <div class="fu-save-meta">
                <span class="fu-save-meta-text">
                  {#if slot.seasonIndex !== undefined}Year {slot.seasonIndex}{/if}
                  {#if slot.phase !== undefined}
                    {#if slot.seasonIndex !== undefined}
                      ·
                    {/if}{phaseLabel(slot.phase)}
                  {/if}
                  {#if slot.wins !== undefined}
                    · {slot.wins}–{slot.losses ?? 0} career
                  {/if}
                  {#if slot.seed !== undefined}
                    · #{slot.seed} seed
                  {/if}
                  {#if statusLabel(slot.status) !== null}
                    · {statusLabel(slot.status)}
                  {/if}
                </span>
              </div>
            {/if}
          </div>

          <div class="fu-save-actions">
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
                aria-label={`Branch ${slot.name} into a copy`}
                title="Copy this timeline into a new slot"
                onclick={() => void branchSlot(slot)}
              >
                <Copy size={14} aria-hidden="true" />
                Branch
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

<style>
  .fu-saves {
    padding-top: 0.15rem;
  }

  .fu-saves-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.5rem 1rem;
  }

  .fu-save-count {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.28rem 0.62rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.04);
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
  }

  .fu-save-count :global(svg) {
    color: var(--hs-gold-bright);
  }

  .fu-save-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .fu-save-filter {
    padding: 0.32rem 0.68rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.04);
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
  }

  .fu-save-filter:hover:not(:disabled) {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
  }

  .fu-save-filter:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .fu-save-filter:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .fu-save-filter[data-selected='true'] {
    border-color: var(--hs-select);
    background: color-mix(in oklab, var(--hs-select) 16%, transparent);
    color: var(--hs-ink);
  }

  .fu-saves-state {
    padding: 0.25rem 0;
  }

  .fu-saves :global(.fu-saves-empty) {
    gap: 0.45rem;
    padding: 1.7rem 1rem;
    border-color: var(--hs-line-strong);
    border-radius: 0.5rem;
    background: linear-gradient(180deg, rgb(19 23 31 / 0.8) 0%, rgb(13 16 22 / 0.92) 100%);
  }

  .fu-saves :global(.fu-saves-empty .ui-empty-title) {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    letter-spacing: 0.005em;
    text-transform: uppercase;
  }

  .fu-saves :global(.fu-saves-empty .ui-empty-text) {
    max-width: 58ch;
    color: var(--hs-muted);
    font-size: 0.82rem;
    line-height: 1.55;
  }

  .fu-save-list {
    display: grid;
    gap: 0.65rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .fu-save-card {
    position: relative;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 0.75rem 0.9rem;
    overflow: hidden;
    padding: 0.85rem 1rem 0.85rem 1.15rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.5rem;
    background:
      radial-gradient(
        90% 160% at 100% 0%,
        color-mix(in oklab, var(--fu-team) 13%, transparent) 0%,
        transparent 60%
      ),
      linear-gradient(165deg, #151a23 0%, #0f1218 78%);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.05),
      var(--hs-shadow-panel);
    isolation: isolate;
  }

  .fu-save-card::before {
    content: '';
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 2;
    width: 3px;
    background: linear-gradient(180deg, var(--fu-team), var(--fu-team-2));
  }

  .fu-save-card[data-active='true'] {
    border-color: color-mix(in oklab, var(--hs-select) 46%, var(--hs-line-strong));
    background:
      radial-gradient(
        90% 160% at 100% 0%,
        color-mix(in oklab, var(--fu-team) 20%, transparent) 0%,
        transparent 60%
      ),
      linear-gradient(165deg, #1a1f29 0%, #11141b 78%);
    box-shadow:
      inset 0 0 0 1px color-mix(in oklab, var(--hs-select) 16%, transparent),
      var(--hs-shadow-panel);
  }

  .fu-save-watermark {
    position: absolute;
    right: 0.2rem;
    bottom: -0.25em;
    z-index: 0;
    color: rgb(243 241 235 / 0.045);
    font-family: var(--hs-font-display);
    font-size: 5.6rem;
    font-weight: 800;
    letter-spacing: -0.04em;
    line-height: 0.72;
    pointer-events: none;
    user-select: none;
  }

  .fu-save-logo {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 3.9rem;
    height: 3.9rem;
    padding: 0.35rem;
    border: 1px solid color-mix(in oklab, var(--fu-team) 38%, var(--hs-line));
    border-radius: 999px;
    background: radial-gradient(
      circle at 36% 28%,
      rgb(243 241 235 / 0.2) 0%,
      color-mix(in oklab, var(--fu-team) 22%, #0d1117) 46%,
      rgb(7 9 13 / 0.9) 100%
    );
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.16);
  }

  .fu-save-logo[data-plate='true'] {
    border-color: rgb(255 255 255 / 0.5);
    background: radial-gradient(circle at 36% 28%, #ffffff 0%, #dbe2ed 48%, #98a5b8 100%);
  }

  .fu-save-logo :global(.team-logo[data-size='lg']) {
    width: 3rem;
    height: 3rem;
  }

  .fu-save-main {
    position: relative;
    z-index: 1;
    display: grid;
    gap: 0.32rem;
    min-width: 0;
  }

  .fu-save-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.6rem;
    min-width: 0;
  }

  .fu-save-name {
    max-width: 100%;
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.2rem, 1.8vw, 1.48rem);
    font-weight: 800;
    line-height: 1;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .fu-save-active {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.16rem 0.45rem;
    border: 1px solid color-mix(in oklab, var(--hs-good) 46%, transparent);
    border-radius: 999px;
    background: color-mix(in oklab, var(--hs-good) 14%, transparent);
    color: #7ee2a8;
    font-size: 0.66rem;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
  }

  .fu-save-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.55rem;
    min-width: 0;
  }

  .fu-save-meta-text {
    color: var(--hs-muted);
    font-size: 0.73rem;
    font-weight: 500;
    line-height: 1.35;
  }

  .fu-save-actions {
    position: relative;
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    grid-column: 1 / -1;
    gap: 0.45rem;
  }

  .fu-save-actions :global(.ui-btn) {
    flex: 1 1 auto;
    justify-content: center;
  }

  @media (min-width: 720px) {
    .fu-save-card {
      grid-template-columns: auto minmax(0, 1fr) auto;
      padding: 0.9rem 1.1rem 0.9rem 1.25rem;
    }

    .fu-save-actions {
      grid-column: auto;
      flex-wrap: nowrap;
      justify-content: flex-end;
    }

    .fu-save-actions :global(.ui-btn) {
      flex: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .fu-save-card {
      transition: none;
    }
  }
</style>
