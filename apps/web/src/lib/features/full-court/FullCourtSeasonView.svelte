<script lang="ts">
  import { FastForward, Play, ShieldAlert, SkipForward, Trophy } from '@lucide/svelte';
  import {
    NBA_REGULAR_SEASON_GAMES_PER_TEAM,
    CAP_RUSH_CONFERENCE_NAMES,
    franchiseAbbreviation,
    type FullCourtDraftState,
    type FullCourtSeasonCheckpoint,
    type FullCourtSeasonScore,
    type FullCourtTeamHealth,
  } from '@hoop-rush/data-contracts';
  import {
    buildFullCourtAwards,
    buildFullCourtImpact,
    buildFullCourtNotableMoments,
    buildFullCourtSeasonStats,
    fullCourtStandings,
    type FullCourtCatalogIndex,
    type FullCourtSeasonLock,
  } from '@hoop-rush/engine';
  import { franchiseIdentityOf } from '#lib/branding.js';
  import { recordLabel } from '#lib/format.js';
  import LeagueScoringPanel from '#lib/components/basketball/LeagueScoringPanel.svelte';
  import LeagueStandings from '#lib/components/basketball/LeagueStandings.svelte';
  import SeasonCalendar from '#lib/components/basketball/SeasonCalendar.svelte';
  import SeasonSimSurface from '#lib/components/basketball/SeasonSimSurface.svelte';
  import type { TeamIdentity } from '#lib/assets/shared-art.js';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import type { FullCourtSimTick } from './full-court-controller.svelte.js';
  import { buildFullCourtSeasonCalendar } from './full-court-season-calendar.ts';
  import type { FullCourtArt } from './full-court-art.ts';
  import { useFullCourtManifest } from './full-court-manifest.svelte.ts';
  import FullCourtAwardsPanel from './FullCourtAwardsPanel.svelte';
  import FullCourtGameDayPanel from './FullCourtGameDayPanel.svelte';
  import FullCourtLineupLab from './FullCourtLineupLab.svelte';
  import FullCourtMomentsPanel from './FullCourtMomentsPanel.svelte';
  import FullCourtRosterStatsPanel from './FullCourtRosterStatsPanel.svelte';
  import FullCourtPostseasonView from './FullCourtPostseasonView.svelte';
  import FullCourtTeamDetail from './FullCourtTeamDetail.svelte';
  import {
    FULL_COURT_REVIEW_SLOTS,
    fullCourtGameDayReadiness,
    fullCourtHomeActionOptions,
    fullCourtHomeControls,
    fullCourtNextUserFixture,
    fullCourtResultOf,
    fullCourtUserSchedule,
    type FullCourtAdvanceOptions,
    type FullCourtHomeAction,
    type FullCourtPlayoffView,
    type FullCourtSeasonSection,
    type FullCourtSimulationNotice,
  } from './full-court-season-presenter.ts';

  let {
    lock,
    checkpoint,
    scores,
    playoff,
    pendingForfeit,
    busy,
    onAdvance,
    onStartPlayoffs,
    health = null,
    restingPlayerIds = [],
    onRestingChange,
    section = 'home',
    notice = null,
    onDismissNotice,
    art = null,
    simulating = false,
    simTicker = [],
    stopRequested = false,
    onStopAfterGame,
    onEditGamePlan,
    onOpenPlayoffs,
    onEditRotation,
    coachingDirty = false,
    draft = null,
    index = null,
  }: {
    lock: FullCourtSeasonLock;
    checkpoint: FullCourtSeasonCheckpoint;
    scores: readonly FullCourtSeasonScore[];
    playoff: FullCourtPlayoffView | null;
    pendingForfeit: boolean;
    busy: boolean;
    onAdvance: (count: number, acceptForfeit?: boolean, options?: FullCourtAdvanceOptions) => void;
    onStartPlayoffs: () => void;
    health?: FullCourtTeamHealth | null;
    restingPlayerIds?: readonly string[];
    onRestingChange?: (playerIds: readonly string[]) => void;
    section?: FullCourtSeasonSection;
    /** Typed stop feedback from the controller. */
    notice?: FullCourtSimulationNotice | null;
    onDismissNotice?: () => void;
    art?: FullCourtArt | null;
    simulating?: boolean;
    simTicker?: readonly FullCourtSimTick[];
    stopRequested?: boolean;
    onStopAfterGame?: () => void;
    onEditGamePlan?: () => void;
    onOpenPlayoffs?: () => void;
    onEditRotation?: () => void;
    coachingDirty?: boolean;
    draft?: FullCourtDraftState | null;
    index?: FullCourtCatalogIndex | null;
  } = $props();

  const manifestState = useFullCourtManifest();
  let showAllLineups = $state(false);
  let impactView = $state<'players' | 'fives'>('players');
  let impactOrder = $state<'rate' | 'seasonValue'>('rate');
  let impactPlayerId = $state<string | null>(null);

  let selectedTeamId = $state<string | null>(null);
  /**
   * The scout sheet portals outside the team dialog, so the dialog must not
   * treat it as an outside click and close the panel out from under it.
   */
  let scoutSheetOpen = $state(false);

  const teamsById = $derived(new Map(lock.season.teams.map((team) => [team.teamId, team])));
  const userTeamId = $derived(lock.season.userTeamId);
  const userTeam = $derived(teamsById.get(userTeamId) ?? null);
  const userTeamName = $derived(userTeam?.displayName ?? userTeamId);
  const nextUserFixture = $derived(fullCourtNextUserFixture(lock, checkpoint, playoff));
  const gameDayReadiness = $derived(
    fullCourtGameDayReadiness({
      roster: userTeam?.roster ?? [],
      availability: userTeam?.availability ?? [],
      health,
      fixture: nextUserFixture,
      restingPlayerIds,
    }),
  );
  const standings = $derived(fullCourtStandings(lock.season.teams, scores));
  const seasonStats = $derived(
    buildFullCourtSeasonStats({
      userTeamId,
      regularScores: scores,
      ...(playoff === null ? {} : { series: playoff.series }),
    }),
  );
  const scoringTotals = $derived.by(() => {
    let pointsFor = seasonStats.regular.pointsFor;
    let pointsAgainst = seasonStats.regular.pointsAgainst;
    let playedGames = seasonStats.regular.playedGames;
    for (const series of playoff?.series ?? []) {
      for (const game of series.games) {
        if (game.homeTeamId !== userTeamId && game.awayTeamId !== userTeamId) continue;
        const result = fullCourtResultOf(game, userTeamId);
        if (result.userPoints === null || result.opponentPoints === null) continue;
        pointsFor += result.userPoints;
        pointsAgainst += result.opponentPoints;
        playedGames += 1;
      }
    }
    return { pointsFor, pointsAgainst, playedGames, pointDifferential: pointsFor - pointsAgainst };
  });
  const rowByTeam = $derived(
    new Map([...standings.west, ...standings.east].map((row) => [row.teamId, row])),
  );
  const selectedTeam = $derived(
    selectedTeamId === null ? null : (teamsById.get(selectedTeamId) ?? null),
  );
  const selectedTeamStanding = $derived(
    selectedTeamId === null ? null : (rowByTeam.get(selectedTeamId) ?? null),
  );
  const userRow = $derived(rowByTeam.get(userTeamId) ?? null);
  const recordText = $derived(recordLabel(userRow?.wins ?? 0, userRow?.losses ?? 0));
  const userIdentity = $derived(
    manifestState.manifest === null
      ? null
      : franchiseIdentityOf(manifestState.manifest, userTeamId),
  );
  const userConferenceName = $derived(
    userRow === null ? null : CAP_RUSH_CONFERENCE_NAMES[userRow.conference],
  );
  const played = $derived(
    Math.min(NBA_REGULAR_SEASON_GAMES_PER_TEAM, checkpoint.completedThroughSlot),
  );
  const remaining = $derived(NBA_REGULAR_SEASON_GAMES_PER_TEAM - played);
  const regularComplete = $derived(played === NBA_REGULAR_SEASON_GAMES_PER_TEAM);

  const schedule = $derived(fullCourtUserSchedule(lock, scores));
  const moments = $derived(
    buildFullCourtNotableMoments({
      teams: lock.season.teams,
      userTeamId,
      regularScores: scores,
      ...(playoff === null ? {} : { series: playoff.series }),
    }),
  );
  let selectedSlot = $state<number | null>(null);
  const selectedSlotResolved = $derived.by(() => {
    if (selectedSlot !== null && schedule.some((cell) => cell.slot === selectedSlot)) {
      return selectedSlot;
    }
    const next = schedule.find((cell) => cell.result === null);
    return next?.slot ?? schedule.at(-1)?.slot ?? null;
  });
  const selectedCell = $derived(
    selectedSlotResolved === null
      ? null
      : (schedule.find((cell) => cell.slot === selectedSlotResolved) ?? null),
  );
  const selectedMoment = $derived(
    selectedCell === null ? null : (moments.byGameId.get(selectedCell.gameId)?.[0] ?? null),
  );

  function opponentTeamOf(opponentId: string): TeamIdentity | null {
    const identity = identityOf(opponentId);
    if (identity === null) return null;
    return {
      teamId: identity.franchiseId,
      abbreviation: identity.abbreviation,
      // Badge fallback only; the crest resolves from the manifest.
      colors: { primary: '#3f4756', secondary: '#9ca3b0' },
    };
  }

  function opponentSeasonOf(opponentId: string): string | null {
    const team = teamsById.get(opponentId) as { readonly seasonKey?: unknown } | undefined;
    return typeof team?.seasonKey === 'string' ? team.seasonKey : null;
  }

  const calendar = $derived(
    buildFullCourtSeasonCalendar({
      schedule,
      opponentTeamOf,
      opponentSeasonOf,
      selectedSlot: selectedSlotResolved,
      justPlayedSlot: simTicker[0]?.slot ?? null,
    }),
  );
  const calendarGames = $derived(
    calendar.games.map((game) => ({
      ...game,
      disabled: simulating ? true : game.disabled,
    })),
  );
  const selectedCalendarGame = $derived(
    selectedSlotResolved === null
      ? null
      : (calendar.games.find((game) => game.slot === selectedSlotResolved) ?? null),
  );
  const review = $derived.by(() => {
    if (notice?.stop.kind !== 'review') return null;
    const end = notice.stop.slot;
    const start = FULL_COURT_REVIEW_SLOTS.findLast((slot) => slot < end) ?? 0;
    const recent = scores.filter((score) => score.slot > start && score.slot <= end);
    const summary = buildFullCourtSeasonStats({ userTeamId, regularScores: recent });
    const topUnit = summary.lineups.rows.find((row) => row.rank === 1);
    let turnoverGames = 0;
    let turnoverMargin = 0;
    for (const score of recent) {
      if (score.homeTeamId !== userTeamId && score.awayTeamId !== userTeamId) continue;
      if (score.outcome.kind !== 'played' || score.outcome.playerStats === undefined) continue;
      const { home, away } = score.outcome.playerStats;
      const homeTurnovers = home.reduce((total, player) => total + player.turnovers, 0);
      const awayTurnovers = away.reduce((total, player) => total + player.turnovers, 0);
      turnoverMargin +=
        score.homeTeamId === userTeamId
          ? homeTurnovers - awayTurnovers
          : awayTurnovers - homeTurnovers;
      turnoverGames += 1;
    }
    const results = schedule.filter(
      (cell) => cell.slot > start && cell.slot <= end && cell.result !== null,
    );
    const wins = results.filter((cell) => cell.result?.won === true).length;
    const previousStart = FULL_COURT_REVIEW_SLOTS.findLast((slot) => slot < start) ?? 0;
    const previous =
      start === 0
        ? null
        : buildFullCourtSeasonStats({
            userTeamId,
            regularScores: scores.filter(
              (score) => score.slot > previousStart && score.slot <= start,
            ),
          });
    const { playedGames, pointsFor, pointsAgainst } = summary.regular;
    const marginPerGame = playedGames > 0 ? (pointsFor - pointsAgainst) / playedGames : null;
    const prior = previous?.regular;
    const marginChange =
      marginPerGame === null || prior === undefined || prior.playedGames === 0
        ? null
        : marginPerGame - (prior.pointsFor - prior.pointsAgainst) / prior.playedGames;
    const priorUnit = previous?.lineups.rows.find(
      (row) => row.key === topUnit?.key && row.sampleMet,
    );
    const unitChange =
      topUnit?.netRatingPer100 == null || priorUnit?.netRatingPer100 == null
        ? null
        : topUnit.netRatingPer100 - priorUnit.netRatingPer100;
    const heavy = (userTeam?.roster ?? []).reduce<{ name: string; load: number } | null>(
      (highest, player) => {
        const load = health?.players[player.playerId]?.cumulativeLoadBasisPoints ?? 0;
        return load > (highest?.load ?? 0) ? { name: player.displayName, load } : highest;
      },
      null,
    );
    return {
      start,
      end,
      wins,
      losses: results.length - wins,
      topUnit,
      heavy,
      margin: pointsFor - pointsAgainst,
      marginChange,
      unitChange,
      turnoversPerGame: turnoverGames === 0 ? null : turnoverMargin / turnoverGames,
    };
  });

  /** The postseason screen owns every bracket action and every postseason view. */
  const playoffMode = $derived(playoff !== null || regularComplete);
  const userCanPlay = $derived(
    playoff === null
      ? nextUserFixture !== null
      : playoff.nextGame !== null && playoff.userOutcome.status === 'pending',
  );
  const controls = $derived(
    fullCourtHomeControls({
      lock,
      checkpoint,
      playoff: null,
      pendingForfeit,
      busy,
      restConflict: gameDayReadiness.restConflict,
    }),
  );
  const playoffGamesList = $derived(
    playoff === null ? [] : playoff.series.flatMap((entry) => entry.games),
  );
  const awards = $derived.by(() => {
    try {
      return buildFullCourtAwards({
        teams: lock.season.teams,
        regularScores: scores,
        standings,
        completedSlots: played,
        playoffGames: playoffGamesList,
        championTeamId: playoff?.championTeamId ?? null,
      });
    } catch {
      return null;
    }
  });
  const userRosterStats = $derived(
    awards?.playerRows.filter((row) => row.teamId === userTeamId && row.games > 0) ?? [],
  );
  const impact = $derived(
    buildFullCourtImpact({
      userTeamId,
      regularScores: scores,
      playerRows: awards?.playerRows ?? userRosterStats,
    }),
  );

  function teamName(teamId: string): string {
    return teamsById.get(teamId)?.displayName ?? teamId;
  }

  function runHomeAction(action: FullCourtHomeAction): void {
    if (busy || pendingForfeit) return;
    if (action.kind === 'start-playoffs') {
      onStartPlayoffs();
    } else if (action.count > 0) {
      onAdvance(action.count, false, fullCourtHomeActionOptions(action));
    }
  }

  const tickerLatest = $derived.by(() => {
    const tick = simTicker[0];
    if (tick === undefined) return null;
    return {
      won: tick.won,
      label: franchiseAbbreviation(tick.opponentTeamId),
      scoreLabel: tick.scoreLabel,
    };
  });

  function identityOf(teamId: string) {
    return manifestState.manifest === null
      ? null
      : franchiseIdentityOf(manifestState.manifest, teamId);
  }

  function signed(value: number): string {
    return value > 0 ? `+${String(value)}` : String(value);
  }

  function sideMeta(teamId: string): string {
    const row = rowByTeam.get(teamId);
    const seed = row?.seed ?? null;
    const record = row === undefined ? null : recordLabel(row.wins, row.losses);
    return [franchiseAbbreviation(teamId), seed === null ? null : `Seed ${String(seed)}`, record]
      .filter((part): part is string => part !== null)
      .join(' · ');
  }
</script>

{#snippet gameInspector()}
  {#if selectedCell !== null && selectedCalendarGame !== null}
    {@const opponentIdentity = identityOf(selectedCell.opponentId)}
    <div
      class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line-soft pt-3"
      aria-label="Selected game"
    >
      <div class="flex min-w-0 items-center gap-2.5">
        {#if userIdentity !== null && manifestState.manifest !== null}
          <TeamLogo
            manifest={manifestState.manifest}
            franchiseId={userIdentity.franchiseId}
            teamExternalId={userIdentity.teamExternalId}
            alt=""
            className="h-9 w-9"
          />
        {/if}
        <div class="grid min-w-0 leading-tight">
          <span class="ui-label" data-tone="muted">
            {selectedCalendarGame.dateLabel} · Game {selectedCell.slot}
          </span>
          <strong class="font-display truncate text-lg font-extrabold uppercase">
            {selectedCell.userHome ? 'vs' : '@'}
            {selectedCell.opponentName}
          </strong>
          <span class="text-xs text-muted-foreground">{sideMeta(selectedCell.opponentId)}</span>
        </div>
        {#if opponentIdentity !== null && manifestState.manifest !== null}
          <TeamLogo
            manifest={manifestState.manifest}
            franchiseId={opponentIdentity.franchiseId}
            teamExternalId={opponentIdentity.teamExternalId}
            alt=""
            className="h-9 w-9"
          />
        {/if}
      </div>
      <div class="flex flex-wrap items-center gap-2">
        {#if selectedCell.result !== null}
          <Badge tone={selectedCell.result.won ? 'positive' : 'negative'}>
            {selectedCell.result.won ? 'Win' : 'Loss'}
            {selectedCell.result.scoreLabel}
          </Badge>
        {:else if selectedCalendarGame.isNext}
          <Badge tone="primary">Next game</Badge>
        {/if}
        {#if selectedCalendarGame.isNext && onEditRotation && gameDayReadiness.warnings.length > 0}
          <Button size="sm" tone="secondary" onclick={onEditRotation}>Review rotation</Button>
        {/if}
      </div>
      {#if selectedMoment !== null}
        <p class="w-full text-xs text-muted-foreground">
          {selectedMoment.headline}: {selectedMoment.playerName ?? selectedMoment.teamName} ({selectedMoment.statLine})
        </p>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet reviewPanel()}
  {#if review !== null}
    <Panel as="section" padding="md" aria-label="Season review">
      <SectionHeading level={2} size="md" title={`Games ${review.start + 1}–${review.end}`} />
      <dl class="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt class="ui-label">Record</dt>
          <dd>{recordLabel(review.wins, review.losses)} · {signed(review.margin)} points</dd>
          {#if review.marginChange !== null}
            <dd class="text-xs text-muted-foreground">
              {signed(Number(review.marginChange.toFixed(1)))} margin per game vs. last review
            </dd>
          {/if}
        </div>
        {#if review.heavy !== null}
          <div>
            <dt class="ui-label">Highest cumulative workload</dt>
            <dd>{review.heavy.name}</dd>
          </div>
        {/if}
        {#if review.turnoversPerGame !== null}
          <div>
            <dt class="ui-label">Turnover difference</dt>
            <dd>{signed(Number(review.turnoversPerGame.toFixed(1)))} per game vs. opponents</dd>
          </div>
        {/if}
        {#if review.topUnit !== undefined}
          <div class="sm:col-span-2">
            <dt class="ui-label">Top-rated lineup</dt>
            <dd>{review.topUnit.players.map((player) => player.displayName).join(' · ')}</dd>
            {#if review.unitChange !== null}
              <dd class="text-xs text-muted-foreground">
                {signed(Number(review.unitChange.toFixed(1)))} net rating vs. last review
              </dd>
            {/if}
          </div>
        {/if}
      </dl>
      <div class="mt-3 flex flex-wrap gap-2">
        {#if onEditRotation}
          <Button class="min-h-11" tone="secondary" onclick={onEditRotation}>
            Adjust rotation
          </Button>
        {/if}
        {#if onEditGamePlan}
          <Button class="min-h-11" tone="secondary" onclick={onEditGamePlan}>Review tactics</Button>
        {/if}
        <Button class="min-h-11" tone="ghost" onclick={onDismissNotice}>Dismiss</Button>
      </div>
    </Panel>
  {/if}
{/snippet}

{#snippet homePanel()}
  <SeasonSimSurface
    eyebrow="Regular season"
    title={userTeamName}
    metrics={[
      { label: 'Record', value: recordText },
      { label: 'Seed', value: userRow === null ? '—' : `#${String(userRow.seed)}` },
      { label: 'Point diff', value: signed(userRow?.pointDifferential ?? 0) },
    ]}
    statusLabel={regularComplete
      ? 'Regular season complete'
      : `Game ${String(played + 1)} of ${String(NBA_REGULAR_SEASON_GAMES_PER_TEAM)}`}
    recordLabel={recordText}
    months={calendar.months}
    games={calendarGames}
    label={`${userTeamName} schedule`}
    onSelectGame={(key) => (selectedSlot = Number(key))}
    {simulating}
    latestResult={tickerLatest}
    onStop={onStopAfterGame !== undefined ? () => onStopAfterGame() : undefined}
    {stopRequested}
    stopLabel="Stop after game"
  >
    {#snippet headerLead()}
      {#if userIdentity !== null && manifestState.manifest !== null}
        <TeamLogo
          manifest={manifestState.manifest}
          franchiseId={userIdentity.franchiseId}
          teamExternalId={userIdentity.teamExternalId}
          alt=""
          className="h-12 w-12"
        />
      {/if}
    {/snippet}

    {#snippet simActions()}
      {#if playoff === null && !pendingForfeit}
        {#if controls.primary !== null}
          {@const action = controls.primary}
          <Button tone="primary" size="sm" disabled={busy} onclick={() => runHomeAction(action)}>
            {#if action.kind === 'start-playoffs'}
              <Trophy size={14} aria-hidden="true" />
            {:else}
              <Play size={14} aria-hidden="true" />
            {/if}
            {action.label}
          </Button>
        {/if}
        {#each controls.secondary as action (action.label)}
          <Button tone="secondary" size="sm" disabled={busy} onclick={() => runHomeAction(action)}>
            {#if action.count >= 5}
              <FastForward size={13} aria-hidden="true" />
            {:else}
              <SkipForward size={13} aria-hidden="true" />
            {/if}
            {action.label}
          </Button>
        {/each}
        {#if onEditGamePlan !== undefined}
          <Button tone="secondary" size="sm" disabled={busy} onclick={onEditGamePlan}>
            Edit game plan
          </Button>
        {/if}
      {:else if playoff !== null && !simulating && onOpenPlayoffs}
        <Button tone="primary" size="sm" onclick={onOpenPlayoffs}>
          <Trophy size={14} aria-hidden="true" />
          Open playoffs
        </Button>
      {/if}
    {/snippet}

    {@render gameInspector()}
  </SeasonSimSurface>

  {#if controls.status && !simulating}
    <p class="text-[11px] text-muted-foreground" role="status">{controls.status}</p>
  {/if}

  {#if pendingForfeit}
    <Alert tone="warning" title="Confirm the forfeit">
      <p>
        The next Full Court game is a forfeit. Confirm it to record the result and continue the
        season.
      </p>
      {#snippet actions()}
        <Button tone="primary" disabled={busy} onclick={() => onAdvance(1, true)}>
          <ShieldAlert size={15} aria-hidden="true" />
          {busy ? 'Recording…' : 'Confirm forfeit'}
        </Button>
      {/snippet}
    </Alert>
  {/if}

  {#if notice !== null && !busy && notice.stop.kind === 'injury'}
    <Alert tone={notice.tone} title={notice.title}>
      <p>{notice.message}</p>
      {#snippet actions()}
        <Button size="sm" tone="secondary" onclick={() => onDismissNotice?.()}>Dismiss</Button>
      {/snippet}
    </Alert>
  {:else if notice !== null && !busy && notice.stop.kind !== 'review' && notice.stop.kind !== 'injury'}
    <p class="text-xs font-medium text-muted-foreground" role="status">
      <span class="font-semibold text-foreground">{notice.title}</span> · {notice.message}
    </p>
  {/if}

  <section aria-label="Game day readiness">
    <FullCourtGameDayPanel
      readiness={gameDayReadiness}
      {restingPlayerIds}
      {busy}
      {onRestingChange}
      {art}
    />
  </section>
{/snippet}

{#snippet statsPanel()}
  <LeagueScoringPanel
    pointsFor={scoringTotals.pointsFor}
    pointsAgainst={scoringTotals.pointsAgainst}
    games={scoringTotals.playedGames}
    ariaLabel="Full Court team stats"
  >
    {#snippet actions()}
      <Badge tone={seasonStats.lineups.coverageComplete ? 'positive' : 'neutral'}>
        {seasonStats.lineups.gamesRecorded} of {seasonStats.lineups.gamesExpected} games with lineup facts
      </Badge>
    {/snippet}
    {#if seasonStats.bench !== null && seasonStats.bench.bestGame !== null}
      <p class="mt-3 text-xs text-muted-foreground">
        Best bench game: {seasonStats.bench.bestGame.benchPoints} points in game
        {seasonStats.bench.bestGame.gameNumber}.
      </p>
    {/if}
  </LeagueScoringPanel>

  {#if awards !== null}
    <FullCourtRosterStatsPanel
      {awards}
      rosterStats={userRosterStats}
      {userTeamId}
      {art}
      {draft}
      {index}
    />
  {/if}

  <FullCourtLineupLab
    {impact}
    lineups={seasonStats.lineups}
    {art}
    variant="live"
    bind:impactView
    bind:impactOrder
    bind:showAllLineups
    bind:impactPlayerId
  />

  <FullCourtMomentsPanel
    userMoments={moments.userMoments}
    leagueMoments={moments.leagueMoments}
    {art}
  />
{/snippet}

{#snippet awardsPanel()}
  {#if awards !== null}
    <FullCourtAwardsPanel {awards} {userTeamId} {art} />
  {:else}
    <Panel as="section" padding="md" aria-label="Full Court awards"></Panel>
  {/if}
{/snippet}

{#snippet leaguePanel()}
  <Panel as="section" padding="md" aria-label="Full Court regular season">
    <SectionHeading
      eyebrow="League"
      title={`${recordLabel(userRow?.wins ?? 0, userRow?.losses ?? 0)} · ${String(played)} of ${String(NBA_REGULAR_SEASON_GAMES_PER_TEAM)}`}
      level={2}
      size="md"
    >
      {#snippet actions()}
        {#if userRow !== null}
          <Badge tone={userRow.qualified ? 'primary' : 'neutral'}>
            {userConferenceName ?? 'Your conference'} · Seed {userRow.seed}
          </Badge>
        {/if}
      {/snippet}
    </SectionHeading>
    <p class="mt-2 text-xs text-muted-foreground">
      {remaining === 0
        ? 'The regular season is complete.'
        : `${remaining} ${remaining === 1 ? 'game' : 'games'} remain on your schedule.`}
    </p>
    <div class="mt-4">
      <SeasonCalendar
        months={calendar.months}
        games={calendarGames}
        label={`${userTeamName} schedule`}
        onSelectGame={(key) => (selectedSlot = Number(key))}
      />
      {@render gameInspector()}
    </div>
  </Panel>

  <LeagueStandings
    tables={[
      {
        key: 'west',
        label: CAP_RUSH_CONFERENCE_NAMES.west,
        caption: 'West Full Court standings',
        rows: standings.west,
      },
      {
        key: 'east',
        label: CAP_RUSH_CONFERENCE_NAMES.east,
        caption: 'East Full Court standings',
        rows: standings.east,
      },
    ]}
    eyebrow="Conference standings"
    title="Eight per conference."
    ariaLabel="Full Court standings"
    seedLabel={userRow === null
      ? null
      : `${userConferenceName ?? 'Your conference'} · Seed ${userRow.seed}`}
    {userTeamId}
    manifest={manifestState.manifest}
    onTeamSelect={(teamId) => (selectedTeamId = teamId)}
  />
{/snippet}

<div class="flex flex-col gap-3">
  {#if coachingDirty && userCanPlay && !simulating && (section === 'home' || section === 'playoffs')}
    {#snippet reviewCoachingAction()}
      {#if onEditGamePlan}
        <Button size="sm" tone="secondary" disabled={busy} onclick={onEditGamePlan}>
          Review changes
        </Button>
      {/if}
    {/snippet}
    <Alert
      tone="warning"
      title="Unsaved coaching changes"
      actions={onEditGamePlan ? reviewCoachingAction : null}
    ></Alert>
  {/if}
  {#if section === 'league'}
    {@render leaguePanel()}
  {:else if section === 'team'}
    {@render statsPanel()}
  {:else if section === 'awards'}
    {@render awardsPanel()}
  {:else if section === 'playoffs' && playoffMode}
    <FullCourtPostseasonView
      {lock}
      {checkpoint}
      {playoff}
      {standings}
      {pendingForfeit}
      {busy}
      {simulating}
      {simTicker}
      {stopRequested}
      {notice}
      {onDismissNotice}
      {onAdvance}
      {onStartPlayoffs}
      {onStopAfterGame}
      {art}
    />
  {:else if section === 'playoffs'}
    <Panel as="section" padding="md" aria-label="Full Court postseason">
      <SectionHeading
        eyebrow="Postseason"
        title={`The bracket opens after ${String(NBA_REGULAR_SEASON_GAMES_PER_TEAM)} games`}
        level={2}
        size="md"
      />
    </Panel>
  {:else}
    {@render reviewPanel()}
    {@render homePanel()}
  {/if}
</div>

<DialogShell
  open={selectedTeam !== null}
  onOpenChange={(open) => {
    if (!open) selectedTeamId = null;
  }}
  size="xl"
  layout="center"
  headerClass="mb-4"
  interactOutsideBehavior={scoutSheetOpen ? 'ignore' : 'close'}
  escapeKeydownBehavior={scoutSheetOpen ? 'ignore' : 'close'}
>
  {#snippet header()}
    <p class="ui-label">Team detail</p>
  {/snippet}
  {#if selectedTeam !== null}
    <FullCourtTeamDetail
      team={selectedTeam}
      standing={selectedTeamStanding}
      {scores}
      isUserTeam={selectedTeam.teamId === userTeamId}
      manifest={manifestState.manifest}
      {art}
      {draft}
      {index}
      onScoutOpenChange={(open) => (scoutSheetOpen = open)}
    />
  {/if}
</DialogShell>
