<script lang="ts">
  import SimulationStatus from '#lib/components/screens/SimulationStatus.svelte';
  import {
    NBA_REGULAR_SEASON_GAMES_PER_TEAM,
    CAP_RUSH_CONFERENCE_NAMES,
    franchiseAbbreviation,
    type FullCourtDraftState,
    type FullCourtSeasonCheckpoint,
    type FullCourtSeasonScore,
    type FullCourtTeamHealth,
    type HoopRushManifest,
  } from '@hoop-rush/data-contracts';
  import { ArrowUpRight } from '@lucide/svelte';
  import {
    buildFullCourtAwards,
    buildFullCourtImpact,
    buildFullCourtNotableMoments,
    buildFullCourtSeasonStats,
    FULL_COURT_IMPACT_MIN_POSSESSIONS,
    fullCourtStandings,
    type FullCourtCatalogIndex,
    type FullCourtSeasonLock,
  } from '@hoop-rush/engine';
  import { onMount } from 'svelte';
  import { franchiseIdentityOf } from '#lib/branding.js';
  import { recordLabel } from '#lib/format.js';
  import ConferenceStandingsTable from '#lib/components/basketball/ConferenceStandingsTable.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import GameScoreboard from '#lib/components/GameScoreboard.svelte';
  import PlayerStatsTable from '#lib/components/PlayerStatsTable.svelte';
  import type { PlayerStatColumn } from '#lib/components/player-stats-table.js';
  import ScheduleGrid from '#lib/components/screens/ScheduleGrid.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import type { ScheduleCell } from '#lib/components/ui/types.js';
  import { getManifest } from '#lib/data.js';
  import type { FullCourtSimProgress, FullCourtSimTick } from './full-court-controller.svelte.js';
  import type { FullCourtArt } from './full-court-art.ts';
  import FullCourtAwardsPanel from './FullCourtAwardsPanel.svelte';
  import FullCourtGameDayPanel from './FullCourtGameDayPanel.svelte';
  import FullCourtImpactDialog from './FullCourtImpactDialog.svelte';
  import { formatImpact } from './full-court-impact-view.ts';
  import FullCourtMomentsPanel from './FullCourtMomentsPanel.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import FullCourtRosterStatsPanel from './FullCourtRosterStatsPanel.svelte';
  import FullCourtPostseasonView from './FullCourtPostseasonView.svelte';
  import FullCourtSimulationControls from './FullCourtSimulationControls.svelte';
  import FullCourtTeamDetail from './FullCourtTeamDetail.svelte';
  import {
    FULL_COURT_REVIEW_SLOTS,
    fullCourtGameDayReadiness,
    fullCourtHomeControls,
    fullCourtNextUserFixture,
    fullCourtResultOf,
    fullCourtUserSchedule,
    type FullCourtAdvanceOptions,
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
    simProgress = null,
    simTicker = [],
    stopRequested = false,
    onStopAfterGame,
    onEditGamePlan,
    onOpenPlayoffs,
    onEditRotation,
    onEditMatchups,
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
    simProgress?: FullCourtSimProgress | null;
    simTicker?: readonly FullCourtSimTick[];
    stopRequested?: boolean;
    onStopAfterGame?: () => void;
    onEditGamePlan?: () => void;
    onOpenPlayoffs?: () => void;
    onEditRotation?: () => void;
    onEditMatchups?: () => void;
    coachingDirty?: boolean;
    draft?: FullCourtDraftState | null;
    index?: FullCourtCatalogIndex | null;
  } = $props();

  let manifest = $state.raw<HoopRushManifest | null>(null);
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

  onMount(() => {
    let mounted = true;
    void getManifest()
      .then((loaded) => {
        if (mounted) manifest = loaded;
      })
      .catch(() => {
        // Logos are optional; every team still renders by name.
      });
    return () => {
      mounted = false;
    };
  });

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
  const lastSimResult = $derived(
    simTicker.length === 0 ? null : simTicker[0]?.won === true ? 'win' : 'loss',
  );
  const userIdentity = $derived(
    manifest === null ? null : franchiseIdentityOf(manifest, userTeamId),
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
  const scheduleCells = $derived(
    schedule.map((cell): ScheduleCell => {
      const result = cell.result;
      const homeAway = cell.userHome ? 'vs' : 'at';
      const topMoment = moments.byGameId.get(cell.gameId)?.[0] ?? null;
      const momentNote =
        topMoment === null
          ? ''
          : ` · ${topMoment.headline}: ${topMoment.playerName ?? topMoment.teamName} (${topMoment.statLine})`;
      return {
        key: String(cell.slot),
        label: `${cell.slot} ${cell.opponentAbbreviation}`,
        sublabel:
          result === null
            ? cell.userHome
              ? 'vs'
              : '@'
            : `${result.won ? 'W' : 'L'} ${result.compactLabel}`,
        state: result === null ? 'upcoming' : result.won ? 'win' : 'loss',
        ariaLabel:
          result === null
            ? `Game ${cell.slot} ${homeAway} ${cell.opponentName}, not played`
            : `Game ${cell.slot} ${homeAway} ${cell.opponentName}, ${result.won ? 'win' : 'loss'} ${result.scoreLabel}${momentNote}`,
        title:
          result === null
            ? `Game ${cell.slot} ${homeAway} ${cell.opponentAbbreviation} · not played`
            : `Game ${cell.slot} ${homeAway} ${cell.opponentAbbreviation} · ${result.won ? 'W' : 'L'} ${result.compactLabel}${momentNote}`,
      };
    }),
  );
  const latestCell = $derived(schedule.findLast((cell) => cell.result !== null) ?? null);
  const latestResult = $derived(latestCell?.result ?? null);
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

  function identityOf(teamId: string) {
    return manifest === null ? null : franchiseIdentityOf(manifest, teamId);
  }

  function signed(value: number): string {
    return value > 0 ? `+${String(value)}` : String(value);
  }

  function perGameLabel(total: number): string {
    return scoringTotals.playedGames === 0 ? '—' : (total / scoringTotals.playedGames).toFixed(1);
  }

  function signedPerGameLabel(total: number): string {
    if (scoringTotals.playedGames === 0) return '—';
    const average = total / scoringTotals.playedGames;
    return average > 0 ? `+${average.toFixed(1)}` : average.toFixed(1);
  }

  function rateLabel(value: number | null): string {
    return value === null ? '—' : value.toFixed(1);
  }

  function possessionLabel(value: number): string {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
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

{#snippet simControlsBar()}
  <FullCourtSimulationControls
    phase="regular"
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
  >
    {#snippet extraAction()}
      {#if onEditGamePlan !== undefined && section === 'home'}
        <Button
          size="sm"
          tone="secondary"
          class="flex-1 whitespace-nowrap sm:flex-initial"
          disabled={busy}
          onclick={onEditGamePlan}>Edit game plan</Button
        >
      {/if}
    {/snippet}
  </FullCourtSimulationControls>
{/snippet}

{#snippet latestStatus()}
  <span class="ui-micro font-bold">
    {#if latestResult?.forfeit}
      {latestResult.scoreLabel}
    {:else}
      {latestCell?.userHome ? 'vs' : '@'}
    {/if}
  </span>
{/snippet}

{#snippet matchupSide(teamId: string, role: 'Home' | 'Away')}
  {@const identity = identityOf(teamId)}
  {@const isUser = teamId === userTeamId}
  <div
    class="flex min-w-0 flex-col gap-1 rounded-lg border p-2 sm:gap-2 sm:p-3 {isUser
      ? 'border-primary/50 bg-primary/5'
      : 'border-line-soft bg-surface-1'}"
  >
    <div class="flex flex-wrap items-center gap-2">
      {#if identity !== null && manifest !== null}
        <TeamLogo
          {manifest}
          franchiseId={identity.franchiseId}
          teamExternalId={identity.teamExternalId}
          alt=""
          className="h-9 w-9"
        />
      {/if}
      <p
        class="font-display min-w-0 basis-full break-words text-sm leading-tight font-extrabold uppercase sm:flex-1 sm:text-lg"
        title={teamName(teamId)}
      >
        {teamName(teamId)}
      </p>
      {#if isUser}
        <span class="shrink-0 font-mono text-[9px] font-bold text-primary uppercase">You</span>
      {/if}
    </div>
    <p class="font-mono text-[10px] text-muted-foreground uppercase">
      {role} · {sideMeta(teamId)}
    </p>
  </div>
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
          <Button class="min-h-11" tone="secondary" onclick={onEditRotation}>Adjust rotation</Button
          >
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
  <Panel as="section" padding="md" aria-label="Full Court season progress">
    <StatGrid columns={3} mobile={3} gap="md">
      <StatTile label="Remaining" size="md" surface="tile" value={remaining} />
      <StatTile
        label="Playoff seed"
        size="md"
        surface="tile"
        tone={userRow?.qualified === true ? 'accent' : 'muted'}
        value={userRow === null ? '—' : `#${String(userRow.seed)}`}
      />
      <StatTile
        label="Point diff"
        size="md"
        surface="tile"
        tone={(userRow?.pointDifferential ?? 0) > 0
          ? 'primary'
          : (userRow?.pointDifferential ?? 0) < 0
            ? 'negative'
            : 'muted'}
        value={signed(userRow?.pointDifferential ?? 0)}
      />
    </StatGrid>

    <div class="mt-4 flex flex-wrap items-start justify-between gap-4">
      <div class="min-w-0">
        <p class="ui-label">Regular season record</p>
        <div class="mt-2 flex items-center gap-3">
          {#if userIdentity !== null && manifest !== null}
            <TeamLogo
              {manifest}
              franchiseId={userIdentity.franchiseId}
              teamExternalId={userIdentity.teamExternalId}
              alt=""
              className="h-11 w-11"
              eager
            />
          {/if}
          <div class="min-w-0">
            {#key recordText}
              <h2
                class="record-bump font-display inline-block text-5xl leading-none font-extrabold tracking-tight tabular-nums origin-left sm:text-6xl"
                data-result={lastSimResult ?? undefined}
              >
                {recordText}
              </h2>
            {/key}
            <p class="mt-2 truncate text-sm font-semibold" title={userTeamName}>{userTeamName}</p>
            <p class="ui-micro mt-1 text-muted-foreground">
              {played} of {NBA_REGULAR_SEASON_GAMES_PER_TEAM} games played
              {#if userConferenceName !== null}
                · {userConferenceName}
              {/if}
            </p>
          </div>
        </div>
      </div>
    </div>

    {#if nextUserFixture !== null}
      <div class="mt-4 rounded-xl border border-primary/30 bg-surface-2/50 p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="ui-label" data-tone="muted">{nextUserFixture.label}</p>
          <Badge tone="neutral">Next game</Badge>
        </div>
        <div
          class="mt-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-1.5 sm:gap-2"
        >
          {@render matchupSide(nextUserFixture.homeTeamId, 'Home')}
          <span
            class="self-center text-center font-mono text-[10px] text-muted-foreground uppercase"
            >vs</span
          >
          {@render matchupSide(nextUserFixture.awayTeamId, 'Away')}
        </div>
        {@render homeActions()}
        {#if onEditMatchups || (onEditRotation && gameDayReadiness.warnings.length > 0)}
          <div class="mt-2 flex flex-wrap gap-2">
            {#if onEditRotation && gameDayReadiness.warnings.length > 0}
              <Button size="sm" tone="secondary" onclick={onEditRotation}>Review rotation</Button>
            {/if}
            {#if onEditMatchups}
              <Button size="sm" tone="secondary" onclick={onEditMatchups}>Set matchups</Button>
            {/if}
          </div>
        {/if}
      </div>
    {:else}
      {@render homeActions()}
    {/if}

    <section class="mt-4" aria-label="Game day readiness">
      <p
        class="mb-2 font-mono text-[10px] font-bold tracking-[0.1em] text-muted-foreground uppercase"
      >
        Game day readiness
      </p>
      <FullCourtGameDayPanel
        readiness={gameDayReadiness}
        {restingPlayerIds}
        {busy}
        {onRestingChange}
        {art}
      />
    </section>
  </Panel>
{/snippet}

{#snippet homeActions()}
  {#if playoff === null}
    {@render simControlsBar()}
  {:else if simulating}
    <SimulationStatus class="mt-3" stopping={stopRequested} onStop={onStopAfterGame} />
  {:else if onOpenPlayoffs}
    <Button class="mt-3" tone="primary" onclick={onOpenPlayoffs}>Open playoffs</Button>
  {/if}
{/snippet}

{#snippet latestResultPanel()}
  {#if latestCell !== null && latestResult !== null}
    <Panel as="section" padding="sm" aria-label="Latest Full Court result">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <p class="ui-label" data-tone="muted">
          Latest result · Game {latestCell.slot}
        </p>
        <Badge tone={latestResult.won ? 'positive' : 'negative'}>
          {latestResult.doubleForfeit ? 'Double forfeit' : latestResult.won ? 'Win' : 'Loss'}
        </Badge>
      </div>
      <GameScoreboard
        teams={[
          {
            key: 'you',
            label: userTeamName,
            score: latestResult.userPoints ?? '—',
            winner: latestResult.doubleForfeit ? false : latestResult.won,
          },
          {
            key: 'opponent',
            label: latestCell.opponentName,
            score: latestResult.opponentPoints ?? '—',
            winner: latestResult.doubleForfeit ? false : !latestResult.won,
          },
        ]}
        status={latestStatus}
        label={`Game ${String(latestCell.slot)} result`}
        class="mt-2"
      />
    </Panel>
  {:else}
    <Panel as="section" padding="sm" aria-label="Latest Full Court result">
      <p class="text-xs leading-relaxed text-muted-foreground">
        No Full Court games have been played yet. Your first result lands here.
      </p>
    </Panel>
  {/if}
{/snippet}

{#snippet statsPanel()}
  <Panel as="section" padding="md" aria-label="Full Court team stats">
    <SectionHeading eyebrow="Team" title="Your season so far" level={2} size="md">
      {#snippet actions()}
        <Badge tone={seasonStats.lineups.coverageComplete ? 'positive' : 'neutral'}>
          {seasonStats.lineups.gamesRecorded} of {seasonStats.lineups.gamesExpected} games with lineup
          facts
        </Badge>
      {/snippet}
    </SectionHeading>
    {#if seasonStats.regular.playedGames === 0}
      <p class="mt-2 text-xs text-muted-foreground">No played games yet.</p>
    {/if}
    <StatGrid class="mt-4" columns={4} mobile={2}>
      <StatTile
        label="Points / game"
        size="md"
        surface="tile"
        value={perGameLabel(scoringTotals.pointsFor)}
      />
      <StatTile
        label="Opponent points / game"
        size="md"
        surface="tile"
        value={perGameLabel(scoringTotals.pointsAgainst)}
      />
      <StatTile
        label="Average diff"
        size="md"
        surface="tile"
        tone={scoringTotals.pointDifferential > 0
          ? 'primary'
          : scoringTotals.pointDifferential < 0
            ? 'negative'
            : 'muted'}
        value={signedPerGameLabel(scoringTotals.pointDifferential)}
      />
      <StatTile
        label="Net points"
        size="md"
        surface="tile"
        tone={scoringTotals.pointDifferential > 0
          ? 'primary'
          : scoringTotals.pointDifferential < 0
            ? 'negative'
            : 'muted'}
        value={signed(scoringTotals.pointDifferential)}
      />
    </StatGrid>
    {#if seasonStats.bench !== null && seasonStats.bench.bestGame !== null}
      <p class="mt-3 text-xs text-muted-foreground">
        Best bench game: {seasonStats.bench.bestGame.benchPoints} points in game
        {seasonStats.bench.bestGame.gameNumber}.
      </p>
    {/if}
  </Panel>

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

  <Panel as="section" padding="md" aria-label="Full Court lineup lab">
    <SectionHeading
      title={impactView === 'players' ? 'Player Impact' : 'Actual fives'}
      level={2}
      size="md"
    >
      {#snippet actions()}
        <div class="flex flex-wrap gap-1" role="group" aria-label="Lineup analysis">
          <Button
            size="sm"
            tone={impactView === 'players' ? 'secondary' : 'ghost'}
            aria-pressed={impactView === 'players'}
            onclick={() => (impactView = 'players')}
          >
            Player Impact
          </Button>
          <Button
            size="sm"
            tone={impactView === 'fives' ? 'secondary' : 'ghost'}
            aria-pressed={impactView === 'fives'}
            onclick={() => (impactView = 'fives')}
          >
            Actual Fives
          </Button>
        </div>
      {/snippet}
    </SectionHeading>
    {#if impactView === 'players'}
      {@const selected = impact.rows.find((row) => row.player.playerId === impactPlayerId)}
      {#if impact.rows.length > 0}
        <div class="mt-2 flex flex-wrap items-end justify-between gap-2">
          <p class="max-w-prose text-xs text-muted-foreground">
            {impact.gamesRecorded} of {seasonStats.lineups.gamesExpected} played games recorded. Impact
            estimates points per 100 possessions using box scores and lineup results, adjusted for team
            performance. * Provisional with fewer than {FULL_COURT_IMPACT_MIN_POSSESSIONS}
            possessions on or off the court, or too few possessions apart from a teammate.
          </p>
          <SegmentedControl
            label="Rank players by"
            value={impactOrder}
            onchange={(order) => (impactOrder = order)}
            options={[
              { value: 'rate', label: 'Impact rate' },
              { value: 'seasonValue', label: 'Season value' },
            ]}
          />
        </div>
        <div class="ui-stats-scroll mt-3">
          <PlayerStatsTable
            columns={[
              { key: 'index', label: 'IMPACT', value: (row) => formatImpact(row.index) },
              { key: 'offense', label: 'OFF', value: (row) => formatImpact(row.offense) },
              { key: 'defense', label: 'DEF', value: (row) => formatImpact(row.defense) },
              {
                key: 'seasonValue',
                label: 'VALUE (PTS)',
                value: (row) => formatImpact(row.seasonValue, 0),
              },
            ] satisfies PlayerStatColumn<(typeof impact.rows)[number]>[]}
            rows={impactOrder === 'rate'
              ? impact.rows
              : impact.rows.toSorted((a, b) => b.seasonValue - a.seasonValue)}
            rowKey={(row) => row.player.playerId}
            caption="Full Court player impact index"
            stickyIdentity
            playerCellClass="ui-stats-player-cell"
            playerHeadCellClass="ui-stats-player-cell"
          >
            {#snippet identity(row)}
              <button
                type="button"
                class="flex min-h-10 items-center gap-2 text-left font-semibold hover:text-accent focus-visible:outline-2 focus-visible:outline-ring"
                aria-haspopup="dialog"
                aria-label={`View impact for ${row.player.displayName}`}
                onclick={() => (impactPlayerId = row.player.playerId)}
              >
                <FullCourtPortrait player={row.player} {art} size="sm" />
                {row.player.displayName}
                <ArrowUpRight size={14} aria-hidden="true" class="text-muted-foreground" />
              </button>
            {/snippet}
            {#snippet cell(row, column)}
              {@const value =
                column.key === 'index'
                  ? row.index
                  : column.key === 'seasonValue'
                    ? row.seasonValue
                    : 0}
              <span
                class={{
                  'font-bold': column.key === (impactOrder === 'rate' ? 'index' : 'seasonValue'),
                  'text-positive': value > 0,
                  'text-negative': value < 0,
                }}
              >
                {column.value(row)}{column.key === 'index' && !row.sampleMet ? ' *' : ''}
              </span>
            {/snippet}
          </PlayerStatsTable>
        </div>
        {#if selected !== undefined}
          <FullCourtImpactDialog
            open={true}
            onOpenChange={(open) => {
              if (!open) impactPlayerId = null;
            }}
            view={selected}
            {art}
          />
        {/if}
      {:else}
        <p class="mt-3 text-sm text-muted-foreground">
          Player impact needs played games with paired lineup facts.
        </p>
      {/if}
    {:else}
      {#if seasonStats.lineups.rows.length > 0}
        {@const visibleLineups = showAllLineups
          ? seasonStats.lineups.rows
          : seasonStats.lineups.rows.slice(0, 8)}
        <p class="mt-2 text-xs text-muted-foreground">
          * below {seasonStats.lineups.sampleThreshold} possessions.
        </p>
        <div class="ui-stats-scroll mt-3">
          <PlayerStatsTable
            columns={[
              { key: 'games', label: 'GP', value: (lineup) => lineup.games },
              { key: 'minutes', label: 'MIN', value: (lineup) => lineup.minutes.toFixed(1) },
              { key: 'pointsFor', label: 'PF', value: (lineup) => lineup.pointsFor },
              { key: 'pointsAgainst', label: 'PA', value: (lineup) => lineup.pointsAgainst },
              {
                key: 'poss',
                label: 'POSS',
                value: (lineup) => possessionLabel(lineup.pacePossessions),
              },
              {
                key: 'netRating',
                label: 'NET RTG',
                value: (lineup) =>
                  `${rateLabel(lineup.netRatingPer100)}${lineup.sampleMet ? '' : ' *'}`,
              },
              { key: 'rank', label: 'RK', value: (lineup) => lineup.rank ?? '—' },
            ] satisfies PlayerStatColumn<(typeof visibleLineups)[number]>[]}
            rows={visibleLineups}
            rowKey={(lineup) => lineup.key}
            caption="Full Court season lineups"
            playerLabel="Lineup"
            stickyIdentity
            playerCellClass="ui-stats-player-cell"
            playerHeadCellClass="ui-stats-player-cell"
          >
            {#snippet identity(lineup)}
              <div class="flex items-center gap-2">
                <div class="flex shrink-0 -space-x-2">
                  {#each lineup.players as player (player.playerId)}
                    <div class="rounded-full ring-2 ring-surface-1">
                      <FullCourtPortrait {player} {art} size="sm" />
                    </div>
                  {/each}
                </div>
                <span class="min-w-0 text-xs font-semibold">
                  {lineup.players.map((player) => player.displayName).join(' · ')}
                </span>
              </div>
            {/snippet}
            {#snippet cell(lineup, column)}
              {#if column.key === 'netRating'}
                <span
                  class="font-bold {lineup.netRatingPer100 === null
                    ? ''
                    : lineup.netRatingPer100 > 0
                      ? 'text-positive'
                      : lineup.netRatingPer100 < 0
                        ? 'text-negative'
                        : ''}"
                >
                  {column.value(lineup)}
                </span>
              {:else if column.key === 'rank'}
                <span title={lineup.sampleMet ? 'Net-rating rank' : 'Below the sample floor'}>
                  {column.value(lineup)}
                </span>
              {:else}
                {column.value(lineup)}
              {/if}
            {/snippet}
          </PlayerStatsTable>
        </div>
        {#if seasonStats.lineups.rows.length > 8}
          <div class="mt-3">
            <Button size="sm" tone="secondary" onclick={() => (showAllLineups = !showAllLineups)}>
              {showAllLineups
                ? 'Show top 8 lineups'
                : `Show all ${String(seasonStats.lineups.rows.length)} lineups`}
            </Button>
          </div>
        {/if}
      {:else if seasonStats.lineups.gamesExpected > 0}
        <Alert class="mt-3" tone="info" title="No lineup facts in this save"></Alert>
      {:else}
        <p class="mt-2 text-xs text-muted-foreground">
          Play a game to record the first actual five.
        </p>
      {/if}
    {/if}
  </Panel>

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
    <Panel as="section" padding="md" aria-label="Full Court awards">
      <p class="text-xs text-muted-foreground">Play a game to populate award races.</p>
    </Panel>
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
    <ScheduleGrid class="mt-4" cells={scheduleCells} columns={8} label="Full Court game results" />
  </Panel>

  <Panel as="section" padding="md" aria-label="Full Court standings">
    <SectionHeading
      eyebrow="Conference standings"
      title="Eight per conference."
      level={2}
      size="sm"
    >
      {#snippet actions()}
        {#if userRow !== null}
          <Badge tone="primary">
            {userConferenceName ?? 'Your conference'} · Seed {userRow.seed}
          </Badge>
        {/if}
      {/snippet}
    </SectionHeading>
    <div class="mt-4 grid gap-4 lg:grid-cols-2">
      <ConferenceStandingsTable
        conferenceLabel={CAP_RUSH_CONFERENCE_NAMES.west}
        caption="West Full Court standings"
        rows={standings.west}
        {userTeamId}
        {manifest}
        onTeamSelect={(teamId) => (selectedTeamId = teamId)}
      />
      <ConferenceStandingsTable
        conferenceLabel={CAP_RUSH_CONFERENCE_NAMES.east}
        caption="East Full Court standings"
        rows={standings.east}
        {userTeamId}
        {manifest}
        onTeamSelect={(teamId) => (selectedTeamId = teamId)}
      />
    </div>
  </Panel>
{/snippet}

<div class="flex flex-col gap-3">
  {#if coachingDirty && userCanPlay && !simulating && (section === 'home' || section === 'playoffs')}
    {#snippet reviewCoachingAction()}
      {#if onEditGamePlan}
        <Button size="sm" tone="secondary" disabled={busy} onclick={onEditGamePlan}
          >Review changes</Button
        >
      {/if}
    {/snippet}
    <Alert
      tone="warning"
      title="Unsaved coaching changes"
      actions={onEditGamePlan ? reviewCoachingAction : null}
    >
      <p>Simulation uses your saved plan.</p>
    </Alert>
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
      {simProgress}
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
    {@render latestResultPanel()}
    {#if playoff === null && !pendingForfeit}
      <div class="h-[calc(7rem+env(safe-area-inset-bottom))] sm:hidden" aria-hidden="true"></div>
    {/if}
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
      {manifest}
      {art}
      {draft}
      {index}
      onScoutOpenChange={(open) => (scoutSheetOpen = open)}
    />
  {/if}
</DialogShell>

<style>
  .record-bump[data-result='win'] {
    animation: record-bump-win 280ms ease-out;
  }

  .record-bump[data-result='loss'] {
    animation: record-bump-loss 280ms ease-out;
  }

  @keyframes record-bump-win {
    0% {
      transform: scale(1.3);
      color: var(--color-accent);
    }
    100% {
      transform: scale(1);
    }
  }

  @keyframes record-bump-loss {
    0% {
      transform: scale(1.3);
      color: var(--color-negative);
    }
    100% {
      transform: scale(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .record-bump {
      animation: none;
    }
  }
</style>
