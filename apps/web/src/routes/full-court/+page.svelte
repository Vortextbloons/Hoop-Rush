<script lang="ts">
  import SimulationStatus from '#lib/components/screens/SimulationStatus.svelte';
  import { resolve } from '$app/paths';
  import { onMount } from 'svelte';
  import type { FullCourtVariant } from '@hoop-rush/data-contracts';
  import {
    fullCourtInsuranceAvailable,
    fullCourtInsuranceAvailablePlayoffs,
    fullCourtStandings,
    fullCourtWarChestDollars,
  } from '@hoop-rush/engine';
  import { formatMillions } from '#lib/format.js';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import TogglePill from '#lib/components/ui/TogglePill.svelte';
  import ServiceErrorPanel from '#lib/components/ServiceErrorPanel.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import FullCourtAbandonRun from '#lib/features/full-court/FullCourtAbandonRun.svelte';
  import {
    fullCourtStaffRotation,
    historicalThreePointShare,
  } from '#lib/features/full-court/full-court-coaching-presenter.js';
  import FullCourtCoachingView from '#lib/features/full-court/FullCourtCoachingView.svelte';
  import FullCourtDraftView from '#lib/features/full-court/FullCourtDraftView.svelte';
  import FullCourtFinalReview from '#lib/features/full-court/FullCourtFinalReview.svelte';
  import FullCourtPlayerScoutSheet from '#lib/features/full-court/FullCourtPlayerScoutSheet.svelte';
  import FullCourtGamecast from '#lib/features/full-court/FullCourtGamecast.svelte';
  import { presentFullCourtHistoryEntry } from '#lib/features/full-court/full-court-history-presentation.js';
  import { getPersistence } from '#lib/persistence.js';
  import FullCourtSeasonView from '#lib/features/full-court/FullCourtSeasonView.svelte';
  import FullCourtWarRoom from '#lib/features/full-court/FullCourtWarRoom.svelte';
  import { loadFullCourtArt, type FullCourtArt } from '#lib/features/full-court/full-court-art.js';
  import { FullCourtController } from '#lib/features/full-court/full-court-controller.svelte.js';
  import type { FullCourtMatchupEditorContext } from '#lib/features/full-court/full-court-matchup-presenter.js';
  import {
    fullCourtNextUserFixture,
    fullCourtPlayoffAdaptationRead,
  } from '#lib/features/full-court/full-court-season-presenter.js';
  import { openService } from '#lib/service-state.js';

  let controller = $state.raw<FullCourtController | null>(null);
  let art = $state.raw<FullCourtArt | null>(null);
  let startupError = $state<string | null>(null);
  const seasonSections = [
    { value: 'home', label: 'Season' },
    { value: 'team', label: 'Team' },
    { value: 'strategy', label: 'Strategy' },
    { value: 'awards', label: 'Awards' },
    { value: 'war-room', label: 'War Room' },
    { value: 'league', label: 'League' },
    { value: 'playoffs', label: 'Playoffs' },
  ] as const;
  let confirmNewDraft = $state(false);
  let dirtyCoachingRunId = $state<string | null>(null);
  let coachingWorkspace = $state<'plan' | 'rotation'>('plan');
  let rosterProfileId = $state<string | null>(null);
  let warRoomTab = $state<'all' | 'fit' | 'camp' | 'film' | 'matchups'>('all');
  let nextVariant = $state<FullCourtVariant>('standard');
  let nextChaos = $state(false);
  const variantOptions: readonly { value: FullCourtVariant; label: string }[] = [
    { value: 'standard', label: 'Regular' },
    { value: 'sandbox', label: 'Sandbox' },
  ];
  function startRun(instance: FullCourtController): void {
    void instance.startDraft(nextVariant, undefined, nextChaos);
  }

  function selectSection(value: typeof section) {
    rosterProfileId = null;
    section = value;
    confirmNewDraft = false;
  }

  async function abandonRun(instance: FullCourtController): Promise<void> {
    await instance.abandonRun();
    if (instance.draft === null) {
      section = 'home';
      coachingWorkspace = 'plan';
      warRoomTab = 'all';
    }
  }

  onMount(() => {
    let mounted = true;
    const opened = openService(() => new FullCourtController());
    if (!opened.ok) {
      startupError = opened.error;
      return;
    }
    const instance = opened.value;
    controller = instance;
    void instance.load();
    void loadFullCourtArt()
      .then((loaded) => {
        if (mounted) art = loaded;
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
      instance.dispose();
    };
  });

  const current = $derived(controller);
  const draft = $derived(current?.draft);
  const season = $derived(current?.season);
  const playoff = $derived(current?.playoffs?.view ?? null);
  const playoffPreview = $derived(current?.nextPlayoffPreview() ?? null);
  const opponentAdjustment = $derived(
    playoffPreview?.adaptation == null
      ? null
      : fullCourtPlayoffAdaptationRead(playoffPreview.adaptation),
  );
  const league = $derived(season?.lock.season);
  const userTeam = $derived(league?.teams.find((team) => team.teamId === league.userTeamId));
  const rosterProfilePlayer = $derived(
    userTeam?.roster.find((player) => player.playerId === rosterProfileId),
  );
  const userIdentity = $derived(
    userTeam === undefined || art === null ? null : art.teamFor(userTeam.teamId),
  );
  const userStandingsRow = $derived.by(() => {
    if (!season || !userTeam || (current?.simulating && playoff === null)) return null;
    const table = fullCourtStandings(season.lock.season.teams, season.scores);
    return [...table.west, ...table.east].find((row) => row.teamId === userTeam.teamId) ?? null;
  });
  const health = $derived(
    userTeam && season
      ? (current?.playoffs?.checkpoint.healthByTeam ?? season.checkpoint.healthByTeam)[
          userTeam.teamId
        ]
      : undefined,
  );
  const nextUserFixture = $derived(
    season ? fullCourtNextUserFixture(season.lock, season.checkpoint, playoff) : null,
  );
  const filmRuntime = $derived(
    current?.playoffs?.checkpoint.perkRuntime ?? season?.checkpoint.perkRuntime,
  );
  const filmOwned = $derived(
    draft?.reports?.some((report) => report.kind === 'opponent-film') ?? false,
  );
  const filmCreditAvailable = $derived.by(() => {
    if (!filmOwned) return false;
    if (playoff !== null) {
      const seriesId = nextUserFixture?.gameId.split('-').slice(0, 3).join('-') ?? null;
      return seriesId === null || filmRuntime?.filmUsedSeriesIds?.includes(seriesId) !== true;
    }
    const nextSlot = (season?.checkpoint.completedThroughSlot ?? 0) + 1;
    const used = filmRuntime?.filmUsedSlot;
    return used === undefined || nextSlot - used >= 10;
  });
  const filmUntilNextCredit = $derived.by(() => {
    if (filmCreditAvailable || playoff !== null) return null;
    const nextSlot = (season?.checkpoint.completedThroughSlot ?? 0) + 1;
    const used = filmRuntime?.filmUsedSlot;
    return used === undefined ? null : Math.max(1, 10 - (nextSlot - used));
  });
  const insuranceOwned = $derived(
    draft?.reports?.some((report) => report.kind === 'insurance-policy') ?? false,
  );
  const insuranceReady = $derived.by(() => {
    if (!insuranceOwned) return false;
    if (playoff !== null) {
      return fullCourtInsuranceAvailablePlayoffs(
        current?.playoffs?.checkpoint.perkRuntime?.insuranceUsedPlayoffGame,
        current?.playoffs?.checkpoint.games.length ?? 0,
      );
    }
    return fullCourtInsuranceAvailable(
      season?.checkpoint.perkRuntime?.insuranceUsedSlot,
      (season?.checkpoint.completedThroughSlot ?? 0) + 1,
    );
  });
  const swapOpen = $derived(
    playoff === null && (season?.checkpoint.completedThroughSlot ?? 0) === 0,
  );
  const allHealth = $derived(
    current?.playoffs?.checkpoint.healthByTeam ?? season?.checkpoint.healthByTeam ?? null,
  );
  const matchupContext = $derived.by((): FullCourtMatchupEditorContext | null => {
    if (!current || !season || !userTeam || !nextUserFixture) return null;
    const opponentTeam = season.lock.season.teams.find(
      (team) => team.teamId === nextUserFixture.opponentTeamId,
    );
    if (!opponentTeam) return null;
    return {
      fixture: nextUserFixture,
      userTeam,
      opponentTeam,
      userHealth: allHealth?.[userTeam.teamId] ?? null,
      opponentHealth: allHealth?.[opponentTeam.teamId] ?? null,
      restingPlayerIds: current.restingPlayerIds,
      coachingPlan: season.coaching,
      assignments: current.defensiveMatchupAssignments,
      forGameId: current.defensiveMatchupsForGameId,
      forOpponentId: current.defensiveMatchupsOpponentId,
    };
  });
  const leagueThreePointShare = $derived.by(() => {
    const shares = (season?.lock.season.teams ?? [])
      .filter((team) => team.teamId !== userTeam?.teamId)
      .map((team) => historicalThreePointShare(team.roster))
      .filter((share): share is number => share !== null);
    return shares.length === 0
      ? null
      : shares.reduce((sum, share) => sum + share, 0) / shares.length;
  });
  const defaultRotation = $derived(
    userTeam && fullCourtStaffRotation(userTeam, health, nextUserFixture?.dayOffset ?? null),
  );
  const playback = $derived(current?.playback ?? null);

  /**
   * Once the regular season is over the postseason screen is the only place that
   * advances the bracket, so the page lands there. When the bracket finishes it
   * lands once on Final Review, where the final report is one click away. The
   * nav still owns every later selection; a derived section would fight clicks.
   */
  const postseasonMode = $derived(
    playoff !== null || (season?.checkpoint.completedThroughSlot ?? 0) >= 82,
  );
  const runComplete = $derived(playoff?.championTeamId != null);
  let section = $state<(typeof seasonSections)[number]['value']>('home');
  let landedOnPostseason = $state(false);
  let landedOnFinal = $state(false);
  $effect(() => {
    if (!postseasonMode) {
      landedOnPostseason = false;
      landedOnFinal = false;
      return;
    }
    if (runComplete) {
      if (!landedOnFinal && current?.busy === false) {
        landedOnFinal = true;
        section = 'home';
      }
      return;
    }
    if (!landedOnPostseason) {
      landedOnPostseason = true;
      section = 'playoffs';
    }
  });
  const review = $derived(
    runComplete && season && current?.busy === false
      ? getPersistence()
          .fullCourtHistoryRepository.load(season.lock.season.runId)
          .then((record) => (record === null ? null : presentFullCourtHistoryEntry(record)))
          .catch(() => null)
      : null,
  );
</script>

<svelte:head>
  <title>Full Court · Hoop Rush</title>
</svelte:head>

<PageShell as="section" width="lg" padding="md">
  {#if draft?.stage !== 'drafting' && !season}
    <PageHeader class="mb-5" eyebrow="Season mode" title="Full Court">
      {#snippet actions()}
        <ActionLink href={resolve('/full-court/history')} tone="secondary">
          Season history
        </ActionLink>
      {/snippet}
    </PageHeader>
  {/if}
  {#if startupError !== null}
    <ServiceErrorPanel title="Full Court could not start" message={startupError} homeLink />
  {:else if current === null}
    <p role="status" class="text-sm text-muted-foreground">Opening Full Court…</p>
  {:else}
    {#if current.error !== null}
      <Alert
        tone="danger"
        class="mb-4"
        title={current.unsupportedSave ? 'This Full Court save uses an older format' : undefined}
      >
        {current.error}
        {#snippet actions()}
          {#if !current.unsupportedSave}
            <Button size="sm" tone="secondary" onclick={() => void current.load()}>
              Reload save
            </Button>
          {/if}
          <Button
            size="sm"
            tone="danger"
            disabled={current.busy}
            onclick={() => void abandonRun(current)}
          >
            Abandon run
          </Button>
        {/snippet}
      </Alert>
    {/if}

    {#if playback !== null}
      {#key `${playback.game.result.seed}:${String(playback.game.result.gameNumber)}`}
        <FullCourtGamecast
          game={playback.game}
          userTeamId={playback.userTeamId}
          label={playback.label}
          note={playback.note}
          {art}
          draft={draft ?? null}
          index={current.index ?? null}
          onclose={() => current.closePlayback()}
        />
      {/key}
    {:else if season}
      <header class="flex flex-wrap items-end justify-between gap-3">
        <div class="flex min-w-0 items-center gap-3">
          {#if userIdentity && art}
            <TeamLogo
              manifest={art.manifest}
              franchiseId={userIdentity.franchiseId}
              teamExternalId={userIdentity.teamExternalId}
              alt=""
              className="h-12 w-12"
            />
          {/if}
          <div class="min-w-0">
            <p class="ui-label">
              Full Court ·
              {runComplete
                ? 'Season complete'
                : playoff !== null
                  ? 'Postseason'
                  : `Game ${String(season.checkpoint.completedThroughSlot)} of 82`}
            </p>
            <h1
              class="font-display mt-0.5 truncate text-3xl font-extrabold tracking-tight uppercase sm:text-4xl"
            >
              {userTeam?.displayName ?? 'Your Franchise'}
            </h1>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          {#if userStandingsRow !== null}
            <span
              class="rounded-lg border border-line-soft bg-surface-1 px-3 py-1.5 font-mono text-[10px] font-bold tabular-nums uppercase"
            >
              {userStandingsRow.wins}–{userStandingsRow.losses} · #{userStandingsRow.seed}
              {userStandingsRow.conference}
            </span>
          {/if}
          {#if draft}
            <span
              class="rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 font-mono text-[10px] font-bold tabular-nums text-accent uppercase"
            >
              {formatMillions(fullCourtWarChestDollars(draft))} Budget
            </span>
          {/if}
          <a
            href={resolve('/full-court/history')}
            class="rounded-lg border border-line-soft bg-surface-1 px-3 py-1.5 font-mono text-[10px] font-bold text-muted-foreground uppercase transition-colors hover:border-line-strong hover:text-foreground"
          >
            History
          </a>
        </div>
      </header>

      <nav
        aria-label="Full Court season"
        class="mt-4 mb-5 flex gap-1 overflow-x-auto border-b border-line-soft pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {#each seasonSections as item (item.value)}
          <button
            type="button"
            aria-current={section === item.value ? 'page' : undefined}
            onclick={() => selectSection(item.value)}
            class="font-display relative flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-extrabold tracking-wide uppercase transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring sm:justify-start sm:px-3.5 {section ===
            item.value
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'}"
          >
            {item.value === 'home' && runComplete ? 'Final Review' : item.label}
            {#if item.value === 'playoffs' && playoff !== null && playoff.championTeamId === null}
              <span
                class="h-1.5 w-1.5 rounded-full {section === item.value
                  ? 'bg-primary-foreground'
                  : 'bg-accent'}"
                aria-hidden="true"
              ></span>
            {/if}
          </button>
        {/each}
      </nav>
      {#if current.simulating && (section === 'strategy' || section === 'war-room')}
        <SimulationStatus
          class="mb-4"
          stopping={current.stopRequested}
          onStop={() => current.stopAfterGame()}
        />
      {/if}
      {#if userTeam && defaultRotation}
        <div hidden={section !== 'strategy'}>
          <FullCourtCoachingView
            roster={userTeam.roster}
            onOpenPlayer={draft?.stage !== 'complete' || current.index === null
              ? undefined
              : (playerId) => (rosterProfileId = playerId)}
            scoutedRoster={draft?.reports?.some((report) => report.target.kind === 'lineup-fit')
              ? draft.picks.map((pick) => pick.player)
              : null}
            {defaultRotation}
            plan={season.coaching}
            bind:workspace={coachingWorkspace}
            opponent={matchupContext?.opponentTeam ?? null}
            {leagueThreePointShare}
            readOnly={playoff !== null && playoff.userOutcome.status !== 'pending'}
            health={health ?? null}
            dayOffset={nextUserFixture?.dayOffset ?? null}
            {art}
            busy={current.busy}
            onSave={(plan) => current.saveCoaching(plan)}
            onDirtyChange={(dirty) => {
              dirtyCoachingRunId = dirty ? season.lock.season.runId : null;
            }}
            onListBlueprints={() => current.listBlueprints()}
            onSaveBlueprint={(name, tactics, options) =>
              current.saveBlueprint(name, tactics, options)}
            onRemoveBlueprint={(name) => current.removeBlueprint(name)}
          />
          {#if section === 'strategy' && draft?.stage === 'complete' && current.index !== null}
            <FullCourtPlayerScoutSheet
              {draft}
              {art}
              index={current.index}
              playerId={rosterProfilePlayer?.playerId ?? null}
              playerVersionId={rosterProfilePlayer?.playerVersionId ?? null}
              ownRosterPlayer
              onOpenChange={(open) => {
                if (!open) rosterProfileId = null;
              }}
            />
          {/if}
          <div class="mt-6 border-t border-line-soft pt-3">
            <p class="ui-micro mb-1">Run management</p>
            <FullCourtAbandonRun busy={current.busy} onAbandon={() => void abandonRun(current)} />
          </div>
        </div>
      {/if}
      {#if section === 'war-room'}
        {#if opponentAdjustment !== null}
          <Alert class="mb-4" title={`Opponent adjustment: ${opponentAdjustment.settingLabel}`}>
            {opponentAdjustment.reasonLabel}. {opponentAdjustment.detailLabel}
          </Alert>
        {/if}
        {#if draft && current.index}
          <FullCourtWarRoom
            {draft}
            season={season.lock.season}
            bind:activeTab={warRoomTab}
            {playoffPreview}
            busy={current.busy}
            practiceOpen={playoff === null && season.checkpoint.completedThroughSlot === 0}
            practice={current.practice}
            {matchupContext}
            {art}
            index={current.index}
            {filmCreditAvailable}
            {filmUntilNextCredit}
            filmExploit={current.filmExploit}
            {insuranceReady}
            {swapOpen}
            onFilmExploitChange={(exploit) => current.setFilmExploit(exploit)}
            onSwapPlayer={(outId, inId) => void current.swapPlayer(outId, inId)}
            onMatchupsChange={(assignments) => current.setDefensiveMatchups(assignments)}
            onResetMatchups={() => current.clearDefensiveMatchups()}
            onRunPractice={(opponentTeamId) => void current.runPractice(opponentTeamId)}
          />
        {/if}
      {:else if section === 'home' && runComplete}
        <section aria-label="Final review">
          {#if review === null}
            <p role="status" class="text-sm text-muted-foreground">Loading season summary</p>
          {:else}
            {#await review}
              <p role="status" class="text-sm text-muted-foreground">Loading season summary</p>
            {:then entry}
              {#if entry}
                <FullCourtFinalReview
                  {entry}
                  userRow={userStandingsRow}
                  {art}
                  identity={userIdentity}
                  busy={current.busy}
                  onStartNewGame={() => void abandonRun(current)}
                />
              {:else}
                <Alert tone="warning" title="Season summary unavailable">
                  You can still review the standings, stats, awards, and playoff bracket.
                  {#snippet actions()}
                    <Button
                      size="sm"
                      tone="secondary"
                      loading={current.busy}
                      onclick={() => void current.finishRun()}
                    >
                      Archive this run
                    </Button>
                  {/snippet}
                </Alert>
              {/if}
            {/await}
          {/if}
        </section>
      {:else if section !== 'strategy'}
        <FullCourtSeasonView
          {section}
          lock={season.lock}
          checkpoint={season.checkpoint}
          scores={season.scores}
          {playoff}
          draft={draft ?? null}
          index={current.index ?? null}
          health={health ?? null}
          restingPlayerIds={current.restingPlayerIds}
          busy={current.busy}
          simulating={current.simulating}
          simProgress={current.simProgress}
          simTicker={current.simTicker}
          stopRequested={current.stopRequested}
          onStopAfterGame={() => current.stopAfterGame()}
          pendingForfeit={current.pendingForfeit}
          notice={current.notice}
          {art}
          onDismissNotice={() => current.clearNotice()}
          onAdvance={(count, acceptForfeit, options) => {
            void current.advance(count, acceptForfeit, count === 1, options);
          }}
          onRestingChange={(playerIds) => current.setRestingPlayers(playerIds)}
          onStartPlayoffs={() => void current.startPlayoffs()}
          onEditGamePlan={() => {
            coachingWorkspace = 'plan';
            selectSection('strategy');
          }}
          onOpenPlayoffs={() => selectSection('playoffs')}
          onEditRotation={() => {
            coachingWorkspace = 'rotation';
            selectSection('strategy');
          }}
          onEditMatchups={matchupContext === null
            ? undefined
            : () => {
                warRoomTab = 'matchups';
                selectSection('war-room');
              }}
          coachingDirty={dirtyCoachingRunId === season.lock.season.runId}
        />
      {/if}
      {#if section === 'home' && runComplete}
        {#if confirmNewDraft}
          <Alert class="mt-6" tone="warning" title="Start a new draft?">
            This run is already saved to history. Clearing the active save returns you to draft
            setup, where you pick a format and pre-run perks.
            {#snippet actions()}
              <Button tone="secondary" onclick={() => (confirmNewDraft = false)}>
                Keep this run
              </Button>
              <Button
                tone="primary"
                loading={current.busy}
                onclick={() => {
                  confirmNewDraft = false;
                  void abandonRun(current);
                }}
              >
                Back to draft setup
              </Button>
            {/snippet}
          </Alert>
        {:else}
          <Button class="mt-6" tone="secondary" onclick={() => (confirmNewDraft = true)}>
            Start a new draft
          </Button>
        {/if}
      {/if}
    {:else if draft?.stage === 'complete' && current.index !== null}
      <Panel as="section" padding="md" class="mt-4" aria-label="Start the Full Court season">
        <SectionHeading
          level={2}
          size="md"
          align="start"
          title="Start your season"
          description="Your draft is locked. Start the 82-game season when you are ready; opening a saved run never starts it automatically."
        />
        <Button
          class="mt-4"
          tone="primary"
          loading={current.busy}
          onclick={() => void current.startSeason()}
        >
          Start season
        </Button>
      </Panel>
    {:else if draft?.stage === 'drafting' && current.index !== null}
      <FullCourtDraftView
        {draft}
        index={current.index}
        busy={current.busy}
        onPick={(versionId) => void current.editDraft('pick-full-court-player', versionId)}
        onRemove={(versionId) => void current.editDraft('remove-full-court-player', versionId)}
        onAbandon={() => void abandonRun(current)}
        onPurchasePerk={(kind, focus) => void current.purchasePerk(kind, focus)}
        onRerollPerks={() => void current.rerollPerks()}
        onRerollDraftOffer={() => void current.rerollDraftOffer()}
        onFinish={() => {
          selectSection('home');
          void current.editDraft('finish-full-court-draft');
        }}
      />
    {:else if current.busy}
      <p role="status" class="text-sm text-muted-foreground">Opening Full Court…</p>
    {:else if current.index !== null && draft == null}
      <SectionHeading title="Build your roster" level={2} size="md" align="start" />

      <Panel as="section" padding="md" class="mt-4" aria-label="Start a Full Court run">
        <SectionHeading
          level={3}
          size="sm"
          align="start"
          title="Choose your format"
          description="Both formats open with four seeded perk offers. Buy up to two, then build your roster."
        />
        <SegmentedControl
          class="mt-4"
          label="Full Court format"
          value={nextVariant}
          options={variantOptions}
          onchange={(value) => (nextVariant = value)}
        />
        <p class="mt-2 text-[11px] leading-snug text-muted-foreground">
          {#if nextVariant === 'sandbox'}
            Sandbox: sign six to ten players from the full catalog with no salary cap. Perks spend
            from a separate allowance.
          {:else}
            Regular: sign six to twelve players within the salary cap and War Chest.
          {/if}
        </p>
        <div class="mt-3">
          <TogglePill
            active={nextChaos}
            aria-label="Chaos mode"
            onclick={() => (nextChaos = !nextChaos)}
          >
            Chaos{nextChaos ? ' · On' : ' · Off'}
          </TogglePill>
          <p class="mt-2 text-[11px] leading-snug text-muted-foreground">
            {#if nextChaos}
              Chaos applies to either format: every opponent is a random themed roster from any era
              — all centers, all guards, chuckers, brick walls — and {#if nextVariant === 'standard'}your
                draft board is pure wildcard with no guaranteed star.{:else}your open-catalog draft
                is unchanged.{/if}
            {:else}
              Chaos off: historical opponent rosters from real franchise seasons.
            {/if}
          </p>
        </div>
        <Button
          class="mt-4"
          tone="primary"
          loading={current.busy}
          onclick={() => startRun(current)}
        >
          Start {nextVariant === 'sandbox' ? 'Sandbox' : 'Regular'}{nextChaos ? ' Chaos' : ''} draft
        </Button>
      </Panel>
    {/if}
  {/if}
</PageShell>
