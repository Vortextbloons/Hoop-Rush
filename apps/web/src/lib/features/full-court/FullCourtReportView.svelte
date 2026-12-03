<script lang="ts">
  import { buildFullCourtNotableMoments, type FullCourtPlayerSeasonRow } from '@hoop-rush/engine';
  import { Coins } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import type { FullCourtHistoryEntryView } from './full-court-history-presentation.ts';
  import type { FullCourtReportData } from './full-court-report-data.ts';
  import FullCourtReportAchievements from './FullCourtReportAchievements.svelte';
  import FullCourtReportPlayoffs from './FullCourtReportPlayoffs.svelte';
  import FullCourtReportRoster from './FullCourtReportRoster.svelte';
  import FullCourtReportStats from './FullCourtReportStats.svelte';
  import FullCourtReportSummary from './FullCourtReportSummary.svelte';

  export type FullCourtReportTab = 'summary' | 'roster' | 'stats' | 'achievements' | 'playoffs';

  let {
    entry,
    data,
    art = null,
  }: {
    entry: FullCourtHistoryEntryView;
    data: FullCourtReportData;
    art?: FullCourtArt | null;
  } = $props();

  const tabs = [
    { value: 'summary', label: 'Summary' },
    { value: 'roster', label: 'Roster' },
    { value: 'stats', label: 'Stats & Awards' },
    { value: 'achievements', label: 'Achievements' },
    { value: 'playoffs', label: 'Playoffs' },
  ] as const satisfies readonly {
    value: FullCourtReportTab;
    label: string;
  }[];

  let activeTab = $state<FullCourtReportTab>('summary');

  const userTeam = $derived(
    data.seasonFacts.teams.find((team) => team.teamId === data.userTeamId) ?? null,
  );
  const identity = $derived(
    userTeam === null || art === null ? null : art.teamFor(userTeam.teamId),
  );
  const userRow = $derived(
    [...data.standings.west, ...data.standings.east].find(
      (row) => row.teamId === data.userTeamId,
    ) ?? null,
  );
  const rosterStats = $derived<readonly FullCourtPlayerSeasonRow[]>(
    data.playerRows.filter((row) => row.teamId === data.userTeamId),
  );
  const moments = $derived(
    buildFullCourtNotableMoments({
      teams: data.seasonFacts.teams,
      userTeamId: data.userTeamId,
      regularScores: data.regularScores,
      series: data.bracket.series,
    }),
  );
</script>

<section class="report" aria-label="Final report">
  <header class="report-header">
    <div class="flex min-w-0 items-center gap-3">
      {#if identity !== null && art !== null}
        <TeamLogo
          manifest={art.manifest}
          franchiseId={identity.franchiseId}
          teamExternalId={identity.teamExternalId}
          alt=""
          className="h-12 w-12"
          eager
        />
      {/if}
      <div class="min-w-0">
        <p class="ui-label">Full Court · Final report</p>
        <h1
          class="font-display mt-0.5 truncate text-3xl font-extrabold tracking-tight uppercase sm:text-4xl"
        >
          {entry.teamName}
        </h1>
        <p class="ui-micro mt-1">
          Point diff {entry.pointDiffLabel} · {entry.championName === entry.teamName
            ? 'you won the title'
            : `champion: ${entry.championName}`}
        </p>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <span class="report-pill">
        {entry.regularRecordLabel} · #{userRow?.seed ?? '—'}
        {userRow === null ? '' : userRow.conference === 'east' ? 'East' : 'West'}
      </span>
      <Badge tone={entry.playoffTone}>{entry.playoffLabel}</Badge>
      <Badge class={entry.capStatusClass}>{entry.capStatusLabel}</Badge>
    </div>
  </header>

  {#if entry.achievements.length > 0}
    <div class="report-achievements">
      {#each entry.achievements.slice(0, 4) as achievement (achievement.id)}
        <span class="report-achievement">{achievement.name}</span>
      {/each}
      {#if entry.achievements.length > 4}
        <span class="report-achievement report-achievement-more">
          +{entry.achievements.length - 4} more
        </span>
      {/if}
    </div>
  {/if}

  <div class="report-tabs" role="tablist" aria-label="Final report sections">
    {#each tabs as tab (tab.value)}
      <button
        type="button"
        role="tab"
        id={`report-tab-${tab.value}`}
        aria-selected={activeTab === tab.value}
        aria-controls={`report-panel-${tab.value}`}
        class="report-tab"
        onclick={() => (activeTab = tab.value)}
      >
        {tab.label}
      </button>
    {/each}
  </div>

  <div
    id={`report-panel-${activeTab}`}
    role="tabpanel"
    aria-labelledby={`report-tab-${activeTab}`}
    class="report-panel"
  >
    {#if activeTab === 'summary'}
      <FullCourtReportSummary
        {entry}
        {rosterStats}
        {userRow}
        awards={data.awards}
        {art}
        topMoments={moments.userMoments.slice(0, 3)}
      />
    {:else if activeTab === 'roster'}
      <FullCourtReportRoster {entry} {data} {art} />
    {:else if activeTab === 'stats'}
      <FullCourtReportStats
        awards={data.awards}
        {rosterStats}
        userTeamId={data.userTeamId}
        standings={data.standings}
        {art}
        {moments}
      />
    {:else if activeTab === 'achievements'}
      <FullCourtReportAchievements {entry} runId={data.record.runId} />
    {:else}
      <FullCourtReportPlayoffs {entry} {data} {art} />
    {/if}
  </div>

  <footer class="report-footer">
    <div class="flex items-center gap-2 text-muted-foreground">
      <Coins size={13} aria-hidden="true" />
      <span class="ui-micro">
        {entry.warChestSpentLabel} spent · {entry.warChestRemainingLabel} left
      </span>
    </div>
    <p class="ui-micro">
      {data.record.completedAtIso.slice(0, 10)} · run {data.record.runId.slice(0, 8)}
    </p>
  </footer>
</section>

<style>
  .report {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
  }

  /* Same header hierarchy as the in-game Full Court season header. */
  .report-header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .report-pill {
    padding: 0.3rem 0.7rem;
    border: 1px solid color-mix(in srgb, var(--color-accent) 42%, transparent);
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    color: var(--color-accent);
    font-family: var(--font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .report-achievements {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .report-achievement {
    padding: 0.15rem 0.5rem;
    border: 1px solid color-mix(in srgb, var(--color-accent) 45%, transparent);
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    color: var(--color-accent);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .report-achievement-more {
    border-color: var(--color-line-soft);
    background: transparent;
    color: var(--color-muted-foreground);
  }

  /* Match the season hub's tab strip. */
  .report-tabs {
    display: flex;
    gap: 0.25rem;
    overflow-x: auto;
    border-bottom: 1px solid var(--color-line-soft);
    padding-bottom: 0.5rem;
    scrollbar-width: none;
  }
  .report-tabs::-webkit-scrollbar {
    display: none;
  }
  .report-tab {
    display: inline-flex;
    min-height: 2.25rem;
    flex: none;
    align-items: center;
    justify-content: center;
    padding: 0 0.8rem;
    border-radius: 0.5rem;
    color: var(--color-muted-foreground);
    font-family: var(--font-display);
    font-size: 0.875rem;
    font-weight: 800;
    letter-spacing: 0.025em;
    text-transform: uppercase;
    white-space: nowrap;
    cursor: pointer;
    outline: none;
    transition:
      color 150ms ease,
      background-color 150ms ease;
  }
  .report-tab:hover {
    background: var(--color-surface-2);
    color: var(--color-foreground);
  }
  .report-tab[aria-selected='true'] {
    background: var(--color-primary);
    color: var(--color-primary-foreground);
  }
  .report-tab:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: 2px;
  }

  .report-panel {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 0.75rem;
  }

  .report-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding-top: 0.35rem;
  }

  @media (prefers-reduced-motion: reduce) {
    .report-tab {
      transition: none;
    }
  }
</style>
