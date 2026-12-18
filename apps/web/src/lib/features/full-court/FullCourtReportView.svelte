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

  let {
    entry,
    data,
    art = null,
  }: {
    entry: FullCourtHistoryEntryView;
    data: FullCourtReportData;
    art?: FullCourtArt | null;
  } = $props();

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

  <div class="report-panel">
    <FullCourtReportSummary
      {entry}
      {rosterStats}
      {userRow}
      awards={data.awards}
      {art}
      topMoments={moments.userMoments.slice(0, 3)}
    />
    <FullCourtReportRoster {data} {moments} {art} />
    <FullCourtReportStats
      awards={data.awards}
      userTeamId={data.userTeamId}
      standings={data.standings}
      {art}
    />
    <FullCourtReportAchievements {entry} runId={data.record.runId} />
    <FullCourtReportPlayoffs {entry} {data} {art} />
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
</style>
