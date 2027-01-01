<script lang="ts">
  import { tick } from 'svelte';
  import { Dialog } from 'bits-ui';
  import type { UniverseGameSummary, UniverseState, LeaguePlayoffSeries } from '@hoop-rush/data-contracts';
  import SeriesRecap from '#lib/components/screens/SeriesRecap.svelte';
  import type { BracketSeries } from '#lib/components/basketball/playoff-bracket.js';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import type { SeriesRecapGame } from '#lib/components/ui/types.js';
  import FranchiseUniverseAroundLeague from './FranchiseUniverseAroundLeague.svelte';
  import FranchiseUniverseBoxScoreDialog from './FranchiseUniverseBoxScoreDialog.svelte';
  import FranchiseUniverseBracket from './FranchiseUniverseBracket.svelte';
  import type { UniverseBoxScoreModalPayload } from './universe-box-score.js';
  import FranchiseUniverseLeaguePlayers from './FranchiseUniverseLeaguePlayers.svelte';
  import FranchiseUniverseLeaders from './FranchiseUniverseLeaders.svelte';
  import FranchiseUniverseStandings from './FranchiseUniverseStandings.svelte';
  import FranchiseUniverseTeamSheet from './FranchiseUniverseTeamSheet.svelte';
  import { useUniverseController } from './universe-context.js';
  import { Star, X } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { trackedUserPicks, tradeRetrospectivesFor } from './universe-trade-retrospectives.ts';
  import { defaultLeagueSection, type LeagueSection } from './universe-league.ts';
  import { teamMapOf, teamOf } from './universe-presentation-teams.js';
  import { revealTabPanel } from './universe-motion.js';

  /**
   * The single League tab: standings, leaders, playoffs, and the league-wide
   * News feed (Around League + Hoop Wire). Controlled via
   * `section`/`onSectionChange` when the shell deep-links; uncontrolled
   * (internal state) otherwise.
   */
  let {
    run,
    section: sectionProp = null,
    onSectionChange = null,
  }: { run: UniverseState; section?: LeagueSection | null; onSectionChange?: ((section: LeagueSection) => void) | null } = $props();

  const controller = useUniverseController();

  // Open on the bracket when this season's playoffs are seeded; otherwise standings.
  let internalSection = $state<LeagueSection>(defaultLeagueSection(run.playoffs !== null && run.playoffs.series.length > 0));
  const section = $derived(sectionProp ?? internalSection);

  function setSection(next: LeagueSection): void {
    internalSection = next;
    onSectionChange?.(next);
  }

  let lastSection = section;
  $effect(() => {
    if (section === lastSection) return;
    lastSection = section;
    void tick().then(() => revealTabPanel(`hs-league-panel-${section}`));
  });

  const standings = $derived(controller.standings);
  const standingsLoading = $derived(controller.queryLoading['standings'] === true);
  const standingsError = $derived(controller.queryErrors['standings'] ?? null);
  const teamById = $derived(teamMapOf(run.teams));
  const latestPlayoffs = $derived(run.playoffs ?? run.history.at(-1)?.playoffs ?? null);
  const playoffsLive = $derived(latestPlayoffs !== null && latestPlayoffs.series.length > 0 && latestPlayoffs.championTeamId === null);
  const leagueTabOptions = $derived([
    { value: 'standings' as const, label: 'Standings', badge: null },
    { value: 'players' as const, label: 'Players', badge: null },
    { value: 'playoffs' as const, label: 'Playoffs', badge: playoffsLive ? 'Live' : null },
  ]);
  const viewingCurrentPlayoffs = $derived(run.playoffs !== null && run.playoffs.series.length > 0);

  let selectedTeamId = $state<string | null>(null);
  const selectedTeam = $derived(selectedTeamId !== null ? (teamById.get(selectedTeamId) ?? null) : null);
  const selectedStanding = $derived.by(() => {
    if (selectedTeamId === null || standings === null) return null;
    return [...standings.west, ...standings.east].find((row) => row.teamId === selectedTeamId) ?? null;
  });
  const selectedConferenceRows = $derived.by(() => {
    if (standings === null || selectedTeam === null) return [];
    return selectedTeam.conference === 'east' ? standings.east : standings.west;
  });

  function openTeam(teamId: string): void {
    selectedTeamId = teamId;
  }

  // Deep links from search/wire/profile actions land here with a team sheet
  // request; consume it once and open that sheet.
  $effect(() => {
    const requestedTeamId = controller.consumeTeamSheetRequest();
    if (requestedTeamId !== null) selectedTeamId = requestedTeamId;
  });

  let selectedSeriesId = $state<string | null>(null);
  const selectedSeries = $derived.by((): LeaguePlayoffSeries | null => {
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
    const map = new Map<string, UniverseGameSummary>();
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
        playoffSummaryByKey.get(game.gameId) ?? playoffSummaryByKey.get(`${selectedSeries.seriesId}|${String(game.gameOrdinal)}`) ?? null;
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

  let boxModal = $state<UniverseBoxScoreModalPayload | null>(null);

  const watchedPlayers = $derived.by(() => {
    const byId = new Map<string, UniverseState['players'][number]>(
      [...run.players, ...run.freeAgentPlayers].map((player) => [player.playerId, player]),
    );
    return controller.watchlistIds
      .map((playerId) => byId.get(playerId) ?? null)
      .filter((player): player is NonNullable<typeof player> => player !== null);
  });
  const retrospectives = $derived(tradeRetrospectivesFor(run));
  const trackedPicks = $derived(trackedUserPicks(run));

  function watchLineOf(playerId: UniverseState['players'][number]['playerId']): string {
    const row = run.season.playerStats.find((entry) => entry.playerId === playerId);
    if (row === undefined || row.gamesPlayed === 0) return 'No season line yet';
    return `${(row.points / row.gamesPlayed).toFixed(1)} PTS · ${(row.rebounds / row.gamesPlayed).toFixed(1)} REB · ${(row.assists / row.gamesPlayed).toFixed(1)} AST (${String(row.gamesPlayed)} games)`;
  }
  function watchStatusOf(playerId: UniverseState['players'][number]['playerId'], teamId: string): string | null {
    const health = run.season.health[teamId]?.players[playerId];
    if ((health?.injuryGamesRemaining ?? 0) > 0) return `Out ~${String(health?.injuryGamesRemaining)} games`;
    const rumor = run.tradeRumors.find((entry) => entry.status === 'open' && entry.playerId === playerId);
    if (rumor !== undefined) return `In trade talk: ${rumor.headline}`;
    return null;
  }

  function handleSeriesSelect(entry: BracketSeries): void {
    selectedSeriesId = entry.seriesId;
  }

  function openPlayoffGame(series: LeaguePlayoffSeries, gameOrdinal: number): void {
    const game = series.games.find((entry) => entry.gameOrdinal === gameOrdinal);
    if (game === undefined) return;
    const summary =
      playoffSummaryByKey.get(game.gameId) ?? playoffSummaryByKey.get(`${series.seriesId}|${String(game.gameOrdinal)}`) ?? null;
    boxModal = {
      awayTeam: teamOf(teamById, game.awayTeamId),
      homeTeam: teamOf(teamById, game.homeTeamId),
      awayPoints: summary?.awayPoints ?? game.awayPoints,
      homePoints: summary?.homePoints ?? game.homePoints,
      overtimePeriods: summary?.overtimePeriods ?? 0,
      gameLabel: `${run.seasonKey} · R${String(series.round)} G${String(game.gameOrdinal)}`,
      boxScore: summary?.boxScore ?? null,
      coachingNotes: summary?.coachingNotes ?? [],
    };
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <div class="hs-league-tabs">
    <Tabs
      label="League view"
      value={section}
      onchange={setSection}
      variant="underline"
      fullWidth
      idPrefix="hs-league"
      options={leagueTabOptions}
    />
  </div>

  <div role="tabpanel" id={`hs-league-panel-${section}`} aria-labelledby={`hs-league-tab-${section}`} class="hs-tab-panel min-w-0">
    {#key section}
      <div class="hs-enter min-w-0">
        {#if section === 'players'}
          <FranchiseUniverseLeaguePlayers {run} onTeamSelect={openTeam} />
        {:else if section === 'leaders'}
          <FranchiseUniverseLeaders {run} onTeamSelect={openTeam} />
        {:else if section === 'standings'}
          {#if standingsLoading && standings === null}
            <LoadingState variant="skeleton" lines={6} title="Loading standings" />
          {:else if standingsError !== null}
            <Alert tone="danger" title="Standings unavailable">
              {standingsError}
              {#snippet actions()}
                <Button size="sm" tone="secondary" onclick={() => void controller.ensureStandings(true)}>Retry</Button>
              {/snippet}
            </Alert>
          {:else if standings !== null}
            <FranchiseUniverseStandings {run} east={standings.east} west={standings.west} {selectedTeamId} onTeamSelect={openTeam} />
          {/if}
        {:else if section === 'playoffs'}
          <div class="grid gap-4">
            <Panel as="section" padding="md" class="hs-glass">
              {#if latestPlayoffs !== null && latestPlayoffs.series.length > 0}
                <FranchiseUniverseBracket
                  teams={run.teams}
                  seasonKey={viewingCurrentPlayoffs ? run.seasonKey : (run.history.at(-1)?.seasonKey ?? run.seasonKey)}
                  userTeamId={run.userTeamId}
                  playoffs={latestPlayoffs}
                  selectedSeriesId={selectedSeries?.seriesId ?? null}
                  onSeriesSelect={handleSeriesSelect}
                />
              {:else}
                <p class="m-0 text-sm text-[var(--hs-muted)]">Finish the 82-game regular season to seed the playoff bracket.</p>
              {/if}
            </Panel>

            {#if selectedSeries !== null && selectedSeriesRecap.length > 0}
              {#key selectedSeries.seriesId}
                <Panel as="section" padding="md" class="hs-glass hs-enter-fast grid gap-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <h3 class="m-0 font-display text-xl font-extrabold uppercase">
                      {teamOf(teamById, selectedSeries.highTeamId).abbreviation} vs {teamOf(teamById, selectedSeries.lowTeamId)
                        .abbreviation} · Round {selectedSeries.round}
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
        {:else if section === 'news'}
          <FranchiseUniverseAroundLeague {run} />
        {/if}
      </div>
    {/key}
  </div>

  {#if watchedPlayers.length > 0}
    <Panel as="section" padding="md" class="hs-glass grid gap-2.5" aria-label="Your watchlist">
      <h3 class="m-0 inline-flex items-center gap-1.5 font-display text-lg font-extrabold uppercase">
        <Star size={16} aria-hidden="true" fill="currentColor" /> Your watchlist
      </h3>
      <div class="grid gap-1.5">
        {#each watchedPlayers as player (player.playerId)}
          {@const status = watchStatusOf(player.playerId, player.teamId)}
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="min-w-0 text-sm text-[var(--hs-muted)]">
              <strong class="text-[var(--hs-ink)]">{player.displayName}</strong>
              · {teamOf(teamMapOf(run.teams), player.teamId).displayName} · {watchLineOf(player.playerId)}
              {#if status !== null}
                <span class="hs-type-label text-[var(--hs-rim-text)]">· {status}</span>
              {/if}
            </span>
            <Button
              size="sm"
              tone="ghost"
              aria-label={`Remove ${player.displayName} from watchlist`}
              onclick={() => controller.toggleWatchedPlayer(player.playerId)}
            >
              <X size={13} aria-hidden="true" /> Unwatch
            </Button>
          </div>
        {/each}
      </div>
    </Panel>
  {/if}

  {#if retrospectives.length > 0 || trackedPicks.length > 0}
    <Panel as="section" padding="md" class="hs-glass grid gap-3" aria-label="Trade retrospectives and pick tracker">
      <h3 class="m-0 font-display text-lg font-extrabold uppercase">Deal receipts</h3>
      {#each retrospectives as deal (deal.transactionId)}
        <div class="grid gap-1">
          <p class="m-0 text-sm text-[var(--hs-ink)]">{deal.summary}</p>
          <p class="m-0 text-xs text-[var(--hs-muted)]">{deal.verdict}</p>
          {#each deal.lines as line (`${line.playerName}-${line.fromTeamName}`)}
            <p class="m-0 text-xs text-[var(--hs-muted)]">
              {line.playerName}: {line.fromTeamName} → {line.nowTeamName ?? 'unsigned'}
              {#if line.overall !== null}
                · {line.overall} OVR{/if}
              {#if line.seasonLine !== null}
                · {line.seasonLine}{/if}
            </p>
          {/each}
        </div>
      {/each}
      {#if trackedPicks.length > 0}
        <div class="grid gap-1.5">
          <p class="hs-label m-0 text-[var(--hs-rim-text)]">Your first-rounders, league-wide</p>
          {#each trackedPicks as pick (pick.pickId)}
            <div class="flex flex-wrap items-baseline gap-2">
              <Badge tone={pick.tone === 'positive' ? 'positive' : pick.tone === 'negative' ? 'negative' : 'neutral'}>
                {pick.label}
              </Badge>
              <span class="text-xs text-[var(--hs-muted)]">{pick.detail}</span>
            </div>
          {/each}
        </div>
      {/if}
    </Panel>
  {/if}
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
  closeLabel={selectedTeam !== null ? `Close ${selectedTeam.displayName} team sheet` : 'Close team sheet'}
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
      <div class="hs-enter-fast hs-team-sheet-wrap min-w-0">
        <FranchiseUniverseTeamSheet
          {run}
          team={selectedTeam}
          standing={selectedStanding}
          conferenceRows={selectedConferenceRows}
          onTradeWithTeam={(teamId) => {
            selectedTeamId = null;
            controller.openTradeWithTeam(teamId);
          }}
        />
      </div>
    {/key}
  {/if}
</DialogShell>

<FranchiseUniverseBoxScoreDialog {run} {boxModal} onClose={() => (boxModal = null)} animate />

<style>
  .hs-league-tabs {
    min-width: 0;
    max-width: 100%;
    border-bottom: 1px solid var(--hs-line-soft);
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
