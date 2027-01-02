<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { UniverseGameResult } from '@hoop-rush/data-contracts';
  import Badge from '../../components/ui/Badge.svelte';
  import Button from '../../components/ui/Button.svelte';
  import DialogShell from '../../components/ui/DialogShell.svelte';
  import Panel from '../../components/ui/Panel.svelte';
  import SegmentedControl from '../../components/ui/SegmentedControl.svelte';
  import EmptyState from '../../components/ui/EmptyState.svelte';
  import Alert from '../../components/ui/Alert.svelte';
  import {
    AwardsPanel,
    GameBoxScore,
    LeadersBoard,
    PlayoffBracket,
    PlayerStatsTable,
    ScheduleList,
    StandingsTable,
    TeamHeader,
    TeamStatsTable,
    RosterTable,
    revealedPlayoffResultMap,
  } from '../../components/basketball/index.ts';
  import { SaveShelf } from '../../components/league/index.ts';
  import { formatPhaseLabel } from '../../format.ts';
  import type { ArcadeController } from './arcade-controller.svelte.ts';
  import {
    franchiseIdentity,
    presetLabel,
    revealedResultMap,
    resultSummaryOf,
    saveSummaryToShelfItem,
    teamNameMapFromState,
    userScheduleGames,
  } from './arcade-view-models.ts';

  let { controller, recapExtra = undefined }: { controller: ArcadeController; recapExtra?: Snippet | undefined } = $props();

  const preset = $derived(presetLabel(controller.preset));

  type Tab = 'overview' | 'schedule' | 'standings' | 'stats' | 'playoffs' | 'recap';
  let tab = $state<Tab>('overview');
  let showShelf = $state(false);
  let selectedGame = $state<UniverseGameResult | null>(null);
  let boxOpen = $state(false);

  const runState = $derived(controller.state);
  const summary = $derived(controller.summary);
  const projection = $derived(summary?.projection ?? null);
  const userTeamId = $derived(runState?.userTeamId ?? summary?.userTeamId ?? null);
  const identity = $derived(userTeamId ? franchiseIdentity(userTeamId) : null);
  const teamNames = $derived(teamNameMapFromState(runState, summary));
  const resultMap = $derived(runState ? revealedResultMap(runState) : new Map());
  const userGames = $derived(runState ? userScheduleGames(runState) : []);
  const playedUserGames = $derived((runState?.userResults ?? []).filter((r) => r.round <= (runState?.revealedThroughRound ?? 0)));
  // Strictly revealed playoff results only — unrevealed rounds can never
  // appear in the bracket map or be opened from it.
  const playoffResultMap = $derived(
    runState ? revealedPlayoffResultMap(runState.playoffResults, runState.revealedThroughPlayoffRound) : new Map(),
  );
  const resultView = $derived(resultSummaryOf(summary, runState));
  const remainingRegular = $derived(Math.max(0, 82 - (runState?.revealedThroughRound ?? 0)));
  const remainingPlayoffs = $derived(Math.max(0, 4 - (runState?.revealedThroughPlayoffRound ?? 0)));
  const isComplete = $derived(runState?.phase === 'complete');
  const shelfItems = $derived(controller.slots.map((s) => saveSummaryToShelfItem(s, runState?.runId ?? null)));
  const activeShelfItem = $derived(shelfItems.find((i) => i.isActive));

  const TABS: readonly { value: Tab; label: string }[] = [
    { value: 'overview', label: 'Overview' },
    { value: 'schedule', label: 'Schedule' },
    { value: 'standings', label: 'Standings' },
    { value: 'stats', label: 'Stats' },
    { value: 'playoffs', label: 'Playoffs' },
    { value: 'recap', label: 'Recap' },
  ];

  function openBox(game: UniverseGameResult): void {
    selectedGame = game;
    boxOpen = true;
  }
  function gameTitle(game: UniverseGameResult): string {
    return `Round ${game.round}: ${game.away.displayName} ${game.awayScore}–${game.homeScore} ${game.home.displayName}`;
  }
</script>

{#if runState !== null && identity !== null}
  <TeamHeader
    displayName={identity.displayName}
    abbreviation={identity.abbreviation}
    franchiseId={userTeamId}
    conference={identity.conference || null}
    wins={summary?.userRecord.wins ?? null}
    losses={summary?.userRecord.losses ?? null}
    isUserTeam
    subtitle={`${preset} · ${runState.seasonKey} · ${formatPhaseLabel(runState.phase)}${runState.phase === 'regular-season' ? ` · Round ${runState.revealedThroughRound} of 82` : ''}${runState.phase === 'playoffs' ? ` · Playoff round ${runState.revealedThroughPlayoffRound} of 4` : ''}`}
  >
    {#snippet actions()}
      <Badge tone="accent">{preset}</Badge>
      <Button tone="ghost" size="sm" onclick={() => (showShelf = !showShelf)} aria-expanded={showShelf}>
        {showShelf ? 'Hide saves' : 'Saved seasons'}
      </Button>
    {/snippet}
  </TeamHeader>

  {#if controller.actionError}
    <Alert tone="danger" title="That move was rejected">{controller.actionError}</Alert>
  {/if}
  {#if controller.snapshot?.error}
    <Alert tone="danger" title="Save problem">{controller.snapshot.error}</Alert>
  {/if}

  {#if showShelf}
    <SaveShelf
      items={shelfItems}
      loading={controller.busy}
      newLabel={controller.preset === 'classic'
        ? 'Start a new Classic run'
        : controller.preset === 'havoc'
          ? 'Start a new Havoc run'
          : 'Start a new Sandbox build'}
      emptyTitle="No saved runs yet"
      emptyMessage="Runs you start will appear here."
      onResume={(item) => controller.attempt(() => controller.openRun(item.runId))}
      onSelect={(item) => controller.attempt(() => controller.selectRun(item.runId))}
      onRename={(item, name) => controller.attempt(() => controller.renameSlot(item.runId, name))}
      onDelete={(item) => controller.attempt(() => controller.deleteSlot(item.runId))}
      onNew={() => controller.attempt(() => controller.start({ presetId: controller.preset }))}
    />
  {/if}

  <Panel as="section" padding="md" class="sim-bar" aria-label="Simulate">
    <div>
      <h2 class="font-display text-lg font-bold uppercase">
        {#if isComplete}Season complete{:else if runState.phase === 'playoffs'}Playoffs{:else}Regular season{/if}
      </h2>
      <p class="sim-note">
        {#if isComplete}
          {resultView.headline}. Start a comparison run below or open another save.
        {:else if runState.phase === 'playoffs'}
          Advance the bracket one round at a time, or finish it in one go.
        {:else}
          Sim forward whenever you're ready — opponents and CPU results are already frozen.
        {/if}
      </p>
    </div>
    <div class="sim-actions">
      {#if runState.phase === 'regular-season'}
        <Button
          tone="primary"
          size="sm"
          loading={controller.busy}
          disabled={controller.busy || remainingRegular === 0}
          onclick={() => controller.attempt(() => controller.advance(1))}
        >
          Sim next round
        </Button>
        <Button
          tone="secondary"
          size="sm"
          disabled={controller.busy || remainingRegular === 0}
          onclick={() => controller.attempt(() => controller.advance(Math.min(5, remainingRegular)))}
        >
          Sim 5 rounds
        </Button>
        <Button
          tone="secondary"
          size="sm"
          disabled={controller.busy || remainingRegular === 0}
          onclick={() => controller.attempt(() => controller.advance(remainingRegular))}
        >
          Sim to playoffs
        </Button>
      {:else if runState.phase === 'playoffs'}
        <Button
          tone="primary"
          size="sm"
          loading={controller.busy}
          disabled={controller.busy || remainingPlayoffs === 0}
          onclick={() => controller.attempt(() => controller.advancePlayoffs(1))}
        >
          Sim next playoff round
        </Button>
        <Button
          tone="secondary"
          size="sm"
          disabled={controller.busy || remainingPlayoffs === 0}
          onclick={() => controller.attempt(() => controller.advancePlayoffs(remainingPlayoffs))}
        >
          Sim all playoffs
        </Button>
      {:else if isComplete}
        <Button tone="primary" size="sm" onclick={() => (tab = 'recap')}>See season recap</Button>
      {/if}
    </div>
  </Panel>

  <div role="tablist" aria-label="Season sections" class="tabs-wrap">
    <SegmentedControl label="Season sections" value={tab} options={TABS} onchange={(v) => (tab = v as Tab)} />
  </div>

  {#if tab === 'overview'}
    <div class="overview-grid">
      <Panel as="section" padding="md" aria-label="Next game">
        <h3 class="font-display text-lg font-bold uppercase">Up next</h3>
        {#if summary?.nextUserGame}
          {@const g = summary.nextUserGame}
          <p class="next-game">
            Round {g.round}: {teamNames.get(g.awayTeamId) ?? g.awayTeamId} @ {teamNames.get(g.homeTeamId) ?? g.homeTeamId}
          </p>
          <Button
            tone="primary"
            size="sm"
            disabled={controller.busy}
            loading={controller.busy}
            onclick={() =>
              controller.attempt(() => (runState.phase === 'playoffs' ? controller.advancePlayoffs(1) : controller.advance(1)))}
          >
            Sim it
          </Button>
        {:else}
          <p class="next-game">{isComplete ? 'Season complete — see the Recap.' : 'No regular-season game left. Head to Playoffs.'}</p>
        {/if}
        <h4 class="font-display subhead">Recent results</h4>
        {#if playedUserGames.length === 0}
          <p class="muted">No games played yet. Sim the first round to get started.</p>
        {:else}
          <ul class="game-buttons">
            {#each playedUserGames.slice(-5) as game (game.gameId)}
              <li><Button variant="surface" size="sm" onclick={() => openBox(game)}>{gameTitle(game)}</Button></li>
            {/each}
          </ul>
        {/if}
      </Panel>
      <Panel as="section" padding="md" aria-label="Standings preview">
        <h3 class="font-display text-lg font-bold uppercase">Standings</h3>
        {#if projection}
          <StandingsTable east={projection.standings.east} west={projection.standings.west} {userTeamId} />
        {:else}
          <p class="muted">Standings appear once the lineup is locked.</p>
        {/if}
      </Panel>
    </div>
    <ScheduleList
      games={userGames}
      results={resultMap}
      revealedThroughRound={runState.revealedThroughRound}
      currentRound={Math.min(82, runState.revealedThroughRound + 1)}
      {userTeamId}
      {teamNames}
      compact
      maxRounds={5}
    />
  {:else if tab === 'schedule'}
    <ScheduleList
      games={userGames}
      results={resultMap}
      revealedThroughRound={runState.revealedThroughRound}
      currentRound={Math.min(82, runState.revealedThroughRound + 1)}
      {userTeamId}
      {teamNames}
    />
    {#if playedUserGames.length > 0}
      <Panel as="section" padding="md" aria-label="Your played games">
        <h3 class="font-display text-lg font-bold uppercase">Your games — tap for the box score</h3>
        <ul class="game-buttons wrap">
          {#each playedUserGames as game (game.gameId)}
            <li><Button variant="surface" size="sm" onclick={() => openBox(game)}>{gameTitle(game)}</Button></li>
          {/each}
        </ul>
      </Panel>
    {/if}
  {:else if tab === 'standings'}
    {#if projection}
      <StandingsTable east={projection.standings.east} west={projection.standings.west} {userTeamId} />
    {:else}
      <EmptyState title="No standings yet" message="Standings appear once games have been played." />
    {/if}
  {:else if tab === 'stats'}
    {#if projection}
      <PlayerStatsTable stats={projection.playerStats} {userTeamId} />
      <TeamStatsTable stats={projection.teamStats} {userTeamId} />
      <LeadersBoard leaderboards={projection.leaders} {userTeamId} />
    {:else}
      <EmptyState title="No stats yet" message="Player and team stats appear after the first games." />
    {/if}
  {:else if tab === 'playoffs'}
    {#if projection}
      <PlayoffBracket
        bracket={projection.playoffs}
        {teamNames}
        {userTeamId}
        results={playoffResultMap}
        revealedThroughPlayoffRound={runState.revealedThroughPlayoffRound}
        onselectGame={(_gameId, result) => openBox(result)}
        finalsMvpDisplayName={projection.playoffs.finalsMvpParticipantId
          ? (projection.playerStats.find((p) => p.participantId === projection!.playoffs.finalsMvpParticipantId)?.displayName ?? null)
          : null}
      />
      {#if runState.phase === 'playoffs'}
        <div class="sim-actions">
          <Button
            tone="primary"
            size="sm"
            loading={controller.busy}
            disabled={controller.busy}
            onclick={() => controller.attempt(() => controller.advancePlayoffs(1))}>Sim next playoff round</Button
          >
          <Button
            tone="secondary"
            size="sm"
            disabled={controller.busy}
            onclick={() => controller.attempt(() => controller.advancePlayoffs(remainingPlayoffs))}>Sim all playoffs</Button
          >
        </div>
      {/if}
    {:else}
      <EmptyState title="Playoffs after the regular season" message="Finish the 82-game season to see the bracket." />
    {/if}
  {:else}
    <Panel as="section" padding="md" aria-label="Season recap">
      <h3 class="font-display text-2xl font-bold uppercase">{isComplete ? resultView.headline : 'Season recap'}</h3>
      <dl class="recap-facts">
        <div>
          <dt>Record</dt>
          <dd>{resultView.recordLabel}</dd>
        </div>
        <div>
          <dt>Finish</dt>
          <dd>{resultView.finishLabel}</dd>
        </div>
        {#if resultView.championLabel}<div>
            <dt>Champion</dt>
            <dd>{resultView.championLabel}</dd>
          </div>{/if}
        <div>
          <dt>Season</dt>
          <dd>{runState.seasonKey}</dd>
        </div>
      </dl>
      {#if projection}
        <AwardsPanel awards={projection.awards} {userTeamId} />
        {@const userTeam = runState.league?.teams.find((t) => t.teamId === userTeamId) ?? null}
        {#if userTeam}
          <h4 class="font-display subhead">Your roster</h4>
          <RosterTable team={userTeam} stats={projection.playerStats} />
        {/if}
      {/if}
      <div class="sim-actions">
        {#if controller.preset === 'havoc'}
          <Button
            tone="primary"
            size="sm"
            loading={controller.busy}
            disabled={controller.busy || !isComplete}
            onclick={() => controller.attempt(() => controller.startHavocRerun())}
          >
            Run same seed again
          </Button>
        {:else if controller.preset === 'sandbox'}
          <Button
            tone="primary"
            size="sm"
            loading={controller.busy}
            disabled={controller.busy || !isComplete}
            onclick={() => controller.attempt(() => controller.startSandboxTune())}
          >
            Tune lineup against same league
          </Button>
        {:else}
          <Button
            tone="primary"
            size="sm"
            loading={controller.busy}
            disabled={controller.busy || !isComplete}
            onclick={() => controller.attempt(() => controller.startClassicRerun())}
          >
            Run same draft seed again
          </Button>
          <Button
            tone="secondary"
            size="sm"
            disabled={controller.busy || !isComplete}
            onclick={() => controller.attempt(() => controller.startSandboxTune())}
          >
            Tune lineup in Sandbox
          </Button>
        {/if}
        <Button tone="ghost" size="sm" onclick={() => (showShelf = true)}>Open saved seasons</Button>
      </div>
      <p class="muted">
        Comparison runs reuse this run's seed, so the schedule, opponents, and game seeds match — only your five can change. The new run
        gets its own save and starts back in the draft.
      </p>
      {#if activeShelfItem}<p class="muted">Active save: {activeShelfItem.name}</p>{/if}
    </Panel>
    {#if recapExtra}{@render recapExtra()}{/if}
  {/if}

  <DialogShell bind:open={boxOpen} title={selectedGame ? gameTitle(selectedGame) : 'Box score'} size="xl">
    <GameBoxScore result={selectedGame} {userTeamId} />
  </DialogShell>
{/if}

<style>
  .sim-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1.5rem;
    margin-top: 1rem;
  }
  .sim-note,
  .muted {
    color: var(--color-muted-foreground);
    margin: 0.25rem 0 0;
  }
  .sim-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.875rem;
  }
  .sim-bar .sim-actions {
    margin-top: 0;
  }
  .tabs-wrap {
    margin: 1rem 0;
    overflow-x: auto;
  }
  .overview-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    margin-bottom: 1rem;
  }
  .overview-grid > :global(*) {
    min-width: 0;
  }
  @media (min-width: 900px) {
    .overview-grid {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
    }
  }
  .next-game {
    font-weight: 600;
    margin: 0.5rem 0 0.75rem;
  }
  .subhead {
    margin: 1rem 0 0.5rem;
    font-size: 1rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .game-buttons {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }
  .game-buttons.wrap {
    flex-direction: row;
    flex-wrap: wrap;
    margin-top: 0.75rem;
  }
  .game-buttons > li {
    min-width: 0;
    max-width: 100%;
  }
  .game-buttons :global(button) {
    max-width: 100%;
    white-space: normal;
    overflow-wrap: break-word;
  }
  .recap-facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
    gap: 0.75rem;
    margin: 1rem 0;
  }
  .recap-facts dt {
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .recap-facts dd {
    margin: 0.125rem 0 0;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
</style>
