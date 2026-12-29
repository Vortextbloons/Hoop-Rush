<script lang="ts">
  import { capRushConferenceRoundName } from '@hoop-rush/data-contracts';
  import LeagueBracket from '#lib/components/basketball/LeagueBracket.svelte';
  import LeagueFinishPanel from '#lib/components/basketball/LeagueFinishPanel.svelte';
  import SeriesRecap from '#lib/components/screens/SeriesRecap.svelte';
  import type { SeriesRecapGame } from '#lib/components/ui/types.js';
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

  const recapGames = $derived.by((): SeriesRecapGame[] =>
    userSeries.map((series) => {
      const opponentId = series.highTeamId === userTeamId ? series.lowTeamId : series.highTeamId;
      const won = seriesWins(series, userTeamId);
      const lost = seriesWins(series, opponentId);
      return {
        gameNumber: series.round,
        won: won > lost,
        score: `${won}–${lost}`,
        standout: capRushConferenceRoundName(series.round),
        note: `vs ${teamNameOf(opponentId)}`,
      };
    }),
  );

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
    <SeriesRecap class="mt-3" games={recapGames} label="Your series" />
  </Panel>
{/if}
