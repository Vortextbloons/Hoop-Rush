<script lang="ts">
  import { Archive, Download, Plus, RefreshCw, RotateCcw, X } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import { HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES } from '@hoop-rush/data-contracts';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
  import type {
    HoopLegacyLibraryAction,
    HoopLegacyLibraryAvailableSaveView,
    HoopLegacyLibraryUnavailableSaveView,
    HoopLegacyLibraryViewProps,
  } from './hoop-legacy-library-view.js';
  import './hoop-legacy-theme.css';

  let {
    saves,
    loading,
    busy,
    busyLabel,
    feedback,
    onOpen,
    onCreate,
    onArchive,
    onResume,
    onExport,
    onImport,
    onDeleteUnavailable,
    onRetry,
    onDismissFeedback,
  }: HoopLegacyLibraryViewProps = $props();

  let confirmDeleteId = $state<string | null>(null);

  const backupLimitLabel = $derived(
    `${String(Math.round(HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES / (1024 * 1024)))} MB`,
  );
  const availableSaves = $derived(
    saves.filter((save): save is HoopLegacyLibraryAvailableSaveView => save.kind === 'available'),
  );
  const unavailableSaves = $derived(
    saves.filter(
      (save): save is HoopLegacyLibraryUnavailableSaveView => save.kind === 'unavailable',
    ),
  );
  const activeSaves = $derived(availableSaves.filter((save) => !save.archived));
  const archivedSaves = $derived(availableSaves.filter((save) => save.archived));

  function run(action: HoopLegacyLibraryAction | undefined): void {
    if (action !== undefined) void action();
  }

  function selectBackup(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file === undefined) return;
    onImport(file);
  }
</script>

<div class="hl-world hl-library-world">
  <PageShell as="section" width="xl" padding="lg" aria-label="Hoop Legacy saves" aria-busy={busy}>
    <div class="hl-library-header">
      <HoopLegacyCourtLines class="hl-library-court" />
      <PageHeader eyebrow="Career mode" title="Hoop Legacy" description="Your saved universes">
        {#snippet actions()}
          <Button tone="primary" disabled={busy} onclick={() => run(onCreate)}>
            <Plus size={16} aria-hidden="true" />
            New universe
          </Button>
        {/snippet}
      </PageHeader>
    </div>

    {#if feedback}
      <Alert
        class="hl-library-feedback"
        tone={feedback.tone === 'positive'
          ? 'success'
          : feedback.tone === 'danger'
            ? 'danger'
            : 'info'}
        title={feedback.title}
      >
        <p class="hl-feedback-message">{feedback.message}</p>
        {#if feedback.details !== undefined && feedback.details.length > 0}
          <ul class="hl-feedback-details">
            {#each feedback.details as detail (detail)}
              <li>{detail}</li>
            {/each}
          </ul>
        {/if}
        {#snippet actions()}
          {#if feedback.tone === 'danger'}
            <Button tone="secondary" size="sm" onclick={() => run(onRetry)}>
              <RefreshCw size={14} aria-hidden="true" />
              Reload saves
            </Button>
          {/if}
          <Button tone="secondary" size="sm" onclick={onDismissFeedback}>
            <X size={14} aria-hidden="true" />
            Dismiss
          </Button>
        {/snippet}
      </Alert>
    {/if}

    {#if loading}
      <LoadingState
        class="hl-library-loading"
        variant="skeleton"
        title="Reading your saves"
        message="Checking this device for Hoop Legacy universes."
        lines={3}
      />
    {:else if saves.length === 0}
      <EmptyState
        class="hl-library-empty"
        title="No universes yet"
        message="Start with an era and a career path. The save appears here as soon as the league is created."
      >
        {#snippet actions()}
          <Button tone="primary" disabled={busy} onclick={() => run(onCreate)}>
            <Plus size={16} aria-hidden="true" />
            Create your first universe
          </Button>
        {/snippet}
      </EmptyState>
    {:else}
      <section class="hl-shelf" aria-labelledby="hl-shelf-title">
        <div class="hl-shelf-head">
          <h2 id="hl-shelf-title">Active saves</h2>
          <span class="hl-shelf-count">
            {activeSaves.length}
            {activeSaves.length === 1 ? 'universe' : 'universes'}
          </span>
        </div>

        {#if activeSaves.length === 0}
          <p class="hl-shelf-empty">
            {availableSaves.length === 0
              ? 'No playable saves yet. Start a new universe to begin.'
              : 'Every save is archived. Resume one below to keep playing.'}
          </p>
        {:else}
          <ul class="hl-save-list">
            {#each activeSaves as save (save.id)}
              {@render saveRow(save)}
            {/each}
          </ul>
        {/if}
      </section>

      {#if archivedSaves.length > 0}
        <section class="hl-shelf hl-shelf-archived" aria-labelledby="hl-archived-title">
          <div class="hl-shelf-head">
            <h2 id="hl-archived-title">Archived</h2>
            <span class="hl-shelf-count">Kept on this device</span>
          </div>
          <ul class="hl-save-list">
            {#each archivedSaves as save (save.id)}
              {@render saveRow(save)}
            {/each}
          </ul>
        </section>
      {/if}

      {#if unavailableSaves.length > 0}
        <section class="hl-shelf hl-shelf-unavailable" aria-labelledby="hl-unavailable-title">
          <div class="hl-shelf-head">
            <h2 id="hl-unavailable-title">Earlier saves</h2>
            <span class="hl-shelf-count">New career required</span>
          </div>
          <p class="hl-shelf-note">
            V1.5 needs a new career. These saves were made in an earlier format, so they cannot be
            opened or restored here. They stay on this device, unchanged, until you delete them.
            Start a new universe to keep playing.
          </p>
          <ul class="hl-save-list">
            {#each unavailableSaves as save (save.id)}
              {@render unavailableRow(save)}
            {/each}
          </ul>
        </section>
      {/if}
    {/if}

    <Disclosure
      class="hl-import"
      summary="Restore a backup"
      meta={`Hoop Legacy JSON · up to ${backupLimitLabel}`}
    >
      <p class="hl-import-copy">
        Restoring adds a copy beside your current saves. A backup that matches a save already on
        this device is refused instead of overwriting it.
      </p>
      <label class="hl-import-control">
        <span>Choose a backup file</span>
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onchange={selectBackup}
        />
      </label>
      {#if busy && busyLabel}
        <p class="hl-import-status" role="status">{busyLabel}…</p>
      {/if}
    </Disclosure>

    <p class="hl-library-note">
      Saves live in this browser's local storage. Download a backup before clearing site data or
      moving to another device.
    </p>
  </PageShell>
</div>

{#snippet saveRow(save: HoopLegacyLibraryAvailableSaveView)}
  <li class="hl-save" data-current={save.current} data-archived={save.archived}>
    <div class="hl-save-stamp">
      <span class="hl-save-season">{save.seasonLabel}</span>
      <span class="hl-save-era">{save.eraLabel}</span>
    </div>

    <div class="hl-save-body">
      <div class="hl-save-title-row">
        <h3 class="hl-save-name">{save.name}</h3>
        {#if save.current}
          <Badge tone="accent">Current save</Badge>
        {/if}
        {#if save.archived}
          <Badge>Archived</Badge>
        {/if}
      </div>
      <p class="hl-save-meta">
        <span>{save.leagueLabel}</span>
        <span aria-hidden="true">·</span>
        <span>{save.statusLabel}</span>
        <span aria-hidden="true">·</span>
        <span>{save.updatedLabel}</span>
      </p>
      {#if save.seasonProgress !== null}
        <progress
          class="hl-save-progress"
          aria-label={`${save.name} regular-season league progress`}
          value={save.seasonProgress.played}
          max={save.seasonProgress.total}
        ></progress>
      {/if}
    </div>

    <div class="hl-save-actions">
      <Button tone="primary" size="sm" disabled={busy} onclick={() => onOpen(save.id)}>Open</Button>
      <Button tone="secondary" size="sm" disabled={busy} onclick={() => onExport(save.id)}>
        <Download size={14} aria-hidden="true" />
        Backup
      </Button>
      {#if save.archived}
        <Button tone="ghost" size="sm" disabled={busy} onclick={() => onResume(save.id)}>
          <RotateCcw size={14} aria-hidden="true" />
          Resume
        </Button>
      {:else}
        <Button tone="ghost" size="sm" disabled={busy} onclick={() => onArchive(save.id)}>
          <Archive size={14} aria-hidden="true" />
          Archive
        </Button>
      {/if}
    </div>
  </li>
{/snippet}

{#snippet unavailableRow(save: HoopLegacyLibraryUnavailableSaveView)}
  <li class="hl-save hl-save-unavailable" data-unavailable="true">
    <div class="hl-save-stamp" aria-hidden="true">
      <span class="hl-save-season">Earlier format</span>
      <span class="hl-save-era">Not playable</span>
    </div>

    <div class="hl-save-body">
      <div class="hl-save-title-row">
        <h3 class="hl-save-name">{save.label}</h3>
        <Badge>New career required</Badge>
      </div>
      <p class="hl-save-meta">
        This save cannot be opened, archived, or exported in this version. Create a new universe to
        play; this save remains untouched until you delete it.
      </p>
      {#if confirmDeleteId === save.id}
        <Alert class="hl-save-confirm" tone="warning" title={`Delete “${save.label}”?`}>
          This permanently removes “{save.label}” from this device. Your other saves are not
          affected.
          {#snippet actions()}
            <Button tone="secondary" size="sm" onclick={() => (confirmDeleteId = null)}>
              Keep save
            </Button>
            <Button
              tone="danger"
              size="sm"
              disabled={busy}
              onclick={() => {
                confirmDeleteId = null;
                onDeleteUnavailable(save.id);
              }}>Delete save</Button
            >
          {/snippet}
        </Alert>
      {/if}
    </div>

    <div class="hl-save-actions">
      <Button
        tone="danger"
        size="sm"
        disabled={busy}
        aria-label={`Delete ${save.label}`}
        onclick={() => {
          confirmDeleteId = save.id;
        }}
      >
        Delete
      </Button>
    </div>
  </li>
{/snippet}

<style>
  .hl-library-world {
    padding-bottom: 2.5rem;
  }

  .hl-library-header {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    padding: clamp(1.15rem, 4vw, 2.6rem);
    border-block: 1px solid var(--hl-line-strong);
    border-inline-start: 3px solid var(--hl-gold);
    background: linear-gradient(110deg, var(--hl-panel), var(--hl-panel-raised));
  }

  .hl-library-header :global(.hl-library-court) {
    position: absolute;
    z-index: -1;
    inset-block-start: 50%;
    inset-inline-end: -2rem;
    width: clamp(15rem, 45%, 32rem);
    transform: translateY(-50%) rotate(-9deg);
    color: color-mix(in srgb, var(--hl-focus) 24%, transparent);
    pointer-events: none;
  }

  :global(.hl-library-feedback) {
    margin-top: 1.25rem;
  }

  .hl-feedback-message {
    margin: 0;
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .hl-feedback-details {
    display: grid;
    gap: 0.15rem;
    margin: 0.45rem 0 0;
    padding-left: 1rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.68rem;
    line-height: 1.5;
  }

  :global(.hl-library-loading),
  :global(.hl-library-empty) {
    margin-top: 1.5rem;
  }

  .hl-shelf {
    margin-top: 1.75rem;
  }

  .hl-shelf-archived,
  .hl-shelf-unavailable {
    margin-top: 2rem;
  }

  .hl-shelf-unavailable {
    padding-top: 0.25rem;
    border-top: 1px solid color-mix(in srgb, var(--hl-negative) 35%, transparent);
  }

  .hl-shelf-note {
    max-width: 72ch;
    margin: 0;
    padding: 0.95rem 0 0.25rem;
    color: var(--hl-muted);
    font-size: 0.78rem;
    line-height: 1.55;
  }

  .hl-shelf-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    padding-bottom: 0.55rem;
    border-bottom: 1px solid var(--hl-line-strong);
  }

  .hl-shelf-head h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 900;
    letter-spacing: 0.04em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hl-shelf-count {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hl-shelf-empty {
    margin: 0;
    padding: 1.25rem 0;
    color: var(--hl-muted);
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .hl-save-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hl-save {
    display: grid;
    grid-template-columns: 8.5rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 1rem 1.25rem;
    padding: 1.05rem 0.25rem;
    border-bottom: 1px solid var(--hl-line);
  }

  .hl-save[data-current='true'] {
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--hl-gold) 9%, transparent),
      transparent 62%
    );
    box-shadow: inset 3px 0 0 var(--hl-gold);
  }

  .hl-save[data-archived='true'] .hl-save-name {
    color: var(--hl-muted);
  }

  .hl-save[data-unavailable='true'] {
    align-items: start;
  }

  .hl-save-unavailable .hl-save-season {
    color: var(--hl-muted);
  }

  :global(.hl-save-confirm) {
    margin-top: 0.6rem;
  }

  .hl-save-stamp {
    display: grid;
    gap: 0.15rem;
    padding-left: 0.75rem;
  }

  .hl-save-season {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.2;
  }

  .hl-save-era {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-save-body {
    display: grid;
    min-width: 0;
    gap: 0.2rem;
  }

  .hl-save-progress {
    width: min(100%, 20rem);
    height: 0.35rem;
    margin-block-start: 0.3rem;
    accent-color: var(--hl-gold);
  }

  .hl-save-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }

  .hl-save-name {
    margin: 0;
    overflow-wrap: anywhere;
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 900;
    letter-spacing: 0.01em;
    line-height: 1.02;
    text-transform: uppercase;
  }

  .hl-save-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.3rem;
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hl-save-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.4rem;
  }

  :global(.hl-import) {
    margin-top: 2.25rem;
  }

  .hl-import-copy {
    max-width: 68ch;
    margin: 0 0 0.85rem;
    color: var(--hl-muted);
    font-size: 0.78rem;
    line-height: 1.55;
  }

  .hl-import-control {
    display: grid;
    gap: 0.4rem;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-import-control input {
    width: 100%;
    padding: 0.55rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.55rem;
    background: var(--hl-panel-raised);
    color: var(--hl-paper);
    font-family: var(--font-sans);
    font-size: 0.78rem;
    letter-spacing: 0;
    text-transform: none;
  }

  .hl-import-control input:focus-visible {
    outline: 2px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-import-control input::file-selector-button {
    margin-right: 0.65rem;
    padding: 0.35rem 0.7rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.4rem;
    background: var(--hl-surface-3);
    color: var(--hl-paper);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }

  .hl-import-status {
    margin: 0.65rem 0 0;
    color: var(--hl-focus);
    font-size: 0.72rem;
  }

  .hl-library-note {
    max-width: 70ch;
    margin-top: 2rem;
    color: var(--hl-muted);
    font-size: 0.68rem;
    line-height: 1.55;
  }

  @media (max-width: 900px) {
    .hl-save {
      grid-template-columns: minmax(0, 1fr);
      gap: 0.65rem;
    }

    .hl-save-stamp {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0.5rem;
      padding-left: 0.4rem;
    }

    .hl-save-body {
      padding-left: 0.4rem;
    }

    .hl-save-actions {
      justify-content: flex-start;
      padding-left: 0.4rem;
    }
  }

  @media (max-width: 560px) {
    .hl-save {
      padding: 0.95rem 0;
    }

    .hl-save-name {
      font-size: 1.3rem;
    }

    .hl-save-actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
    }

    .hl-save-actions :global(.ui-btn) {
      width: 100%;
    }

    .hl-save-actions :global(.ui-btn:first-child) {
      grid-column: 1 / -1;
    }
  }
</style>
