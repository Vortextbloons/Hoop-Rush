<script lang="ts">
  import { Archive, Download, Plus, RefreshCw, RotateCcw, X } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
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

<div class="hl-world">
  <PageShell as="section" width="full" padding="lg" aria-label="Hoop Legacy saves" aria-busy={busy}>
    <section class="hl-title-screen hl-enter" aria-labelledby="hl-library-title">
      <span
        class="pointer-events-none absolute top-1/2 right-0 hidden w-[36rem] -translate-y-1/2 text-[var(--hl-team-bright)] opacity-[0.16] md:block"
        aria-hidden="true"
      >
        <HoopLegacyCourtLines />
      </span>
      <p class="hl-kick">Career mode</p>
      <h1 id="hl-library-title" class="hl-title-screen-title">Hoop <span>Legacy</span></h1>
      <p class="hl-masthead-desc mt-3">
        Your saved universes. Build a player, take the leap, and write a career that stays on this
        device.
      </p>
      <div class="hl-actions">
        <Button tone="primary" disabled={busy} onclick={() => run(onCreate)}>
          <Plus size={16} aria-hidden="true" />
          New universe
        </Button>
      </div>
    </section>

    {#if feedback}
      <Alert
        class="mt-4"
        tone={feedback.tone === 'positive'
          ? 'success'
          : feedback.tone === 'danger'
            ? 'danger'
            : 'info'}
        title={feedback.title}
      >
        <p>{feedback.message}</p>
        {#if feedback.details !== undefined && feedback.details.length > 0}
          <ul class="mt-2 list-disc pl-5">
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
      <div class="mt-4">
        <LoadingState
          variant="skeleton"
          title="Reading your saves"
          message="Checking this device for Hoop Legacy universes."
          lines={3}
        />
      </div>
    {:else if saves.length === 0}
      <div class="mt-4">
        <EmptyState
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
      </div>
    {:else}
      <section class="mt-6" aria-labelledby="hl-shelf-title">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="hl-shelf-title" class="font-display text-xl font-extrabold uppercase">
            Active saves
          </h2>
          <span class="hl-muted font-mono text-xs font-bold uppercase tracking-widest">
            {activeSaves.length}
            {activeSaves.length === 1 ? 'universe' : 'universes'}
          </span>
        </div>

        {#if activeSaves.length === 0}
          <p class="hl-note">
            {availableSaves.length === 0
              ? 'No playable saves yet. Start a new universe to begin.'
              : 'Every save is archived. Resume one below to keep playing.'}
          </p>
        {:else}
          <ul class="mt-3 grid list-none gap-3 p-0">
            {#each activeSaves as save (save.id)}
              {@render saveRow(save)}
            {/each}
          </ul>
        {/if}
      </section>

      {#if archivedSaves.length > 0}
        <section class="mt-6 opacity-80" aria-labelledby="hl-archived-title">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="hl-archived-title" class="font-display text-xl font-extrabold uppercase">
              Archived
            </h2>
            <span class="hl-muted font-mono text-xs font-bold uppercase tracking-widest">
              Kept on this device
            </span>
          </div>
          <ul class="mt-3 grid list-none gap-3 p-0">
            {#each archivedSaves as save (save.id)}
              {@render saveRow(save)}
            {/each}
          </ul>
        </section>
      {/if}

      {#if unavailableSaves.length > 0}
        <section class="mt-6" aria-labelledby="hl-unavailable-title">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="hl-unavailable-title" class="font-display text-xl font-extrabold uppercase">
              Earlier saves
            </h2>
            <span class="hl-muted font-mono text-xs font-bold uppercase tracking-widest">
              New career required
            </span>
          </div>
          <p class="hl-note">
            V1.5 needs a new career. These saves were made in an earlier format, so they cannot be
            opened or restored here. They stay on this device, unchanged, until you delete them.
            Start a new universe to keep playing.
          </p>
          <ul class="mt-3 grid list-none gap-3 p-0">
            {#each unavailableSaves as save (save.id)}
              {@render unavailableRow(save)}
            {/each}
          </ul>
        </section>
      {/if}
    {/if}

    <Disclosure
      class="mt-6"
      summary="Restore a backup"
      meta={`Hoop Legacy JSON · up to ${backupLimitLabel}`}
    >
      <p class="hl-copy">
        Restoring adds a copy beside your current saves. A backup that matches a save already on
        this device is refused instead of overwriting it.
      </p>
      <label class="hl-field mt-3 max-w-md">
        <span class="hl-field-label">Choose a backup file</span>
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onchange={selectBackup}
        />
      </label>
      {#if busy && busyLabel}
        <p class="hl-note" role="status">{busyLabel}…</p>
      {/if}
    </Disclosure>

    <p class="hl-note">
      Saves live in this browser's local storage. Download a backup before clearing site data or
      moving to another device.
    </p>
  </PageShell>
</div>

{#snippet saveRow(save: HoopLegacyLibraryAvailableSaveView)}
  <li
    class="hl-save-card grid gap-0 sm:grid-cols-[9rem_minmax(0,1fr)_auto] sm:items-stretch"
    data-current={save.current}
    data-archived={save.archived}
  >
    <div class="hl-save-season">
      <strong>{save.seasonLabel}</strong>
      <span>{save.eraLabel}</span>
    </div>

    <div class="min-w-0 p-4">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="font-display text-xl font-extrabold uppercase">{save.name}</h3>
        {#if save.current}
          <Badge tone="accent">Current save</Badge>
        {/if}
        {#if save.archived}
          <Badge>Archived</Badge>
        {/if}
      </div>
      <p class="hl-muted mt-1 text-sm">
        <span>{save.leagueLabel}</span>
        <span aria-hidden="true"> · </span>
        <span>{save.statusLabel}</span>
        <span aria-hidden="true"> · </span>
        <span>{save.updatedLabel}</span>
      </p>
      {#if save.seasonProgress !== null}
        <div class="mt-3 flex max-w-sm items-center gap-3">
          <progress
            class="h-2 min-w-0 flex-1 accent-[var(--hl-gold)]"
            aria-label={`${save.name} regular-season league progress`}
            value={save.seasonProgress.played}
            max={save.seasonProgress.total}
          ></progress>
          <span class="hl-muted font-mono text-[0.68rem] font-bold">
            {save.seasonProgress.played}/{save.seasonProgress.total}
          </span>
        </div>
      {/if}
    </div>

    <div
      class="flex flex-wrap items-center gap-1.5 border-t border-[var(--hl-line)] p-4 sm:flex-col sm:items-stretch sm:justify-center sm:border-t-0 sm:border-l"
    >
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
  <li
    class="hl-card grid gap-3 opacity-75 sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:items-center"
    data-unavailable="true"
  >
    <div class="grid gap-0.5" aria-hidden="true">
      <span class="font-display text-xl font-black">Earlier format</span>
      <span class="hl-muted font-mono text-[0.62rem] font-bold uppercase tracking-widest">
        Not playable
      </span>
    </div>

    <div class="min-w-0">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="font-display text-lg font-extrabold uppercase">{save.label}</h3>
        <Badge>New career required</Badge>
      </div>
      <p class="hl-muted mt-1 text-sm">
        This save cannot be opened, archived, or exported in this version. Create a new universe to
        play; this save remains untouched until you delete it.
      </p>
      {#if confirmDeleteId === save.id}
        <Alert class="mt-3" tone="warning" title={`Delete “${save.label}”?`}>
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

    <div class="flex flex-wrap gap-1.5 sm:justify-end">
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
