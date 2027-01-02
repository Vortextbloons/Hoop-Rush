<script lang="ts">
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import TeamHeader from '#lib/components/basketball/TeamHeader.svelte';
  import type { FranchiseController } from '#lib/franchise/app-controller.svelte.ts';
  import HistorySection from './HistorySection.svelte';
  import LeagueSection from './LeagueSection.svelte';
  import OffseasonSection from './OffseasonSection.svelte';
  import OverviewSection from './OverviewSection.svelte';
  import RosterSection from './RosterSection.svelte';
  import SettingsSection from './SettingsSection.svelte';
  import TradesSection from './TradesSection.svelte';
  import { phaseLabel, recordForTeam, seasonIndexOf, statusLabel, userTeamOf } from './view-models.ts';

  let { controller, mode }: { controller: FranchiseController; mode: 'franchise' | 'rebuild-rush' } = $props();

  const run = $derived(controller.state);
  const team = $derived(run === null ? undefined : userTeamOf(run));
  const record = $derived(run === null ? { wins: 0, losses: 0 } : recordForTeam(run.season.games, run.userTeamId));
  const saveName = $derived(controller.summaries.find((summary) => summary.runId === run?.runId)?.name ?? null);

  let tab = $state('home');

  const tabs = [
    { value: 'home', label: 'Home' },
    { value: 'roster', label: 'Roster' },
    { value: 'trades', label: 'Trades' },
    { value: 'offseason', label: 'Draft & offseason' },
    { value: 'league', label: 'League' },
    { value: 'history', label: 'History' },
    { value: 'settings', label: 'Settings' },
  ];

  function navigate(next: string): void {
    tab = next;
  }
</script>

{#if run !== null}
  <PageShell as="section" width="xl" padding="lg" aria-label={mode === 'rebuild-rush' ? 'Rebuild Rush hub' : 'Franchise Universe hub'}>
    <div data-mode-accent={mode}>
      <TeamHeader
        displayName={team?.displayName ?? run.userTeamId}
        abbreviation={team?.abbreviation ?? null}
        franchiseId={run.userTeamId}
        conference={team?.conference ?? null}
        wins={record.wins}
        losses={record.losses}
        isUserTeam
        subtitle={`${run.seasonKey} · Season ${seasonIndexOf(run)} · ${phaseLabel(run.phase)} · ${statusLabel(run.status)}${saveName === null ? '' : ` · ${saveName}`}`}
        level={1}
      >
        {#snippet actions()}
          <Button size="sm" variant="chip" disabled={controller.isBusy} onclick={() => controller.backToShelf()}>Back to saves</Button>
        {/snippet}
      </TeamHeader>

      {#if controller.isBusy}
        <p class="busy-line" role="status">{controller.busyLabel}… your save stays put until it finishes.</p>
      {/if}

      {#if controller.error !== null}
        <div class="mt-3">
          <Alert tone="danger" title="That move did not go through">
            {controller.error}
            {#snippet actions()}
              <Button size="sm" variant="chip" onclick={() => (controller.error = null)}>Dismiss</Button>
            {/snippet}
          </Alert>
        </div>
      {/if}
      {#if controller.notice !== null}
        <div class="mt-3">
          <Alert tone="success">
            {controller.notice}
            {#snippet actions()}
              <Button size="sm" variant="chip" onclick={() => (controller.notice = null)}>Dismiss</Button>
            {/snippet}
          </Alert>
        </div>
      {/if}

      <div class="mt-4">
        <SegmentedControl label="Franchise sections" value={tab} options={tabs} onchange={navigate} />
      </div>

      <div class="mt-4">
        {#if tab === 'home'}
          <OverviewSection {controller} onNavigate={navigate} />
        {:else if tab === 'roster'}
          <RosterSection {controller} />
        {:else if tab === 'trades'}
          <TradesSection {controller} />
        {:else if tab === 'offseason'}
          <OffseasonSection {controller} />
        {:else if tab === 'league'}
          <LeagueSection {controller} />
        {:else if tab === 'history'}
          <HistorySection {controller} />
        {:else}
          <SettingsSection {controller} />
        {/if}
      </div>
    </div>
  </PageShell>
{/if}

<style>
  .busy-line {
    margin: 0.5rem 0 0;
    font-size: 0.875rem;
    color: var(--color-muted-foreground);
  }
</style>
