<script lang="ts">
  import { onMount } from 'svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import { getUniversePersistence, persistenceErrorMessage } from '#lib/persistence.ts';
  import { profileDisplayName, summarizeUniverseProfile, type UniverseProfileSummary } from '#lib/saves/view-models.ts';

  let loading = $state(true);
  let loadError = $state<string | null>(null);
  let draftName = $state('');
  let savedName = $state('');
  let updatedAtLabel = $state<string | null>(null);
  let stats = $state<UniverseProfileSummary | null>(null);
  let saving = $state(false);
  let saveError = $state<string | null>(null);
  let saveSuccess = $state(false);

  async function loadProfile(): Promise<void> {
    loading = true;
    loadError = null;
    try {
      const { repository } = getUniversePersistence();
      const [profile, summaries, history] = await Promise.all([
        repository.loadOrCreateProfile(),
        repository.listSummaries(),
        repository.listHistory(100),
      ]);
      draftName = profileDisplayName(profile);
      savedName = draftName;
      stats = summarizeUniverseProfile(summaries, history);
    } catch (error) {
      loadError = persistenceErrorMessage(error);
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void loadProfile();
  });

  async function saveProfile(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const name = draftName.trim();
    if (name === '') {
      saveError = 'Enter a display name first.';
      saveSuccess = false;
      return;
    }
    saving = true;
    saveError = null;
    saveSuccess = false;
    try {
      const { repository } = getUniversePersistence();
      const updated = await repository.updateProfile(name);
      savedName = profileDisplayName(updated);
      draftName = savedName;
      updatedAtLabel = updated.updatedAtIso;
      saveSuccess = true;
    } catch (error) {
      saveError = persistenceErrorMessage(error);
    } finally {
      saving = false;
    }
  }

  const nameUnchanged = $derived(draftName.trim() === savedName);
</script>

<PageShell as="section" width="lg" padding="lg" aria-label="Profile">
  <SectionHeading
    level={1}
    title="Profile"
    description="Your name and career line in the Universe edition — tracked separately from your legacy profile."
  />

  {#if loading}
    <div class="mt-6">
      <LoadingState title="Loading profile" message="Opening your Universe edition profile." variant="text" />
    </div>
  {:else if loadError !== null}
    <Alert tone="danger" title="Profile couldn’t be loaded" class="mt-6">
      {loadError}
      <span class="block mt-2">
        <Button tone="secondary" size="sm" onclick={() => void loadProfile()}>Try again</Button>
      </span>
    </Alert>
  {:else}
    <Panel as="section" padding="md" class="mt-6" aria-label="Display name">
      <h2 class="font-display text-xl font-bold tracking-tight uppercase">Display name</h2>
      <p class="mt-1 text-[0.9375rem] leading-relaxed text-muted-foreground">
        Shown across this edition. Changing it here never touches your legacy profile.
      </p>
      <form class="profile-form" onsubmit={saveProfile}>
        <label class="sr-only" for="profile-display-name">Display name</label>
        <input id="profile-display-name" type="text" bind:value={draftName} maxlength="64" autocomplete="nickname" disabled={saving} />
        <Button type="submit" tone="primary" loading={saving} disabled={nameUnchanged || draftName.trim() === ''}>Save name</Button>
      </form>
      {#if updatedAtLabel !== null}
        <p class="profile-updated">Last updated {updatedAtLabel}</p>
      {/if}
    </Panel>

    {#if saveError !== null}
      <Alert tone="danger" title="Name not saved" class="mt-4">{saveError}</Alert>
    {/if}
    {#if saveSuccess}
      <Alert tone="success" title="Profile saved" class="mt-4">Your display name is now “{savedName}” in this edition.</Alert>
    {/if}

    {#if stats !== null}
      <section aria-labelledby="career-heading" class="mt-6">
        <h2 id="career-heading" class="font-display text-xl font-bold tracking-tight uppercase">Career in this edition</h2>
        <dl class="profile-stats">
          <StatTile label="Saved seasons" value={stats.saveCount} note="Live save slots" surface="tile" />
          <StatTile label="Completed seasons" value={stats.completedCount} note="Finished campaigns" surface="tile" />
          <StatTile
            label="Best record"
            value={stats.bestRecordLabel ?? '—'}
            note={stats.bestRecord === null ? 'No games recorded yet' : 'Wins-losses across a completed run'}
            surface="tile"
          />
          <StatTile label="Career record" value={`${stats.totalWins}-${stats.totalLosses}`} note="Completed runs only" surface="tile" />
        </dl>
        {#if stats.saveCount === 0 && stats.completedCount === 0}
          <EmptyState
            class="mt-4"
            title="No seasons yet"
            message="Start a run in any mode and your saved seasons and completed campaigns will be counted here."
          />
        {/if}
      </section>
    {/if}

    <Panel as="section" padding="md" class="mt-6" aria-label="Separate profile note">
      <h2 class="font-display text-xl font-bold tracking-tight uppercase">Separate from Legacy</h2>
      <p class="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
        This profile lives in the Universe edition’s own database. Legacy badges, achievements, and names stay with the legacy edition —
        nothing carries over, and nothing here overwrites it.
      </p>
    </Panel>
  {/if}
</PageShell>

<style>
  .profile-form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.875rem;
  }
  .profile-form input {
    min-height: var(--ui-control-height-sm);
    min-width: min(16rem, 100%);
    padding: 0.3125rem 0.625rem;
    border: 1px solid var(--color-line-strong);
    border-radius: var(--ui-control-radius);
    background: var(--color-surface-2);
    color: var(--color-foreground);
    font-size: 0.9375rem;
  }
  .profile-updated {
    margin: 0.625rem 0 0;
    color: var(--color-muted-foreground);
    font-size: 0.8125rem;
  }
  .profile-stats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: 0.75rem;
    margin-top: 0.875rem;
  }
</style>
