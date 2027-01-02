<script lang="ts">
  import type {
    HotSeatSeatOutlook,
    UniverseCapSummary,
    UniversePatienceBoard,
    UniverseStandingRowView,
    WireFeed,
  } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import TeamBadge from '#lib/components/basketball/TeamBadge.svelte';
  import GamePlayback from '#lib/components/basketball/GamePlayback.svelte';
  import { franchisePlaybackSummary } from '#lib/components/basketball/game-playback.ts';
  import RebuildTracker from '#lib/features/rebuild/RebuildTracker.svelte';
  import type { FranchiseController } from '#lib/franchise/app-controller.svelte.ts';
  import BoxScoreTable from './BoxScoreTable.svelte';
  import {
    careerRecordOf,
    formatDollars,
    gameById,
    primaryActionFor,
    recentUserGames,
    recordForTeam,
    seasonIndexOf,
  } from './view-models.ts';

  let { controller, onNavigate }: { controller: FranchiseController; onNavigate: (tab: string) => void } = $props();

  const run = $derived(controller.state);
  const action = $derived(run === null ? null : primaryActionFor(run));
  const mandate = $derived(run?.header.ownerMandate ?? null);
  const badges = $derived(run?.header.stretchBadges ?? []);
  const games = $derived(run === null ? [] : recentUserGames(run, 6));
  const career = $derived(run === null ? { wins: 0, losses: 0 } : careerRecordOf(run));
  const seasonRecord = $derived(run === null ? { wins: 0, losses: 0 } : recordForTeam(run.season.games, run.userTeamId));
  const pendingOffers = $derived((run?.incomingTradeOffers ?? []).filter((offer) => offer.status === 'pending').length);

  let simSlots = $state('5');
  let selectedGameId = $state<string | null>(null);
  let capSummary = $state<UniverseCapSummary | null>(null);
  let userStanding = $state<UniverseStandingRowView | null>(null);
  let queryError = $state<string | null>(null);
  let seatOutlook = $state<HotSeatSeatOutlook | null>(null);
  let patienceBoard = $state<UniversePatienceBoard | null>(null);
  let wireFeed = $state<WireFeed | null>(null);
  let extrasError = $state<string | null>(null);
  let replayDismissedRevision = $state<number | null>(null);

  // The replay is valid only for the exact run + revision that recorded
  // it; the next sim (or a reload) drops it. Box scores stay the record.
  const replay = $derived.by(() => {
    const last = controller.lastPlayback;
    if (run === null || last === null) return null;
    if (last.runId !== run.runId || last.revision !== run.revision) return null;
    if (replayDismissedRevision === last.revision) return null;
    return last;
  });
  const replaySummary = $derived(
    replay === null
      ? null
      : franchisePlaybackSummary(replay.playback, replay.commandType === 'advance-hot-seat-playoffs' ? 'playoff' : 'regular'),
  );

  const selectedGame = $derived(run !== null && selectedGameId !== null ? (gameById(run, selectedGameId) ?? null) : null);

  $effect(() => {
    const revision = controller.state?.revision;
    if (revision === undefined) return;
    void loadHome(revision);
  });

  async function loadHome(revision: number): Promise<void> {
    queryError = null;
    extrasError = null;
    try {
      const [cap, standings] = await Promise.all([controller.query('capSummary'), controller.query('standings')]);
      if (controller.state?.revision !== revision) return;
      capSummary = cap;
      const rows = [...(standings?.east ?? []), ...(standings?.west ?? [])];
      userStanding = rows.find((row) => row.teamId === controller.state?.userTeamId) ?? null;
    } catch (error) {
      if (controller.state?.revision === revision) {
        queryError = error instanceof Error ? error.message : 'Home details could not be loaded.';
      }
    }
    // Seat outlook / patience / wire are cached per revision by the controller;
    // settle independently so one failure never blanks the others.
    const [outlookResult, patienceResult, wireResult] = await Promise.allSettled([
      controller.query('seatOutlook'),
      controller.query('patienceBoard'),
      controller.query('wireFeed', { maxSparks: 6 }),
    ]);
    if (controller.state?.revision !== revision) return;
    const failures: string[] = [];
    if (outlookResult.status === 'fulfilled') seatOutlook = outlookResult.value;
    else failures.push('seat outlook');
    if (patienceResult.status === 'fulfilled') patienceBoard = patienceResult.value;
    else failures.push('patience board');
    if (wireResult.status === 'fulfilled') wireFeed = wireResult.value;
    else failures.push('league wire');
    if (failures.length > 0) extrasError = `Could not load ${failures.join(', ')}.`;
  }

  async function runPrimary(): Promise<void> {
    if (run === null || action === null) return;
    switch (action.id) {
      case 'sim-regular':
        // Record only a single-game sim: the replay is that one game.
        await controller.dispatch(
          { type: 'advance-hot-seat-regular', slots: Number(simSlots), pauseForNewOffers: true, record: Number(simSlots) === 1 },
          'Simming games',
        );
        break;
      case 'sim-playoffs':
        await controller.dispatch({ type: 'advance-hot-seat-playoffs', record: true }, 'Simming playoffs');
        break;
      case 'finish-playoffs':
        await controller.dispatch({ type: 'advance-hot-seat-playoffs', finish: true }, 'Simming playoffs');
        break;
      case 'goto-draft':
        onNavigate('offseason');
        break;
      case 'advance-offseason-step':
        if (run.offseason === null) {
          await controller.dispatch({ type: 'start-hot-seat-offseason' }, 'Opening the offseason desk');
        } else {
          await controller.dispatch({ type: 'advance-hot-seat-offseason-step' }, 'Advancing the offseason');
        }
        break;
      case 'advance-progression':
        await controller.dispatch({ type: 'advance-hot-seat-progression' }, 'Running progression');
        break;
      case 'advance-next-season':
        await controller.dispatch({ type: 'advance-hot-seat-next-season' }, 'Starting the new season');
        break;
      case 'continue-run':
        await controller.dispatch({ type: 'continue-hot-seat-run' }, 'Continuing ungraded');
        break;
      case 'view-report':
        selectedGameId = null;
        break;
      case 'none':
        break;
    }
  }
</script>

{#if run !== null && action !== null}
  <div class="grid gap-4">
    {#if run.challenge !== undefined}
      <RebuildTracker {controller} {run} />
    {/if}

    {#if run.status === 'completed' && run.frozenOutcome !== null}
      <Panel as="section" padding="md" aria-label="Final report">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 class="font-display text-2xl font-bold tracking-tight uppercase">
              Final grade {run.frozenOutcome.reportCard.grade} · {Math.round(run.frozenOutcome.reportCard.score)}
            </h3>
            <p class="mt-1 max-w-2xl text-sm text-muted-foreground">{run.frozenOutcome.reportCard.headline}</p>
            <p class="mt-1 max-w-2xl text-sm text-muted-foreground">{run.frozenOutcome.reportCard.summary}</p>
          </div>
          <Button
            tone="primary"
            loading={controller.isBusy}
            disabled={controller.isBusy}
            onclick={() => void controller.dispatch({ type: 'continue-hot-seat-run' }, 'Continuing ungraded')}
          >
            Continue ungraded
          </Button>
        </div>
      </Panel>
    {/if}

    <Panel as="section" padding="md" aria-label="Next step">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="min-w-0">
          <h3 class="font-display text-2xl font-bold tracking-tight uppercase">{action.label}</h3>
          <p class="mt-1 text-sm text-muted-foreground">{action.hint}</p>
          {#if action.id === 'sim-regular'}
            <div class="mt-3">
              <SegmentedControl
                label="Games to simulate"
                value={simSlots}
                options={[
                  { value: '1', label: '1 game' },
                  { value: '5', label: '5 slots' },
                  { value: '10', label: '10 slots' },
                ]}
                onchange={(value) => (simSlots = value)}
              />
            </div>
          {/if}
          {#if action.id === 'sim-playoffs'}
            <div class="mt-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="surface"
                disabled={controller.isBusy}
                onclick={() => void controller.dispatch({ type: 'advance-hot-seat-playoffs', finish: true }, 'Simming playoffs')}
              >
                Sim to champion
              </Button>
            </div>
          {/if}
        </div>
        {#if action.id !== 'none' && action.id !== 'view-report'}
          <Button tone="primary" loading={controller.isBusy} disabled={controller.isBusy} onclick={() => void runPrimary()}>
            {action.label}
          </Button>
        {/if}
      </div>
      {#if pendingOffers > 0}
        <Alert tone="warning" title={`${pendingOffers} trade offer${pendingOffers === 1 ? '' : 's'} waiting`}>
          Rival front offices are waiting on your answer.
          {#snippet actions()}
            <Button size="sm" variant="chip" onclick={() => onNavigate('trades')}>Review offers</Button>
          {/snippet}
        </Alert>
      {/if}
    </Panel>

    {#if replay !== null && replaySummary !== null}
      <Panel as="section" padding="md" aria-label="Recorded replay">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <h3 class="font-display text-xl font-bold tracking-tight uppercase">Watch recorded replay</h3>
            <p class="mt-1 max-w-2xl text-sm text-muted-foreground">
              Played back from the game as recorded — no resimulation. Replays stay on Home right after simming and clear on reload or the
              next sim; the box scores in Recent results are the permanent record.
            </p>
          </div>
          <Button tone="ghost" size="sm" onclick={() => (replayDismissedRevision = replay.revision)}>Close replay</Button>
        </div>
        <div class="mt-3 grid gap-4">
          <GamePlayback playback={replay.playback} />
          <BoxScoreTable game={replaySummary} {run} />
        </div>
      </Panel>
    {/if}

    {#if queryError !== null}
      <Alert tone="warning" title="Some home details could not be loaded">{queryError}</Alert>
    {/if}

    <dl class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatTile label="This season" value={`${seasonRecord.wins}-${seasonRecord.losses}`} note={run.seasonKey} surface="tile" />
      <StatTile label="Career" value={`${career.wins}-${career.losses}`} note={`Season ${seasonIndexOf(run)}`} surface="tile" />
      <StatTile
        label="Conference seed"
        value={userStanding === null ? '—' : `#${userStanding.seed}`}
        note={userStanding === null ? undefined : `${userStanding.wins}W ${userStanding.losses}L`}
        surface="tile"
      />
      <StatTile
        label="Payroll"
        value={capSummary === null ? '—' : formatDollars(capSummary.payrollDollars)}
        note={capSummary?.tier.replaceAll('-', ' ')}
        surface="tile"
      />
    </dl>

    {#if mandate !== null}
      <Panel as="section" padding="md" aria-label="Owner mandate">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <h3 class="font-display text-xl font-bold tracking-tight uppercase">Owner mandate</h3>
            <p class="mt-1 font-semibold">{mandate.label}</p>
            <p class="mt-1 max-w-2xl text-sm text-muted-foreground">{mandate.description}</p>
          </div>
          <Badge tone="accent">Season {seasonIndexOf(run)} of {run.header.clockYears}</Badge>
        </div>
        {#if badges.length > 0}
          <ul class="mt-3 flex flex-wrap gap-2">
            {#each badges as badge (badge.id)}
              <li><Badge tone="positive">{badge.label} · {badge.earnedSeasonKey}</Badge></li>
            {/each}
          </ul>
        {/if}
      </Panel>
    {/if}

    {#if extrasError !== null}
      <Alert tone="warning" title="Some panels could not be loaded">{extrasError}</Alert>
    {/if}

    {#if seatOutlook !== null}
      <Panel as="section" padding="md" aria-label="Seat outlook">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <h3 class="font-display text-xl font-bold tracking-tight uppercase">Seat outlook</h3>
            <p class="mt-1 font-semibold">{seatOutlook.headline}</p>
            <p class="mt-1 max-w-2xl text-sm text-muted-foreground">{seatOutlook.expectationDetail}</p>
          </div>
          <span class="flex flex-wrap gap-1.5">
            <Badge tone={seatOutlook.onTrack ? 'positive' : 'accent'}>{seatOutlook.expectationLabel}</Badge>
            <Badge tone="neutral">{seatOutlook.seatStatus.replaceAll('-', ' ')} · warning {seatOutlook.warningLevel}/4</Badge>
            <Badge tone="neutral">
              {seatOutlook.seasonsRemaining} season{seatOutlook.seasonsRemaining === 1 ? '' : 's'} left on the clock
            </Badge>
          </span>
        </div>
        <ul class="mt-3 grid gap-1.5">
          {#each seatOutlook.requirements as requirement (requirement.id)}
            <li class="flex flex-wrap items-center gap-2 text-sm">
              {#if requirement.met}<Badge tone="positive">Met</Badge>{:else}<Badge tone="neutral">Open</Badge>{/if}
              <span class="font-semibold">{requirement.label}</span>
              <span class="text-muted-foreground">{requirement.detail}</span>
            </li>
          {/each}
        </ul>
      </Panel>
    {/if}

    {#if patienceBoard !== null && (patienceBoard.players.length > 0 || patienceBoard.alerts.length > 0)}
      <Panel as="section" padding="md" aria-label="Star patience">
        <h3 class="font-display text-xl font-bold tracking-tight uppercase">Star patience</h3>
        <ul class="mt-3 grid gap-1.5">
          {#each patienceBoard.players.slice(0, 6) as player (player.playerId)}
            <li class="flex flex-wrap items-center gap-2 text-sm">
              <span class="font-semibold">{player.displayName}</span>
              <span class="text-muted-foreground"
                >{player.teamId === run.userTeamId ? 'Your star' : player.teamName} · {player.overall} OVR</span
              >
              <Badge tone={player.band === 'content' ? 'positive' : player.band === 'restless' ? 'accent' : 'negative'}>
                {player.band.replaceAll('-', ' ')} · {player.patience}
              </Badge>
              {#if player.tradeDemanded}<Badge tone="negative">Trade demanded</Badge>{/if}
              {#if player.extensionRefused}<Badge tone="accent">Extension refused</Badge>{/if}
              <span class="block w-full text-muted-foreground">{player.summary}</span>
            </li>
          {/each}
        </ul>
        {#each patienceBoard.alerts.slice(0, 3) as alert (alert.playerId + alert.kind)}
          <Alert tone="warning">
            <strong>{alert.playerName}</strong> ({alert.teamName}): {alert.summary}
          </Alert>
        {/each}
      </Panel>
    {/if}

    {#if wireFeed !== null && wireFeed.posts.length > 0}
      <Panel as="section" padding="md" aria-label="League wire">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-display text-xl font-bold tracking-tight uppercase">League wire</h3>
          <Badge tone="neutral">{wireFeed.era} · {wireFeed.source}</Badge>
        </div>
        <ul class="mt-3 grid gap-2.5">
          {#each wireFeed.posts.slice(0, 6) as post, index (index)}
            <li class="text-sm">
              {#if post.headline !== ''}<span class="font-display block text-base font-bold tracking-tight">{post.headline}</span>{/if}
              <span class="block">{post.body}</span>
              <span class="mt-0.5 block text-muted-foreground">
                {post.persona.replaceAll('-', ' ')}
                {#if post.playerName}<span> · on {post.playerName}</span>{/if}
                {#if post.teamName}<span> · {post.teamName}</span>{/if}
              </span>
            </li>
          {/each}
        </ul>
      </Panel>
    {/if}

    <Panel as="section" padding="md" aria-label="Recent results">
      <h3 class="font-display text-xl font-bold tracking-tight uppercase">Recent results</h3>
      {#if games.length === 0}
        <EmptyState title="No games played yet" message="Sim your first games and the results will land here." surface="none" />
      {:else}
        <ul class="recent-list">
          {#each games as game (game.gameId)}
            <li>
              <button
                type="button"
                class="recent-row"
                aria-expanded={selectedGameId === game.gameId}
                onclick={() => (selectedGameId = selectedGameId === game.gameId ? null : game.gameId)}
              >
                <TeamBadge franchiseId={game.opponentTeamId} displayName={game.opponentName} size="sm" />
                <span class="min-w-0 flex-1 text-left">
                  <span class="block truncate font-semibold">
                    {game.home ? 'vs' : '@'}
                    {game.opponentName}
                  </span>
                  <span class="block text-sm text-muted-foreground">
                    {game.phase === 'playoff' ? 'Playoffs' : `Slot ${game.slot}`}
                    {#if game.overtimePeriods > 0}
                      · {game.overtimePeriods} OT{/if}
                  </span>
                </span>
                <Badge tone={game.won ? 'positive' : 'negative'}>{game.won ? 'W' : 'L'}</Badge>
                <span class="font-display text-lg font-bold">{game.userPoints}–{game.opponentPoints}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </Panel>

    {#if selectedGame !== null}
      <BoxScoreTable game={selectedGame} {run} />
    {/if}
  </div>
{/if}

<style>
  .recent-list {
    display: grid;
    gap: 0.375rem;
    list-style: none;
    margin: 0.75rem 0 0;
    padding: 0;
  }
  .recent-row {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.625rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-control-radius-sm);
    background: var(--color-surface-1);
    color: inherit;
    cursor: pointer;
    padding: 0.5rem 0.75rem;
    text-align: left;
  }
  .recent-row:hover {
    border-color: var(--color-line-strong);
  }
</style>
