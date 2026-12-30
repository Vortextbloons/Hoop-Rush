<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type {
    HotSeatGameBoxScoreLine,
    HotSeatGameSummary,
    HotSeatState,
    HotSeatTeam,
    RewritePlayoffSeries,
  } from '@hoop-rush/data-contracts';
  import AwardCard from '#lib/components/screens/AwardCard.svelte';
  import SeriesRecap from '#lib/components/screens/SeriesRecap.svelte';
  import type { BracketSeries } from '#lib/components/basketball/playoff-bracket.js';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import type { SeriesRecapGame } from '#lib/components/ui/types.js';
  import HotSeatAwards from './HotSeatAwards.svelte';
  import HotSeatBoxScore from './HotSeatBoxScore.svelte';
  import HotSeatBracket from './HotSeatBracket.svelte';
  import HotSeatLeaders from './HotSeatLeaders.svelte';
  import HotSeatStandings from './HotSeatStandings.svelte';
  import HotSeatTeamSheet from './HotSeatTeamSheet.svelte';
  import { archiveLeaderGroups } from './hot-seat-leaders.ts';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    moodDotColor,
    patienceBandLabel,
    patienceBandTone,
    playoffFinishLabel,
    regularSeasonPacingOf,
    userTeamOf,
  } from './hot-seat-presentation.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  type LeagueSection = 'leaders' | 'standings' | 'awards' | 'playoffs' | 'patience' | 'history';
  let section = $state<LeagueSection>('standings');

  const standings = $derived(controller.standings);
  const standingsLoading = $derived(controller.queryLoading['standings'] === true);
  const standingsError = $derived(controller.queryErrors['standings'] ?? null);
  const patience = $derived(controller.patienceBoard);
  const patienceLoading = $derived(controller.queryLoading['patience'] === true);
  const patienceError = $derived(controller.queryErrors['patience'] ?? null);
  const userTeam = $derived(userTeamOf(run));
  const teamById = $derived(
    new Map<string, HotSeatTeam>(run.teams.map((team) => [team.teamId, team])),
  );
  const latestPlayoffs = $derived(run.playoffs ?? run.history.at(-1)?.playoffs ?? null);
  const viewingCurrentPlayoffs = $derived(run.playoffs !== null && run.playoffs.series.length > 0);
  const userPatience = $derived(
    patience?.players.filter((player) => player.teamId === run.userTeamId) ?? [],
  );

  const seasonProgressLabel = $derived.by(() => {
    const leaderRow = standings?.west[0] ?? standings?.east[0];
    if (leaderRow !== undefined) {
      return `${leaderRow.gamesPlayed} of 82 games played`;
    }
    const pacing = regularSeasonPacingOf(run);
    return run.phase === 'regular-season'
      ? `Game ${pacing.gamesPlayed} of ${pacing.totalGames}`
      : run.seasonKey;
  });

  let selectedTeamId = $state<string | null>(null);
  const selectedTeam = $derived(
    selectedTeamId !== null ? (teamById.get(selectedTeamId) ?? null) : null,
  );
  const selectedStanding = $derived.by(() => {
    if (selectedTeamId === null || standings === null) return null;
    return (
      [...standings.west, ...standings.east].find((row) => row.teamId === selectedTeamId) ?? null
    );
  });
  const selectedConferenceRows = $derived.by(() => {
    if (standings === null || selectedTeam === null) return [];
    return selectedTeam.conference === 'east' ? standings.east : standings.west;
  });

  function openTeam(teamId: string): void {
    selectedTeamId = teamId;
  }

  let selectedSeriesId = $state<string | null>(null);
  const selectedSeries = $derived.by((): RewritePlayoffSeries | null => {
    if (latestPlayoffs === null || latestPlayoffs.series.length === 0) return null;
    if (selectedSeriesId !== null) {
      const found = latestPlayoffs.series.find((entry) => entry.seriesId === selectedSeriesId);
      if (found !== undefined) return found;
    }
    const userSeries = latestPlayoffs.series
      .filter((entry) => entry.highTeamId === run.userTeamId || entry.lowTeamId === run.userTeamId)
      .at(-1);
    return userSeries ?? latestPlayoffs.series.at(-1) ?? null;
  });

  const playoffSummaryByKey = $derived.by(() => {
    const map = new Map<string, HotSeatGameSummary>();
    if (!viewingCurrentPlayoffs) return map;
    for (const game of run.season.games) {
      if (game.phase !== 'playoff') continue;
      map.set(game.gameId, game);
      if (game.seriesId !== null && game.gameOrdinal !== null) {
        map.set(`${game.seriesId}|${String(game.gameOrdinal)}`, game);
      }
    }
    return map;
  });

  const selectedSeriesRecap = $derived.by((): SeriesRecapGame[] => {
    if (selectedSeries === null) return [];
    const focusTeamId =
      selectedSeries.highTeamId === run.userTeamId || selectedSeries.lowTeamId === run.userTeamId
        ? run.userTeamId
        : selectedSeries.highTeamId;
    return selectedSeries.games.map((game) => {
      const summary =
        playoffSummaryByKey.get(game.gameId) ??
        playoffSummaryByKey.get(`${selectedSeries.seriesId}|${String(game.gameOrdinal)}`) ??
        null;
      const focusHome = game.homeTeamId === focusTeamId;
      return {
        gameNumber: game.gameOrdinal,
        won: game.winnerTeamId === focusTeamId,
        score: `${String(focusHome ? game.homePoints : game.awayPoints)}–${String(focusHome ? game.awayPoints : game.homePoints)}`,
        overtime: (summary?.overtimePeriods ?? 0) > 0,
        note: focusHome ? 'HOME' : 'AWAY',
      };
    });
  });

  let boxModal = $state<{
    readonly awayTeam: HotSeatTeam;
    readonly homeTeam: HotSeatTeam;
    readonly awayPoints: number;
    readonly homePoints: number;
    readonly overtimePeriods: number;
    readonly gameLabel: string;
    readonly boxScore: readonly HotSeatGameBoxScoreLine[] | null;
  } | null>(null);

  function teamOf(teamId: string): HotSeatTeam {
    return (
      teamById.get(teamId) ?? {
        teamId: teamId as HotSeatTeam['teamId'],
        displayName: teamId,
        abbreviation: teamId.slice(0, 3).toUpperCase(),
        conference: 'west',
        gmPersonality: 'balanced',
      }
    );
  }

  function handleSeriesSelect(entry: BracketSeries): void {
    selectedSeriesId = entry.seriesId;
  }

  function openPlayoffGame(series: RewritePlayoffSeries, gameOrdinal: number): void {
    const game = series.games.find((entry) => entry.gameOrdinal === gameOrdinal);
    if (game === undefined) return;
    const summary =
      playoffSummaryByKey.get(game.gameId) ??
      playoffSummaryByKey.get(`${series.seriesId}|${String(game.gameOrdinal)}`) ??
      null;
    boxModal = {
      awayTeam: teamOf(game.awayTeamId),
      homeTeam: teamOf(game.homeTeamId),
      awayPoints: summary?.awayPoints ?? game.awayPoints,
      homePoints: summary?.homePoints ?? game.homePoints,
      overtimePeriods: summary?.overtimePeriods ?? 0,
      gameLabel: `${run.seasonKey} · R${String(series.round)} G${String(game.gameOrdinal)}`,
      boxScore: summary?.boxScore ?? null,
    };
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <header class="min-w-0">
    <p class="hs-kicker">League pulse · {run.seasonKey}</p>
    <h2 class="hs-title m-0 mt-0.5">League center</h2>
    <p class="m-0 mt-1 max-w-prose text-sm text-[var(--hs-muted)]">
      {seasonProgressLabel} · Track leaders, standings, awards, and the archive. Tap any team for its
      roster, ratings, and season stats.
    </p>
  </header>

  <div class="hs-league-tabs">
    <Tabs
      label="League view"
      value={section}
      onchange={(next) => (section = next)}
      variant="underline"
      fullWidth
      idPrefix="hs-league"
      options={[
        { value: 'standings', label: 'Standings' },
        { value: 'leaders', label: 'Leaders' },
        { value: 'awards', label: 'Awards' },
        { value: 'playoffs', label: 'Playoffs' },
        { value: 'patience', label: 'Patience' },
        { value: 'history', label: 'History' },
      ]}
    />
  </div>

  <div
    role="tabpanel"
    id={`hs-league-panel-${section}`}
    aria-labelledby={`hs-league-tab-${section}`}
    class="min-w-0"
  >
    {#key section}
      <div class="hs-enter min-w-0">
        {#if section === 'leaders'}
          <HotSeatLeaders {run} onTeamSelect={openTeam} />
        {:else if section === 'standings'}
          {#if standingsLoading && standings === null}
            <LoadingState variant="skeleton" lines={6} title="Loading standings" />
          {:else if standingsError !== null}
            <Alert tone="danger" title="Standings unavailable">
              {standingsError}
              {#snippet actions()}
                <Button
                  size="sm"
                  tone="secondary"
                  onclick={() => void controller.ensureStandings(true)}
                >
                  Retry
                </Button>
              {/snippet}
            </Alert>
          {:else if standings !== null}
            <HotSeatStandings
              {run}
              east={standings.east}
              west={standings.west}
              {selectedTeamId}
              onTeamSelect={openTeam}
            />
          {/if}
        {:else if section === 'awards'}
          <HotSeatAwards {run} />
        {:else if section === 'playoffs'}
          <div class="grid gap-4">
            <Panel as="section" padding="md" class="hs-glass">
              {#if latestPlayoffs !== null && latestPlayoffs.series.length > 0}
                <HotSeatBracket
                  teams={run.teams}
                  seasonKey={viewingCurrentPlayoffs
                    ? run.seasonKey
                    : (run.history.at(-1)?.seasonKey ?? run.seasonKey)}
                  userTeamId={run.userTeamId}
                  playoffs={latestPlayoffs}
                  selectedSeriesId={selectedSeries?.seriesId ?? null}
                  onSeriesSelect={handleSeriesSelect}
                />
              {:else}
                <p class="m-0 text-sm text-[var(--hs-muted)]">
                  Finish the 82-game regular season to seed the playoff bracket.
                </p>
              {/if}
            </Panel>

            {#if selectedSeries !== null && selectedSeriesRecap.length > 0}
              {#key selectedSeries.seriesId}
                <Panel as="section" padding="md" class="hs-glass hs-enter-fast grid gap-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <h3 class="m-0 font-display text-xl font-extrabold uppercase">
                      {teamOf(selectedSeries.highTeamId).abbreviation} vs {teamOf(
                        selectedSeries.lowTeamId,
                      ).abbreviation} · Round {selectedSeries.round}
                    </h3>
                    <span class="text-xs text-[var(--hs-muted)]">Select a game for details</span>
                  </div>
                  <SeriesRecap
                    games={selectedSeriesRecap}
                    label="Series games"
                    onselect={(gameNumber) => openPlayoffGame(selectedSeries, gameNumber)}
                  />
                </Panel>
              {/key}
            {/if}
          </div>
        {:else if section === 'patience'}
          <Panel as="section" padding="md" class="hs-glass grid gap-3">
            <div class="flex items-start justify-between gap-2">
              <div>
                <p class="hs-kicker">Star patience board</p>
                <p class="m-0 mt-1 max-w-prose text-xs text-[var(--hs-muted)]">
                  How close your stars are to losing patience — winning and playing them buys time.
                </p>
              </div>
              {#if patienceLoading}
                <span class="shrink-0 text-xs text-[var(--hs-muted)]">Refreshing…</span>
              {/if}
            </div>
            {#if patienceError !== null}
              <Alert tone="danger" title="Patience query failed">
                {patienceError}
                {#snippet actions()}
                  <Button
                    size="sm"
                    tone="secondary"
                    onclick={() => void controller.ensurePatience(true)}
                  >
                    Retry
                  </Button>
                {/snippet}
              </Alert>
            {:else if userPatience.length === 0}
              <p class="m-0 text-xs text-[var(--hs-muted)]">
                No tracked patience entries for {userTeam.abbreviation} yet.
              </p>
            {:else}
              <div class="grid gap-2 sm:grid-cols-2">
                {#each userPatience as player (player.playerId)}
                  <article
                    class="rounded-[0.35rem] border border-[var(--hs-line)] bg-[rgb(10_12_16/0.5)] p-3"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <strong class="font-display text-lg font-extrabold uppercase">
                        {player.displayName}
                      </strong>
                      <Badge tone={patienceBandTone(player.band)}>
                        <span
                          class="hs-mood-dot mr-1"
                          style:background={moodDotColor(player.patience)}
                          aria-hidden="true"
                        ></span>
                        {patienceBandLabel(player.band)} · {player.patience}
                      </Badge>
                    </div>
                    <p class="m-0 mt-1 text-xs text-[var(--hs-muted)]">{player.summary}</p>
                  </article>
                {/each}
              </div>
            {/if}
          </Panel>
        {:else}
          <div class="grid gap-3">
            {#if run.history.length === 0}
              <Panel as="section" padding="md" class="hs-glass">
                <p class="m-0 text-sm text-[var(--hs-muted)]">
                  No completed seasons archived yet. Finish Year 1 to record awards, standings, and
                  retirements.
                </p>
              </Panel>
            {:else}
              {#each [...run.history].reverse() as archive (archive.seasonKey)}
                {@const leaderGroups = archiveLeaderGroups(archive.leaders)}
                <Panel
                  as="article"
                  padding="md"
                  class={[
                    'hs-glass grid gap-3',
                    archive.championTeamId === run.userTeamId
                      ? 'border-l-[3px] border-l-[var(--hs-gold)]'
                      : '',
                  ]}
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-baseline gap-3">
                      <strong class="hs-num text-2xl font-extrabold">{archive.seasonKey}</strong>
                      <span class="hs-mono-num text-sm font-bold">
                        {archive.userRegularWins}–{archive.userRegularLosses}
                      </span>
                      <Badge
                        class={archive.championTeamId === run.userTeamId
                          ? 'hs-gold-seal'
                          : undefined}
                        tone="neutral"
                      >
                        {playoffFinishLabel(archive.userPlayoffFinish)}
                      </Badge>
                    </div>
                    <span class="font-mono text-xs text-[var(--hs-muted)]">
                      Champion: {archive.championTeamName ?? '—'}
                    </span>
                  </div>
                  {#if leaderGroups.length > 0}
                    <div
                      class="hs-archive-leaders"
                      aria-label={`${archive.seasonKey} season leaders`}
                    >
                      {#each leaderGroups as group (group.category)}
                        {@const top = group.leaders[0]}
                        {#if top !== undefined}
                          <span class="hs-archive-leader">
                            <span class="hs-archive-leader-label">{group.label}</span>
                            <strong>{top.displayName}</strong>
                            <span class="hs-archive-leader-value">
                              {top.displayValue}
                              {group.unit}
                            </span>
                          </span>
                        {/if}
                      {/each}
                    </div>
                  {/if}
                  <Disclosure
                    summary="Awards & retirements"
                    meta={`${archive.awards.length} awards`}
                  >
                    <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {#each archive.awards as award, idx (award.awardId)}
                        <AwardCard
                          title={award.title}
                          subtitle={award.teamName}
                          sealLabel={archive.seasonKey}
                          decided={true}
                          userHighlight={award.teamId === run.userTeamId}
                          animated={false}
                          index={idx}
                        >
                          <p class="mt-2 mb-0 font-display text-base font-extrabold uppercase">
                            {award.displayName ?? '—'}
                          </p>
                          <p class="m-0 font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                            {award.statLine}
                          </p>
                        </AwardCard>
                      {/each}
                    </div>
                    {#if archive.retirements.length > 0}
                      <p class="mt-2 mb-0 text-xs text-[var(--hs-muted)]">
                        Retired: {archive.retirements
                          .map((r) => `${r.displayName} (${r.age})`)
                          .join(', ')}
                      </p>
                    {/if}
                  </Disclosure>
                  {#if archive.playoffs !== null && archive.playoffs.series.length > 0}
                    <Disclosure summary="Playoff bracket" meta={`${archive.seasonKey} postseason`}>
                      <HotSeatBracket
                        teams={run.teams}
                        seasonKey={archive.seasonKey}
                        userTeamId={run.userTeamId}
                        playoffs={archive.playoffs}
                        ariaLabel={`${archive.seasonKey} playoff bracket`}
                      />
                    </Disclosure>
                  {/if}
                </Panel>
              {/each}
            {/if}
          </div>
        {/if}
      </div>
    {/key}
  </div>
</div>

<DialogShell
  open={selectedTeam !== null}
  onOpenChange={(open) => {
    if (!open) selectedTeamId = null;
  }}
  layout="sheet"
  size="xl"
  grabHandle
  contentClass="hs-dialog hs-theme hs-team-sheet-dialog"
  overlayClass="hs-dialog-overlay"
  closeLabel={selectedTeam !== null
    ? `Close ${selectedTeam.displayName} team sheet`
    : 'Close team sheet'}
>
  {#snippet header()}
    <Dialog.Title class="sr-only">
      {selectedTeam !== null ? `${selectedTeam.displayName} roster and stats` : 'Team sheet'}
    </Dialog.Title>
    <Dialog.Description class="sr-only">
      Roster with overall ratings, per-game season stats, contracts, and team record splits.
    </Dialog.Description>
  {/snippet}
  {#if selectedTeam !== null}
    {#key selectedTeam.teamId}
      <div class="hs-enter-fast min-w-0">
        <HotSeatTeamSheet
          {run}
          team={selectedTeam}
          standing={selectedStanding}
          conferenceRows={selectedConferenceRows}
        />
      </div>
    {/key}
  {/if}
</DialogShell>

<DialogShell
  open={boxModal !== null}
  onOpenChange={(open) => {
    if (!open) boxModal = null;
  }}
  layout="center"
  size="xl"
  contentClass="hs-dialog hs-theme"
  overlayClass="hs-dialog-overlay"
  closeLabel="Close box score"
>
  {#snippet header()}
    {#if boxModal !== null}
      <div>
        <p class="m-0 text-xs font-semibold text-[var(--hs-muted)]">{boxModal.gameLabel}</p>
        <h3 class="m-0 font-display text-2xl font-extrabold uppercase">
          {boxModal.awayTeam.displayName} @ {boxModal.homeTeam.displayName}
        </h3>
      </div>
    {/if}
  {/snippet}
  {#if boxModal !== null}
    {#key `${boxModal.gameLabel}:${boxModal.awayTeam.teamId}@${boxModal.homeTeam.teamId}`}
      <div class="hs-enter-fast min-w-0">
        <HotSeatBoxScore
          awayTeam={boxModal.awayTeam}
          homeTeam={boxModal.homeTeam}
          awayPoints={boxModal.awayPoints}
          homePoints={boxModal.homePoints}
          overtimePeriods={boxModal.overtimePeriods}
          userTeamId={run.userTeamId}
          seasonKey={run.seasonKey}
          gameLabel={boxModal.gameLabel}
          boxScore={boxModal.boxScore}
        />
      </div>
    {/key}
  {/if}
</DialogShell>

<style>
  .hs-league-tabs {
    min-width: 0;
    max-width: 100%;
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-archive-leaders {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }

  .hs-archive-leader {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }

  .hs-archive-leader-label {
    color: var(--hs-dim);
    font-size: 0.65rem;
    font-weight: 600;
  }

  .hs-archive-leader strong {
    overflow: hidden;
    font-size: 0.8rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-archive-leader-value {
    color: var(--hs-rim-text);
    font-size: 0.75rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  @media (max-width: 520px) {
    .hs-archive-leaders {
      grid-template-columns: 1fr;
    }

    .hs-archive-leader {
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: baseline;
      gap: 0.35rem;
    }
  }

  @media (max-width: 480px) {
    .hs-league-tabs :global(.ui-tab) {
      padding-inline: 0.4rem;
    }

    .hs-league-tabs :global(.ui-tab span) {
      overflow: hidden;
      text-overflow: ellipsis;
    }
  }
</style>
