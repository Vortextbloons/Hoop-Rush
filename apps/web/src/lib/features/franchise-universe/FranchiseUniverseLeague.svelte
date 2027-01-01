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
  import FranchiseUniverseGameDay from './FranchiseUniverseGameDay.svelte';
  import FranchiseUniverseStandings from './FranchiseUniverseStandings.svelte';
  import FranchiseUniverseTeamSheet from './FranchiseUniverseTeamSheet.svelte';
  import { useUniverseController } from './universe-context.js';
  import { Star, X } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { cutoffContextOf, defaultLeagueSection, formatGamesBehind, type LeagueSection } from './universe-league.ts';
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
    { value: 'schedule' as const, label: 'Schedule', badge: null },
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

  // --- Playoff Picture (regular season, before the bracket seeds) ----------
  const userTeam = $derived(teamById.get(run.userTeamId) ?? null);
  const conferenceRows = $derived.by(() => {
    if (standings === null || userTeam === null) return [];
    const rows = userTeam.conference === 'east' ? standings.east : standings.west;
    return [...rows].sort((left, right) => left.seed - right.seed);
  });
  const pictureContext = $derived(cutoffContextOf(conferenceRows, run.userTeamId));
  const userRow = $derived(pictureContext?.row ?? null);
  const seasonStarted = $derived(userRow !== null && userRow.wins + userRow.losses > 0);
  const gamesLeft = $derived(userRow === null ? null : Math.max(0, 82 - (userRow.wins + userRow.losses)));
  const pairedOpponent = $derived.by(() => {
    if (userRow === null || userRow.seed < 1 || userRow.seed > 8) return null;
    const partnerSeed = 9 - userRow.seed;
    return conferenceRows.find((row) => row.seed === partnerSeed) ?? null;
  });
  const previousChampion = $derived.by(() => {
    const championId = run.history.at(-1)?.playoffs?.championTeamId ?? null;
    return championId === null ? null : (teamById.get(championId) ?? null);
  });

  const watchedPlayers = $derived.by(() => {
    const byId = new Map<string, UniverseState['players'][number]>(
      [...run.players, ...run.freeAgentPlayers].map((player) => [player.playerId, player]),
    );
    return controller.watchlistIds
      .map((playerId) => byId.get(playerId) ?? null)
      .filter((player): player is NonNullable<typeof player> => player !== null);
  });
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
        {#if section === 'schedule'}
          <FranchiseUniverseGameDay {run} />
        {:else if section === 'players'}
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
              {:else if standings !== null && userRow !== null && pictureContext !== null}
                <div class="hs-picture grid gap-4">
                  <div class="hs-picture-head">
                    <div class="min-w-0">
                      <h3 class="hs-picture-title m-0">Playoff Picture</h3>
                      <p class="hs-picture-sub m-0">
                        {userTeam?.displayName ?? run.userTeamId} · {userTeam?.conference === 'east' ? 'Eastern' : 'Western'} Conference
                      </p>
                    </div>
                    {#if previousChampion !== null}
                      <Badge tone="accent">Defending champion: {previousChampion.abbreviation}</Badge>
                    {/if}
                  </div>

                  {#if !seasonStarted}
                    <p class="hs-picture-format m-0">
                      The top eight teams in each conference reach the playoffs; seeds pair 1–8, 2–7, 3–6, 4–5. No games have been played
                      yet, so there is no picture to project — it takes shape as the season unfolds.
                    </p>
                  {:else}
                    <div class="hs-picture-grid">
                      <div class="hs-picture-main">
                        <div class="hs-picture-hero">
                          <span class="hs-picture-seed">{userRow.seed}</span>
                          <span class="min-w-0">
                            <strong class="hs-picture-team">{userRow.displayName}</strong>
                            <span class="hs-picture-record">{userRow.wins}–{userRow.losses}</span>
                          </span>
                        </div>
                        <div class="hs-picture-lines">
                          {#if pictureContext.inPlayoffs}
                            <span data-good="true">
                              {pictureContext.cutoffGap !== null
                                ? `${formatGamesBehind(pictureContext.cutoffGap)} ahead of ${pictureContext.cutoffTeamAbbreviation ?? '9th'} — in the playoffs today`
                                : 'In the playoffs today'}
                            </span>
                          {:else}
                            <span data-bad="true">
                              {pictureContext.cutoffGap !== null
                                ? `${formatGamesBehind(pictureContext.cutoffGap)} behind ${pictureContext.cutoffTeamAbbreviation ?? '8th'} (8th) — outside today`
                                : 'Outside the playoffs today'}
                            </span>
                          {/if}
                          {#if pictureContext.gamesBehindLeader !== null && pictureContext.gamesBehindLeader > 0}
                            <span>{formatGamesBehind(pictureContext.gamesBehindLeader)} GB of 1st</span>
                          {/if}
                          {#if gamesLeft !== null}
                            <span>{gamesLeft} game{gamesLeft === 1 ? '' : 's'} left</span>
                          {/if}
                        </div>

                        {#if pairedOpponent !== null}
                          <div class="hs-picture-matchup">
                            <span class="hs-picture-side">
                              <small>{userRow.seed}</small>
                              <strong>{userRow.abbreviation}</strong>
                            </span>
                            <span class="hs-picture-vs">vs</span>
                            <span class="hs-picture-side">
                              <small>{pairedOpponent.seed}</small>
                              <strong>{pairedOpponent.abbreviation}</strong>
                            </span>
                          </div>
                          <p class="hs-picture-matchup-note m-0">
                            If the season ended today: {userRow.displayName} ({userRow.wins}–{userRow.losses}) draw {pairedOpponent.displayName}
                            ({pairedOpponent.wins}–{pairedOpponent.losses}).
                          </p>
                          <div class="hs-picture-actions">
                            <Button size="sm" tone="secondary" onclick={() => openTeam(pairedOpponent.teamId)}>
                              View opponent
                            </Button>
                            <Button size="sm" tone="ghost" onclick={() => setSection('standings')}>Full standings</Button>
                          </div>
                        {/if}
                      </div>

                      <ol class="hs-picture-ladder" aria-label={`${userTeam?.conference === 'east' ? 'East' : 'West'} playoff ladder`}>
                        {#each conferenceRows.slice(0, 10) as row (row.teamId)}
                          <li data-user={row.teamId === run.userTeamId ? 'true' : undefined} data-out={row.seed > 8 ? 'true' : undefined}>
                            <span class="hs-picture-ladder-seed">{row.seed}</span>
                            <button
                              type="button"
                              class="hs-picture-ladder-team"
                              aria-label={`View ${row.displayName} team sheet`}
                              onclick={() => openTeam(row.teamId)}
                            >
                              {row.displayName}
                            </button>
                            <span class="hs-picture-ladder-rec">{row.wins}–{row.losses}</span>
                            {#if row.seed === 1}
                              <span class="hs-picture-ladder-gb">—</span>
                            {:else}
                              {@const leader = conferenceRows[0]}
                              <span class="hs-picture-ladder-gb">
                                {leader !== undefined
                                  ? formatGamesBehind((leader.wins - row.wins + (row.losses - leader.losses)) / 2)
                                  : ''}
                              </span>
                            {/if}
                          </li>
                          {#if row.seed === 8}
                            <li class="hs-picture-cutline" aria-hidden="true"><span>Cut line</span></li>
                          {/if}
                        {/each}
                      </ol>
                    </div>
                  {/if}
                </div>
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

  .hs-picture-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem 1rem;
  }
  .hs-picture-title {
    font-family: var(--hs-font-display);
    font-size: 1.6rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .hs-picture-sub {
    margin-top: 0.2rem;
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    color: var(--hs-muted);
  }
  .hs-picture-format {
    max-width: 62ch;
    font-size: 0.92rem;
    line-height: 1.55;
    color: var(--hs-muted);
  }
  .hs-picture-grid {
    display: grid;
    gap: 1rem;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
  }
  @media (min-width: 900px) {
    .hs-picture-grid {
      grid-template-columns: minmax(0, 1.15fr) minmax(16rem, 0.85fr);
    }
  }
  .hs-picture-main {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
  }
  .hs-picture-hero {
    display: flex;
    align-items: center;
    gap: 1rem;
    min-width: 0;
  }
  .hs-picture-seed {
    flex: none;
    font-family: var(--hs-font-display);
    font-size: clamp(3.4rem, 8vw, 5.2rem);
    font-weight: 800;
    line-height: 0.9;
    color: var(--hs-rim-text);
    font-variant-numeric: tabular-nums;
  }
  .hs-picture-team {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: clamp(1.5rem, 3.5vw, 2.2rem);
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--hs-ink);
  }
  .hs-picture-record {
    display: block;
    margin-top: 0.25rem;
    font-family: var(--hs-font-mono);
    font-size: 1rem;
    color: var(--hs-muted);
    font-variant-numeric: tabular-nums;
  }
  .hs-picture-lines {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 1rem;
    font-family: var(--hs-font-mono);
    font-size: 0.8rem;
    color: var(--hs-muted);
  }
  .hs-picture-lines [data-good='true'] {
    color: var(--hs-good-ink);
    font-weight: 700;
  }
  .hs-picture-lines [data-bad='true'] {
    color: var(--hs-bad-ink);
    font-weight: 700;
  }
  .hs-picture-matchup {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.85rem 1rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(70% 110% at 0% 0%, color-mix(in oklab, var(--hs-rim) 12%, transparent) 0%, transparent 62%),
      rgb(8 10 14 / 0.5);
  }
  .hs-picture-side {
    display: grid;
    justify-items: center;
    gap: 0.1rem;
    flex: 1;
  }
  .hs-picture-side small {
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--hs-rim-text);
  }
  .hs-picture-side strong {
    font-family: var(--hs-font-display);
    font-size: 1.6rem;
    font-weight: 800;
    line-height: 1;
    color: var(--hs-ink);
  }
  .hs-picture-vs {
    font-family: var(--hs-font-display);
    font-size: 1.1rem;
    font-weight: 800;
    text-transform: uppercase;
    color: var(--hs-dim);
  }
  .hs-picture-matchup-note {
    font-size: 0.88rem;
    line-height: 1.45;
    color: var(--hs-muted);
  }
  .hs-picture-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .hs-picture-ladder {
    display: grid;
    gap: 0;
    margin: 0;
    padding: 0;
    list-style: none;
    min-width: 0;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius);
    overflow: hidden;
    background: rgb(8 10 14 / 0.45);
  }
  .hs-picture-ladder li {
    display: grid;
    grid-template-columns: 2rem minmax(0, 1fr) auto 3.2rem;
    align-items: center;
    gap: 0.6rem;
    padding: 0.45rem 0.75rem;
    border-bottom: 1px solid var(--hs-line-soft);
    font-size: 0.85rem;
  }
  .hs-picture-ladder li[data-user='true'] {
    background: color-mix(in oklab, var(--hs-select) 14%, transparent);
    box-shadow: inset 2px 0 0 var(--hs-select);
  }
  .hs-picture-ladder li[data-out='true'] {
    color: var(--hs-dim);
  }
  .hs-picture-ladder-seed {
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-picture-ladder-team {
    overflow: hidden;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 700;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
    padding: 0.1rem 0;
  }
  .hs-picture-ladder-team:hover {
    text-decoration: underline;
    color: var(--hs-ink);
  }
  .hs-picture-ladder-rec {
    font-family: var(--hs-font-mono);
    font-size: 0.8rem;
    color: var(--hs-muted);
    font-variant-numeric: tabular-nums;
  }
  .hs-picture-ladder-gb {
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    text-align: right;
    color: var(--hs-dim);
    font-variant-numeric: tabular-nums;
  }
  .hs-picture-cutline {
    grid-template-columns: 1fr !important;
    padding: 0.25rem 0.75rem !important;
    background: color-mix(in oklab, var(--hs-bad) 12%, transparent);
  }
  .hs-picture-cutline span {
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--hs-bad-ink);
  }
</style>
