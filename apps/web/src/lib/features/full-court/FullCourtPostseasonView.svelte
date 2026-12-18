<script lang="ts">
  import LeagueBracket from '#lib/components/basketball/LeagueBracket.svelte';
  import LeaguePostseason from '#lib/components/basketball/LeaguePostseason.svelte';
  import type { LeagueSeriesView } from '#lib/components/basketball/league-postseason.js';
  import {
    NBA_REGULAR_SEASON_GAMES_PER_TEAM,
    NBA_PLAYOFF_SERIES_WINS,
    capRushConferenceRoundName,
    capRushSeriesWins,
    type FullCourtSeasonCheckpoint,
  } from '@hoop-rush/data-contracts';
  import { franchiseIdentityOf } from '#lib/branding.js';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import FullCourtSimTicker from './FullCourtSimTicker.svelte';
  import FullCourtSimulationControls from './FullCourtSimulationControls.svelte';
  import type { FullCourtArt } from './full-court-art.js';
  import { useFullCourtManifest } from './full-court-manifest.svelte.ts';
  import type { FullCourtSimTick } from './full-court-controller.svelte.js';
  import {
    fullCourtHomeControls,
    fullCourtSeriesGames,
    fullCourtUserSeries,
    type FullCourtAdvanceOptions,
    type FullCourtPlayoffView,
    type FullCourtSimulationNotice,
  } from './full-court-season-presenter.js';
  import type { FullCourtSeasonLock, FullCourtStandings } from '@hoop-rush/engine';
  import { recordLabel } from '#lib/format.js';

  let {
    lock,
    checkpoint,
    playoff,
    standings,
    pendingForfeit,
    busy,
    simulating = false,
    simProgress = null,
    simTicker = [],
    stopRequested = false,
    notice = null,
    onDismissNotice,
    onAdvance,
    onStartPlayoffs,
    onStopAfterGame,
    art = null,
  }: {
    lock: FullCourtSeasonLock;
    checkpoint: FullCourtSeasonCheckpoint;
    playoff: FullCourtPlayoffView | null;
    standings: FullCourtStandings;
    pendingForfeit: boolean;
    busy: boolean;
    simulating?: boolean;
    simProgress?: { readonly completed: number; readonly total: number } | null;
    simTicker?: readonly FullCourtSimTick[];
    stopRequested?: boolean;
    notice?: FullCourtSimulationNotice | null;
    onDismissNotice?: () => void;
    onAdvance: (count: number, acceptForfeit?: boolean, options?: FullCourtAdvanceOptions) => void;
    onStartPlayoffs: () => void;
    onStopAfterGame?: () => void;
    art?: FullCourtArt | null;
  } = $props();

  const manifestState = useFullCourtManifest();

  const teamsById = $derived(new Map(lock.season.teams.map((team) => [team.teamId, team])));
  const userTeamId = $derived(lock.season.userTeamId);
  const userTeamName = $derived(teamName(userTeamId));
  const rowByTeam = $derived(
    new Map([...standings.west, ...standings.east].map((row) => [row.teamId, row])),
  );
  const userRow = $derived(rowByTeam.get(userTeamId) ?? null);
  const played = $derived(
    Math.min(NBA_REGULAR_SEASON_GAMES_PER_TEAM, checkpoint.completedThroughSlot),
  );
  const remaining = $derived(NBA_REGULAR_SEASON_GAMES_PER_TEAM - played);
  const regularComplete = $derived(remaining === 0);

  const userSeries = $derived(
    playoff === null ? null : fullCourtUserSeries(playoff.series, userTeamId),
  );
  const userSeriesGames = $derived(
    userSeries === null ? [] : fullCourtSeriesGames(userSeries, userTeamId),
  );
  const userSeriesWins = $derived(
    userSeries === null ? 0 : capRushSeriesWins(userSeries, userTeamId),
  );
  const opponentId = $derived(
    userSeries === null
      ? null
      : userSeries.highTeamId === userTeamId
        ? userSeries.lowTeamId
        : userSeries.highTeamId,
  );
  const opponentWins = $derived(
    opponentId === null ? 0 : capRushSeriesWins(userSeries!, opponentId),
  );
  const userSeriesActive = $derived(
    userSeries !== null &&
      userSeriesWins < NBA_PLAYOFF_SERIES_WINS &&
      opponentWins < NBA_PLAYOFF_SERIES_WINS,
  );
  const championId = $derived(playoff?.championTeamId ?? null);
  const isChampion = $derived(championId !== null && championId === userTeamId);
  const nextSeriesGame = $derived(
    userSeries === null || !userSeriesActive ? null : userSeries.games.length + 1,
  );
  const controls = $derived(
    fullCourtHomeControls({ lock, checkpoint, playoff, pendingForfeit, busy }),
  );
  const playoffRecord = $derived.by(() => {
    if (playoff === null) return { wins: 0, losses: 0 };
    let wins = 0;
    let losses = 0;
    for (const series of playoff.series) {
      if (series.highTeamId !== userTeamId && series.lowTeamId !== userTeamId) continue;
      for (const game of series.games) {
        if (game.winnerTeamId === userTeamId) wins += 1;
        else losses += 1;
      }
    }
    return { wins, losses };
  });
  const playoffRounds = $derived(
    playoff === null
      ? 0
      : Math.max(
          1,
          ...playoff.series.filter((entry) => entry.games.length > 0).map((entry) => entry.round),
        ),
  );

  function teamName(teamId: string): string {
    return teamsById.get(teamId)?.displayName ?? teamId;
  }

  function seedOf(teamId: string): number {
    return rowByTeam.get(teamId)?.seed ?? 0;
  }

  function identityOf(teamId: string) {
    return manifestState.manifest === null
      ? null
      : franchiseIdentityOf(manifestState.manifest, teamId);
  }

  const headline = $derived.by(() => {
    if (playoff === null) {
      return regularComplete
        ? 'The bracket is ready to seed'
        : `The bracket opens after ${String(NBA_REGULAR_SEASON_GAMES_PER_TEAM)} games`;
    }
    if (championId !== null) {
      return isChampion ? 'Champions.' : `${teamName(championId)} take the title`;
    }
    if (playoff.userOutcome.status === 'not-qualified') return 'The field closed without you';
    if (playoff.userOutcome.status === 'eliminated') {
      return `Out in the ${capRushConferenceRoundName(playoff.userOutcome.round ?? 1).toLowerCase()}`;
    }
    const round = userSeries?.round ?? 1;
    if (round === 4) return 'The NBA Finals';
    if (round === 1) return 'The first round is live';
    return `${capRushConferenceRoundName(round)} is live`;
  });

  const leagueSeries = $derived.by((): LeagueSeriesView | null => {
    if (userSeries === null || championId !== null) return null;
    return {
      roundLabel: capRushConferenceRoundName(userSeries.round),
      statusLabel: userSeriesActive ? `Game ${String(nextSeriesGame ?? 1)}` : 'Series complete',
      active: userSeriesActive,
      highTeamId: userSeries.highTeamId,
      lowTeamId: userSeries.lowTeamId,
      highWins: capRushSeriesWins(userSeries, userSeries.highTeamId),
      lowWins: capRushSeriesWins(userSeries, userSeries.lowTeamId),
      games: userSeriesGames.map((game) => ({
        gameId: game.gameId,
        ordinal: game.gameOrdinal,
        userHome: game.userHome,
        won: game.won,
        userPoints: game.userPoints,
        opponentPoints: game.opponentPoints,
        flagLabel: game.forfeit ? 'Forfeit' : null,
      })),
    };
  });

  const seedLabel = $derived.by(() => {
    const roundSuffix =
      playoff !== null && championId === null ? ` · Round ${String(playoffRounds)}` : '';
    if (userRow !== null) {
      return `${userRow.conference} seed ${userRow.seed} · ${recordLabel(userRow.wins, userRow.losses)}${roundSuffix}`;
    }
    return `${NBA_REGULAR_SEASON_GAMES_PER_TEAM} games complete`;
  });
</script>

{#snippet simTickerPanel()}
  <FullCourtSimTicker
    ticks={simTicker}
    {userTeamId}
    teams={teamsById}
    manifest={manifestState.manifest}
  />
{/snippet}

{#snippet otherChampion()}
  {#if championId !== null}
    {@const identity = identityOf(championId)}
    <Panel padding="md" class="border-accent/40" role="status">
      <p class="ui-label text-accent">Champion</p>
      <div class="mt-2 flex items-center gap-3">
        {#if identity !== null && manifestState.manifest !== null}
          <TeamLogo
            manifest={manifestState.manifest}
            franchiseId={identity.franchiseId}
            teamExternalId={identity.teamExternalId}
            alt=""
            className="h-9 w-9"
          />
        {/if}
        <h2 class="font-display text-xl font-extrabold tracking-tight uppercase">
          {teamName(championId)}
        </h2>
      </div>
      <StatGrid class="mt-3" columns={3} mobile={3}>
        <StatTile
          label="Your series"
          size="md"
          surface="tile"
          value={userSeries === null ? '—' : `${String(userSeriesWins)}–${String(opponentWins)}`}
        />
        <StatTile
          label="Playoff record"
          size="md"
          surface="tile"
          value={`${String(playoffRecord.wins)}–${String(playoffRecord.losses)}`}
        />
        <StatTile
          label="Final record"
          size="md"
          surface="tile"
          value={recordLabel(userRow?.wins ?? 0, userRow?.losses ?? 0)}
        />
      </StatGrid>
    </Panel>
  {/if}
{/snippet}

{#snippet seriesFallback()}
  {#if playoff !== null && championId === null}
    <Panel padding="md" class="border-dashed" aria-label="Postseason status">
      <p class="font-display text-lg font-extrabold uppercase">
        {playoff.userOutcome.status === 'not-qualified'
          ? 'Not in the bracket'
          : 'The bracket moves on'}
      </p>
    </Panel>
  {/if}
{/snippet}

{#snippet postseasonActions()}
  <FullCourtSimulationControls
    phase="playoff"
    {controls}
    {busy}
    {simulating}
    {simProgress}
    {stopRequested}
    {pendingForfeit}
    {notice}
    {onAdvance}
    {onStartPlayoffs}
    {onStopAfterGame}
    {onDismissNotice}
    ticker={simTickerPanel}
  />
{/snippet}

<LeaguePostseason
  eyebrow="Full Court · Postseason"
  {headline}
  message=""
  ariaLabel="Full Court postseason"
  {seedLabel}
  seedMuted={userRow === null}
  championUser={isChampion ? { teamName: userTeamName, label: 'Full Court champions' } : null}
  {otherChampion}
  series={leagueSeries}
  {seriesFallback}
  manifest={manifestState.manifest}
  {userTeamId}
  teamNameOf={teamName}
  teamSeedOf={seedOf}
  teamIdentityOf={identityOf}
  winsNeeded={NBA_PLAYOFF_SERIES_WINS}
  actions={postseasonActions}
>
  {#if playoff !== null}
    <LeagueBracket
      series={playoff.series}
      entries={[...standings.west, ...standings.east]}
      manifest={manifestState.manifest}
      {userTeamId}
      ariaLabel="Full Court playoff bracket"
      eyebrow="Bracket"
      title="Four rounds to the title"
    />
  {/if}
</LeaguePostseason>
