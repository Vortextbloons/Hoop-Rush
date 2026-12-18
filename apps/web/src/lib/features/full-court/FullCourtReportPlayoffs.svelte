<script lang="ts">
  import { capRushConferenceRoundName } from '@hoop-rush/data-contracts';
  import LeagueBracket from '#lib/components/basketball/LeagueBracket.svelte';
  import LeagueFinishPanel from '#lib/components/basketball/LeagueFinishPanel.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import { useFullCourtManifest } from './full-court-manifest.svelte.ts';
  import type { FullCourtHistoryEntryView } from './full-court-history-presentation.ts';
  import type { FullCourtReportData } from './full-court-report-data.ts';

  let {
    entry,
    data,
    art = null,
  }: {
    entry: FullCourtHistoryEntryView;
    data: FullCourtReportData;
    art?: FullCourtArt | null;
  } = $props();

  const manifestState = useFullCourtManifest();

  const userTeamId = $derived(data.userTeamId);
  const teamsById = $derived(
    new Map(data.seasonFacts.teams.map((team) => [team.teamId, team.displayName])),
  );
  const bracket = $derived(data.bracket);
  const userSeries = $derived(
    bracket.series.filter(
      (series) => series.highTeamId === userTeamId || series.lowTeamId === userTeamId,
    ),
  );
  const championId = $derived(bracket.championTeamId);
  const championIdentity = $derived(
    championId === null || art === null ? null : art.teamFor(championId),
  );

  function teamNameOf(teamId: string): string {
    return teamsById.get(teamId) ?? teamId;
  }

  function seriesWins(series: (typeof userSeries)[number], teamId: string): number {
    return series.games.filter((game) => game.winnerTeamId === teamId).length;
  }

  const finishCopy = $derived(
    entry.playoffStatus === 'champion'
      ? 'You won all four rounds and lifted the title.'
      : entry.playoffStatus === 'eliminated'
        ? `Your run ended in the ${capRushConferenceRoundName(entry.seriesWon + 1)}.`
        : 'Your team missed the top eight in its conference.',
  );
</script>

<LeagueFinishPanel
  championName={entry.championName}
  label={entry.playoffStatus === 'champion' ? 'Champions' : 'Champion'}
  copy={finishCopy}
  ariaLabel="Postseason finish"
>
  {#snippet logo()}
    {#if championIdentity !== null && art !== null}
      <TeamLogo
        manifest={art.manifest}
        franchiseId={championIdentity.franchiseId}
        teamExternalId={championIdentity.teamExternalId}
        alt=""
        className="h-9 w-9"
        eager
      />
    {/if}
  {/snippet}
  {#snippet badges()}
    <Badge tone={entry.playoffTone}>{entry.playoffLabel}</Badge>
    <Badge tone="primary">{entry.seriesWon} series won</Badge>
  {/snippet}
</LeagueFinishPanel>

{#if bracket.series.length > 0}
  <LeagueBracket
    series={bracket.series}
    entries={[...data.standings.west, ...data.standings.east]}
    manifest={manifestState.manifest}
    {userTeamId}
    ariaLabel="Final playoff bracket"
    eyebrow="Bracket"
    title="Every series"
  />
{:else}
  <Panel as="section" padding="md" aria-label="Bracket unavailable">
    <SectionHeading eyebrow="Bracket" title="No bracket was saved" level={2} size="sm" />
    <p class="mt-2 text-xs leading-relaxed text-muted-foreground">
      This run's archive has no playoff series, so the bracket cannot be drawn. The final finish is
      still recorded above.
    </p>
  </Panel>
{/if}

{#if userSeries.length > 0}
  <Panel as="section" padding="md" aria-label="Your series">
    <SectionHeading eyebrow="Your path" title="Series by series" level={2} size="md" />
    <ul class="mt-3 flex flex-col gap-1.5">
      {#each userSeries as series (series.seriesId)}
        {@const opponentId =
          series.highTeamId === userTeamId ? series.lowTeamId : series.highTeamId}
        {@const won = seriesWins(series, userTeamId)}
        {@const lost = seriesWins(series, opponentId)}
        {@const advanced = won > lost}
        <li class="series-row" data-won={advanced}>
          <span class="series-round">{capRushConferenceRoundName(series.round)}</span>
          <span class="series-opponent">
            vs {teamNameOf(opponentId)}
          </span>
          <span class="series-score" data-won={advanced}>{won}–{lost}</span>
        </li>
      {/each}
    </ul>
  </Panel>
{/if}

<style>
  .series-row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.5rem 0.7rem;
    border: 1px solid var(--color-line-soft);
    border-left: 3px solid var(--color-line-strong);
    border-radius: 0.6rem;
    background: var(--color-surface-1);
  }
  .series-row[data-won='true'] {
    border-left-color: var(--color-positive);
  }
  .series-row[data-won='false'] {
    border-left-color: var(--color-negative);
  }
  .series-round {
    flex: none;
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .series-opponent {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    font-size: 0.8rem;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .series-score {
    flex: none;
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .series-score[data-won='true'] {
    color: var(--color-positive);
  }
</style>
