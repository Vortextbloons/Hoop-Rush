<script lang="ts">
  import { CAP_RUSH_GAME_COUNT, franchiseAbbreviation } from '@hoop-rush/data-contracts';
  import { FastForward, Play, Trophy } from '@lucide/svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import SeasonSimSurface from '#lib/components/basketball/SeasonSimSurface.svelte';
  import type { TeamIdentity } from '#lib/assets/shared-art.js';
  import CapRushBoxScore from './CapRushBoxScore.svelte';
  import CapRushSimcast from './CapRushSimcast.svelte';
  import CapRushLineup from './CapRushLineup.svelte';
  import CapRushPostseasonView from './CapRushPostseasonView.svelte';
  import CapRushSeasonProgress from './CapRushSeasonProgress.svelte';
  import type {
    CapRushSeasonController,
    CapRushSelectedBox,
  } from './cap-rush-season-state.svelte.js';
  import { capRushPlayoffStatusOf } from './cap-rush-playoff-presentation.ts';
  import type { CapRushArt } from './cap-rush-art.ts';
  import { variantLabel } from './cap-rush-presentation.ts';
  import { buildCapRushSeasonCalendar } from './cap-rush-season-calendar.ts';
  import { formatMillions, recordLabel } from '#lib/format.js';
  import { loadCapRushProfileReferences } from './cap-rush-profile-references.ts';
  import type { PlayerProfileReferences } from '#lib/players/player-profile.js';

  let {
    controller,
    art = null,
    onReport,
    onNewRun,
  }: {
    controller: CapRushSeasonController;
    art?: CapRushArt | null;
    onReport: () => void;
    onNewRun: () => void;
  } = $props();

  const view = $derived(controller.draft);
  const season = $derived(view?.season ?? null);
  const played = $derived(season?.games.length ?? 0);
  const postseason = $derived(view?.postseason ?? null);
  const inPostseason = $derived(view?.draft.stage === 'postseason' || postseason !== null);
  const complete = $derived(season !== null && season.completedAt !== null);
  const locked = $derived(view?.draft.locked ?? null);
  const franchise = $derived(view?.franchise ?? null);
  const identity = $derived(
    franchise === null || art === null ? null : art.teamFor(franchise.franchiseId),
  );
  const opponentsById = $derived(
    new Map((locked?.opponents ?? []).map((entry) => [entry.opponentId, entry.team])),
  );
  const recordText = $derived(
    season === null ? '0–0' : recordLabel(season.aggregate.wins, season.aggregate.losses),
  );

  let selectedBox = $state<CapRushSelectedBox | null>(null);
  let selectedGameNumber = $state<number | null>(null);
  let references = $state.raw<PlayerProfileReferences | null>(null);
  let referencesError = $state<string | null>(null);
  let referencesRetry = $state(0);

  $effect(() => {
    void referencesRetry;
    let cancelled = false;
    void loadCapRushProfileReferences()
      .then((loaded) => {
        if (!cancelled) {
          references = loaded;
          referencesError = null;
        }
      })
      .catch((cause: unknown) => {
        // Profile references only enrich lineup/profile details, but a
        // silent miss makes every player look detail-less — surface it with
        // a retry (the loader clears its cache on failure, so retrying
        // re-loads). Season sim state is unaffected.
        if (!cancelled) {
          referencesError =
            cause instanceof Error && cause.message.length > 0
              ? cause.message
              : 'Player profile details could not be loaded.';
        }
      });
    return () => {
      cancelled = true;
    };
  });

  function opponentTeamOf(opponentId: string): TeamIdentity | null {
    const team = opponentsById.get(opponentId);
    if (team === undefined) return null;
    const teamIdentity = art === null ? null : art.teamFor(team.teamId);
    return {
      teamId: team.teamId,
      abbreviation: teamIdentity?.abbreviation ?? franchiseAbbreviation(team.teamId),
      colors: { primary: '#3f4756', secondary: '#9ca3b0' },
    };
  }

  function opponentSeasonOf(opponentId: string): string | null {
    const team = opponentsById.get(opponentId);
    return team === undefined || art === null ? null : art.opponentSeasonFor(team);
  }

  const calendar = $derived.by(() =>
    locked === null || season === null
      ? null
      : buildCapRushSeasonCalendar({
          schedule: locked.schedule,
          summaries: season.games,
          opponentNameOf: (opponentId) => opponentsById.get(opponentId)?.displayName ?? opponentId,
          opponentTeamOf,
          opponentSeasonOf,
          selectedGameNumber,
          justPlayedGameNumber:
            controller.busy && season.games.at(-1) !== undefined
              ? season.games.at(-1)?.gameNumber
              : null,
        }),
  );
  const calendarGames = $derived(
    calendar === null
      ? []
      : calendar.games.map((game) => ({
          ...game,
          disabled: controller.busy ? true : game.disabled,
        })),
  );
  const inspectedGame = $derived.by(() => {
    if (calendar === null) return null;
    if (selectedGameNumber !== null) {
      const selected = calendar.games.find((game) => game.gameNumber === selectedGameNumber);
      if (selected !== undefined) return selected;
    }
    return calendar.nextGame ?? calendar.latestGame ?? null;
  });

  const latestSummary = $derived(season?.games.at(-1) ?? null);
  const latestResult = $derived.by(() => {
    if (latestSummary === null) return null;
    const opponent = opponentsById.get(latestSummary.opponentId);
    return {
      won: latestSummary.won,
      label: opponent?.displayName ?? latestSummary.opponentId,
      scoreLabel: `${String(latestSummary.humanPoints)}–${String(latestSummary.opponentPoints)}`,
    };
  });
  const simStatusLine = $derived.by(() => {
    if (!controller.busy) return null;
    const parts = ['SIMULATING'];
    if (calendar?.nextGame !== null && calendar?.nextGame !== undefined) {
      parts.push(`GAME ${String(calendar.nextGame.gameNumber)} OF ${String(CAP_RUSH_GAME_COUNT)}`);
    } else if (complete) {
      parts.push('REGULAR SEASON COMPLETE');
    }
    parts.push(recordText);
    if (controller.progress !== null && controller.progress.total > 0) {
      parts.push(
        `${String(controller.progress.completed)} OF ${String(controller.progress.total)} IN BATCH`,
      );
    }
    if (latestResult !== null) {
      parts.push(
        `${latestResult.won ? 'W' : 'L'} ${latestResult.label} ${latestResult.scoreLabel ?? ''}`.trim(),
      );
    }
    return parts.join(' · ');
  });
  const statusLabel = $derived(
    complete
      ? 'Regular season complete'
      : calendar?.nextGame !== null && calendar?.nextGame !== undefined
        ? `Game ${String(calendar.nextGame.gameNumber)} of ${String(CAP_RUSH_GAME_COUNT)}`
        : `${String(played)} of ${String(CAP_RUSH_GAME_COUNT)} played`,
  );

  function openRegularSeasonBox(gameNumber: number): void {
    const selected = controller.regularSeasonBoxOf(gameNumber);
    if (selected !== null) {
      selectedGameNumber = gameNumber;
      selectedBox = selected;
    }
  }

  function handleSelectGame(key: string): void {
    const gameNumber = Number(key);
    if (!Number.isInteger(gameNumber)) return;
    selectedGameNumber = gameNumber;
    if (season?.games.some((game) => game.gameNumber === gameNumber) === true) {
      openRegularSeasonBox(gameNumber);
    }
  }
</script>

<PageShell
  as="section"
  width="xl"
  padding="md"
  aria-label={inPostseason ? 'Cap Rush postseason' : 'Cap Rush season'}
>
  {#if referencesError !== null}
    <Alert tone="warning" title="Player profile details unavailable" class="mb-4">
      {referencesError} Heights and profile details are limited; simulating the season is unaffected.
      {#snippet actions()}
        <Button
          size="sm"
          tone="secondary"
          class="mt-2 min-h-10 px-3 text-xs font-bold"
          onclick={() => referencesRetry++}
        >
          Retry loading details
        </Button>
      {/snippet}
    </Alert>
  {/if}
  {#if controller.loading}
    <div class="flex flex-col gap-2">
      <div
        class="h-3 w-40 animate-pulse rounded-full bg-surface-2 motion-reduce:animate-none"
      ></div>
      <div
        class="h-3 w-64 animate-pulse rounded-full bg-surface-2 motion-reduce:animate-none"
      ></div>
    </div>
  {:else if controller.playback !== null}
    <CapRushSimcast {controller} {art} />
  {:else if view === null}
    <EmptyState
      kind={controller.error === null ? 'empty' : 'error'}
      title={controller.unsupported
        ? 'This run needs an update'
        : controller.error === null
          ? 'No active Cap Rush run'
          : 'Run unavailable'}
      message={controller.error ?? 'Start a draft to begin an 82-game season.'}
    >
      {#snippet actions()}
        <Button tone="secondary" onclick={onNewRun}>
          {controller.unsupported ? 'Go to draft recovery' : 'Start a Cap Rush run'}
        </Button>
      {/snippet}
    </EmptyState>
  {:else if season === null}
    <EmptyState
      kind="empty"
      title="This run is still drafting"
      message="Lock your five to open the season."
    >
      {#snippet actions()}
        <Button tone="secondary" onclick={onNewRun}>Back to the draft</Button>
      {/snippet}
    </EmptyState>
  {:else if inPostseason && view.postseason !== null}
    <CapRushPostseasonView {controller} {view} {art} {onReport} />
  {:else if locked !== null && calendar !== null}
    <div class="flex min-w-0 flex-col gap-4">
      <SeasonSimSurface
        eyebrow={`Cap Rush · ${variantLabel(view.draft.variant)}`}
        title={franchise?.displayName ?? 'Your five'}
        metrics={[
          { label: 'Record', value: recordText },
          { label: 'Payroll', value: formatMillions(view.payrollDollars) },
          {
            label: 'Points',
            value: `${String(season.aggregate.pointsFor)} PF · ${String(season.aggregate.pointsAgainst)} PA`,
          },
        ]}
        {statusLabel}
        recordLabel={recordText}
        months={calendar.months}
        games={calendarGames}
        label={`${franchise?.displayName ?? 'Cap Rush'} schedule`}
        onSelectGame={handleSelectGame}
        simulating={controller.busy}
        {simStatusLine}
        {latestResult}
        onStop={() => controller.cancel()}
        stopRequested={controller.cancelling}
        stopLabel="Pause"
      >
        {#snippet headerLead()}
          {#if identity && art}
            <TeamLogo
              manifest={art.manifest}
              franchiseId={identity.franchiseId}
              teamExternalId={identity.teamExternalId}
              alt=""
              className="h-12 w-12"
            />
          {/if}
        {/snippet}

        {#snippet simActions()}
          {#if view.draft.stage === 'locked' && !complete}
            <Button
              tone="primary"
              size="sm"
              loading={controller.busy}
              disabled={controller.busy}
              onclick={() => void controller.playNextGame()}
            >
              <Play size={14} aria-hidden="true" />
              Sim next game
            </Button>
            <Button
              tone="secondary"
              size="sm"
              disabled={controller.busy}
              onclick={() => void controller.playSeason()}
            >
              <FastForward size={14} aria-hidden="true" />
              Sim remaining
            </Button>
          {:else if complete}
            <Button tone="primary" size="sm" onclick={onReport}>
              <Trophy size={14} aria-hidden="true" />
              Open final report
            </Button>
          {/if}
        {/snippet}

        <div
          class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line-soft pt-3"
        >
          {#if inspectedGame !== null}
            <div class="flex min-w-0 items-center gap-2.5">
              {#if identity && art}
                <TeamLogo
                  manifest={art.manifest}
                  franchiseId={identity.franchiseId}
                  teamExternalId={identity.teamExternalId}
                  alt=""
                  className="h-9 w-9"
                />
              {/if}
              <div class="grid min-w-0 leading-tight">
                <span class="ui-label" data-tone="muted">
                  {inspectedGame.dateLabel} · {inspectedGame.slotLabel} · {inspectedGame.isHome
                    ? 'Home'
                    : 'Away'}
                </span>
                <strong class="font-display truncate text-lg font-extrabold uppercase">
                  {inspectedGame.isHome ? 'vs' : '@'}
                  {inspectedGame.opponentDisplayName}
                </strong>
              </div>
              {#if inspectedGame.opponentTeam}
                <TeamLogo
                  team={inspectedGame.opponentTeam}
                  seasonKey={inspectedGame.seasonKey ?? undefined}
                  size="sm"
                />
              {/if}
            </div>
            <div class="flex flex-wrap items-center gap-2">
              {#if inspectedGame.result !== null}
                <Badge tone={inspectedGame.result === 'win' ? 'positive' : 'negative'}>
                  {inspectedGame.result === 'win' ? 'Win' : 'Loss'}
                  {inspectedGame.scoreLabel ?? ''}
                </Badge>
                <span class="text-xs text-muted-foreground">Tap for box score</span>
              {:else if inspectedGame.isNext}
                <Badge tone="primary">Next game</Badge>
              {:else if inspectedGame.slotLabel}
                <Badge tone="neutral">{inspectedGame.slotLabel}</Badge>
              {/if}
            </div>
          {:else if complete}
            <p class="font-semibold">
              Regular season complete · {recordText}
              {#if season.aggregate.perfectSeason}
                · 82–0{/if}
            </p>
          {:else}
            <p class="text-muted-foreground">
              {view.draft.stage === 'abandoned' ? 'This run was abandoned.' : 'Season complete.'}
            </p>
          {/if}
        </div>
      </SeasonSimSurface>

      {#if controller.notice !== null}
        <p class="text-xs font-semibold text-muted-foreground" role="status">
          {controller.notice}
        </p>
      {/if}

      {#if season.leagueGamesTotal > 0}
        <p class="font-mono text-[11px] text-muted-foreground tabular-nums" role="status">
          League results accepted: {season.leagueGamesAccepted}/{season.leagueGamesTotal}
        </p>
      {/if}

      <CapRushSeasonProgress draft={view.draft} {season} storedGames={controller.games} {art} />
      <CapRushLineup
        slots={view.slots}
        {art}
        locked={view.draft.locked}
        payrollDollars={view.payrollDollars}
        {references}
        playoffStatus={capRushPlayoffStatusOf(view.draft)}
      />

      {#if controller.error !== null}
        <Alert tone="danger">
          {controller.error}
          {#if controller.unsupported}
            <p class="mt-2 text-[11px] text-muted-foreground">
              This run was created with different engine, bracket or data versions and cannot be
              resumed.
            </p>
          {/if}
        </Alert>
      {/if}
    </div>
  {:else}
    <EmptyState
      kind="empty"
      title="Season unavailable"
      message="This run has no locked schedule yet."
    >
      {#snippet actions()}
        <Button tone="secondary" onclick={onNewRun}>Back to the draft</Button>
      {/snippet}
    </EmptyState>
  {/if}
</PageShell>

<DialogShell
  open={selectedBox !== null && controller.playback === null}
  onOpenChange={(open) => {
    if (!open) {
      selectedBox = null;
      selectedGameNumber = null;
    }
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
    <CapRushBoxScore
      box={selectedBox.box}
      label={selectedBox.label}
      userTeamId={locked?.human.teamId ?? null}
    />
  {/if}
</DialogShell>
