<script lang="ts">
  import PauseSimulationButton from '#lib/components/screens/PauseSimulationButton.svelte';
  import SimulationProgress from '#lib/components/screens/SimulationProgress.svelte';
  import {
    CAP_RUSH_SERIES_WINS,
    capRushConferenceStandingsEntries,
    capRushConferenceRoundName,
    capRushSeriesWins,
    type CapRushBoxScore as CapRushBoxScoreData,
    type CapRushLeagueResult,
    type CapRushPlayoffSeries,
    type CapRushStoredPlayoffGame,
  } from '@hoop-rush/data-contracts';
  import { Crown, Play, SkipForward, Trophy } from '@lucide/svelte';
  import type { CapRushDraftView } from '@hoop-rush/application/cap-rush';
  import { capRushBoxOf } from '@hoop-rush/engine';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import LeaguePostseason from '#lib/components/basketball/LeaguePostseason.svelte';
  import type {
    LeagueSeriesGame,
    LeagueSeriesView,
  } from '#lib/components/basketball/league-postseason.js';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import type {
    CapRushSeasonController,
    CapRushSelectedBox,
  } from './cap-rush-season-state.svelte.js';
  import CapRushBracket from './CapRushBracket.svelte';
  import CapRushBoxScore from './CapRushBoxScore.svelte';
  import CapRushStandings from './CapRushStandings.svelte';
  import CapRushTeamDetail from './CapRushTeamDetail.svelte';
  import CapRushSeasonProgress from './CapRushSeasonProgress.svelte';
  import type { CapRushArt } from './cap-rush-art.ts';
  import { initialsOf } from './cap-rush-presentation.ts';
  import { formatAverage, recordLabel } from '#lib/format.js';
  import MvpCard from '#lib/components/screens/MvpCard.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';

  let {
    controller,
    view,
    art = null,
    onReport,
  }: {
    controller: CapRushSeasonController;
    view: CapRushDraftView;
    art?: CapRushArt | null;
    onReport: () => void;
  } = $props();

  const postseason = $derived(view.postseason);
  const standings = $derived(postseason?.standings ?? null);
  const series = $derived(postseason?.series ?? []);
  const userTeamId = $derived(view.draft.locked?.human.teamId ?? null);
  const entries = $derived(standings === null ? [] : capRushConferenceStandingsEntries(standings));
  const userEntry = $derived(
    userTeamId === null ? null : (entries.find((entry) => entry.teamId === userTeamId) ?? null),
  );
  const userConference = $derived(userEntry?.conference ?? null);
  const latestRound = $derived(
    series.length === 0 ? 1 : Math.max(...series.map((entry) => entry.round)),
  );
  const userSeries = $derived(
    userTeamId === null
      ? null
      : (series.find(
          (entry) =>
            entry.round === latestRound &&
            (entry.highTeamId === userTeamId || entry.lowTeamId === userTeamId),
        ) ?? null),
  );
  const storedByGame = $derived(
    new Map(controller.playoffGames.map((game) => [game.gameId, game])),
  );
  const championEntry = $derived(
    postseason?.championTeamId === null || postseason?.championTeamId === undefined
      ? null
      : (entries.find((entry) => entry.teamId === postseason.championTeamId) ?? null),
  );
  const finalsMvp = $derived(postseason?.finalsMvp ?? null);
  const mvpFace = $derived(
    finalsMvp === null || art === null ? null : art.faceForPlayerId(finalsMvp.playerId),
  );
  const mvpTeam = $derived(
    finalsMvp === null || art === null ? null : art.teamFor(finalsMvp.teamId),
  );
  const isChampion = $derived(
    postseason?.userOutcome.status === 'champion' && postseason.championTeamId === userTeamId,
  );
  const liveChampion = $derived(isChampion && postseason?.phase === 'playoffs');
  const awaitingStandings = $derived(postseason?.phase === 'awaiting-standings');
  const finalsReady = $derived(
    postseason !== null &&
      postseason.championTeamId !== null &&
      postseason.phase !== 'complete' &&
      postseason.series.length === 15,
  );
  const userSeriesActive = $derived(
    userSeries !== null &&
      capRushSeriesWins(userSeries, userSeries.highTeamId) < CAP_RUSH_SERIES_WINS &&
      capRushSeriesWins(userSeries, userSeries.lowTeamId) < CAP_RUSH_SERIES_WINS,
  );

  let reviewingSeason = $state(false);
  let selectedTeamId = $state<string | null>(null);
  let selectedBox = $state<CapRushSelectedBox | null>(null);
  let boxLoading = $state(false);

  async function openLeagueBox(game: CapRushLeagueResult): Promise<void> {
    selectedTeamId = null;
    boxLoading = true;
    try {
      const selected = await controller.readLeagueBox(view.draft.runId, game);
      if (selected === null) {
        controller.error = 'That league box score is no longer stored.';
        return;
      }
      selectedBox = selected;
    } catch (error) {
      controller.error = error instanceof Error ? error.message : 'the box score could not load';
    } finally {
      boxLoading = false;
    }
  }

  const roundName = capRushConferenceRoundName;

  let reviewInitialized = false;
  $effect(() => {
    if (reviewInitialized || controller.busy) return;
    reviewInitialized = true;
    if (awaitingStandings) {
      reviewingSeason = true;
      void controller.advancePostseason();
    } else if (series.length > 0 && series.every((entry) => entry.games.length === 0)) {
      reviewingSeason = true;
    }
  });

  function nameOf(teamId: string): string {
    return entries.find((entry) => entry.teamId === teamId)?.displayName ?? teamId;
  }

  function seedOf(teamId: string): number {
    return entries.find((entry) => entry.teamId === teamId)?.seed ?? 0;
  }

  function identityOf(teamId: string) {
    return art === null ? null : art.teamFor(teamId);
  }

  function actionLabel(): string {
    if (awaitingStandings) return 'Complete league standings';
    if (reviewingSeason) return 'Continue to postseason';
    if (finalsReady || postseason?.phase === 'complete') return 'Open the final report';
    if (postseason?.userOutcome.status === 'not-qualified') return 'Sim remaining games';
    if (postseason?.userOutcome.status === 'eliminated') return 'Sim remaining games';
    if (userSeriesActive) return 'Sim next game';
    return 'Continue the postseason';
  }

  function statusHeadline(): string {
    if (postseason === null) return 'The postseason awaits.';
    if (reviewingSeason) return 'The regular season is in the books.';
    if (postseason.phase === 'complete') {
      return isChampion ? 'Champions.' : `${championEntry?.displayName ?? 'The champion'}.`;
    }
    if (postseason.userOutcome.status === 'champion') return 'Champions.';
    if (postseason.userOutcome.status === 'not-qualified') return 'The field closed without you.';
    if (postseason.userOutcome.status === 'eliminated') {
      return `Out in the ${roundName(postseason.userOutcome.round ?? 1).toLowerCase()}.`;
    }
    if (awaitingStandings) return 'The regular season is in the books.';
    if (latestRound === 4) return 'The NBA Finals.';
    if (latestRound === 1) return 'The first round is live.';
    return `${roundName(latestRound)} is live.`;
  }

  function statusMessage(): string {
    if (postseason === null) return 'Finish the regular season to reach the bracket.';
    if (reviewingSeason && !awaitingStandings)
      return 'Review the final standings and regular-season results before the postseason begins.';
    if (postseason.phase === 'complete') {
      return `${championEntry?.displayName ?? 'The champion'} won the championship.`;
    }
    if (postseason.userOutcome.status === 'not-qualified') {
      return `You finished ${userEntry?.seed ?? '—'} in the ${userEntry && 'conference' in userEntry ? userEntry.conference : ''} conference at ${recordLabel(userEntry?.wins ?? 0, userEntry?.losses ?? 0)} and missed the top eight.`;
    }
    if (postseason.userOutcome.status === 'eliminated') {
      return `The ${roundName(postseason.userOutcome.round ?? 1)} ended your run. The rest of the bracket is finishing without you.`;
    }
    if (awaitingStandings) {
      return 'Every team has played 82 games. Accept the final conference tables to seed the bracket.';
    }
    if (userSeries === null) {
      return 'Your run is over. The remaining bracket will finish automatically.';
    }
    if (!userSeriesActive) {
      return 'Your series is decided. The rest of the round must finish before the next round opens.';
    }
    return 'One game at a time. Your locked lineup, apron effects and spin carry over.';
  }

  function boxOfStored(game: CapRushStoredPlayoffGame): CapRushBoxScoreData | null {
    if (game.summary.box !== undefined) return game.summary.box;
    if (game.result === null) return null;
    return capRushBoxOf(game.result.home, game.result.away, game.result.overtimePeriods);
  }

  function openSeriesBox(game: CapRushPlayoffSeries['games'][number]): void {
    const stored = storedByGame.get(game.gameId);
    if (stored === undefined) {
      if (game.box !== undefined) {
        selectedBox = {
          label: `${roundName(game.round)} · Game ${game.gameOrdinal}`,
          box: game.box,
        };
      }
      return;
    }
    const box = boxOfStored(stored);
    if (box === null) return;
    selectedBox = {
      label: `${roundName(stored.summary.round)} · Game ${stored.summary.gameOrdinal}`,
      box,
    };
  }

  const leagueSeries = $derived.by((): LeagueSeriesView | null => {
    if (userSeries === null || postseason?.phase === 'complete' || reviewingSeason) return null;
    const games: LeagueSeriesGame[] = userSeries.games.map((game) => {
      const userHome = game.userSide === 'home';
      return {
        gameId: game.gameId,
        ordinal: game.gameOrdinal,
        userHome,
        won: game.winnerTeamId === userTeamId,
        userPoints: userHome ? game.homePoints : game.awayPoints,
        opponentPoints: userHome ? game.awayPoints : game.homePoints,
        flagLabel:
          game.overtimePeriods > 0
            ? `OT${game.overtimePeriods > 1 ? ` ${game.overtimePeriods}` : ''}`
            : null,
      };
    });
    return {
      roundLabel: roundName(userSeries.round),
      statusLabel: userSeriesActive
        ? `Game ${String(Math.min(7, userSeries.games.length + 1))}`
        : 'Series complete',
      active: userSeriesActive,
      highTeamId: userSeries.highTeamId,
      lowTeamId: userSeries.lowTeamId,
      highWins: capRushSeriesWins(userSeries, userSeries.highTeamId),
      lowWins: capRushSeriesWins(userSeries, userSeries.lowTeamId),
      games,
    };
  });

  const seedLabel = $derived(
    userEntry !== null
      ? `${userConference !== null ? `${userConference} seed ${userEntry.seed}` : `Seed ${userEntry.seed}`} · ${recordLabel(userEntry.wins, userEntry.losses)}`
      : awaitingStandings
        ? '82 games complete'
        : null,
  );
</script>

{#snippet otherChampion()}
  {#if championEntry !== null}
    <Panel role="status" padding="md">
      <SectionHeading
        eyebrow="Champion"
        eyebrowTone="muted"
        title={championEntry.displayName}
        level={2}
        size="md"
        description="Your run is over, but the bracket finished."
      />
    </Panel>
  {/if}
{/snippet}

{#snippet finalsMvpPanel()}
  {#if finalsMvp !== null}
    <div>
      <MvpCard
        subtitle="Championship series MVP"
        label="Finals MVP"
        tone="accent"
        name={finalsMvp.displayName}
        team={nameOf(finalsMvp.teamId)}
        position={`${finalsMvp.slot} · ${finalsMvp.games} Finals games`}
        stats={[
          { label: 'PTS', value: formatAverage(finalsMvp.totalPoints, finalsMvp.games) },
          { label: 'REB', value: formatAverage(finalsMvp.totalRebounds, finalsMvp.games) },
          { label: 'AST', value: formatAverage(finalsMvp.totalAssists, finalsMvp.games) },
          { label: 'Game score', value: formatAverage(finalsMvp.totalGameScore, finalsMvp.games) },
        ]}
      >
        {#snippet icon()}<Crown size={18} aria-hidden="true" />{/snippet}
        {#snippet logo()}
          {#if art && mvpTeam}
            <TeamLogo
              manifest={art.manifest}
              franchiseId={mvpTeam.franchiseId}
              teamExternalId={mvpTeam.teamExternalId}
              className="h-full w-full"
            />
          {/if}
        {/snippet}
        {#snippet portrait()}
          {#if mvpFace && art}
            <PlayerFace
              player={mvpFace}
              manifest={art.manifest}
              size="fill"
              fallbackInitials={initialsOf(finalsMvp.displayName)}
            />
          {:else}
            <span
              class="font-display inline-flex h-full w-full items-center justify-center rounded-full bg-surface-3 text-xl font-extrabold"
              aria-hidden="true"
            >
              {initialsOf(finalsMvp.displayName)}
            </span>
          {/if}
        {/snippet}
      </MvpCard>
      <p class="mt-2 text-[11px] text-muted-foreground">
        Cumulative Finals game score
        <strong class="text-foreground">{finalsMvp.totalGameScore.toFixed(1)}</strong>. Ranked by
        cumulative Finals game score, then Finals points, assists, rebounds and stable player ID.
      </p>
    </div>
  {/if}
{/snippet}

{#snippet postseasonActions()}
  <div class="flex flex-wrap items-center gap-2">
    {#if controller.busy}
      <PauseSimulationButton stopping={controller.cancelling} onStop={() => controller.cancel()} />
    {:else if postseason?.phase === 'complete'}
      <button
        type="button"
        class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-primary/50 bg-primary/10 px-4 text-sm font-bold text-primary outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring"
        onclick={onReport}
      >
        <Trophy size={15} aria-hidden="true" />
        Open the final report
      </button>
    {:else}
      <button
        type="button"
        class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-primary/50 bg-primary/10 px-4 text-sm font-bold text-primary outline-none hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        onclick={() =>
          reviewingSeason && !awaitingStandings
            ? (reviewingSeason = false)
            : void (awaitingStandings || !userSeriesActive
                ? controller.advancePostseason()
                : controller.playNextGame())}
      >
        <Play size={15} aria-hidden="true" />
        {actionLabel()}
      </button>
      {#if userSeriesActive && !reviewingSeason}
        <button
          type="button"
          class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong px-4 text-sm font-bold outline-none hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          onclick={() => void controller.simSeries()}
        >
          <SkipForward size={15} aria-hidden="true" />
          Sim series
        </button>
      {/if}
    {/if}
    <span class="text-[11px] text-muted-foreground">
      {#if controller.progress !== null}
        {controller.progress.completed} of {controller.progress.total} tasks in this batch…
      {:else if postseason?.phase === 'complete'}
        The bracket and Finals MVP are saved.
      {:else}
        Accepted results save immediately.
      {/if}
    </span>
  </div>

  {#if controller.progress !== null}
    <SimulationProgress
      class="mt-3"
      label="Postseason simulation progress"
      progress={controller.progress}
    />
  {/if}

  {#if controller.notice !== null}
    <p class="mt-3 text-xs font-semibold text-muted-foreground" role="status">
      {controller.notice}
    </p>
  {/if}
  {#if controller.error !== null}
    <Alert class="mt-3" tone="danger">
      {controller.error}
    </Alert>
  {/if}
{/snippet}

<LeaguePostseason
  eyebrow="Cap Rush · Postseason"
  headline={statusHeadline()}
  message={statusMessage()}
  ariaLabel="Cap Rush postseason"
  {seedLabel}
  seedMuted={userEntry === null}
  championUser={isChampion
    ? {
        teamName: championEntry?.displayName ?? 'Your five',
        label: 'Cap Rush champion',
        celebrate: liveChampion,
      }
    : null}
  {otherChampion}
  series={leagueSeries}
  manifest={art?.manifest ?? null}
  {userTeamId}
  teamNameOf={nameOf}
  teamSeedOf={seedOf}
  teamIdentityOf={identityOf}
  winsNeeded={CAP_RUSH_SERIES_WINS}
  onTeamSelect={(teamId) => (selectedTeamId = teamId)}
  onGameSelect={(game) => {
    const original = userSeries?.games.find((entry) => entry.gameId === game.gameId);
    if (original !== undefined) openSeriesBox(original);
  }}
  beforeActions={finalsMvpPanel}
  actions={postseasonActions}
>
  {#if reviewingSeason && view.season !== null}
    <CapRushSeasonProgress
      draft={view.draft}
      season={view.season}
      storedGames={controller.games}
      {art}
    />
  {/if}

  {#if standings !== null}
    {#if !reviewingSeason}
      <CapRushBracket
        {series}
        {standings}
        manifest={art?.manifest ?? null}
        {userTeamId}
        onTeamSelect={(teamId) => (selectedTeamId = teamId)}
      />
    {:else}
      <CapRushStandings
        {standings}
        manifest={art?.manifest ?? null}
        {userTeamId}
        onTeamSelect={(teamId) => (selectedTeamId = teamId)}
      />
    {/if}
  {:else if awaitingStandings}
    <Panel padding="none" class="p-5 text-sm text-muted-foreground">
      <p class="font-display text-lg font-extrabold uppercase">Seeding the bracket</p>
      <p class="mt-1">
        The conference tables are finalising. Accepted results are saved as they arrive.
      </p>
    </Panel>
  {/if}
</LeaguePostseason>

<DialogShell
  open={selectedTeamId !== null}
  onOpenChange={(open) => {
    if (!open) selectedTeamId = null;
  }}
  size="xl"
  layout="center"
  headerClass="mb-4"
>
  {#snippet header()}
    <p class="ui-label">Team detail</p>
  {/snippet}
  {#if selectedTeamId !== null && view.draft.locked !== null && standings !== null}
    <CapRushTeamDetail
      teamId={selectedTeamId}
      locked={view.draft.locked}
      draft={view.draft}
      {standings}
      leagueGames={controller.leagueGames}
      {art}
      onGameSelect={(game) => {
        void openLeagueBox(game);
      }}
    />
  {/if}
</DialogShell>

<DialogShell
  open={selectedBox !== null}
  onOpenChange={(open) => {
    if (!open) selectedBox = null;
  }}
  size="xl"
  layout="sheet"
  grabHandle={true}
>
  {#snippet header()}
    <p class="ui-label">Box score</p>
    <p class="font-display text-lg font-extrabold tracking-tight uppercase">
      {selectedBox?.label ?? ''}
    </p>
  {/snippet}
  {#if selectedBox !== null}
    <CapRushBoxScore box={selectedBox.box} label={selectedBox.label} {userTeamId} />
  {/if}
</DialogShell>
{#if boxLoading}
  <p class="sr-only" role="status">Loading box score</p>
{/if}
